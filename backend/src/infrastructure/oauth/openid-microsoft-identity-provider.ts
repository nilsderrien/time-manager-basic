/**
 * openid-client (v6) implementation of the MicrosoftIdentityProvider port
 * (KAN-38): OpenID Connect authorization code flow with PKCE (S256),
 * `state` and `nonce` against the Microsoft identity platform v2.0,
 * authority https://login.microsoftonline.com/<tenant>/v2.0.
 *
 * Discovery is lazy and cached: the metadata and signing keys are fetched
 * on the first sign-in, never at startup, so the API (and the tests) start
 * without network. A failed discovery is not cached: the next sign-in
 * retries.
 *
 * Issuer validation with a multi-tenant authority (`common`,
 * `organizations`, `consumers`): the discovery document then advertises the
 * templated issuer https://login.microsoftonline.com/{tenantid}/v2.0.
 * openid-client recognises login.microsoftonline.com and validates each ID
 * token against that template with `{tenantid}` replaced by the token's own
 * `tid` claim. On top of that, `checkMicrosoftTenant` (below) checks again
 * that `iss` matches `tid` and that the tenant belongs to the configured
 * population: the exact GUID for a single-tenant deployment, no personal
 * account for `organizations`, only personal accounts for `consumers`.
 *
 * Only the identity claims leave this adapter: the Microsoft access, ID and
 * refresh tokens are dropped as soon as the ID token is verified.
 */
import * as client from "openid-client";
import type { MicrosoftOAuthConfig } from "../../config/microsoft.js";
import {
	MICROSOFT_CONSUMER_TENANT_ID,
	type MicrosoftIdentity,
} from "../../domain/entities/microsoft-identity.js";
import {
	type MicrosoftAuthorizationRequest,
	type MicrosoftCallback,
	type MicrosoftIdentityProvider,
	MicrosoftProviderError,
} from "../../domain/services/microsoft-identity-provider.js";

/** Host of the Microsoft identity platform (global cloud). */
export const MICROSOFT_LOGIN_ORIGIN = "https://login.microsoftonline.com";

/**
 * Scopes requested: `openid` (ID token), `profile` (the `oid` and `tid`
 * claims, names) and `email` (the `email` claim, when the account has one).
 */
const SCOPES = "openid profile email";

/** Options of the adapter (the tests inject a fake Microsoft). */
export interface OpenIdMicrosoftProviderOptions {
	/** Fetch implementation used for every request to Microsoft. */
	fetch?: client.CustomFetch;
	/** Timeout of each request to Microsoft, in seconds (default 10). */
	timeoutSeconds?: number;
}

/** Authority (issuer URL) of a tenant: GUID or alias. */
export function microsoftAuthority(tenantId: string): URL {
	return new URL(`${MICROSOFT_LOGIN_ORIGIN}/${tenantId}/v2.0`);
}

