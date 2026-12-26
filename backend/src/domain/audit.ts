/**
 * Audit trail of sensitive actions (ticket KAN-75, backend plan D12): logins,
 * account creation and deactivation, role changes, time entry corrections,
 * leave and late justification reviews...
 *
 * Use cases describe what happened with an AuditEntry and hand it to the
 * AuditTrail port; the audit service (usecases/services/audit.service.ts)
 * redacts secrets and persists it in `audit_logs`.
 */
import type { TransactionOptions } from "./transaction.js";

/** Severity of an audited action (mirrors the `audit_log_gravity` enum). */
export const AUDIT_GRAVITIES = ["low", "medium", "high", "fatal"] as const;
export type AuditGravity = (typeof AUDIT_GRAVITIES)[number];

/**
 * Stable action identifiers, "<domain>.<object>.<event>". New sensitive
 * actions are added here so the admin can filter the journal reliably.
 */
export const AUDIT_ACTIONS = {
	loginSucceeded: "auth.login.succeeded",
	loginFailed: "auth.login.failed",
	/** A revoked (rotated or logged out) refresh token was presented again. */
	refreshTokenReused: "auth.refresh.reused",
	logout: "auth.logout.succeeded",
	logoutAll: "auth.logout_all.succeeded",
	/** The user replaced his password (KAN-39). */
	passwordChanged: "auth.password.changed",
	/** A password change was refused: wrong current password. */
	passwordChangeFailed: "auth.password.change_failed",
	/** Someone asked for a reset link, known email or not (KAN-99). */
	passwordResetRequested: "auth.password.reset_requested",
	/** The reset link could not be delivered by the notifier. */
	passwordResetNotificationFailed: "auth.password.reset_notification_failed",
	/** A password was replaced with a reset link. */
	passwordReset: "auth.password.reset",
	/** A reset was refused (invalid token, rejected body...). */
	passwordResetFailed: "auth.password.reset_failed",
	/** Session opened with a Microsoft account (KAN-38). */
	microsoftLoginSucceeded: "auth.microsoft.login_succeeded",
	/** Microsoft sign-in refused (no account, bad state, provider error...). */
	microsoftLoginFailed: "auth.microsoft.login_failed",
	/** A Microsoft account was linked to a user (explicitly or by email). */
	microsoftLinked: "auth.microsoft.linked",
	/** An explicit Microsoft account linking was refused. */
	microsoftLinkFailed: "auth.microsoft.link_failed",
	/** The user removed the link to his Microsoft account. */
	microsoftUnlinked: "auth.microsoft.unlinked",
	userCreated: "user.created",
	userUpdated: "user.updated",
	userRoleChanged: "user.role.changed",
	userActivated: "user.activated",
	userDeactivated: "user.deactivated",
	/** The user deleted (anonymized) his own account. */
	userSelfDeleted: "user.self_deleted",
	temporaryPasswordNotificationFailed:
		"user.temporary_password.notification_failed",
	teamCreated: "team.created",
	teamUpdated: "team.updated",
	teamDeleted: "team.deleted",
	teamMemberAdded: "team.member.added",
	teamMemberRemoved: "team.member.removed",
	teamManagerChanged: "team.manager.changed",
	/** The manager of a team left: an admin has to assign another one. */
	teamManagerReplacementRequested: "team.manager.replacement_requested",
	managerReplacementNotificationFailed: "team.manager.notification_failed",
} as const;

/** Limits of the `audit_logs` columns. */
export const AUDIT_LIMITS = { action: 100, targetType: 50 } as const;

/** What a use case reports about a sensitive action. */
export interface AuditEntry {
	/** Stable identifier, preferably one of AUDIT_ACTIONS. */
	action: string;
	/** Human-readable summary shown to the admin. Never put secrets here. */
	message: string;
	/** Defaults to "low". */
	gravity?: AuditGravity;
	/** Author of the action; null or omitted for anonymous or system actions. */
	actorUserId?: number | null;
	/** Type of the affected resource, for example "user" or "team". */
	targetType?: string | null;
	targetId?: number | null;
	/** Business reason (for example the reason of a correction). */
	reason?: string | null;
	/** Before/after summary; secrets are redacted before being stored. */
	changes?: Record<string, unknown> | null;
}

/** Port used by the use cases to write to the audit trail. */
export interface AuditTrail {
	/**
	 * Records an entry. When `options.transaction` is given, the entry is
	 * written inside it, so it is committed or rolled back with the action.
	 */
	record(entry: AuditEntry, options?: TransactionOptions): Promise<void>;
}
