/**
 * Command use case: the Microsoft callback (KAN-38,
 * `GET /api/auth/microsoft/callback`). Ends the flow started by
 * StartMicrosoftSignInCommand.
 *
 * 1. The sealed flow (cookie) must open, be well formed and not expired,
 *    and the `state` of the callback must equal the one it holds: this
 *    binds the callback to the browser that started the flow (login CSRF).
 * 2. The provider redeems the code with the PKCE verifier and validates the
 *    ID token (nonce included). A cancellation on the Microsoft page and
 *    any provider error end the flow here.
 * 3. Login mode: no account is ever created (no public sign-up).
 *    - The Microsoft identity (tid + oid) is already linked: that user is
 *      signed in if still active.
 *    - Otherwise, the email is used ONLY when Microsoft vouches for it
 *      (trustedMicrosoftEmail: personal account, or `xms_edov` true). It
 *      must match an active user, case-insensitively, who has no other
 *      Microsoft account linked: the link is then created and the user
 *      signed in, in one transaction.
 *    - Every other case is the same MICROSOFT_LOGIN_REFUSED, so the
 *      browser never learns whether an email exists.
 *    The session is the same as a password login (SessionIssuer): a
 *    must_change_password user gets it too, and requireAuth then restricts
 *    him as usual.
 * 4. Link mode: the Microsoft identity is linked to the user who started
 *    the flow (no email check: he proved both identities), unless it
 *    already belongs to someone else or he already has another one.
 *
 * Every outcome is audited; the internal reason only goes to the audit
 * trail. Microsoft tokens are never stored (the provider drops them).
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import {
	MICROSOFT_PROVIDER,
	type MicrosoftIdentity,
	microsoftProviderUserId,
	trustedMicrosoftEmail,
	untrustedEmailReason,
} from "../../domain/entities/microsoft-identity.js";
import {
	MicrosoftSignInError,
	type MicrosoftSignInErrorCode,
	type MicrosoftSignInFlow,
	microsoftSignInFlowSchema,
} from "../../domain/entities/microsoft-sign-in-flow.js";
import type { SessionUser } from "../../domain/entities/user.js";
import type { OAuthAccountRepository } from "../../domain/repositories/oauth-account.repository.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { Clock } from "../../domain/services/clock.js";
import {
	type MicrosoftIdentityProvider,
	MicrosoftProviderError,
} from "../../domain/services/microsoft-identity-provider.js";
import type { SecretBox } from "../../domain/services/secret-box.js";
import type { TransactionManager } from "../../domain/transaction.js";
import type {
	IssuedSession,
	SessionIssuer,
} from "../services/session-issuer.service.js";

/** Input of the callback. */
export interface CompleteMicrosoftSignInInput {
	/** Value of the flow cookie, null when the browser sent none. */
	sealedFlow: string | null;
	/** Query parameters of the callback (code, state, error...). */
	params: URLSearchParams;
}

/** Outcome of a successful callback. */
export type CompleteMicrosoftSignInResult =
	| { mode: "login"; session: IssuedSession }
	| { mode: "link"; userId: number };

/** Collaborators injected into the command. */
export interface CompleteMicrosoftSignInDependencies {
	provider: MicrosoftIdentityProvider;
	flowBox: SecretBox;
	users: UserRepository;
	oauthAccounts: OAuthAccountRepository;
	sessions: SessionIssuer;
	transactions: TransactionManager;
	clock: Clock;
	audit: AuditTrail;
}

/** A refusal before it is audited: code, reason and the user concerned. */
interface Refusal {
	code: MicrosoftSignInErrorCode;
	reason: string;
	userId?: number | null;
}

export class CompleteMicrosoftSignInCommand {
	constructor(
		private readonly dependencies: CompleteMicrosoftSignInDependencies,
	) {}

