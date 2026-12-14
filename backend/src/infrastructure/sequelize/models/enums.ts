/**
 * Allowed values of the PostgreSQL enum types, as used by the Sequelize
 * models. They must match the migrations (and the Zod enums of
 * shared/contracts/src/database-enums.schema.ts).
 */

/** Values of the `user_role` enum. */
export const USER_ROLES = ["admin", "manager", "employee"] as const;
export type UserRole = (typeof USER_ROLES)[number];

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

/** Values of the `audit_log_gravity` enum. */
export const AUDIT_LOG_GRAVITIES = ["low", "medium", "high", "fatal"] as const;
export type AuditLogGravity = (typeof AUDIT_LOG_GRAVITIES)[number];

/** Allowed values of password_reset_tokens.purpose (CHECK constraint). */
export const PASSWORD_TOKEN_PURPOSES = ["reset", "invitation"] as const;
export type PasswordTokenPurpose = (typeof PASSWORD_TOKEN_PURPOSES)[number];
