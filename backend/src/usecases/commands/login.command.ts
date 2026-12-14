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
 * Temporary contract (`{ token, role }`, 8h token): access and refresh tokens
 * arrive in Phase 3 of the backend plan.
 */
import type { UserRole } from "../../domain/entities/user.js";
import { UnauthorizedError } from "../../domain/errors.js";
import type { UserRepository } from "../../domain/repositories/user.repository.js";
import type { PasswordHasher } from "../../domain/services/password-hasher.js";
import type { TokenIssuer } from "../../domain/services/token-issuer.js";

/** Input of the login command (already validated by the HTTP layer). */
export interface LoginInput {
	email: string;
	password: string;
}

/** Result of a successful login. */
export interface LoginResult {
	token: string;
	role: UserRole;
}

/** Collaborators injected into the login command. */
export interface LoginDependencies {
	users: UserRepository;
	passwords: PasswordHasher;
	tokens: TokenIssuer;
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
		const { users, passwords, tokens } = this.dependencies;
		const user = await users.findActiveCredentialsByEmail(input.email);
		// Always run the hash, even without a user (constant time).
		const valid = await passwords.verify(
			input.password,
			user?.passwordHash ?? null,
		);

		if (!user || !valid) {
			throw new UnauthorizedError("Email ou mot de passe incorrect", {
				code: "INVALID_CREDENTIALS",
			});
		}

		const token = tokens.issueAccessToken({ userId: user.id, role: user.role });
		return { token, role: user.role };
	}
}
