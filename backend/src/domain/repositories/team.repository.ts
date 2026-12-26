/**
 * Port (interface) of the teams persistence. Membership is the
 * `users.team_id` column, so a user belongs to one team at most. The members
 * of a team are listed through UserRepository.listRecords.
 */
import type { TeamRecord } from "../entities/organization.js";
import type { PageRequest, PageSlice } from "../pagination.js";
import type { TransactionOptions } from "../transaction.js";

export interface TeamRepository {
	/** Lists one page of teams matching the filter, ordered by id. */
	listRecords(
		filter: TeamListFilter,
		page: PageRequest,
	): Promise<PageSlice<TeamRecord>>;

	findRecordById(id: number): Promise<TeamRecord | null>;

	/** An unknown department or manager raises a foreign key error (400). */
	createRecord(
		input: NewTeamRecord,
		options?: TransactionOptions,
	): Promise<TeamRecord>;

	/** Updates the given fields; returns null when the team is missing. */
	updateRecord(
		id: number,
		patch: TeamRecordPatch,
		options?: TransactionOptions,
	): Promise<TeamRecord | null>;

	/** Forgets the proposals naming this user as a successor. */
	clearProposals(userId: number, options?: TransactionOptions): Promise<void>;

	deleteRecord(id: number, options?: TransactionOptions): Promise<void>;

	/**
	 * Locks the team until the transaction ends, so no member can join while
	 * it is being deleted. Returns false when the team is missing.
	 */
	lockRecord(id: number, options?: TransactionOptions): Promise<boolean>;

	/** Number of accounts in the team, deactivated ones included. */
	countMembers(id: number, options?: TransactionOptions): Promise<number>;

	/**
	 * Puts a user in the team only if he is in no team, atomically. Returns
	 * false when he already has one.
	 */
	addMember(
		teamId: number,
		userId: number,
		options?: TransactionOptions,
	): Promise<boolean>;

	/** Returns false when the user is not a member of this team. */
	removeMember(
		teamId: number,
		userId: number,
		options?: TransactionOptions,
	): Promise<boolean>;
}

/** Filters of a teams listing. */
export interface TeamListFilter {
	/** Restricts to these teams; null means no restriction. */
	scopeTeamIds: number[] | null;
	departmentId?: number;
	managerId?: number;
	/** Teams whose manager is no longer an active manager (true), or is. */
	needsManager?: boolean;
}

export type NewTeamRecord = Pick<
	TeamRecord,
	"name" | "description" | "department_id" | "id_manager"
>;

export type TeamRecordPatch = Partial<
	Pick<
		TeamRecord,
		"name" | "description" | "id_manager" | "proposed_manager_id"
	>
>;
