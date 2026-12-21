/**
 * In-memory TemporaryPasswordNotifier for the tests: keeps the messages so a
 * test can read the password a real user would find in his mailbox. Never
 * wire it in production.
 */
import type {
	TemporaryPasswordMessage,
	TemporaryPasswordNotifier,
} from "../../domain/services/temporary-password-notifier.js";

export class InMemoryTemporaryPasswordNotifier
	implements TemporaryPasswordNotifier
{
	readonly messages: TemporaryPasswordMessage[] = [];

	async sendTemporaryPassword(message: TemporaryPasswordMessage) {
		this.messages.push({ ...message });
	}

	lastMessageTo(email: string): TemporaryPasswordMessage | undefined {
		return this.messages.filter((message) => message.email === email).pop();
	}
}
