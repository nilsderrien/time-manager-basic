/**
 * In-memory implementation of the PasswordResetNotifier port (KAN-99), for
 * the tests: every message is kept in `messages`, so an integration test
 * can read the raw token a real user would find in his mailbox.
 *
 * Never wire it in production: it keeps secrets in memory forever.
 */
import type {
	PasswordResetMessage,
	PasswordResetNotifier,
} from "../../domain/services/password-reset-notifier.js";

export class InMemoryPasswordResetNotifier implements PasswordResetNotifier {
	/** Messages received, oldest first. */
	readonly messages: PasswordResetMessage[] = [];

	/** Stores a copy of the message. */
	async sendPasswordReset(message: PasswordResetMessage): Promise<void> {
		this.messages.push({ ...message });
	}

	/** Last message sent to `email`, or undefined. */
	lastMessageTo(email: string): PasswordResetMessage | undefined {
		// Plain reverse scan: the compilation target predates Array#findLast.
		for (let index = this.messages.length - 1; index >= 0; index--) {
			const message = this.messages[index];
			if (message?.email === email) return message;
		}
		return undefined;
	}

	/** Forgets every message (between tests). */
	clear(): void {
		this.messages.length = 0;
	}
}
