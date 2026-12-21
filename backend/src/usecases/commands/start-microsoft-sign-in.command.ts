/**
 * Command use case: starts a Microsoft sign-in (KAN-38), for a login
 * (`GET /api/auth/microsoft`, public) or to link the account of the
 * authenticated user (`GET /api/auth/microsoft/link`).
 *
 * It asks the identity provider for a fresh authorization request (new
 * state, PKCE code verifier and nonce) and seals those secrets, the mode,
 * the user id of a linking and a 10 minute expiry into the flow value the
 * HTTP layer puts in a cookie. The callback
 * (CompleteMicrosoftSignInCommand) opens it again: nothing is stored on
 * the server.
 */

import {
	MICROSOFT_FLOW_TTL_SECONDS,
	MicrosoftSignInError,
	type MicrosoftSignInFlow,
} from "../../domain/entities/microsoft-sign-in-flow.js";
import type { SessionUser } from "../../domain/entities/user.js";
import type { Clock } from "../../domain/services/clock.js";
import {
	type MicrosoftIdentityProvider,
	MicrosoftProviderError,
} from "../../domain/services/microsoft-identity-provider.js";
import type { SecretBox } from "../../domain/services/secret-box.js";

/** What is being started: a login, or a linking for `user`. */
export type StartMicrosoftSignInInput =
	| { mode: "login" }
	| { mode: "link"; user: SessionUser };

/** Where to send the browser, and the flow cookie to set. */
export interface StartMicrosoftSignInResult {
	/** Microsoft authorization URL. */
	authorizationUrl: string;
	/** Sealed flow, the value of the flow cookie. */
	sealedFlow: string;
	/** When the flow (and its cookie) expires. */
	expiresAt: Date;
}

/** Collaborators injected into the command. */
export interface StartMicrosoftSignInDependencies {
	provider: MicrosoftIdentityProvider;
	flowBox: SecretBox;
	clock: Clock;
}

export class StartMicrosoftSignInCommand {
	constructor(
		private readonly dependencies: StartMicrosoftSignInDependencies,
	) {}

	/**
	 * Builds the authorization request and its sealed flow.
	 *
	 * @throws MicrosoftSignInError MICROSOFT_PROVIDER_ERROR when Microsoft
	 *   cannot be reached (failed discovery).
	 */
	async execute(
		input: StartMicrosoftSignInInput,
	): Promise<StartMicrosoftSignInResult> {
		const { provider, flowBox, clock } = this.dependencies;
		let request: Awaited<
			ReturnType<MicrosoftIdentityProvider["buildAuthorizationRequest"]>
		>;
		try {
			request = await provider.buildAuthorizationRequest();
		} catch (error) {
			if (error instanceof MicrosoftProviderError) {
				throw new MicrosoftSignInError(
					"MICROSOFT_PROVIDER_ERROR",
					error.reason,
				);
			}
			throw error;
		}

		const expiresAt = new Date(
			clock().getTime() + MICROSOFT_FLOW_TTL_SECONDS * 1000,
		);
		const secrets = {
			state: request.state,
			codeVerifier: request.codeVerifier,
			nonce: request.nonce,
			expiresAt: expiresAt.getTime(),
		};
		// A linking is bound to the user who started it.
		const flow: MicrosoftSignInFlow =
			input.mode === "link"
				? { ...secrets, mode: "link", userId: input.user.id }
				: { ...secrets, mode: "login", userId: null };
		return {
			authorizationUrl: request.authorizationUrl,
			sealedFlow: flowBox.seal(JSON.stringify(flow)),
			expiresAt,
		};
	}
}
