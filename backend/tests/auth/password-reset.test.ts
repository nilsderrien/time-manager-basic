/**
 * Integration tests of the forgotten password flow (KAN-99) with the
 * production wiring against the migrated test database (skipped unless
 * DB_HOST and NODE_ENV=test are set). Only the notifier is replaced, by the
 * in-memory one, so the tests can read the token a user would receive.
 *
 * Covered: POST /api/auth/password/forgot (always 202, no token for an
 * unknown or inactive email, hashed 30 minute token, previous links
 * revoked, invalid body) and POST /api/auth/password/reset (nominal reset
 * with sessions revoked and must_change_password cleared, single use,
 * unknown / expired / wrong purpose / inactive account, invalid body, and
 * the failed_attempts counter).
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { logger } from "../../src/config/logger.js";
import {
	MAX_RESET_TOKEN_FAILED_ATTEMPTS,
	RESET_TOKEN_TTL_SECONDS,
} from "../../src/domain/entities/password-reset-token.js";
import { InMemoryPasswordResetNotifier } from "../../src/infrastructure/notifications/in-memory-password-reset-notifier.js";
import {
	AuditLog,
	PasswordResetToken,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import {
	authenticate,
	readRefreshTokenCookie,
	refreshCookieHeader,
} from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser, TEST_PASSWORD } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

const NEW_PASSWORD = "Brand-New-Pass-42";

/** SHA-256 hex digest, the way the backend stores a token. */
function sha256(token: string): string {
	return createHash("sha256").update(token, "utf8").digest("hex");
}

