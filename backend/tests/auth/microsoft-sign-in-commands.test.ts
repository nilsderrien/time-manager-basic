/**
 * Unit tests of the Microsoft sign-in use cases (KAN-38) with in-memory
 * fakes: StartMicrosoftSignInCommand (sealed flow content, expiry, provider
 * failure) and CompleteMicrosoftSignInCommand (flow and state checks,
 * cancellation and provider errors, login through an existing link or by
 * trusted email only, never creating a user, and the explicit linking
 * rules). Every refusal must be audited with its internal reason while the
 * thrown code stays generic.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUDIT_ACTIONS, type AuditEntry } from "../../src/domain/audit.js";
import {
	MICROSOFT_CONSUMER_TENANT_ID,
	type MicrosoftIdentity,
	microsoftProviderUserId,
} from "../../src/domain/entities/microsoft-identity.js";
import {
	MICROSOFT_FLOW_TTL_SECONDS,
	MicrosoftSignInError,
} from "../../src/domain/entities/microsoft-sign-in-flow.js";
import type { SessionUser } from "../../src/domain/entities/user.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import { MicrosoftProviderError } from "../../src/domain/services/microsoft-identity-provider.js";
import { FakeMicrosoftIdentityProvider } from "../../src/infrastructure/oauth/fake-microsoft-identity-provider.js";
import { CompleteMicrosoftSignInCommand } from "../../src/usecases/commands/complete-microsoft-sign-in.command.js";
import { StartMicrosoftSignInCommand } from "../../src/usecases/commands/start-microsoft-sign-in.command.js";
import {
	FAKE_USERS,
	fakeUserRepository,
} from "../helpers/fake-dependencies.js";
import {
	memoryOAuthAccountRepository,
	readableSecretBox,
} from "../helpers/memory-oauth-accounts.js";
import {
	createMemorySessions,
	immediateTransactions,
} from "../helpers/memory-sessions.js";

const EVE = FAKE_USERS.employee;
const MAX = FAKE_USERS.manager;
const COMPANY_TENANT = "11111111-2222-3333-4444-555555555555";
/** A deactivated account: known by id 99, never returned as active. */
const INACTIVE_ID = 99;

/** A work identity of the company tenant, overridable. */
function identity(
	overrides: Partial<MicrosoftIdentity> = {},
): MicrosoftIdentity {
	return {
		tenantId: COMPANY_TENANT,
		objectId: "object-eve",
		email: "EMPLOYEE@test.local",
		emailDomainOwnerVerified: true,
		...overrides,
	};
}

/** Wires both commands on fakes; Eve and Max are the active accounts. */
function setup(
	options: {
		links?: Array<{ userId: number; identity: MicrosoftIdentity }>;
		mustChangePassword?: boolean;
	} = {},
) {
	const provider = new FakeMicrosoftIdentityProvider();
	const { sessions, refreshTokens, time } = createMemorySessions();
	const oauthAccounts = memoryOAuthAccountRepository(
		(options.links ?? []).map((link) => ({
			user_id: link.userId,
			provider: "microsoft",
			provider_user_id: microsoftProviderUserId(link.identity),
		})),
	);
	const audits: AuditEntry[] = [];
	const active: SessionUser[] = [
		{ ...EVE, must_change_password: options.mustChangePassword ?? false },
		MAX,
	];
	const users: UserRepository = {
		...fakeUserRepository(),
		findActiveSessionUserById: async (id) =>
			active.find((user) => user.id === id) ?? null,
		// Case-insensitive, like lower(email) = lower($1).
		findActiveCredentialsByEmail: async (email) => {
			const user = active.find(
				(candidate) => candidate.email.toLowerCase() === email.toLowerCase(),
			);
			return user ? { ...user, passwordHash: "hash" } : null;
		},
	};
	const audit = {
		record: async (entry: AuditEntry) => {
			audits.push(entry);
		},
	};
	const start = new StartMicrosoftSignInCommand({
		provider,
		flowBox: readableSecretBox,
		clock: time.clock,
	});
	const complete = new CompleteMicrosoftSignInCommand({
		provider,
		flowBox: readableSecretBox,
		users,
		oauthAccounts,
		sessions,
		transactions: immediateTransactions,
		clock: time.clock,
		audit,
	});

	/**
	 * Starts a flow, registers `code` for `who` and calls the callback with
	 * the issued state (or `query` overrides).
	 */
	async function run(
		who: MicrosoftIdentity,
		{
			mode = "login",
			user = EVE,
			query = {},
		}: {
			mode?: "login" | "link";
			user?: SessionUser;
			query?: Record<string, string>;
		} = {},
	) {
		const started = await start.execute(
			mode === "link" ? { mode, user } : { mode },
		);
		provider.registerCode("code-1", who);
		const state = provider.lastRequest()?.state ?? "";
		return complete.execute({
			sealedFlow: started.sealedFlow,
			params: new URLSearchParams({ code: "code-1", state, ...query }),
		});
	}

	return {
		provider,
		start,
		complete,
		oauthAccounts,
		refreshTokens,
		audits,
		time,
		run,
	};
}