/** Reads a non-empty string claim, or null. */
function stringClaim(claims: Record<string, unknown>, name: string) {
	const value = claims[name];
	return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * Reads the `xms_edov` claim. Microsoft documents it as a boolean; the
 * string and number forms of true are accepted too, as the claim value is
 * signed by Microsoft either way.
 */
function booleanClaim(claims: Record<string, unknown>, name: string): boolean {
	const value = claims[name];
	return value === true || value === "true" || value === 1 || value === "1";
}

/**
 * Checks the tenant of verified ID token claims against the configured
 * MICROSOFT_TENANT_ID. Pure function, exported for the tests.
 *
 * @returns null when the tenant is acceptable, otherwise the reason it is
 *   not (audit only).
 */
export function checkMicrosoftTenant(
	claims: Record<string, unknown>,
	configuredTenant: string,
): "missing_tenant" | "issuer_mismatch" | "wrong_tenant" | null {
	const tid = stringClaim(claims, "tid")?.toLowerCase();
	if (!tid) return "missing_tenant";
	// `iss` must be the authority of the token's own tenant, whatever the
	// configured authority (openid-client already checked the template).
	const issuer = typeof claims.iss === "string" ? claims.iss.toLowerCase() : "";
	if (issuer !== `${MICROSOFT_LOGIN_ORIGIN}/${tid}/v2.0`) {
		return "issuer_mismatch";
	}
	switch (configuredTenant) {
		case "common":
			return null;
		case "organizations":
			return tid === MICROSOFT_CONSUMER_TENANT_ID ? "wrong_tenant" : null;
		case "consumers":
			return tid === MICROSOFT_CONSUMER_TENANT_ID ? null : "wrong_tenant";
		default:
			// Single-tenant deployment: only the company's directory.
			return tid === configuredTenant.toLowerCase() ? null : "wrong_tenant";
	}
}

/**
 * Maps verified ID token claims to the domain identity. Pure function,
 * exported for the tests.
 *
 * @returns null when the stable user id is missing (neither `oid` nor
 *   `sub`), which a valid Microsoft token never does.
 */
export function toMicrosoftIdentity(
	claims: Record<string, unknown>,
): MicrosoftIdentity | null {
	const tenantId = stringClaim(claims, "tid");
	// `oid` is the same for every app of the tenant; `sub` is per app.
	const objectId = stringClaim(claims, "oid") ?? stringClaim(claims, "sub");
	if (!tenantId || !objectId) return null;
	return {
		tenantId: tenantId.toLowerCase(),
		objectId,
		email: stringClaim(claims, "email"),
		emailDomainOwnerVerified: booleanClaim(claims, "xms_edov"),
	};
}

/**
 * Short reason of an openid-client failure, for the audit trail: the OAuth
 * `error` code when Microsoft sent one, the library code otherwise.
 */
function failureReason(error: unknown): string {
	if (
		error instanceof client.AuthorizationResponseError ||
		error instanceof client.ResponseBodyError
	) {
		return error.error;
	}
	if (error instanceof client.ClientError && error.code) {
		return error.code.toLowerCase();
	}
	return "exchange_failed";
}

export class OpenIdMicrosoftIdentityProvider
	implements MicrosoftIdentityProvider
{
	/** Pending or resolved discovery, shared by every request. */
	private configuration: Promise<client.Configuration> | undefined;

	constructor(
		private readonly config: MicrosoftOAuthConfig,
		private readonly options: OpenIdMicrosoftProviderOptions = {},
	) {}

	/**
	 * Returns the discovered configuration, running the discovery on first
	 * use. A rejected discovery is forgotten so the next call retries.
	 */
	private discover(): Promise<client.Configuration> {
		this.configuration ??= client
			.discovery(
				microsoftAuthority(this.config.tenantId),
				this.config.clientId,
				undefined,
				// The secret goes in the POST body of the token request.
				client.ClientSecretPost(this.config.clientSecret),
				{
					timeout: this.options.timeoutSeconds ?? 10,
					...(this.options.fetch
						? { [client.customFetch]: this.options.fetch }
						: {}),
				},
			)
			.catch((error: unknown) => {
				this.configuration = undefined;
				throw error;
			});
		return this.configuration;
	}

	/** Builds the authorization URL with fresh state, PKCE and nonce. */
	async buildAuthorizationRequest(): Promise<MicrosoftAuthorizationRequest> {
		let configuration: client.Configuration;
		try {
			configuration = await this.discover();
		} catch (error) {
			throw new MicrosoftProviderError("discovery_failed", { cause: error });
		}
		const codeVerifier = client.randomPKCECodeVerifier();
		const state = client.randomState();
		const nonce = client.randomNonce();
		const url = client.buildAuthorizationUrl(configuration, {
			redirect_uri: this.config.redirectUri,
			scope: SCOPES,
			code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
			code_challenge_method: "S256",
			state,
			nonce,
			// Lets a user with several Microsoft accounts pick the right one.
			prompt: "select_account",
		});
		return { authorizationUrl: url.href, state, codeVerifier, nonce };
	}

	/** Redeems the code and returns the verified identity. */
	async exchangeCallback(
		callback: MicrosoftCallback,
	): Promise<MicrosoftIdentity> {
		// Microsoft redirected with an error (the user cancelled, consent
		// refused...): no code to redeem.
		const error = callback.params.get("error");
		if (error) throw new MicrosoftProviderError(error);

		let claims: Record<string, unknown>;
		try {
			const configuration = await this.discover();
			// The redirect_uri sent with the code must be the registered one,
			// not the internal URL of the request behind the proxy.
			const currentUrl = new URL(this.config.redirectUri);
			currentUrl.search = callback.params.toString();
			const tokens = await client.authorizationCodeGrant(
				configuration,
				currentUrl,
				{
					pkceCodeVerifier: callback.codeVerifier,
					expectedState: callback.state,
					expectedNonce: callback.nonce,
					idTokenExpected: true,
				},
			);
			// Signature, iss (tenant template), aud, exp and nonce are verified.
			// idTokenExpected makes the library refuse a response without ID
			// token, so the empty fallback only satisfies the type checker.
			claims = tokens.claims() ?? {};
		} catch (cause) {
			throw new MicrosoftProviderError(failureReason(cause), { cause });
		}

		const tenantRejection = checkMicrosoftTenant(claims, this.config.tenantId);
		if (tenantRejection) throw new MicrosoftProviderError(tenantRejection);
		const identity = toMicrosoftIdentity(claims);
		if (!identity) throw new MicrosoftProviderError("missing_subject");
		return identity;
	}
}
