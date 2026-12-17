/**
 * Allowed values of the PostgreSQL enum types, as used by the Sequelize
 * models. They must match the migrations (and the Zod enums of
 * shared/contracts/src/database-enums.schema.ts).
 */

/** Values of the `user_role` enum (owned by the domain, re-exported here). */
export { USER_ROLES, type UserRole } from "../../../domain/entities/user.js";

/** Values of the `late_justification_status` enum. */
export const LATE_JUSTIFICATION_STATUSES = [
	"pending",
	"approved",
	"rejected",
] as const;
export type LateJustificationStatus =
	(typeof LATE_JUSTIFICATION_STATUSES)[number];

/** Values of the `leave_request_status` enum. */
export const LEAVE_REQUEST_STATUSES = [
	"pending",
	"approved",
	"rejected",
	"cancelled",
] as const;
export type LeaveRequestStatus = (typeof LEAVE_REQUEST_STATUSES)[number];

/** Values of the `audit_log_gravity` enum (owned by the domain). */
export {
	AUDIT_GRAVITIES as AUDIT_LOG_GRAVITIES,
	type AuditGravity as AuditLogGravity,
} from "../../../domain/audit.js";

/**
 * Allowed values of password_reset_tokens.purpose (CHECK constraint), owned
 * by the domain (KAN-99) and re-exported here.
 */
export {
	PASSWORD_TOKEN_PURPOSES,
	type PasswordTokenPurpose,
} from "../../../domain/entities/password-reset-token.js";
