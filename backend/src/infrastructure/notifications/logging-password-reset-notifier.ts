/**
 * Placeholder implementation of the PasswordResetNotifier port (KAN-99):
 * writes one redacted log line per reset link instead of sending an email.
 *
 * The line carries the user id and the expiry only: never the token (it
 * would let anyone with log access take over the account) nor the email
 * address (personal data).
 *
 * TODO(mailer): replace with a real email adapter (SMTP or transactional
 * email API) in composition-root.ts; see domain/services/
 * password-reset-notifier.ts for the expected behaviour.
 */
import type { Logger } from "pino";
import type {
	PasswordResetMessage,
	PasswordResetNotifier,
} from "../../domain/services/password-reset-notifier.js";

export class LoggingPasswordResetNotifier implements PasswordResetNotifier {
	constructor(private readonly logger: Logger) {}

	/** Logs that a link was issued, without any secret or personal data. */
	async sendPasswordReset(message: PasswordResetMessage): Promise<void> {
		this.logger.info(
			{
				event: "password_reset_link_issued",
				user_id: message.userId,
				expires_at: message.expiresAt.toISOString(),
			},
			"Password reset link issued (no mailer configured yet: email not sent)",
		);
	}
}
