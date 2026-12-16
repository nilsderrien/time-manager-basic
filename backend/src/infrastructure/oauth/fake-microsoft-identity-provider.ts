/**
 * In-memory implementation of the MicrosoftIdentityProvider port (KAN-38),
 * for the tests: no network, predictable values, and the same checks a
 * real authorization server makes.
 *
 * A test registers the identity Microsoft would return for a code with
 * `registerCode`, starts the flow through the API (which calls
 * `buildAuthorizationRequest`), then calls the callback route with that
 * code and the issued state. `exchangeCallback` refuses, like Microsoft or
 * openid-client would: an `error` parameter, a missing or unknown code
 * (codes are single use), a state that does not match, and a PKCE verifier
 * or nonce other than the ones issued with that state.
 *
 * Never wire it in production.
 */
import type { MicrosoftIdentity } from "../../domain/entities/microsoft-identity.js";
import {
	type MicrosoftAuthorizationRequest,
	type MicrosoftCallback,
	type MicrosoftIdentityProvider,
	MicrosoftProviderError,
} from "../../domain/services/microsoft-identity-provider.js";

/** Authorization endpoint of the fake (never contacted). */
export const FAKE_MICROSOFT_AUTHORIZE_URL =
	"https://login.microsoft.test/authorize";

export class FakeMicrosoftIdentityProvider
	implements MicrosoftIdentityProvider
{
	/** Every authorization request issued, oldest first. */
	readonly requests: MicrosoftAuthorizationRequest[] = [];
	/** Identity returned for each still unused code. */
	private readonly codes = new Map<string, MicrosoftIdentity>();
	/** When set, the next exchange fails with this reason. */
	failNextExchangeWith: string | null = null;
	private sequence = 0;

	/** Makes `code` redeemable once, for `identity`. */
	registerCode(code: string, identity: MicrosoftIdentity): void {
		this.codes.set(code, { ...identity });
	}

	/** Issues a request with numbered state, verifier and nonce. */
	async buildAuthorizationRequest(): Promise<MicrosoftAuthorizationRequest> {
		this.sequence += 1;
		const state = `state-${this.sequence}`;
		const nonce = `nonce-${this.sequence}`;
		const url = new URL(FAKE_MICROSOFT_AUTHORIZE_URL);
		url.searchParams.set("state", state);
		url.searchParams.set("nonce", nonce);
		const request = {
			authorizationUrl: url.href,
			state,
			codeVerifier: `verifier-${this.sequence}`,
			nonce,
		};
		this.requests.push(request);
		return { ...request };
	}

	/** Last request issued (the one the browser was sent to). */
	lastRequest(): MicrosoftAuthorizationRequest | undefined {
		return this.requests[this.requests.length - 1];
	}

	/** Redeems the code of the callback, with the checks of a real server. */
	async exchangeCallback(
		callback: MicrosoftCallback,
	): Promise<MicrosoftIdentity> {
		const { params } = callback;
		const error = params.get("error");
		if (error) throw new MicrosoftProviderError(error);
		if (this.failNextExchangeWith) {
			const reason = this.failNextExchangeWith;
			this.failNextExchangeWith = null;
			throw new MicrosoftProviderError(reason);
		}
		if (params.get("state") !== callback.state) {
			throw new MicrosoftProviderError("state_mismatch");
		}
		const issued = this.requests.find(
			(request) => request.state === callback.state,
		);
		if (
			!issued ||
			issued.codeVerifier !== callback.codeVerifier ||
			issued.nonce !== callback.nonce
		) {
			throw new MicrosoftProviderError("pkce_or_nonce_mismatch");
		}
		const code = params.get("code") ?? "";
		const identity = this.codes.get(code);
		if (!identity) throw new MicrosoftProviderError("invalid_grant");
		// Authorization codes are single use.
		this.codes.delete(code);
		return { ...identity };
	}
}
