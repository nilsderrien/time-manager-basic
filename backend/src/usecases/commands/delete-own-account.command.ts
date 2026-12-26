/**
 * Command use case: the authenticated user deletes his own account
 * (`DELETE /api/users/me`), GDPR style.
 *
 * The row is anonymized, not removed: the time entries, leaves and
 * justifications that point to it must be kept (legal obligation). In one
 * transaction the personal data is erased, the account leaves its team, the
 * Microsoft links are deleted, every refresh token is revoked and the account
 * is deactivated (the access tokens already issued stop working at once
 * because requireAuth re-reads `is_active`). The last active admin cannot
 * leave: 409 LAST_ADMIN.
 *
 * Someone who leads teams proposes a successor for each of them when another
 * active manager exists (409 SUCCESSOR_REQUIRED otherwise). The proposal gives
 * no right: the teams stay without an active manager until an admin assigns
 * one. The admins are warned in every case, after the commit.
 */
import type { DeleteMeInput } from "@time-manager/contracts/users";
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { Actor } from "../../domain/authorization.js";
import { ConflictError, ValidationError } from "../../domain/errors.js";
import type { OAuthAccountRepository } from "../../domain/repositories/oauth-account.repository.js";
import type { RefreshTokenRepository } from "../../domain/repositories/refresh-token.repository.js";
import type { TeamRepository } from "../../domain/repositories/team.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import type {
	ManagerReplacementNotifier,
	VacantTeam,
} from "../../domain/services/manager-replacement-notifier.js";
import type { TransactionManager } from "../../domain/transaction.js";
import type { GetAccountHandoverQuery } from "../queries/get-account-handover.query.js";

export interface DeleteOwnAccountDependencies {
	users: UserRepository;
	teams: TeamRepository;
	handover: GetAccountHandoverQuery;
	oauthAccounts: OAuthAccountRepository;
	refreshTokens: RefreshTokenRepository;
	notifier: ManagerReplacementNotifier;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

export class DeleteOwnAccountCommand {
	constructor(private readonly deps: DeleteOwnAccountDependencies) {}

	/** @throws ConflictError LAST_ADMIN or SUCCESSOR_REQUIRED. */
	async execute(
		actor: Actor,
		input: DeleteMeInput = { successors: [] },
	): Promise<void> {
		const {
			users,
			teams,
			oauthAccounts,
			refreshTokens,
			transactions,
			clock,
			audit,
		} = this.deps;
		const vacant = await this.vacantTeams(actor, input);

		await transactions.run(async (transaction) => {
			if (actor.role === "admin") {
				const adminIds = await users.lockActiveAdminIds({ transaction });
				if (adminIds.every((id) => id === actor.id)) {
					throw new ConflictError(
						"Vous êtes le dernier administrateur actif : désignez-en un autre avant de supprimer votre compte",
						{ code: "LAST_ADMIN" },
					);
				}
			}

			const teamId = (await users.findRecordById(actor.id))?.team_id ?? null;
			await users.anonymizeRecord(actor.id, { transaction });
			const unlinked = await oauthAccounts.deleteAllForUser(actor.id, {
				transaction,
			});
			const revoked = await refreshTokens.revokeAllForUser(actor.id, clock(), {
				transaction,
			});

			await teams.clearProposals(actor.id, { transaction });
			for (const team of vacant) {
				await teams.updateRecord(
					team.teamId,
					{ proposed_manager_id: team.proposedManagerId },
					{ transaction },
				);
				await audit.record(
					{
						action: AUDIT_ACTIONS.teamManagerReplacementRequested,
						gravity: "high",
						message: "Manager parti : un remplaçant doit être désigné",
						actorUserId: actor.id,
						targetType: "team",
						targetId: team.teamId,
						changes: {
							former_manager_id: actor.id,
							proposed_manager_id: team.proposedManagerId,
						},
					},
					{ transaction },
				);
			}
			if (teamId !== null) {
				await audit.record(
					{
						action: AUDIT_ACTIONS.teamMemberRemoved,
						gravity: "medium",
						message: "Membre retiré d’une équipe (compte supprimé)",
						actorUserId: actor.id,
						targetType: "team",
						targetId: teamId,
						changes: { user_id: actor.id },
					},
					{ transaction },
				);
			}
			await audit.record(
				{
					action: AUDIT_ACTIONS.userSelfDeleted,
					gravity: "high",
					message: "Compte supprimé (anonymisé) par l'utilisateur",
					actorUserId: actor.id,
					targetType: "user",
					targetId: actor.id,
					changes: { is_active: { from: true, to: false }, unlinked, revoked },
				},
				{ transaction },
			);
		});

		if (vacant.length > 0) await this.warnAdmins(actor, vacant);
	}

	/** The teams the actor leads, each with its validated successor. */
	private async vacantTeams(
		actor: Actor,
		{ successors }: DeleteMeInput,
	): Promise<VacantTeam[]> {
		const { teams, candidates } = await this.deps.handover.execute(actor);
		const proposed = new Map(
			successors.map((item) => [item.team_id, item.manager_id]),
		);
		const candidateIds = new Set(candidates.map((user) => user.id));
		const invalid = [...proposed].some(
			([teamId, managerId]) =>
				!teams.some((team) => team.id === teamId) ||
				!candidateIds.has(managerId),
		);
		if (invalid) {
			throw new ValidationError(
				"Le remplaçant doit être un autre manager actif, pour une équipe que vous dirigez",
				{ code: "INVALID_SUCCESSOR" },
			);
		}
		if (candidates.length > 0 && teams.some((team) => !proposed.has(team.id))) {
			throw new ConflictError(
				"Désignez un remplaçant pour chaque équipe que vous dirigez",
				{ code: "SUCCESSOR_REQUIRED" },
			);
		}
		return teams.map((team) => ({
			teamId: team.id,
			teamName: team.name,
			proposedManagerId: proposed.get(team.id) ?? null,
		}));
	}

	/** A failed delivery is audited: the deletion is already committed. */
	private async warnAdmins(actor: Actor, teams: VacantTeam[]): Promise<void> {
		const admins = await this.deps.users.listRecords(
			{ scopeTeamIds: null, role: "admin", isActive: true },
			{ page: 1, limit: 100 },
		);
		for (const admin of admins.rows) {
			try {
				await this.deps.notifier.sendManagerReplacementNeeded({
					adminId: admin.id,
					email: admin.email,
					teams,
				});
			} catch {
				await this.deps.audit.record({
					action: AUDIT_ACTIONS.managerReplacementNotificationFailed,
					gravity: "high",
					message: "Administrateur non prévenu d’un manager à remplacer",
					actorUserId: actor.id,
					targetType: "user",
					targetId: admin.id,
				});
			}
		}
	}
}
