/**
 * Port (interface) of the users persistence, implemented by the
 * infrastructure layer (see infrastructure/sequelize/repositories).
 *
 * Use cases depend on this interface only, so they can be unit tested with an
 * in-memory fake and never import Sequelize.
 */
import type {
	SessionUser,
	UserCredentials,
	UserRecord,
	UserRole,
} from "../entities/user.js";
import type { PageRequest, PageSlice } from "../pagination.js";
import type { TransactionOptions } from "../transaction.js";

export interface UserRepository {
	/**
	 * Finds an active account by email, case-insensitively, with its password
	 * hash. Returns null when no active account matches.
	 */
	findActiveCredentialsByEmail(email: string): Promise<UserCredentials | null>;

	/**
	 * Finds the identity of an active account by id. Returns null when the
	 * account does not exist or is deactivated, which is how a deactivation
	 * revokes access immediately (KAN-40).
	 */
	findActiveSessionUserById(id: number): Promise<SessionUser | null>;

	/**
	 * Finds an active account by id, with its password hash (password
	 * change, KAN-39). Returns null when the account does not exist or is
	 * deactivated.
	 */
	findActiveCredentialsById(id: number): Promise<UserCredentials | null>;

	/**
	 * Replaces the password hash of an account and clears its
	 * `must_change_password` flag: the user has just chosen this password
	 * himself, so it is no longer a temporary one (KAN-39).
	 */
	updatePassword(
		id: number,
		passwordHash: string,
		options?: TransactionOptions,
	): Promise<void>;

	/** Lists one page of accounts matching the filter, ordered by id. */
	listRecords(
		filter: UserListFilter,
		page: PageRequest,
	): Promise<PageSlice<UserRecord>>;

	/** Finds an account by id, active or not. */
	findRecordById(id: number): Promise<UserRecord | null>;

	/** Ids of the teams led by a manager (`teams.id_manager`). */
	findLedTeamIds(managerId: number): Promise<number[]>;

	/**
	 * Creates an account with its (temporary) password hash and
	 * `must_change_password = true`. A duplicate email (case-insensitive)
	 * raises a unique constraint error, translated to 409 by the error handler.
	 */
	createRecord(
		input: NewUserRecord,
		passwordHash: string,
		options?: TransactionOptions,
	): Promise<UserRecord>;

	/**
	 * Locks the active admin accounts until the transaction ends and returns
	 * their ids, so two concurrent deletions cannot both remove the last admin.
	 */
	lockActiveAdminIds(options?: TransactionOptions): Promise<number[]>;

	/**
	 * GDPR erasure of the personal data of an account: name, email, phone,
	 * picture and password hash are replaced or cleared, the account leaves its
	 * team and is deactivated. The row (and the time entries pointing to it) is
	 * kept.
	 */
	anonymizeRecord(id: number, options?: TransactionOptions): Promise<void>;

	/** Updates the given fields; returns null when the account is missing. */
	updateRecord(
		id: number,
		patch: UserRecordPatch,
		options?: TransactionOptions,
	): Promise<UserRecord | null>;
}

/** Filters of a users listing. */
export interface UserListFilter {
	/** Restricts to the members of these teams; null means no restriction. */
	scopeTeamIds: number[] | null;
	search?: string;
	role?: UserRole;
	teamId?: number;
	departmentId?: number;
	isActive?: boolean;
	/** Restricts to the accounts that are in no team. */
	withoutTeam?: boolean;
}

/** Fields of a new account. */
export type NewUserRecord = Pick<
	UserRecord,
	| "first_name"
	| "last_name"
	| "email"
	| "phone_number"
	| "profile_picture"
	| "role"
	| "contract_start_date"
	| "contract_end_date"
	| "team_id"
>;

/** Updatable fields of an account. */
export type UserRecordPatch = Partial<NewUserRecord & { is_active: boolean }>;