/** Asserts a MicrosoftSignInError with `code` and `reason`. */
async function assertRefused(
	promise: Promise<unknown>,
	code: string,
	reason: string,
): Promise<void> {
	await assert.rejects(promise, (error: unknown) => {
		assert.ok(error instanceof MicrosoftSignInError);
		assert.equal(error.code, code);
		assert.equal(error.reason, reason);
		return true;
	});
}

describe("StartMicrosoftSignInCommand", () => {
	it("seals a login flow valid 10 minutes", async () => {
		const { start, provider, time } = setup();

		const result = await start.execute({ mode: "login" });

		const request = provider.lastRequest();
		assert.equal(result.authorizationUrl, request?.authorizationUrl);
		const expiresAt =
			time.clock().getTime() + MICROSOFT_FLOW_TTL_SECONDS * 1000;
		assert.equal(result.expiresAt.getTime(), expiresAt);
		assert.deepEqual(JSON.parse(result.sealedFlow.slice("sealed:".length)), {
			state: request?.state,
			codeVerifier: request?.codeVerifier,
			nonce: request?.nonce,
			expiresAt,
			mode: "login",
			userId: null,
		});
	});

	it("binds a linking flow to the user who starts it", async () => {
		const { start } = setup();

		const result = await start.execute({ mode: "link", user: EVE });

		const flow = JSON.parse(result.sealedFlow.slice("sealed:".length));
		assert.equal(flow.mode, "link");
		assert.equal(flow.userId, EVE.id);
	});

	it("turns an unreachable Microsoft into MICROSOFT_PROVIDER_ERROR", async () => {
		const { start, provider } = setup();
		provider.buildAuthorizationRequest = async () => {
			throw new MicrosoftProviderError("discovery_failed");
		};

		await assertRefused(
			start.execute({ mode: "login" }),
			"MICROSOFT_PROVIDER_ERROR",
			"discovery_failed",
		);
	});

	it("rethrows an unexpected error", async () => {
		const { start, provider } = setup();
		provider.buildAuthorizationRequest = async () => {
			throw new Error("boom");
		};

		await assert.rejects(start.execute({ mode: "login" }), /boom/);
	});
});

