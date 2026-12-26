/**
 * Empty teams use cases for the HTTP tests without a database. The teams
 * routes themselves are tested on PostgreSQL (tests/teams/).
 */
import type { TeamsUseCases } from "../../src/controllers/teams.controller.js";
import type { TeamRepository } from "../../src/domain/repositories/team.repository.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import { InMemoryManagerReplacementNotifier } from "../../src/infrastructure/notifications/in-memory-manager-replacement-notifier.js";
import { AddTeamMemberCommand } from "../../src/usecases/commands/add-team-member.command.js";
import { ChangeTeamManagerCommand } from "../../src/usecases/commands/change-team-manager.command.js";
import { CreateTeamCommand } from "../../src/usecases/commands/create-team.command.js";
import { DeleteTeamCommand } from "../../src/usecases/commands/delete-team.command.js";
import { RemoveTeamMemberCommand } from "../../src/usecases/commands/remove-team-member.command.js";
import { UpdateTeamCommand } from "../../src/usecases/commands/update-team.command.js";
import { GetAccountHandoverQuery } from "../../src/usecases/queries/get-account-handover.query.js";
import { GetTeamQuery } from "../../src/usecases/queries/get-team.query.js";
import { ListTeamCandidatesQuery } from "../../src/usecases/queries/list-team-candidates.query.js";
import { ListTeamMembersQuery } from "../../src/usecases/queries/list-team-members.query.js";
import { ListTeamsQuery } from "../../src/usecases/queries/list-teams.query.js";
import { immediateTransactions } from "./memory-sessions.js";

const emptyTeamRepository: TeamRepository = {
	listRecords: async () => ({ rows: [], total: 0 }),
	findRecordById: async () => null,
	createRecord: async (input) => ({
		...input,
		id: 999,
		proposed_manager_id: null,
		needs_manager: false,
		created_at: new Date(0),
		updated_at: new Date(0),
	}),
	updateRecord: async () => null,
	clearProposals: async () => {},
	deleteRecord: async () => {},
	lockRecord: async () => false,
	countMembers: async () => 0,
	addMember: async () => false,
	removeMember: async () => false,
};

/** Deletion of an account that leads no team. */
export function fakeAccountDeletion(users: UserRepository) {
	const teams = emptyTeamRepository;
	return {
		teams,
		handover: new GetAccountHandoverQuery({ teams, users }),
		notifier: new InMemoryManagerReplacementNotifier(),
	};
}

export function fakeTeamsUseCases(users: UserRepository): TeamsUseCases {
	const teams = emptyTeamRepository;
	const transactions = immediateTransactions;
	const audit = { record: async () => {} };
	return {
		listTeams: new ListTeamsQuery({ teams, users }),
		getTeam: new GetTeamQuery({ teams, users }),
		createTeam: new CreateTeamCommand({ teams, users, transactions, audit }),
		updateTeam: new UpdateTeamCommand({ teams, transactions, audit }),
		deleteTeam: new DeleteTeamCommand({ teams, transactions, audit }),
		listTeamMembers: new ListTeamMembersQuery({ teams, users }),
		listTeamCandidates: new ListTeamCandidatesQuery({ teams, users }),
		addTeamMember: new AddTeamMemberCommand({
			teams,
			users,
			transactions,
			audit,
		}),
		removeTeamMember: new RemoveTeamMemberCommand({
			teams,
			transactions,
			audit,
		}),
		changeTeamManager: new ChangeTeamManagerCommand({
			teams,
			users,
			transactions,
			audit,
		}),
	};
}
