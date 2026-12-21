/**
 * Placeholder TemporaryPasswordNotifier (KAN-136): logs that a temporary
 * password was issued, without the password nor the email address.
 */
import type { Logger } from "pino";
import type {
	TemporaryPasswordMessage,
	TemporaryPasswordNotifier,
} from "../../domain/services/temporary-password-notifier.js";

export class LoggingTemporaryPasswordNotifier
	implements TemporaryPasswordNotifier
{
	constructor(private readonly logger: Logger) {}

	async sendTemporaryPassword(message: TemporaryPasswordMessage) {
		this.logger.info(
			{ event: "temporary_password_issued", user_id: message.userId },
			"Temporary password issued (no mailer configured yet: email not sent)",
		);
	}
}
