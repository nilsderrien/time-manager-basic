/**
 * The Microsoft sign-in flow (KAN-38): what the backend remembers between
 * sending the browser to Microsoft and the callback, and how a flow fails.
 *
 * The flow is kept by the browser itself, in a short-lived cookie sealed
 * by the SecretBox port (encrypted and authenticated): the API stays
 * stateless and no table is needed. It holds the one-time secrets of the
 * authorization request (state, PKCE code verifier, nonce), the mode
 * (login, or linking for an authenticated user) and its expiry.
 */
import { z } from "zod";

/** Lifetime of a flow: 10 minutes to sign in on the Microsoft page. */
export const MICROSOFT_FLOW_TTL_SECONDS = 10 * 60;

/** Fields shared by both modes of a flow. */
const flowFields = {
	/** Expected `state` of the callback. */
	state: z.string().min(1),
	/** PKCE code verifier. */
	codeVerifier: z.string().min(1),
	/** Expected `nonce` of the ID token. */
	nonce: z.string().min(1),
	/** Expiry, in milliseconds since the epoch. */
	expiresAt: z.number().int().positive(),
};

/**
 * Sealed content of the flow cookie: a login (no user yet) or a linking,
 * bound to the user who started it.
 */
export const microsoftSignInFlowSchema = z.discriminatedUnion("mode", [
	z.strictObject({ ...flowFields, mode: z.literal("login"), userId: z.null() }),
	z.strictObject({
		...flowFields,
		mode: z.literal("link"),
		userId: z.number().int().positive(),
	}),
]);

/** A flow in progress. */
export type MicrosoftSignInFlow = z.infer<typeof microsoftSignInFlowSchema>;

/**
 * Codes of a failed flow, sent to the frontend as `?auth_error=<code>`.
 * Mirrors MICROSOFT_AUTH_ERROR_CODES of the shared contracts (checked by a
 * test), without the domain depending on the HTTP contracts.
 */
export type MicrosoftSignInErrorCode =
	| "MICROSOFT_INVALID_STATE"
	| "MICROSOFT_CANCELLED"
	| "MICROSOFT_PROVIDER_ERROR"
	| "MICROSOFT_LOGIN_REFUSED"
	| "MICROSOFT_ACCOUNT_ALREADY_LINKED"
	| "MICROSOFT_LINK_ALREADY_EXISTS"
	| "MICROSOFT_LINK_REFUSED";

/**
 * A Microsoft flow that ended without a session or a link. `code` is what
 * the user's browser receives; `reason` (internal) is only written to the
 * audit trail, so the client never learns, for instance, whether an email
 * exists.
 */
export class MicrosoftSignInError extends Error {
	constructor(
		readonly code: MicrosoftSignInErrorCode,
		readonly reason: string,
	) {
		super(`Microsoft sign-in failed: ${code} (${reason})`);
		this.name = "MicrosoftSignInError";
	}
}