describe("forgotten password flow on the database", databaseSuite, () => {
	useTestDatabase();
	const notifier = new InMemoryPasswordResetNotifier();
	let server: TestServer;

	before(async () => {
		server = await startTestServer(
			createApp(
				async () => {},
				logger,
				createDependencies({ passwordResetNotifier: notifier }),
			),
		);
	});

	beforeEach(() => notifier.clear());

	after(() => server.close());

	/** POST /api/auth/password/forgot with `body`. */
	function forgot(body: unknown) {
		return server.request("POST", "/api/auth/password/forgot", { body });
	}

	/** POST /api/auth/password/reset with `body` and optional headers. */
	function reset(body: unknown, headers: Record<string, string> = {}) {
		return server.request("POST", "/api/auth/password/reset", {
			body,
			headers,
		});
	}

	/** POST /api/auth/login with `password`. */
	function login(email: string, password: string) {
		return server.request("POST", "/api/auth/login", {
			body: { email, password },
		});
	}

	/** Asks for a link for `email` and returns the token it delivered. */
	async function requestToken(email: string): Promise<string> {
		const response = await forgot({ email });
		assert.equal(response.status, 202);
		const token = notifier.lastMessageTo(email)?.token;
		assert.ok(token, `no reset link delivered to ${email}`);
		return token;
	}

	/** Asserts the generic invalid token refusal. */
	function assertInvalidToken(response: Awaited<ReturnType<typeof reset>>) {
		assert.equal(response.status, 400);
		assert.equal(response.body.error.code, "INVALID_RESET_TOKEN");
	}

	describe("POST /api/auth/password/forgot", () => {
		it("answers 202 and stores only the hash of a 30 minute token", async () => {
			const user = await createTestUser();
			const before = Date.now();

			const response = await forgot({ email: user.email });

			assert.equal(response.status, 202);
			assert.equal(response.body, undefined);
			const message = notifier.lastMessageTo(user.email);
			assert.ok(message);
			assert.equal(message.userId, user.id);
			assert.match(message.token, /^[\w-]{43}$/);

			const rows = await PasswordResetToken.scope("withTokenHash").findAll();
			assert.equal(rows.length, 1);
			const [row] = rows;
			assert.equal(row?.user_id, user.id);
			assert.equal(row?.purpose, "reset");
			assert.equal(row?.token_hash, sha256(message.token));
			assert.notEqual(row?.token_hash, message.token);
			const ttl = (row?.expires_at.getTime() ?? 0) - before;
			assert.ok(
				ttl >= RESET_TOKEN_TTL_SECONDS * 1000 - 1000 &&
					ttl <= RESET_TOKEN_TTL_SECONDS * 1000 + 5000,
				`unexpected lifetime ${ttl} ms`,
			);

			const audit = await AuditLog.findOne({
				where: { action: "auth.password.reset_requested" },
			});
			assert.equal(audit?.target_id, user.id);
			assert.ok(!JSON.stringify(audit?.toJSON()).includes(message.token));
		});

		it("matches the email case-insensitively", async () => {
			const user = await createTestUser();
			const response = await forgot({ email: user.email.toUpperCase() });
			assert.equal(response.status, 202);
			assert.equal(await PasswordResetToken.count(), 1);
		});

		it("answers the same 202 for an unknown email, with no token created", async () => {
			const response = await forgot({ email: "nobody@test.local" });

			assert.equal(response.status, 202);
			assert.equal(response.body, undefined);
			assert.equal(await PasswordResetToken.count(), 0);
			assert.equal(notifier.messages.length, 0);
			const audit = await AuditLog.findOne({
				where: { action: "auth.password.reset_requested" },
			});
			assert.equal(audit?.reason, "unknown_or_inactive_account");
			assert.equal(audit?.target_id, null);
			assert.ok(!JSON.stringify(audit?.toJSON()).includes("nobody@test.local"));
		});

		it("answers the same 202 for a deactivated account, with no token created", async () => {
			const user = await createTestUser({ isActive: false });

			const response = await forgot({ email: user.email });

			assert.equal(response.status, 202);
			assert.equal(await PasswordResetToken.count(), 0);
			assert.equal(notifier.messages.length, 0);
		});

		it("revokes the previous link when a new one is requested", async () => {
			const user = await createTestUser();
			const first = await requestToken(user.email);
			const second = await requestToken(user.email);

			assertInvalidToken(
				await reset({ token: first, new_password: NEW_PASSWORD }),
			);
			assert.equal(
				(await reset({ token: second, new_password: NEW_PASSWORD })).status,
				204,
			);
		});

		for (const body of [
			{},
			{ email: "not-an-email" },
			{ email: "someone@test.local", role: "admin" },
		]) {
			it(`answers 400 INVALID_REQUEST_BODY for ${JSON.stringify(body)}`, async () => {
				const response = await forgot(body);
				assert.equal(response.status, 400);
				assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
				assert.equal(await PasswordResetToken.count(), 0);
			});
		}
	});

	describe("POST /api/auth/password/reset", () => {
		it("resets the password, clears the flag and revokes every session", async () => {
			const user = await createTestUser({ mustChangePassword: true });
			const laptop = await authenticate(server, user);
			const phone = await authenticate(server, user);
			const token = await requestToken(user.email);

			const response = await reset(
				{ token, new_password: NEW_PASSWORD },
				refreshCookieHeader(laptop.refreshToken),
			);

			assert.equal(response.status, 204);
			// The (revoked) refresh cookie of this browser is cleared.
			assert.ok(
				response.headers
					.getSetCookie()
					.some((cookie) => cookie.startsWith("refresh_token=;")),
			);
			assert.equal(readRefreshTokenCookie(response), null);

			// Every session is revoked: no device can refresh any more.
			for (const client of [laptop, phone]) {
				const refresh = await server.request("POST", "/api/auth/refresh", {
					headers: refreshCookieHeader(client.refreshToken),
				});
				assert.equal(refresh.status, 401);
			}

			// The old password no longer works, the new one does, unlocked.
			assert.equal((await login(user.email, TEST_PASSWORD)).status, 401);
			const relogin = await login(user.email, NEW_PASSWORD);
			assert.equal(relogin.status, 200);
			assert.equal(relogin.body.user.must_change_password, false);
			await user.reload();
			assert.equal(user.must_change_password, false);

			// The token is consumed, and the reset is audited without secrets.
			const row = await PasswordResetToken.findOne();
			assert.notEqual(row?.used_at, null);
			const audit = await AuditLog.findOne({
				where: { action: "auth.password.reset" },
			});
			assert.equal(audit?.actor_user_id, user.id);
			assert.deepEqual(audit?.changes, {
				must_change_password: { from: true, to: false },
				revoked_count: 2,
				revoked_other_links: 0,
			});
			const serialized = JSON.stringify(audit?.toJSON());
			assert.ok(!serialized.includes(NEW_PASSWORD));
			assert.ok(!serialized.includes(token));
		});

		it("refuses to reuse a token (single use)", async () => {
			const user = await createTestUser();
			const token = await requestToken(user.email);
			assert.equal(
				(await reset({ token, new_password: NEW_PASSWORD })).status,
				204,
			);

			assertInvalidToken(
				await reset({ token, new_password: "Another-Pass-123!" }),
			);
			assert.equal((await login(user.email, NEW_PASSWORD)).status, 200);
		});

		it("refuses an unknown token", async () => {
			const user = await createTestUser();
			await requestToken(user.email);

			assertInvalidToken(
				await reset({ token: "x".repeat(43), new_password: NEW_PASSWORD }),
			);
			const audit = await AuditLog.findOne({
				where: { action: "auth.password.reset_failed" },
			});
			assert.equal(audit?.reason, "unknown_token");
			assert.equal((await login(user.email, TEST_PASSWORD)).status, 200);
		});

		it("refuses an expired token", async () => {
			const user = await createTestUser();
			const token = await requestToken(user.email);
			await PasswordResetToken.update(
				{ expires_at: new Date(Date.now() - 1000) },
				{ where: { user_id: user.id } },
			);

			assertInvalidToken(await reset({ token, new_password: NEW_PASSWORD }));
			assert.equal((await login(user.email, TEST_PASSWORD)).status, 200);
		});

		it("refuses an invitation token on the reset route", async () => {
			const user = await createTestUser();
			const token = await requestToken(user.email);
			await PasswordResetToken.update(
				{ purpose: "invitation" },
				{ where: { user_id: user.id } },
			);

			assertInvalidToken(await reset({ token, new_password: NEW_PASSWORD }));
		});

		it("refuses the token of an account deactivated after the request", async () => {
			const user = await createTestUser();
			const token = await requestToken(user.email);
			await User.update({ is_active: false }, { where: { id: user.id } });

			assertInvalidToken(await reset({ token, new_password: NEW_PASSWORD }));
			const row = await PasswordResetToken.findOne();
			assert.equal(row?.used_at, null);
		});

		for (const body of [
			{},
			{ token: "abc" },
			{ new_password: NEW_PASSWORD },
			{ token: "", new_password: NEW_PASSWORD },
			{ token: "abc", new_password: NEW_PASSWORD, user_id: 1 },
			// Not an object: the failed attempts hook finds no token to count.
			["abc", NEW_PASSWORD],
		]) {
			it(`answers 400 INVALID_REQUEST_BODY for ${JSON.stringify(body)}`, async () => {
				const response = await reset(body);
				assert.equal(response.status, 400);
				assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
			});
		}

		it(`revokes the token after ${MAX_RESET_TOKEN_FAILED_ATTEMPTS} rejected bodies (failed_attempts)`, async () => {
			const user = await createTestUser();
			const token = await requestToken(user.email);

			for (
				let attempt = 1;
				attempt <= MAX_RESET_TOKEN_FAILED_ATTEMPTS;
				attempt++
			) {
				const response = await reset({ token, new_password: "weakpassword" });
				// The client sees the policy error, never a token error.
				assert.equal(response.status, 400);
				assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
				const row = await PasswordResetToken.findOne();
				assert.equal(row?.failed_attempts, attempt);
				assert.equal(
					row?.revoked_at === null,
					attempt < MAX_RESET_TOKEN_FAILED_ATTEMPTS,
				);
			}

			// Revoked: even a valid body is refused now.
			assertInvalidToken(await reset({ token, new_password: NEW_PASSWORD }));
			assert.equal(
				await AuditLog.count({
					where: { action: "auth.password.reset_failed" },
				}),
				MAX_RESET_TOKEN_FAILED_ATTEMPTS + 1,
			);
		});

		it("still resets while under the failed attempts limit", async () => {
			const user = await createTestUser();
			const token = await requestToken(user.email);
			await reset({ token, new_password: "weakpassword" });

			const response = await reset({ token, new_password: NEW_PASSWORD });
			assert.equal(response.status, 204);
		});

		it("counts nothing for a rejected body with an unknown token", async () => {
			const user = await createTestUser();
			await requestToken(user.email);

			const response = await reset({
				token: "x".repeat(43),
				new_password: "weakpassword",
			});

			assert.equal(response.status, 400);
			assert.equal(response.body.error.code, "INVALID_REQUEST_BODY");
			const row = await PasswordResetToken.findOne();
			assert.equal(row?.failed_attempts, 0);
		});
	});
});
