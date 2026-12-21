/**
 * Domain view of the password reset tokens (KAN-99) stored in
 * `password_reset_tokens`.
 *
 * A reset token is an opaque random value (256 bits, see the
 * OpaqueTokenGenerator port) sent to the user by email; only its SHA-256
 * hash is stored. A token is single-use and short-lived, and it carries a
 * `failed_attempts` counter: see MAX_RESET_TOKEN_FAILED_ATTEMPTS for what
 * is counted and why.
 *
 * The same table also holds the account invitation tokens of Phase 4
 * (`purpose = "invitation"`, backend plan D5); the reset route only accepts
 * `purpose = "reset"`.
 */

/** Purposes allowed by the `password_reset_tokens_purpose_check` constraint. */
export const PASSWORD_TOKEN_PURPOSES = ["reset", "invitation"] as const;

/** Why a token was issued: a forgotten password or a new account. */
export type PasswordTokenPurpose = (typeof PASSWORD_TOKEN_PURPOSES)[number];

/** Lifetime of a reset token: 30 minutes (backend plan, KAN-99). */
export const RESET_TOKEN_TTL_SECONDS = 30 * 60;

/**
 * Number of failed attempts after which a reset token is revoked.
 *
 * What counts as a failed attempt: a request presenting a token that is
 * still usable (known, purpose "reset", not used, not revoked, not
 * expired) but whose body is rejected by the validation: new password
 * breaking the policy (the usual case), missing, or unexpected fields.
 * After this many rejections the token is revoked and the user must ask
 * for a new one.
 *
 * Why only those: an unknown token matches no row, so there is nothing to
 * count it on (and with 256 random bits it cannot be guessed anyway); a
 * dead token (expired, used, revoked) is already refused. Counting the
 * rejections of a live token bounds how long a leaked link (shared screen,
 * forwarded email, proxy log) can be played with, and stops a client from
 * hammering the route with the same token.
 */
export const MAX_RESET_TOKEN_FAILED_ATTEMPTS = 5;

/** A stored password reset token (never with its hash outside the repository). */
export interface StoredPasswordResetToken {
	id: number;
	user_id: number;
	purpose: PasswordTokenPurpose;
	expires_at: Date;
	/** When the token was consumed, null while unused. */
	used_at: Date | null;
	/** When the token was invalidated (new request, too many failures...). */
	revoked_at: Date | null;
	/** Rejected attempts made with this token (see the constant above). */
	failed_attempts: number;
}

/** A password reset token to insert. */
export interface NewPasswordResetToken {
	user_id: number;
	/** SHA-256 hash of the opaque token, never the token itself. */
	token_hash: string;
	purpose: PasswordTokenPurpose;
	expires_at: Date;
}

/** Why a presented reset token cannot be used (internal, never returned). */
export type ResetTokenRejection =
	| "wrong_purpose"
	| "used"
	| "revoked"
	| "too_many_attempts"
	| "expired";

/**
 * Tells whether `token` can still reset a password at `now`.
 *
 * @returns null when the token is usable, otherwise the reason it is not.
 *   The reason is only written to the audit trail: the client always gets
 *   the same generic error.
 */
export function resetTokenRejection(
	token: StoredPasswordResetToken,
	now: Date,
): ResetTokenRejection | null {
	if (token.purpose !== "reset") return "wrong_purpose";
	if (token.used_at !== null) return "used";
	if (token.revoked_at !== null) return "revoked";
	// Normally revoked when the limit is reached; checked too in case a row
	// was updated by hand.
	if (token.failed_attempts >= MAX_RESET_TOKEN_FAILED_ATTEMPTS) {
		return "too_many_attempts";
	}
	// Expired from the very instant expires_at is reached.
	if (token.expires_at.getTime() <= now.getTime()) return "expired";
	return null;
}