	/**
	 * Completes the flow.
	 *
	 * @throws MicrosoftSignInError for every expected failure (already
	 *   audited); any other error is unexpected (database down...).
	 */
	async execute(
		input: CompleteMicrosoftSignInInput,
	): Promise<CompleteMicrosoftSignInResult> {
		const flow = this.openFlow(input.sealedFlow);
		if (!flow.ok) {
			return this.refuse("login", {
				code: "MICROSOFT_INVALID_STATE",
				reason: flow.reason,
			});
		}
		const { mode } = flow.value;
		if (input.params.get("state") !== flow.value.state) {
			return this.refuse(mode, {
				code: "MICROSOFT_INVALID_STATE",
				reason: "state_mismatch",
				userId: flow.value.userId,
			});
		}

		let identity: MicrosoftIdentity;
		try {
			identity = await this.dependencies.provider.exchangeCallback({
				params: input.params,
				state: flow.value.state,
				codeVerifier: flow.value.codeVerifier,
				nonce: flow.value.nonce,
			});
		} catch (error) {
			if (!(error instanceof MicrosoftProviderError)) throw error;
			return this.refuse(mode, {
				code: error.cancelled
					? "MICROSOFT_CANCELLED"
					: "MICROSOFT_PROVIDER_ERROR",
				reason: error.reason,
				userId: flow.value.userId,
			});
		}

		if (flow.value.mode === "link") {
			return this.link(flow.value.userId, identity);
		}
		return this.login(identity);
	}

	/** Opens and validates the sealed flow. */
	private openFlow(
		sealed: string | null,
	): { ok: true; value: MicrosoftSignInFlow } | { ok: false; reason: string } {
		if (!sealed) return { ok: false, reason: "missing_flow" };
		const plaintext = this.dependencies.flowBox.open(sealed);
		if (plaintext === null) return { ok: false, reason: "invalid_flow" };
		let parsed: ReturnType<typeof microsoftSignInFlowSchema.safeParse>;
		try {
			parsed = microsoftSignInFlowSchema.safeParse(JSON.parse(plaintext));
		} catch {
			return { ok: false, reason: "invalid_flow" };
		}
		// The schema also requires a user id for a linking, none for a login.
		if (!parsed.success) return { ok: false, reason: "invalid_flow" };
		if (parsed.data.expiresAt <= this.dependencies.clock().getTime()) {
			return { ok: false, reason: "expired_flow" };
		}
		return { ok: true, value: parsed.data };
	}

	/** Login mode: signs in the user linked to, or matching, the identity. */
	private async login(
		identity: MicrosoftIdentity,
	): Promise<CompleteMicrosoftSignInResult> {
		const { users, oauthAccounts, sessions, transactions, audit } =
			this.dependencies;
		const providerUserId = microsoftProviderUserId(identity);
		const refused = (reason: string, userId: number | null = null) =>
			this.refuse("login", {
				code: "MICROSOFT_LOGIN_REFUSED",
				reason,
				userId,
			});

		// 1. Identity already linked: that user, if still active.
		const link = await oauthAccounts.findByProviderUserId(
			MICROSOFT_PROVIDER,
			providerUserId,
		);
		if (link) {
			const user = await users.findActiveSessionUserById(link.user_id);
			if (!user) return refused("inactive_user", link.user_id);
			const session = await sessions.issue(user);
			await this.auditLogin(user, false);
			return { mode: "login", session };
		}

		// 2. Not linked: auto-link by email, only when Microsoft vouches for it.
		const email = trustedMicrosoftEmail(identity);
		if (!email) return refused(untrustedEmailReason(identity));
		const credentials = await users.findActiveCredentialsByEmail(email);
		if (!credentials) return refused("unknown_or_inactive_account");
		// The password hash never leaves the domain.
		const { passwordHash: _passwordHash, ...user } = credentials;
		if (await oauthAccounts.findByUser(user.id, MICROSOFT_PROVIDER)) {
			// The user linked another Microsoft account: never replace it here.
			return refused("user_has_another_microsoft_account", user.id);
		}

		// Link, session and audit together: all or nothing.
		const session = await transactions.run(async (transaction) => {
			const created = await oauthAccounts.create(
				{
					user_id: user.id,
					provider: MICROSOFT_PROVIDER,
					provider_user_id: providerUserId,
				},
				{ transaction },
			);
			// Linked by a concurrent request in the meantime.
			if (!created) return null;
			await audit.record(
				{
					action: AUDIT_ACTIONS.microsoftLinked,
					message: "Compte Microsoft lié par email vérifié",
					actorUserId: user.id,
					targetType: "user",
					targetId: user.id,
					changes: { provider: MICROSOFT_PROVIDER, method: "verified_email" },
				},
				{ transaction },
			);
			return sessions.issue(user, { transaction });
		});
		if (!session) return refused("identity_linked_concurrently", user.id);
		await this.auditLogin(user, true);
		return { mode: "login", session };
	}

