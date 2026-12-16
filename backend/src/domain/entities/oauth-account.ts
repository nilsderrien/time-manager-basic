/**
 * Domain view of the external identities linked to a user, stored in
 * `oauth_accounts` (KAN-38). Only the provider name and the provider's
 * user identifier are kept: never an OAuth access, refresh or ID token.
 */

/** A stored link between a user and an external identity. */
export interface OAuthAccountLink {
	id: number;
	user_id: number;
	/** Identity provider, e.g. "microsoft" (see MICROSOFT_PROVIDER). */
	provider: string;
	/** Stable identifier of the user at the provider (unique per provider). */
	provider_user_id: string;
	created_at: Date;
}

/** A link to insert. */
export interface NewOAuthAccountLink {
	user_id: number;
	provider: string;
	provider_user_id: string;
}
