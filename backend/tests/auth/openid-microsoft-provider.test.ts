/**
 * Tests of the openid-client Microsoft adapter (KAN-38), without network:
 * a fake Microsoft identity platform answers the discovery, JWKS and token
 * requests through the adapter's injectable fetch, and signs real RS256 ID
 * tokens with a key generated for the run.
 *
 * Covered: the authorization URL (PKCE S256, state, nonce, scopes,
 * redirect URI), lazy and cached discovery (retried after a failure), the
 * code exchange (verifier, registered redirect URI, client secret), the
 * multi-tenant issuer handling (`common`, `organizations`, `consumers`, a
 * tenant GUID), nonce / state / audience failures, provider errors, and the
 * pure helpers checkMicrosoftTenant and toMicrosoftIdentity.
 */
import assert from "node:assert/strict";
import {
	createHash,
	generateKeyPairSync,
	type KeyObject,
	sign,
} from "node:crypto";
import { describe, it } from "node:test";
import type { MicrosoftOAuthConfig } from "../../src/config/microsoft.js";
import { MICROSOFT_CONSUMER_TENANT_ID } from "../../src/domain/entities/microsoft-identity.js";
import { MicrosoftProviderError } from "../../src/domain/services/microsoft-identity-provider.js";
import {
	checkMicrosoftTenant,
	OpenIdMicrosoftIdentityProvider,
	toMicrosoftIdentity,
} from "../../src/infrastructure/oauth/openid-microsoft-identity-provider.js";

const COMPANY_TENANT = "11111111-2222-3333-4444-555555555555";
const OTHER_TENANT = "99999999-8888-7777-6666-555555555555";
const CLIENT_ID = "00000000-aaaa-bbbb-cccc-000000000001";
const LOGIN = "https://login.microsoftonline.com";
const REDIRECT_URI = "http://localhost/api/auth/microsoft/callback";

/** Signing key of the fake Microsoft, generated once for the file. */
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
});

