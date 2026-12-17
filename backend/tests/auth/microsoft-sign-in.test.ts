/**
 * Integration tests of the Microsoft sign-in routes (KAN-38) with the
 * production wiring against the migrated test database (skipped unless
 * DB_HOST and NODE_ENV=test are set). Only the identity provider is
 * replaced, by the in-memory fake: no network. The real AES-GCM flow
 * cookie, repositories, session issuer and audit trail are used.
 *
 * Covered: GET /api/auth/microsoft (redirect, flow cookie attributes,
 * Microsoft unreachable); GET /api/auth/microsoft/callback in login mode
 * (existing link, auto-link by verified email, untrusted / unknown email,
 * inactive user, must_change_password, bad / missing / tampered state,
 * cancellation, provider error, replay, unexpected error) and link mode
 * (happy path, already linked to another user, deactivated meanwhile);
 * GET /api/auth/microsoft/link (unauthenticated, temporary password,
 * Microsoft unreachable) and DELETE /api/auth/microsoft/link (204, 404,
 * 409 LAST_LOGIN_METHOD, unauthenticated).
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { logger } from "../../src/config/logger.js";
import type { MicrosoftIdentity } from "../../src/domain/entities/microsoft-identity.js";
import { MicrosoftProviderError } from "../../src/domain/services/microsoft-identity-provider.js";
import {
	FAKE_MICROSOFT_AUTHORIZE_URL,
	FakeMicrosoftIdentityProvider,
} from "../../src/infrastructure/oauth/fake-microsoft-identity-provider.js";
import {
	AuditLog,
	OAuthAccount,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import {
	authenticate,
	readRefreshTokenCookie,
	refreshCookieHeader,
} from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";
import {
	startTestServer,
	type TestResponse,
	type TestServer,
} from "../helpers/http.js";

const TENANT = "11111111-2222-3333-4444-555555555555";
const FRONTEND = "http://localhost/";

/** A verified work identity of `email`, overridable. */
function identity(
	email: string | null,
	overrides: Partial<MicrosoftIdentity> = {},
): MicrosoftIdentity {
	return {
		tenantId: TENANT,
		objectId: `oid-${email ?? "none"}`,
		email,
		emailDomainOwnerVerified: true,
		...overrides,
	};
}

/** The `name=value` of a Set-Cookie header of `response`, with attributes. */
function setCookie(response: TestResponse, name: string): string | undefined {
	return response.headers
		.getSetCookie()
		.find((cookie) => cookie.startsWith(`${name}=`));
}

/** Value of the flow cookie set by `response` (empty when cleared). */
function flowCookieValue(response: TestResponse): string {
	const cookie = setCookie(response, "microsoft_oauth_flow") ?? "";
	return decodeURIComponent(/^[^=]+=([^;]*)/.exec(cookie)?.[1] ?? "");
}

/** Asserts a 302 to the frontend with `?auth_error=<code>`. */
function assertAuthError(response: TestResponse, code: string): void {
	assert.equal(response.status, 302);
	assert.equal(
		response.headers.get("location"),
		`${FRONTEND}?auth_error=${code}`,
	);
	assert.equal(readRefreshTokenCookie(response), null);
}

