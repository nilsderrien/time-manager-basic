/**
 * In-memory ManagerReplacementNotifier for the tests: keeps the messages.
 * Never wire it in production.
 */
import type {
	ManagerReplacementMessage,
	ManagerReplacementNotifier,
} from "../../domain/services/manager-replacement-notifier.js";

export class InMemoryManagerReplacementNotifier
	implements ManagerReplacementNotifier
{
	readonly messages: ManagerReplacementMessage[] = [];

	async sendManagerReplacementNeeded(message: ManagerReplacementMessage) {
		this.messages.push({ ...message });
	}
}
