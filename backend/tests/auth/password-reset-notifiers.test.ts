/**
 * Unit tests of the PasswordResetNotifier adapters (KAN-99): the logging
 * placeholder writes one line without the token nor the email address, and
 * the in-memory one keeps the messages for the tests.
 */
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { describe, it } from "node:test";
import { createLogger } from "../../src/config/logger.js";
import type { PasswordResetMessage } from "../../src/domain/services/password-reset-notifier.js";
import { InMemoryPasswordResetNotifier } from "../../src/infrastructure/notifications/in-memory-password-reset-notifier.js";
import { LoggingPasswordResetNotifier } from "../../src/infrastructure/notifications/logging-password-reset-notifier.js";

/** A message whose secrets are easy to search for in the output. */
function message(email = "eve@test.local"): PasswordResetMessage {
	return {
		userId: 3,
		email,
		firstName: "Eve",
		token: "secret-reset-token-value",
		expiresAt: new Date("2026-06-01T08:30:00.000Z"),
	};
}

describe("LoggingPasswordResetNotifier", () => {
	it("logs the user id and expiry, never the token nor the email", async () => {
		const lines: string[] = [];
		const destination = new Writable({
			write(chunk, _encoding, callback) {
				lines.push(chunk.toString());
				callback();
			},
		});
		const notifier = new LoggingPasswordResetNotifier(
			createLogger("info", destination),
		);

		await notifier.sendPasswordReset(message());

		assert.equal(lines.length, 1);
		const entry = JSON.parse(lines[0] ?? "{}");
		assert.equal(entry.event, "password_reset_link_issued");
		assert.equal(entry.user_id, 3);
		assert.equal(entry.expires_at, "2026-06-01T08:30:00.000Z");
		assert.ok(!lines[0]?.includes("secret-reset-token-value"));
		assert.ok(!lines[0]?.includes("eve@test.local"));
	});
});

describe("InMemoryPasswordResetNotifier", () => {
	it("keeps copies of the messages and finds the last one per email", async () => {
		const notifier = new InMemoryPasswordResetNotifier();
		const first = message();
		await notifier.sendPasswordReset(first);
		await notifier.sendPasswordReset({ ...message(), token: "second" });
		await notifier.sendPasswordReset(message("other@test.local"));

		assert.equal(notifier.messages.length, 3);
		assert.notEqual(notifier.messages[0], first);
		assert.equal(notifier.lastMessageTo("eve@test.local")?.token, "second");
		assert.equal(notifier.lastMessageTo("nobody@test.local"), undefined);

		notifier.clear();
		assert.equal(notifier.messages.length, 0);
	});
});
