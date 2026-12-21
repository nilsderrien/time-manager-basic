/**
 * Port used to deliver the temporary password of a new account to its owner
 * (KAN-136). The raw password is handed over exactly once, right after the
 * account is created; it is never stored (only its hash) nor logged.
 *
 * TODO(mailer): no real email is sent yet; a mail adapter replaces the
 * logging one in composition-root.ts (see password-reset-notifier.ts).
 */

/** Everything needed to write the welcome email. */
export interface TemporaryPasswordMessage {
	userId: number;
	/** Recipient address (the account email). */
	email: string;
	firstName: string;
	/** Secret: never log it. */
	temporaryPassword: string;
}

export interface TemporaryPasswordNotifier {
	/** Delivers (or queues) the temporary password of `message.userId`. */
	sendTemporaryPassword(message: TemporaryPasswordMessage): Promise<void>;
}
