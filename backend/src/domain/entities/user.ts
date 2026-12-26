/**
 * Domain view of a user account.
 *
 * These types are independent from Express and Sequelize: use cases and
 * repository interfaces only speak in terms of these shapes, and the
 * infrastructure layer maps database rows to them.
 */

/** Roles of the application (mirrors the PostgreSQL `user_role` enum). */
export const USER_ROLES = ["admin", "manager", "employee"] as const;

/** One of the application roles. */
export type UserRole = (typeof USER_ROLES)[number];

/**
 * Identity of an authenticated user: what the session routes return
 * (`user` of the login and refresh responses, `GET /api/auth/me`) and
 * what the authentication middleware attaches to each request. It is always
 * read from the database, so a role change or a deactivation takes effect on
 * the next request (KAN-40), whatever the access token says.
 */
export interface SessionUser {
	id: number;
	first_name: string;
	last_name: string;
	email: string;
	role: UserRole;
	/** True while the user must replace a temporary password (KAN-39). */
	must_change_password: boolean;
}

/**
 * What the login use case needs to authenticate an account: its identity
 * plus the password hash. The hash never leaves the domain: it is only
 * passed to the password hasher.
 */
export interface UserCredentials extends SessionUser {
	/** scrypt hash "salt:hash", null when the account has no password. */
	passwordHash: string | null;
}

/** Public, non-sensitive summary of a user (used by listings). */
export interface UserSummary {
	id: number;
	first_name: string;
	last_name: string;
	role: UserRole;
}

/** Email left on an anonymized account, which also identifies it. */
export const anonymizedEmail = (id: number) => `deleted-${id}@invalid`;

export const isAnonymized = (user: Pick<UserRecord, "id" | "email">) =>
	user.email === anonymizedEmail(user.id);

/**
 * A user account as stored, without the password hash (the repositories
 * never load it outside authentication). Timestamps are Date objects; the
 * output DTO mappers turn them into ISO strings.
 */
export interface UserRecord {
	id: number;
	first_name: string;
	last_name: string;
	email: string;
	phone_number: string | null;
	role: UserRole;
	profile_picture: string | null;
	/** ISO date (YYYY-MM-DD). */
	contract_start_date: string;
	/** ISO date (YYYY-MM-DD), null for an open-ended contract. */
	contract_end_date: string | null;
	team_id: number | null;
	is_active: boolean;
	must_change_password: boolean;
	created_at: Date;
	updated_at: Date;
}