/** Base64url of a JSON value. */
function encode(value: unknown): string {
	return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/** Signs `claims` as an RS256 JWT with `key` under key id `kid`. */
function signIdToken(
	claims: Record<string, unknown>,
	key: KeyObject = privateKey,
	kid = "test-key",
): string {
	const input = `${encode({ alg: "RS256", typ: "JWT", kid })}.${encode(claims)}`;
	const signature = sign("sha256", Buffer.from(input), key).toString(
		"base64url",
	);
	return `${input}.${signature}`;
}

/** JSON response of the fake. */
function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/** Options of a fake Microsoft. */
interface FakeMicrosoftOptions {
	/** Configured tenant: GUID or alias. */
	tenant: string;
	/** Claims of the next ID token (defaults filled in). */
	claims?: (nonce: string) => Record<string, unknown>;
	/** Answers the token request with this OAuth error instead. */
	tokenError?: string;
	/** Fails the discovery request with a 500. */
	discoveryDown?: boolean;
}

/**
 * Builds a fake Microsoft for `tenant`: the fetch to inject, the calls it
 * received, and a setter for the nonce of the next ID token.
 */
function fakeMicrosoft(options: FakeMicrosoftOptions) {
	const calls: Array<{ url: string; body: URLSearchParams | null }> = [];
	const state = { nonce: "", discoveryDown: options.discoveryDown ?? false };
	const base = `${LOGIN}/${options.tenant}`;
	// Aliases advertise the templated issuer, like the real endpoints.
	const advertisedIssuer = /^[0-9a-f-]{36}$/.test(options.tenant)
		? `${base}/v2.0`
		: `${LOGIN}/{tenantid}/v2.0`;

	const fetch = async (
		url: string,
		init: { body?: unknown },
	): Promise<Response> => {
		const body =
			init.body instanceof URLSearchParams
				? init.body
				: typeof init.body === "string"
					? new URLSearchParams(init.body)
					: null;
		calls.push({ url, body });
		if (url === `${base}/v2.0/.well-known/openid-configuration`) {
			if (state.discoveryDown) return json({ error: "down" }, 500);
			return json({
				issuer: advertisedIssuer,
				authorization_endpoint: `${base}/oauth2/v2.0/authorize`,
				token_endpoint: `${base}/oauth2/v2.0/token`,
				jwks_uri: `${base}/discovery/v2.0/keys`,
				response_types_supported: ["code", "id_token"],
				subject_types_supported: ["pairwise"],
				id_token_signing_alg_values_supported: ["RS256"],
			});
		}
		if (url === `${base}/discovery/v2.0/keys`) {
			return json({
				keys: [
					{
						...publicKey.export({ format: "jwk" }),
						kid: "test-key",
						use: "sig",
						alg: "RS256",
					},
				],
			});
		}
		if (url === `${base}/oauth2/v2.0/token`) {
			if (options.tokenError) {
				return json({ error: options.tokenError }, 400);
			}
			const now = Math.floor(Date.now() / 1000);
			const claims = {
				aud: CLIENT_ID,
				iat: now,
				nbf: now,
				exp: now + 3600,
				sub: "pairwise-subject",
				oid: "object-id-1",
				tid: COMPANY_TENANT,
				iss: `${LOGIN}/${COMPANY_TENANT}/v2.0`,
				email: "jane@company.test",
				xms_edov: true,
				nonce: state.nonce,
				...options.claims?.(state.nonce),
			};
			return json({
				token_type: "Bearer",
				access_token: "microsoft-access-token",
				expires_in: 3600,
				id_token: signIdToken(claims),
			});
		}
		return json({ error: "not_found" }, 404);
	};

	return { fetch, calls, state };
}

/** Adapter configuration for `tenant`. */
function config(tenant: string): MicrosoftOAuthConfig {
	return {
		clientId: CLIENT_ID,
		clientSecret: "test-only-client-secret", // gitleaks:allow
		tenantId: tenant,
		redirectUri: REDIRECT_URI,
	};
}

/**
 * Runs a full flow against a fake Microsoft: builds the authorization
 * request, then exchanges a callback carrying `code` and the issued state.
 */
async function signIn(options: FakeMicrosoftOptions, callbackQuery = {}) {
	const microsoft = fakeMicrosoft(options);
	const provider = new OpenIdMicrosoftIdentityProvider(config(options.tenant), {
		fetch: microsoft.fetch,
	});
	const request = await provider.buildAuthorizationRequest();
	microsoft.state.nonce = request.nonce;
	const params = new URLSearchParams({
		code: "authorization-code",
		state: request.state,
		...callbackQuery,
	});
	const identity = provider.exchangeCallback({
		params,
		state: request.state,
		codeVerifier: request.codeVerifier,
		nonce: request.nonce,
	});
	return { identity, request, microsoft };
}

/** Asserts that `promise` fails with a MicrosoftProviderError. */
async function assertProviderError(
	promise: Promise<unknown>,
	reason?: string | RegExp,
): Promise<MicrosoftProviderError> {
	let caught: unknown;
	try {
		await promise;
	} catch (error) {
		caught = error;
	}
	assert.ok(caught instanceof MicrosoftProviderError, String(caught));
	if (typeof reason === "string") assert.equal(caught.reason, reason);
	if (reason instanceof RegExp) assert.match(caught.reason, reason);
	return caught;
}

describe("OpenIdMicrosoftIdentityProvider", () => {
	describe("authorization request", () => {
		it("builds a PKCE S256 authorization URL on the tenant authority", async () => {
			const microsoft = fakeMicrosoft({ tenant: "common" });
			const provider = new OpenIdMicrosoftIdentityProvider(config("common"), {
				fetch: microsoft.fetch,
			});

			const request = await provider.buildAuthorizationRequest();

			const url = new URL(request.authorizationUrl);
			assert.equal(
				`${url.origin}${url.pathname}`,
				`${LOGIN}/common/oauth2/v2.0/authorize`,
			);
			const query = url.searchParams;
			assert.equal(query.get("client_id"), CLIENT_ID);
			assert.equal(query.get("response_type"), "code");
			assert.equal(query.get("redirect_uri"), REDIRECT_URI);
			assert.equal(query.get("scope"), "openid profile email");
			assert.equal(query.get("prompt"), "select_account");
			assert.equal(query.get("state"), request.state);
			assert.equal(query.get("nonce"), request.nonce);
			assert.equal(query.get("code_challenge_method"), "S256");
			assert.equal(
				query.get("code_challenge"),
				createHash("sha256").update(request.codeVerifier).digest("base64url"),
			);
			// The secrets never appear in the URL.
			assert.ok(!request.authorizationUrl.includes(request.codeVerifier));
			assert.ok(!request.authorizationUrl.includes("test-only-client-secret"));
		});

		it("draws fresh state, verifier and nonce for every request", async () => {
			const microsoft = fakeMicrosoft({ tenant: "common" });
			const provider = new OpenIdMicrosoftIdentityProvider(config("common"), {
				fetch: microsoft.fetch,
			});

			const first = await provider.buildAuthorizationRequest();
			const second = await provider.buildAuthorizationRequest();

			assert.notEqual(first.state, second.state);
			assert.notEqual(first.codeVerifier, second.codeVerifier);
			assert.notEqual(first.nonce, second.nonce);
		});

		it("discovers lazily, once, and retries after a failed discovery", async () => {
			const microsoft = fakeMicrosoft({
				tenant: COMPANY_TENANT,
				discoveryDown: true,
			});
			const provider = new OpenIdMicrosoftIdentityProvider(
				config(COMPANY_TENANT),
				{ fetch: microsoft.fetch },
			);
			// Building the adapter contacts nobody.
			assert.equal(microsoft.calls.length, 0);

			const error = await assertProviderError(
				provider.buildAuthorizationRequest(),
				"discovery_failed",
			);
			assert.equal(error.cancelled, false);

			microsoft.state.discoveryDown = false;
			await provider.buildAuthorizationRequest();
			await provider.buildAuthorizationRequest();
			const discoveries = microsoft.calls.filter((call) =>
				call.url.endsWith("/.well-known/openid-configuration"),
			);
			// One failed attempt, then a single successful discovery reused.
			assert.equal(discoveries.length, 2);
		});
	});

	describe("code exchange", () => {
		it("returns the verified identity and sends the PKCE verifier", async () => {
			const { identity, request, microsoft } = await signIn({
				tenant: COMPANY_TENANT,
			});

			assert.deepEqual(await identity, {
				tenantId: COMPANY_TENANT,
				objectId: "object-id-1",
				email: "jane@company.test",
				emailDomainOwnerVerified: true,
			});
			const tokenCall = microsoft.calls.find((call) =>
				call.url.endsWith("/token"),
			);
			assert.ok(tokenCall?.body);
			assert.equal(tokenCall.body.get("grant_type"), "authorization_code");
			assert.equal(tokenCall.body.get("code"), "authorization-code");
			assert.equal(tokenCall.body.get("code_verifier"), request.codeVerifier);
			// The registered URI, not the internal URL behind the proxy.
			assert.equal(tokenCall.body.get("redirect_uri"), REDIRECT_URI);
			assert.equal(tokenCall.body.get("client_id"), CLIENT_ID);
			assert.equal(
				tokenCall.body.get("client_secret"),
				"test-only-client-secret",
			);
		});

		it("accepts a work account of any tenant with common (tid substituted in the issuer)", async () => {
			const { identity } = await signIn({
				tenant: "common",
				claims: () => ({
					tid: OTHER_TENANT,
					iss: `${LOGIN}/${OTHER_TENANT}/v2.0`,
				}),
			});

			assert.equal((await identity).tenantId, OTHER_TENANT);
		});

		it("accepts a personal account with common and consumers", async () => {
			for (const tenant of ["common", "consumers"]) {
				const { identity } = await signIn({
					tenant,
					claims: () => ({
						tid: MICROSOFT_CONSUMER_TENANT_ID,
						iss: `${LOGIN}/${MICROSOFT_CONSUMER_TENANT_ID}/v2.0`,
						xms_edov: undefined,
					}),
				});
				const verified = await identity;
				assert.equal(verified.tenantId, MICROSOFT_CONSUMER_TENANT_ID);
				assert.equal(verified.emailDomainOwnerVerified, false);
			}
		});

		it("refuses a token whose issuer is another tenant than its tid", async () => {
			const { identity } = await signIn({
				tenant: "common",
				claims: () => ({
					tid: COMPANY_TENANT,
					iss: `${LOGIN}/${OTHER_TENANT}/v2.0`,
				}),
			});

			await assertProviderError(identity, /claim_comparison/);
		});

		it("refuses a token without tid with a multi-tenant authority", async () => {
			const { identity } = await signIn({
				tenant: "organizations",
				claims: () => ({ tid: undefined }),
			});

			await assertProviderError(identity, /claim_comparison/);
		});

		it("refuses another tenant when a tenant GUID is configured", async () => {
			const { identity } = await signIn({
				tenant: COMPANY_TENANT,
				claims: () => ({
					tid: OTHER_TENANT,
					iss: `${LOGIN}/${OTHER_TENANT}/v2.0`,
				}),
			});

			await assertProviderError(identity, /claim_comparison/);
		});

		it("refuses a forged tid inside the configured tenant's issuer", async () => {
			const { identity } = await signIn({
				tenant: COMPANY_TENANT,
				claims: () => ({ tid: OTHER_TENANT }),
			});

			await assertProviderError(identity, "issuer_mismatch");
		});

		it("refuses a personal account with organizations", async () => {
			const { identity } = await signIn({
				tenant: "organizations",
				claims: () => ({
					tid: MICROSOFT_CONSUMER_TENANT_ID,
					iss: `${LOGIN}/${MICROSOFT_CONSUMER_TENANT_ID}/v2.0`,
				}),
			});

			await assertProviderError(identity, "wrong_tenant");
		});

		it("refuses a work account with consumers", async () => {
			const { identity } = await signIn({ tenant: "consumers" });

			await assertProviderError(identity, "wrong_tenant");
		});

		it("refuses an ID token with another nonce", async () => {
			const { identity } = await signIn({
				tenant: COMPANY_TENANT,
				claims: () => ({ nonce: "replayed-nonce" }),
			});

			await assertProviderError(identity, /claim_comparison/);
		});

		it("refuses an ID token issued for another application", async () => {
			const { identity } = await signIn({
				tenant: COMPANY_TENANT,
				claims: () => ({ aud: "another-client-id" }),
			});

			await assertProviderError(identity, /claim_comparison/);
		});

		it("refuses an expired ID token", async () => {
			const { identity } = await signIn({
				tenant: COMPANY_TENANT,
				claims: () => ({ exp: Math.floor(Date.now() / 1000) - 3600 }),
			});

			await assertProviderError(identity, /timestamp/);
		});

		it("refuses a callback whose state differs from the expected one", async () => {
			const { identity } = await signIn(
				{ tenant: COMPANY_TENANT },
				{ state: "forged-state" },
			);

			await assertProviderError(identity, /invalid_response/);
		});

		it("refuses a token without oid nor sub", async () => {
			const { identity } = await signIn({
				tenant: COMPANY_TENANT,
				claims: () => ({ oid: undefined, sub: "" }),
			});

			await assertProviderError(identity, "missing_subject");
		});

		it("reports the OAuth error of a refused code", async () => {
			const { identity } = await signIn({
				tenant: COMPANY_TENANT,
				tokenError: "invalid_grant",
			});

			await assertProviderError(identity, "invalid_grant");
		});

		it("reports a cancellation without contacting Microsoft", async () => {
			const { identity, microsoft } = await signIn(
				{ tenant: COMPANY_TENANT },
				{ error: "access_denied", code: "" },
			);

			const error = await assertProviderError(identity, "access_denied");
			assert.equal(error.cancelled, true);
			assert.ok(!microsoft.calls.some((call) => call.url.endsWith("/token")));
		});

		it("reports a failed discovery during the exchange", async () => {
			const microsoft = fakeMicrosoft({
				tenant: COMPANY_TENANT,
				discoveryDown: true,
			});
			const provider = new OpenIdMicrosoftIdentityProvider(
				config(COMPANY_TENANT),
				{ fetch: microsoft.fetch },
			);

			await assertProviderError(
				provider.exchangeCallback({
					params: new URLSearchParams({ code: "c", state: "s" }),
					state: "s",
					codeVerifier: "v",
					nonce: "n",
				}),
				/^oauth_/,
			);
		});
	});
});

describe("checkMicrosoftTenant", () => {
	/** Claims of a token of `tid`, with its matching issuer. */
	const claimsOf = (tid: string) => ({ tid, iss: `${LOGIN}/${tid}/v2.0` });

	it("accepts any tenant with common", () => {
		assert.equal(checkMicrosoftTenant(claimsOf(OTHER_TENANT), "common"), null);
		assert.equal(
			checkMicrosoftTenant(claimsOf(MICROSOFT_CONSUMER_TENANT_ID), "common"),
			null,
		);
	});

	it("splits work and personal accounts for organizations and consumers", () => {
		const personal = claimsOf(MICROSOFT_CONSUMER_TENANT_ID);
		const work = claimsOf(OTHER_TENANT);
		assert.equal(checkMicrosoftTenant(work, "organizations"), null);
		assert.equal(
			checkMicrosoftTenant(personal, "organizations"),
			"wrong_tenant",
		);
		assert.equal(checkMicrosoftTenant(personal, "consumers"), null);
		assert.equal(checkMicrosoftTenant(work, "consumers"), "wrong_tenant");
	});

	it("only accepts the configured GUID, case-insensitively", () => {
		assert.equal(
			checkMicrosoftTenant(
				claimsOf(COMPANY_TENANT),
				COMPANY_TENANT.toUpperCase(),
			),
			null,
		);
		assert.equal(
			checkMicrosoftTenant(claimsOf(OTHER_TENANT), COMPANY_TENANT),
			"wrong_tenant",
		);
	});

	it("requires a tid and an issuer matching it", () => {
		assert.equal(checkMicrosoftTenant({}, "common"), "missing_tenant");
		assert.equal(
			checkMicrosoftTenant({ tid: "", iss: `${LOGIN}//v2.0` }, "common"),
			"missing_tenant",
		);
		assert.equal(
			checkMicrosoftTenant(
				{ tid: COMPANY_TENANT, iss: `${LOGIN}/${OTHER_TENANT}/v2.0` },
				"common",
			),
			"issuer_mismatch",
		);
		assert.equal(
			checkMicrosoftTenant({ tid: COMPANY_TENANT }, "common"),
			"issuer_mismatch",
		);
		assert.equal(
			checkMicrosoftTenant(
				{ tid: COMPANY_TENANT, iss: `${LOGIN}/{tenantid}/v2.0` },
				"common",
			),
			"issuer_mismatch",
		);
	});
});

describe("toMicrosoftIdentity", () => {
	it("prefers oid and falls back to sub", () => {
		assert.equal(
			toMicrosoftIdentity({ tid: COMPANY_TENANT, oid: "o", sub: "s" })
				?.objectId,
			"o",
		);
		assert.equal(
			toMicrosoftIdentity({ tid: COMPANY_TENANT, sub: "s" })?.objectId,
			"s",
		);
	});

	it("returns null without tenant or subject", () => {
		assert.equal(toMicrosoftIdentity({ oid: "o" }), null);
		assert.equal(toMicrosoftIdentity({ tid: COMPANY_TENANT }), null);
	});

	it("reads email and xms_edov, absent values meaning untrusted", () => {
		assert.deepEqual(toMicrosoftIdentity({ tid: "T", oid: "o" }), {
			tenantId: "t",
			objectId: "o",
			email: null,
			emailDomainOwnerVerified: false,
		});
		for (const value of [true, "true", 1, "1"]) {
			assert.equal(
				toMicrosoftIdentity({ tid: "t", oid: "o", xms_edov: value })
					?.emailDomainOwnerVerified,
				true,
				String(value),
			);
		}
		for (const value of [false, "false", 0, "yes", null]) {
			assert.equal(
				toMicrosoftIdentity({ tid: "t", oid: "o", xms_edov: value })
					?.emailDomainOwnerVerified,
				false,
				String(value),
			);
		}
	});
});
