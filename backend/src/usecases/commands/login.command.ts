/**
 * Command use case: authenticates a user with an email and a password and
 * issues an access token.
 *
 * Security properties kept from the original controller:
 * - the password is always verified, even for an unknown email, so the
 *   response time does not reveal whether an account exists;
 * - the error is the same generic 401 for an unknown email, a wrong password,
 *   an inactive account or an account without password.
 *
 * Every attempt is written to the audit trail (D12): success and failure
 * alike, so both paths cost one insert and keep similar response times. The
 * attempted email and the password are never recorded.
 *
 * A successful login starts a new session (backend plan D6): a short-lived
 * access token plus a refresh token of a new family, issued by the
 * SessionIssuer. The HTTP layer puts the refresh token in its cookie.
 */
import { AUDIT_ACTIONS, type AuditTrail } from "../../domain/audit.js";
import type { SessionUser } from "../../domain/entities/user.js";
import { UnauthorizedError } from "../../domain/errors.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { PasswordHasher } from "../../domain/services/password-hasher.js";
import type {
	IssuedSession,
	SessionIssuer,
} from "../services/session-issuer.service.js";

/** Input of the login command (already validated by the HTTP layer). */
export interface LoginInput {
	email: string;
	password: string;
}

/** Result of a successful login: the new session and its tokens. */
export type LoginResult = IssuedSession;

/** Collaborators injected into the login command. */
export interface LoginDependencies {
	users: UserRepository;
	passwords: PasswordHasher;
	sessions: SessionIssuer;
	audit: AuditTrail;
}

export class LoginCommand {
	constructor(private readonly dependencies: LoginDependencies) {}

	/**
	 * Runs the login.
	 *
	 * @throws UnauthorizedError INVALID_CREDENTIALS when the credentials are
	 *   wrong (same error whatever the reason).
	 */
	async execute(input: LoginInput): Promise<LoginResult> {
		const { users, passwords, sessions, audit } = this.dependencies;
		const user = await users.findActiveCredentialsByEmail(input.email);
		// Always run the hash, even without a user (constant time).
		const valid = await passwords.verify(
			input.password,
			user?.passwordHash ?? null,
		);

		if (!user || !valid) {
			await audit.record({
				action: AUDIT_ACTIONS.loginFailed,
				gravity: "medium",
				message: "Échec de connexion",
				// Internal journal only: the client always gets the same error.
				reason: user ? "invalid_password" : "unknown_or_inactive_account",
				targetType: user ? "user" : null,
				targetId: user?.id ?? null,
			});
			throw new UnauthorizedError("Email ou mot de passe incorrect", {
				code: "INVALID_CREDENTIALS",
			});
		}

		// Strip the password hash: only the identity leaves the use case.
		const { passwordHash: _passwordHash, ...identity } = user;
		const sessionUser: SessionUser = identity;
		const session = await sessions.issue(sessionUser);
		await audit.record({
			action: AUDIT_ACTIONS.loginSucceeded,
			message: "Connexion réussie",
			actorUserId: user.id,
			targetType: "user",
			targetId: user.id,
		});
		return session;
	}
}
