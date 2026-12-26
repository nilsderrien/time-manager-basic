/**
 * Placeholder ManagerReplacementNotifier: logs that an admin should be warned,
 * without his email address.
 */
import type { Logger } from "pino";
import type {
	ManagerReplacementMessage,
	ManagerReplacementNotifier,
} from "../../domain/services/manager-replacement-notifier.js";

export class LoggingManagerReplacementNotifier
	implements ManagerReplacementNotifier
{
	constructor(private readonly logger: Logger) {}

	async sendManagerReplacementNeeded(message: ManagerReplacementMessage) {
		this.logger.warn(
			{
				event: "manager_replacement_needed",
				admin_id: message.adminId,
				team_ids: message.teams.map((team) => team.teamId),
			},
			"Teams need a new manager (no mailer configured yet: email not sent)",
		);
	}
}