	/** Link mode: links the identity to the user who started the flow. */
	private async link(
		userId: number,
		identity: MicrosoftIdentity,
	): Promise<CompleteMicrosoftSignInResult> {
		const { users, oauthAccounts, audit } = this.dependencies;
		const providerUserId = microsoftProviderUserId(identity);
		const refused = (code: MicrosoftSignInErrorCode, reason: string) =>
			this.refuse("link", { code, reason, userId });

		const user = await users.findActiveSessionUserById(userId);
		if (!user) return refused("MICROSOFT_LINK_REFUSED", "inactive_user");

		const existing = await oauthAccounts.findByProviderUserId(
			MICROSOFT_PROVIDER,
			providerUserId,
		);
		// Linking the same account twice is harmless: nothing to do.
		if (existing?.user_id === user.id) return { mode: "link", userId };
		if (existing) {
			return refused(
				"MICROSOFT_ACCOUNT_ALREADY_LINKED",
				"linked_to_another_user",
			);
		}
		if (await oauthAccounts.findByUser(user.id, MICROSOFT_PROVIDER)) {
			return refused(
				"MICROSOFT_LINK_ALREADY_EXISTS",
				"user_has_another_microsoft_account",
			);
		}
		const created = await oauthAccounts.create({
			user_id: user.id,
			provider: MICROSOFT_PROVIDER,
			provider_user_id: providerUserId,
		});
		if (!created) {
			return refused(
				"MICROSOFT_ACCOUNT_ALREADY_LINKED",
				"identity_linked_concurrently",
			);
		}
		await audit.record({
			action: AUDIT_ACTIONS.microsoftLinked,
			message: "Compte Microsoft lié",
			actorUserId: user.id,
			targetType: "user",
			targetId: user.id,
			changes: { provider: MICROSOFT_PROVIDER, method: "explicit" },
		});
		return { mode: "link", userId };
	}

	/** Audits a successful Microsoft login. */
	private auditLogin(user: SessionUser, linkedNow: boolean): Promise<void> {
		return this.dependencies.audit.record({
			action: AUDIT_ACTIONS.microsoftLoginSucceeded,
			message: "Connexion Microsoft réussie",
			actorUserId: user.id,
			targetType: "user",
			targetId: user.id,
			changes: { provider: MICROSOFT_PROVIDER, linked_now: linkedNow },
		});
	}

	/** Audits a refusal, then throws it as a MicrosoftSignInError. */
	private async refuse(
		mode: MicrosoftSignInFlow["mode"],
		{ code, reason, userId = null }: Refusal,
	): Promise<never> {
		await this.dependencies.audit.record({
			action:
				mode === "link"
					? AUDIT_ACTIONS.microsoftLinkFailed
					: AUDIT_ACTIONS.microsoftLoginFailed,
			gravity: "medium",
			message:
				mode === "link"
					? "Échec de la liaison du compte Microsoft"
					: "Échec de connexion Microsoft",
			// Internal journal only: the browser gets the generic code.
			reason,
			actorUserId: mode === "link" ? userId : null,
			targetType: userId === null ? null : "user",
			targetId: userId,
		});
		throw new MicrosoftSignInError(code, reason);
	}
}
