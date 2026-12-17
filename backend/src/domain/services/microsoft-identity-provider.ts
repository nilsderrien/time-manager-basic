/**
 * Port of the Microsoft identity platform (KAN-38): OpenID Connect
 * authorization code flow with PKCE, `state` and `nonce`.
 *
 * The use cases only see two steps:
 * 1. `buildAuthorizationRequest`: the URL to send the browser to, plus the
 *    one-time secrets (state, PKCE code verifier, nonce) the caller must
 *    keep until the callback;
 * 2. `exchangeCallback`: given the query of the callback and those secrets,
 *    redeems the code and returns the claims of the verified ID token.
 *
 * The production adapter (infrastructure/oauth/openid-microsoft-identity
 * -provider.ts) uses openid-client; the tests use the in-memory fake of
 * infrastructure/oauth/fake-microsoft-identity-provider.ts. No Microsoft
 * token ever leaves the adapter: only the identity claims do.
 */
import type { MicrosoftIdentity } from "../entities/microsoft-identity.js";

/** The authorization request: where to go and what to remember. */
export interface MicrosoftAuthorizationRequest {
	/** Microsoft authorization endpoint URL, with every parameter. */
	authorizationUrl: string;
	/** Anti-CSRF value echoed back by Microsoft in the callback. */
	state: string;
	/** PKCE code verifier (its S256 challenge is in the URL). */
	codeVerifier: string;
	/** Value Microsoft must put in the ID token (replay protection). */
	nonce: string;
}

/** What the callback handler gives back to the provider. */
export interface MicrosoftCallback {
	/** Query parameters of the callback request (code, state...). */
	params: URLSearchParams;
	/** The secrets returned by `buildAuthorizationRequest`. */
	state: string;
	codeVerifier: string;
	nonce: string;
}

export interface MicrosoftIdentityProvider {
	/** Builds a fresh authorization request (new state, verifier, nonce). */
	buildAuthorizationRequest(): Promise<MicrosoftAuthorizationRequest>;

	/**
	 * Redeems the authorization code of the callback and validates the ID
	 * token (signature, issuer and tenant, audience, expiry, nonce).
	 *
	 * @throws MicrosoftProviderError when Microsoft answered an error, the
	 *   code was refused or the ID token is invalid.
	 */
	exchangeCallback(callback: MicrosoftCallback): Promise<MicrosoftIdentity>;
}

/**
 * Failure of the Microsoft exchange. `reason` is a short machine-readable
 * cause for the audit trail (never shown to the user), e.g.
 * "access_denied", "invalid_grant", "invalid_id_token", "wrong_tenant".
 */
export class MicrosoftProviderError extends Error {
	constructor(
		readonly reason: string,
		options: { cause?: unknown } = {},
	) {
		super(`Microsoft sign-in failed: ${reason}`, options);
		this.name = "MicrosoftProviderError";
	}

	/** True when the user cancelled on the Microsoft page. */
	get cancelled(): boolean {
		return this.reason === "access_denied";
	}
}
