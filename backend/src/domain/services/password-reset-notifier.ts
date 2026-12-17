/**
 * Port used to deliver a password reset link to its user (KAN-99).
 *
 * The use case hands over the raw token exactly once, right after it is
 * created; it is never stored nor logged anywhere else. Implementations:
 * - infrastructure/notifications/logging-password-reset-notifier.ts: dev
 *   and production placeholder, logs a redacted line (no token, no email);
 * - infrastructure/notifications/in-memory-password-reset-notifier.ts:
 *   keeps the messages in memory so the tests can read the token.
 *
 * TODO(mailer): no real email is sent yet. A SMTP / transactional email
 * adapter implementing this port will replace the logging one in
 * composition-root.ts; it should queue the message (not block the request)
 * so the response time of POST /auth/password/forgot stays the same for
 * known and unknown emails.
 */

/** Everything needed to write the reset email. */
export interface PasswordResetMessage {
	userId: number;
	/** Recipient address (the account email). */
	email: string;
	/** Used to greet the user in the email. */
	firstName: string;
	/** Raw opaque token, to put in the reset link. Secret: never log it. */
	token: string;
	/** When the link stops working. */
	expiresAt: Date;
}

export interface PasswordResetNotifier {
	/** Delivers (or queues) the reset link of `message.userId`. */
	sendPasswordReset(message: PasswordResetMessage): Promise<void>;
}