describe("Microsoft sign-in routes on the database", databaseSuite, () => {
	useTestDatabase();
	const provider = new FakeMicrosoftIdentityProvider();
	let server: TestServer;
	let codes = 0;

	before(async () => {
		server = await startTestServer(
			createApp(
				async () => {},
				logger,
				createDependencies({ microsoftIdentityProvider: provider }),
			),
		);
	});

	beforeEach(() => {
		provider.failNextExchangeWith = null;
	});

	after(() => server.close());

	/** GET without following redirects. */
	function get(path: string, headers: Record<string, string> = {}) {
		return server.request("GET", path, { headers, redirect: "manual" });
	}

	/** Starts a login and returns the flow cookie and the issued state. */
	async function startLogin() {
		const response = await get("/api/auth/microsoft");
		assert.equal(response.status, 302);
		return {
			response,
			flow: flowCookieValue(response),
			state: provider.lastRequest()?.state ?? "",
		};
	}

	/** Calls the callback with `query` and the flow cookie `flow`. */
	function callback(query: Record<string, string>, flow: string | null) {
		const search = new URLSearchParams(query).toString();
		return get(
			`/api/auth/microsoft/callback?${search}`,
			flow === null
				? {}
				: { Cookie: `microsoft_oauth_flow=${encodeURIComponent(flow)}` },
		);
	}

	/** Full login flow: Microsoft answers `who` for a fresh code. */
	async function signInAs(who: MicrosoftIdentity) {
		const { flow, state } = await startLogin();
		codes += 1;
		const code = `code-${codes}`;
		provider.registerCode(code, who);
		return callback({ code, state }, flow);
	}

	/** Links `who` to `userId` directly in the database. */
	function link(userId: number, who: MicrosoftIdentity) {
		return OAuthAccount.create({
			user_id: userId,
			provider: "microsoft",
			provider_user_id: `${who.tenantId}:${who.objectId}`,
		});
	}

	/** Audit actions and reasons recorded, oldest first. */
	async function audits() {
		const rows = await AuditLog.findAll({ order: [["id", "ASC"]] });
		return rows.map((row) => ({ action: row.action, reason: row.reason }));
	}

	describe("GET /api/auth/microsoft", () => {
		it("redirects to Microsoft with a sealed, short-lived, Lax flow cookie", async () => {
			const before = Date.now();
			const { response, flow } = await startLogin();

			assert.equal(
				response.headers.get("location"),
				provider.lastRequest()?.authorizationUrl,
			);
			assert.ok(
				response.headers
					.get("location")
					?.startsWith(FAKE_MICROSOFT_AUTHORIZE_URL),
			);
			assert.equal(response.headers.get("cache-control"), "no-store");
			const cookie = setCookie(response, "microsoft_oauth_flow") ?? "";
			assert.match(cookie, /; Path=\/api\/auth\/microsoft/);
			assert.match(cookie, /; HttpOnly/);
			assert.match(cookie, /; SameSite=Lax/);
			// Secure follows REFRESH_COOKIE_SECURE (false outside production).
			assert.doesNotMatch(cookie, /; Secure/);
			const expires = Date.parse(/Expires=([^;]+)/.exec(cookie)?.[1] ?? "");
			assert.ok(Math.abs(expires - (before + 600_000)) < 5_000);
			// Encrypted: the secrets are not readable in the cookie.
			const request = provider.lastRequest();
			assert.ok(request && !flow.includes(request.codeVerifier));
			assert.ok(!flow.includes(request.nonce));
		});

		it("sends the browser back to the frontend when Microsoft is unreachable", async () => {
			const original = provider.buildAuthorizationRequest;
			provider.buildAuthorizationRequest = async () => {
				throw new MicrosoftProviderError("discovery_failed");
			};
			try {
				const response = await get("/api/auth/microsoft");
				assertAuthError(response, "MICROSOFT_PROVIDER_ERROR");
				assert.equal(setCookie(response, "microsoft_oauth_flow"), undefined);
			} finally {
				provider.buildAuthorizationRequest = original;
			}
		});
	});

	describe("GET /api/auth/microsoft/callback (login)", () => {
		it("signs in the user already linked, like a password login", async () => {
			const user = await createTestUser();
			const who = identity(null, { emailDomainOwnerVerified: false });
			await link(user.id, who);

			const response = await signInAs(who);

			assert.equal(response.status, 302);
			assert.equal(response.headers.get("location"), FRONTEND);
			const refreshCookie = setCookie(response, "refresh_token") ?? "";
			assert.match(refreshCookie, /; Path=\/api\/auth/);
			assert.match(refreshCookie, /; HttpOnly/);
			assert.match(refreshCookie, /; SameSite=Strict/);
			// The flow cookie is cleared: a flow is single use.
			assert.equal(flowCookieValue(response), "");
			// The frontend then gets its access token from the refresh cookie.
			const refreshToken = readRefreshTokenCookie(response);
			assert.ok(refreshToken);
			const refreshed = await server.request("POST", "/api/auth/refresh", {
				headers: refreshCookieHeader(refreshToken),
			});
			assert.equal(refreshed.status, 200);
			assert.equal(refreshed.body.user.id, user.id);
			assert.deepEqual(await audits(), [
				{ action: "auth.microsoft.login_succeeded", reason: null },
			]);
		});

		it("links an active user by verified email, case-insensitively", async () => {
			const user = await createTestUser({ email: "jane.doe@company.test" });

			const response = await signInAs(identity("Jane.Doe@Company.test"));

			assert.equal(response.headers.get("location"), FRONTEND);
			assert.ok(readRefreshTokenCookie(response));
			const links = await OAuthAccount.findAll();
			assert.equal(links.length, 1);
			assert.equal(links[0]?.user_id, user.id);
			assert.equal(
				links[0]?.provider_user_id,
				`${TENANT}:oid-jane.doe@company.test`.toLowerCase(),
			);
			assert.deepEqual(
				(await audits()).map((entry) => entry.action),
				["auth.microsoft.linked", "auth.microsoft.login_succeeded"],
			);
			// Next time the link is used directly.
			const again = await signInAs(identity("Jane.Doe@Company.test"));
			assert.equal(again.headers.get("location"), FRONTEND);
			assert.equal(await OAuthAccount.count(), 1);
		});

		it("refuses an unverified email, an unknown email and an inactive user alike", async () => {
			await createTestUser({ email: "unverified@company.test" });
			await createTestUser({ email: "gone@company.test", isActive: false });
			const inactiveLinked = await createTestUser({ isActive: false });
			const linkedWho = identity(null, { objectId: "oid-inactive" });
			await link(inactiveLinked.id, linkedWho);

			const responses = [
				await signInAs(
					identity("unverified@company.test", {
						emailDomainOwnerVerified: false,
					}),
				),
				await signInAs(identity("nobody@company.test")),
				await signInAs(identity("gone@company.test")),
				await signInAs(linkedWho),
				await signInAs(identity(null)),
			];

			for (const response of responses) {
				assertAuthError(response, "MICROSOFT_LOGIN_REFUSED");
				assert.equal(flowCookieValue(response), "");
			}
			// No account created, no new link.
			assert.equal(await User.count(), 3);
			assert.equal(await OAuthAccount.count(), 1);
			assert.deepEqual(
				(await audits()).map((entry) => entry.reason),
				[
					"unverified_email",
					"unknown_or_inactive_account",
					"unknown_or_inactive_account",
					"inactive_user",
					"missing_email",
				],
			);
		});

		it("opens a session for a temporary password, still restricted by requireAuth", async () => {
			await createTestUser({
				email: "temp@company.test",
				mustChangePassword: true,
			});

			const response = await signInAs(identity("temp@company.test"));

			const refreshToken = readRefreshTokenCookie(response);
			assert.ok(refreshToken);
			const refreshed = await server.request("POST", "/api/auth/refresh", {
				headers: refreshCookieHeader(refreshToken),
			});
			assert.equal(refreshed.body.user.must_change_password, true);
			const users = await server.request("GET", "/api/users", {
				token: refreshed.body.access_token,
			});
			assert.equal(users.status, 403);
			assert.equal(users.body.error.code, "PASSWORD_CHANGE_REQUIRED");
		});

		it("refuses a missing, tampered or mismatching state", async () => {
			const { flow, state } = await startLogin();
			provider.registerCode("code-state", identity("x@company.test"));

			assertAuthError(
				await callback({ code: "code-state", state }, null),
				"MICROSOFT_INVALID_STATE",
			);
			assertAuthError(
				await callback({ code: "code-state", state }, `${flow}x`),
				"MICROSOFT_INVALID_STATE",
			);
			assertAuthError(
				await callback({ code: "code-state", state: "forged" }, flow),
				"MICROSOFT_INVALID_STATE",
			);
			assertAuthError(
				await callback({ code: "code-state" }, flow),
				"MICROSOFT_INVALID_STATE",
			);
			assert.deepEqual(
				(await audits()).map((entry) => entry.reason),
				["missing_flow", "invalid_flow", "state_mismatch", "state_mismatch"],
			);
		});

		it("reports a cancellation on the Microsoft page", async () => {
			const { flow, state } = await startLogin();

			const response = await callback(
				{ error: "access_denied", error_description: "cancelled", state },
				flow,
			);

			assertAuthError(response, "MICROSOFT_CANCELLED");
		});

		it("reports a refused code, and a replayed callback", async () => {
			await createTestUser({ email: "replay@company.test" });
			const { flow, state } = await startLogin();
			provider.registerCode("code-replay", identity("replay@company.test"));

			assertAuthError(
				await callback({ code: "unknown", state }, flow),
				"MICROSOFT_PROVIDER_ERROR",
			);
			const first = await callback({ code: "code-replay", state }, flow);
			assert.equal(first.headers.get("location"), FRONTEND);
			// Same flow cookie and code again: the code is single use.
			assertAuthError(
				await callback({ code: "code-replay", state }, flow),
				"MICROSOFT_PROVIDER_ERROR",
			);
		});

		it("answers SERVER_ERROR on an unexpected failure", async () => {
			const { flow, state } = await startLogin();
			const original = provider.exchangeCallback;
			provider.exchangeCallback = async () => {
				throw new Error("database down");
			};
			try {
				assertAuthError(
					await callback({ code: "c", state }, flow),
					"SERVER_ERROR",
				);
			} finally {
				provider.exchangeCallback = original;
			}
		});
	});

	describe("account linking", () => {
		/** Starts a linking for `client` and returns its flow and state. */
		async function startLink(token: string) {
			const response = await server.request("GET", "/api/auth/microsoft/link", {
				token,
			});
			assert.equal(response.status, 200);
			return {
				response,
				flow: flowCookieValue(response),
				state: provider.lastRequest()?.state ?? "",
			};
		}

		it("links the Microsoft account to the authenticated user", async () => {
			const client = await authenticate(server, await createTestUser());
			const { response, flow, state } = await startLink(client.token);

			assert.equal(
				response.body.authorization_url,
				provider.lastRequest()?.authorizationUrl,
			);
			assert.equal(response.headers.get("cache-control"), "no-store");
			assert.match(
				setCookie(response, "microsoft_oauth_flow") ?? "",
				/; SameSite=Lax/,
			);
			// Any email, verified or not: the user proved both identities.
			const who = identity("other@elsewhere.test", {
				emailDomainOwnerVerified: false,
			});
			provider.registerCode("code-link", who);

			const linked = await callback({ code: "code-link", state }, flow);

			assert.equal(linked.status, 302);
			assert.equal(
				linked.headers.get("location"),
				`${FRONTEND}?microsoft_linked=1`,
			);
			// A linking opens no new session.
			assert.equal(readRefreshTokenCookie(linked), null);
			const links = await OAuthAccount.findAll();
			assert.equal(links[0]?.user_id, client.user.id);
			// The user can now sign in with Microsoft.
			const login = await signInAs(who);
			assert.equal(login.headers.get("location"), FRONTEND);
		});

		it("refuses a Microsoft account linked to another user", async () => {
			const owner = await createTestUser();
			const who = identity("taken@company.test");
			await link(owner.id, who);
			const client = await authenticate(server, await createTestUser());
			const { flow, state } = await startLink(client.token);
			provider.registerCode("code-taken", who);

			assertAuthError(
				await callback({ code: "code-taken", state }, flow),
				"MICROSOFT_ACCOUNT_ALREADY_LINKED",
			);
			const links = await OAuthAccount.findAll();
			assert.equal(links.length, 1);
			assert.equal(links[0]?.user_id, owner.id);
			assert.equal(
				(await audits()).at(-1)?.action,
				"auth.microsoft.link_failed",
			);
		});

		it("refuses a user deactivated before the callback", async () => {
			const user = await createTestUser();
			const client = await authenticate(server, user);
			const { flow, state } = await startLink(client.token);
			provider.registerCode("code-deactivated", identity("d@company.test"));
			await user.update({ is_active: false });

			assertAuthError(
				await callback({ code: "code-deactivated", state }, flow),
				"MICROSOFT_LINK_REFUSED",
			);
			assert.equal(await OAuthAccount.count(), 0);
		});

		it("answers 401 without access token", async () => {
			const response = await server.request("GET", "/api/auth/microsoft/link");
			assert.equal(response.status, 401);
		});

		it("answers 403 PASSWORD_CHANGE_REQUIRED for a temporary password", async () => {
			const client = await authenticate(
				server,
				await createTestUser({ mustChangePassword: true }),
			);

			const response = await client.get("/api/auth/microsoft/link");

			assert.equal(response.status, 403);
			assert.equal(response.body.error.code, "PASSWORD_CHANGE_REQUIRED");
		});

		it("answers 502 MICROSOFT_PROVIDER_ERROR when Microsoft is unreachable", async () => {
			const client = await authenticate(server, await createTestUser());
			const original = provider.buildAuthorizationRequest;
			provider.buildAuthorizationRequest = async () => {
				throw new MicrosoftProviderError("discovery_failed");
			};
			try {
				const response = await client.get("/api/auth/microsoft/link");
				assert.equal(response.status, 502);
				assert.equal(response.body.error.code, "MICROSOFT_PROVIDER_ERROR");
			} finally {
				provider.buildAuthorizationRequest = original;
			}
		});
	});

	describe("DELETE /api/auth/microsoft/link", () => {
		it("removes the link (204) and audits it", async () => {
			const client = await authenticate(server, await createTestUser());
			await link(client.user.id, identity("me@company.test"));

			const response = await client.delete("/api/auth/microsoft/link");

			assert.equal(response.status, 204);
			assert.equal(await OAuthAccount.count(), 0);
			assert.equal((await audits()).at(-1)?.action, "auth.microsoft.unlinked");
			// Microsoft no longer signs this user in (unverified email).
			assertAuthError(
				await signInAs(
					identity("me@company.test", { emailDomainOwnerVerified: false }),
				),
				"MICROSOFT_LOGIN_REFUSED",
			);
		});

		it("answers 404 MICROSOFT_LINK_NOT_FOUND without link", async () => {
			const client = await authenticate(server, await createTestUser());

			const response = await client.delete("/api/auth/microsoft/link");

			assert.equal(response.status, 404);
			assert.equal(response.body.error.code, "MICROSOFT_LINK_NOT_FOUND");
		});

		it("answers 409 LAST_LOGIN_METHOD for an account without password", async () => {
			// Signs in with Microsoft only: no password at all.
			const user = await createTestUser({ email: "sso.only@company.test" });
			await user.update({ password: null });
			const login = await signInAs(identity("sso.only@company.test"));
			const refreshToken = readRefreshTokenCookie(login);
			assert.ok(refreshToken);
			const session = await server.request("POST", "/api/auth/refresh", {
				headers: refreshCookieHeader(refreshToken),
			});

			const response = await server.request(
				"DELETE",
				"/api/auth/microsoft/link",
				{ token: session.body.access_token },
			);

			assert.equal(response.status, 409);
			assert.equal(response.body.error.code, "LAST_LOGIN_METHOD");
			assert.equal(await OAuthAccount.count(), 1);
		});

		it("answers 401 without access token", async () => {
			const response = await server.request(
				"DELETE",
				"/api/auth/microsoft/link",
			);
			assert.equal(response.status, 401);
		});
	});
});
