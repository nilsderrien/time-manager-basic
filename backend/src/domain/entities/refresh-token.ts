/**
 * Domain view of the refresh tokens (backend plan D6, KAN-36).
 *
 * A refresh token is an opaque random value handed to the client in an
 * httpOnly cookie; only its SHA-256 hash is stored. Tokens are grouped in
 * families: a login starts a family, every refresh revokes the presented
 * token, links it to its successor (`replaced_by_id`) and issues the next
 * token of the same family. Presenting a token that was already replaced
 * is a reuse: the whole family is revoked.
 */

/** A stored refresh token (never with its hash outside the repository). */
export interface StoredRefreshToken {
	id: number;
	user_id: number;
	/** Session the token belongs to (one family per login). */
	family_id: string;
	expires_at: Date;
	/** When the token was revoked (rotation, logout...), null while usable. */
	revoked_at: Date | null;
	/** Successor issued when the token was rotated, null otherwise. */
	replaced_by_id: number | null;
}

/** A refresh token to insert. */
export interface NewRefreshToken {
	user_id: number;
	/** SHA-256 hash of the opaque token, never the token itself. */
	token_hash: string;
	family_id: string;
	expires_at: Date;
}
