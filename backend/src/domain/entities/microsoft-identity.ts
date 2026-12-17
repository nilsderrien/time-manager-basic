/**
 * Domain view of a Microsoft identity (KAN-38): the verified claims of a
 * Microsoft ID token that the sign-in needs, and the rules deciding how
 * that identity maps to a Time Manager account.
 *
 * Two rules are security-critical:
 * - the provider identity stored in `oauth_accounts` is the pair
 *   (tenant id `tid`, object id `oid`): `oid` is stable for a user within
 *   a tenant and is never reassigned, unlike the email or the UPN, which
 *   an administrator (or the user, for a personal account) can change;
 * - an email is only trusted to auto-link an existing account when
 *   Microsoft vouches for it (see `trustedMicrosoftEmail`). Otherwise any
 *   tenant administrator could create a user with someone else's email and
 *   take over that person's Time Manager account.
 */

/** Value of `oauth_accounts.provider` for Microsoft identities. */
export const MICROSOFT_PROVIDER = "microsoft";

/**
 * Tenant id of the personal Microsoft accounts (outlook.com, hotmail.com,
 * live.com...). Microsoft owns these mailboxes, so their email is verified.
 */
export const MICROSOFT_CONSUMER_TENANT_ID =
	"9188040d-6c67-4c5b-b112-36a304b66dad";

/** The claims of a verified Microsoft ID token used by the sign-in. */
export interface MicrosoftIdentity {
	/** `tid`: the tenant (directory) the account belongs to, a GUID. */
	tenantId: string;
	/** `oid` (or `sub` when `oid` is missing): stable id of the user. */
	objectId: string;
	/** `email` optional claim, null when absent or empty. */
	email: string | null;
	/**
	 * `xms_edov` optional claim ("email domain owner verified"): true when
	 * the tenant has verified ownership of the domain of `email`.
	 */
	emailDomainOwnerVerified: boolean;
}

/**
 * Builds the `provider_user_id` stored for an identity: "<tid>:<oid>".
 * The tenant is part of it so two tenants can never collide, whatever the
 * provider returns as object id.
 */
export function microsoftProviderUserId(identity: MicrosoftIdentity): string {
	return `${identity.tenantId.toLowerCase()}:${identity.objectId.toLowerCase()}`;
}

/**
 * Returns the email of `identity` when it can be trusted to find an
 * existing account, otherwise null.
 *
 * Trusted means: the `email` claim is present and either the account is a
 * personal Microsoft account (Microsoft owns the mailbox) or the tenant has
 * proven it owns the email domain (`xms_edov` true). A work account of a
 * tenant without that proof can carry any email typed by its administrator,
 * so it is never trusted: such a user must link his account explicitly
 * (GET /api/auth/microsoft/link) after a password login.
 */
export function trustedMicrosoftEmail(
	identity: MicrosoftIdentity,
): string | null {
	const email = identity.email?.trim();
	if (!email) return null;
	const personal =
		identity.tenantId.toLowerCase() === MICROSOFT_CONSUMER_TENANT_ID;
	return personal || identity.emailDomainOwnerVerified ? email : null;
}

/**
 * Why the email of an identity was not trusted (audit only, never sent to
 * the client): no email at all, or an email the tenant does not vouch for.
 */
export function untrustedEmailReason(
	identity: MicrosoftIdentity,
): "missing_email" | "unverified_email" {
	return identity.email?.trim() ? "unverified_email" : "missing_email";
}
