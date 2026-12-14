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
 * What the login use case needs to authenticate an account. The password
 * hash never leaves the domain: it is only passed to the password hasher.
 */
export interface UserCredentials {
	id: number;
	role: UserRole;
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