describe("CompleteMicrosoftSignInCommand", () => {
	describe("flow and state checks", () => {
		it("refuses a missing, tampered, malformed or invalid flow", async () => {
			const { complete, audits } = setup();
			const params = new URLSearchParams({ code: "c", state: "s" });
			const cases: Array<[string | null, string]> = [
				[null, "missing_flow"],
				["", "missing_flow"],
				["tampered", "invalid_flow"],
				["sealed:{not json", "invalid_flow"],
				// A linking flow without its user.
				[
					`sealed:${JSON.stringify({ state: "s", codeVerifier: "v", nonce: "n", expiresAt: 1, mode: "link", userId: null })}`,
					"invalid_flow",
				],
			];
			for (const [sealedFlow, reason] of cases) {
				await assertRefused(
					complete.execute({ sealedFlow, params }),
					"MICROSOFT_INVALID_STATE",
					reason,
				);
			}
			assert.equal(audits.length, cases.length);
			assert.ok(
				audits.every(
					(entry) =>
						entry.action === AUDIT_ACTIONS.microsoftLoginFailed &&
						entry.gravity === "medium" &&
						entry.targetId === null,
				),
			);
		});

		it("refuses an expired flow", async () => {
			const { start, complete, provider, time } = setup();
			const { sealedFlow } = await start.execute({ mode: "login" });
			time.advance(MICROSOFT_FLOW_TTL_SECONDS);

			await assertRefused(
				complete.execute({
					sealedFlow,
					params: new URLSearchParams({
						code: "c",
						state: provider.lastRequest()?.state ?? "",
					}),
				}),
				"MICROSOFT_INVALID_STATE",
				"expired_flow",
			);
		});

		it("refuses a callback whose state is not the flow's", async () => {
			const { run, audits } = setup();

			await assertRefused(
				run(identity(), { query: { state: "forged" } }),
				"MICROSOFT_INVALID_STATE",
				"state_mismatch",
			);
			assert.equal(audits[0]?.reason, "state_mismatch");
		});

		it("refuses a callback without state", async () => {
			const { start, complete } = setup();
			const { sealedFlow } = await start.execute({ mode: "login" });

			await assertRefused(
				complete.execute({
					sealedFlow,
					params: new URLSearchParams({ code: "c" }),
				}),
				"MICROSOFT_INVALID_STATE",
				"state_mismatch",
			);
		});
	});

	describe("provider outcome", () => {
		it("reports a cancellation as MICROSOFT_CANCELLED", async () => {
			const { run, audits } = setup();

			await assertRefused(
				run(identity(), { query: { error: "access_denied" } }),
				"MICROSOFT_CANCELLED",
				"access_denied",
			);
			assert.equal(audits[0]?.action, AUDIT_ACTIONS.microsoftLoginFailed);
		});

		it("reports any other provider failure as MICROSOFT_PROVIDER_ERROR", async () => {
			const { run } = setup();

			await assertRefused(
				run(identity(), { query: { code: "unknown-code" } }),
				"MICROSOFT_PROVIDER_ERROR",
				"invalid_grant",
			);
		});

		it("rethrows an unexpected provider error", async () => {
			const { run, provider } = setup();
			provider.exchangeCallback = async () => {
				throw new Error("network down");
			};

			await assert.rejects(run(identity()), /network down/);
		});
	});

	describe("login mode", () => {
		it("signs in the user already linked to the identity", async () => {
			const linked = identity({ email: null, emailDomainOwnerVerified: false });
			const { run, audits, oauthAccounts, refreshTokens } = setup({
				links: [{ userId: EVE.id, identity: linked }],
			});

			const result = await run(linked);

			assert.equal(result.mode, "login");
			assert.ok(result.mode === "login");
			assert.equal(result.session.user.id, EVE.id);
			assert.equal(refreshTokens.rows.length, 1);
			assert.equal(oauthAccounts.rows.length, 1);
			assert.deepEqual(
				audits.map((entry) => entry.action),
				[AUDIT_ACTIONS.microsoftLoginSucceeded],
			);
			assert.deepEqual(audits[0]?.changes, {
				provider: "microsoft",
				linked_now: false,
			});
		});

		it("refuses a linked identity whose user is no longer active", async () => {
			const linked = identity();
			const { run, audits, refreshTokens } = setup({
				links: [{ userId: INACTIVE_ID, identity: linked }],
			});

			await assertRefused(
				run(linked),
				"MICROSOFT_LOGIN_REFUSED",
				"inactive_user",
			);
			assert.equal(refreshTokens.rows.length, 0);
			assert.equal(audits[0]?.targetId, INACTIVE_ID);
			assert.equal(audits[0]?.actorUserId, null);
		});

		it("links by verified email (case-insensitive) and signs in", async () => {
			const { run, audits, oauthAccounts } = setup();

			const result = await run(identity());

			assert.ok(result.mode === "login");
			assert.equal(result.session.user.id, EVE.id);
			assert.equal(oauthAccounts.rows.length, 1);
			assert.equal(oauthAccounts.rows[0]?.user_id, EVE.id);
			assert.equal(
				oauthAccounts.rows[0]?.provider_user_id,
				`${COMPANY_TENANT}:object-eve`,
			);
			assert.deepEqual(
				audits.map((entry) => entry.action),
				[AUDIT_ACTIONS.microsoftLinked, AUDIT_ACTIONS.microsoftLoginSucceeded],
			);
			assert.equal(audits[0]?.changes?.method, "verified_email");
			assert.equal(audits[1]?.changes?.linked_now, true);
			// The email never reaches the audit trail.
			assert.ok(!JSON.stringify(audits).toLowerCase().includes("employee@"));
		});

		it("links a personal Microsoft account by email without xms_edov", async () => {
			const { run, oauthAccounts } = setup();

			const result = await run(
				identity({
					tenantId: MICROSOFT_CONSUMER_TENANT_ID,
					emailDomainOwnerVerified: false,
				}),
			);

			assert.ok(result.mode === "login");
			assert.equal(oauthAccounts.rows.length, 1);
		});

		it("opens a session for a user who must change his password", async () => {
			const { run } = setup({ mustChangePassword: true });

			const result = await run(identity());

			assert.ok(result.mode === "login");
			assert.equal(result.session.user.must_change_password, true);
		});

		it("never trusts an unverified or missing email", async () => {
			for (const [who, reason] of [
				[identity({ emailDomainOwnerVerified: false }), "unverified_email"],
				[identity({ email: null }), "missing_email"],
			] as const) {
				const { run, oauthAccounts, refreshTokens } = setup();
				await assertRefused(run(who), "MICROSOFT_LOGIN_REFUSED", reason);
				assert.equal(oauthAccounts.rows.length, 0);
				assert.equal(refreshTokens.rows.length, 0);
			}
		});

		it("refuses an unknown email without creating any account", async () => {
			const { run, oauthAccounts, audits } = setup();

			await assertRefused(
				run(identity({ email: "stranger@test.local" })),
				"MICROSOFT_LOGIN_REFUSED",
				"unknown_or_inactive_account",
			);
			assert.equal(oauthAccounts.rows.length, 0);
			assert.equal(audits[0]?.targetId, null);
		});

		it("refuses to auto-link a user who has another Microsoft account", async () => {
			const { run, oauthAccounts } = setup({
				links: [{ userId: EVE.id, identity: identity({ objectId: "other" }) }],
			});

			await assertRefused(
				run(identity()),
				"MICROSOFT_LOGIN_REFUSED",
				"user_has_another_microsoft_account",
			);
			assert.equal(oauthAccounts.rows.length, 1);
		});

		it("refuses when a concurrent request linked the identity first", async () => {
			const { run, oauthAccounts, refreshTokens } = setup();
			oauthAccounts.failNextCreate = true;

			await assertRefused(
				run(identity()),
				"MICROSOFT_LOGIN_REFUSED",
				"identity_linked_concurrently",
			);
			assert.equal(refreshTokens.rows.length, 0);
		});
	});

	describe("link mode", () => {
		it("links the identity to the user who started the flow", async () => {
			// No trusted email needed: the user is authenticated.
			const who = identity({ email: null, emailDomainOwnerVerified: false });
			const { run, oauthAccounts, audits, refreshTokens } = setup();

			const result = await run(who, { mode: "link", user: MAX });

			assert.deepEqual(result, { mode: "link", userId: MAX.id });
			assert.equal(oauthAccounts.rows[0]?.user_id, MAX.id);
			// A linking opens no session.
			assert.equal(refreshTokens.rows.length, 0);
			assert.equal(audits[0]?.action, AUDIT_ACTIONS.microsoftLinked);
			assert.equal(audits[0]?.actorUserId, MAX.id);
			assert.equal(audits[0]?.changes?.method, "explicit");
		});

		it("accepts linking the same account twice", async () => {
			const who = identity();
			const { run, oauthAccounts, audits } = setup({
				links: [{ userId: MAX.id, identity: who }],
			});

			const result = await run(who, { mode: "link", user: MAX });

			assert.deepEqual(result, { mode: "link", userId: MAX.id });
			assert.equal(oauthAccounts.rows.length, 1);
			assert.equal(audits.length, 0);
		});

		it("refuses an identity linked to another user", async () => {
			const who = identity();
			const { run, audits } = setup({
				links: [{ userId: EVE.id, identity: who }],
			});

			await assertRefused(
				run(who, { mode: "link", user: MAX }),
				"MICROSOFT_ACCOUNT_ALREADY_LINKED",
				"linked_to_another_user",
			);
			assert.equal(audits[0]?.action, AUDIT_ACTIONS.microsoftLinkFailed);
			assert.equal(audits[0]?.actorUserId, MAX.id);
			assert.equal(audits[0]?.targetId, MAX.id);
		});

		it("refuses a user who already has another Microsoft account", async () => {
			const { run } = setup({
				links: [{ userId: MAX.id, identity: identity({ objectId: "old" }) }],
			});

			await assertRefused(
				run(identity(), { mode: "link", user: MAX }),
				"MICROSOFT_LINK_ALREADY_EXISTS",
				"user_has_another_microsoft_account",
			);
		});

		it("refuses a user deactivated since the flow started", async () => {
			const { run } = setup();

			await assertRefused(
				run(identity(), {
					mode: "link",
					user: { ...MAX, id: INACTIVE_ID },
				}),
				"MICROSOFT_LINK_REFUSED",
				"inactive_user",
			);
		});

		it("refuses when a concurrent request linked the identity first", async () => {
			const { run, oauthAccounts } = setup();
			oauthAccounts.failNextCreate = true;

			await assertRefused(
				run(identity(), { mode: "link", user: MAX }),
				"MICROSOFT_ACCOUNT_ALREADY_LINKED",
				"identity_linked_concurrently",
			);
		});
	});
});
