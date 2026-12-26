/**
 * In-memory application dependencies for the HTTP tests that run without a
 * database: `createFakeDependencies()` returns a complete AppDependencies
 * whose use cases work on fakes, and any of them can be overridden.
 *
 * Authentication is faked too: the access token `fakeTokenFor(role)`
 * authenticates the matching user of FAKE_USERS, any other token is
 * rejected, so routes protected by `requireAuth` / `requireRole` can be
 * exercised without signing real JWTs.
 */
import type { AppDependencies } from "../../src/composition-root.js";
import type { SessionUser, UserRole } from "../../src/domain/entities/user.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import { InMemoryPasswordResetNotifier } from "../../src/infrastructure/notifications/in-memory-password-reset-notifier.js";
import { InMemoryTemporaryPasswordNotifier } from "../../src/infrastructure/notifications/in-memory-temporary-password-notifier.js";
import { ActivateUserCommand } from "../../src/usecases/commands/activate-user.command.js";
import { ChangePasswordCommand } from "../../src/usecases/commands/change-password.command.js";
import { CreateUserCommand } from "../../src/usecases/commands/create-user.command.js";
import { DeactivateUserCommand } from "../../src/usecases/commands/deactivate-user.command.js";
import { DeleteOwnAccountCommand } from "../../src/usecases/commands/delete-own-account.command.js";
import { LoginCommand } from "../../src/usecases/commands/login.command.js";
import { LogoutCommand } from "../../src/usecases/commands/logout.command.js";
import { LogoutAllCommand } from "../../src/usecases/commands/logout-all.command.js";
import { RefreshSessionCommand } from "../../src/usecases/commands/refresh-session.command.js";
import { RequestPasswordResetCommand } from "../../src/usecases/commands/request-password-reset.command.js";
import { ResetPasswordCommand } from "../../src/usecases/commands/reset-password.command.js";
import { UpdateOwnProfileCommand } from "../../src/usecases/commands/update-own-profile.command.js";
import { UpdateUserCommand } from "../../src/usecases/commands/update-user.command.js";
import { AuthenticateAccessTokenQuery } from "../../src/usecases/queries/authenticate-access-token.query.js";
import { GetUserQuery } from "../../src/usecases/queries/get-user.query.js";
import { ListUsersQuery } from "../../src/usecases/queries/list-users.query.js";
import { fakeAccountDeletion, fakeTeamsUseCases } from "./fake-teams.js";
import { memoryOAuthAccountRepository } from "./memory-oauth-accounts.js";
import { memoryResetTokenRepository } from "./memory-reset-tokens.js";
import {
	createMemorySessions,
	immediateTransactions,
} from "./memory-sessions.js";

/** One active user per role, known by the fake repositories. */
export const FAKE_USERS: Record<UserRole, SessionUser> = {
	admin: {
		id: 1,
		first_name: "Ada",
		last_name: "Admin",
		email: "admin@test.local",
		role: "admin",
		must_change_password: false,
	},
	manager: {
		id: 2,
		first_name: "Max",
		last_name: "Manager",
		email: "manager@test.local",
		role: "manager",
		must_change_password: false,
	},
	employee: {
		id: 3,
		first_name: "Eve",
		last_name: "Employee",
		email: "employee@test.local",
		role: "employee",
		must_change_password: false,
	},
};

/** Access token accepted by the fake authentication for `role`. */
export function fakeTokenFor(role: UserRole): string {
	return `fake-token-${role}`;
}

/** Repository fake knowing FAKE_USERS (no credentials: logins fail). */
export function fakeUserRepository(): UserRepository {
	const users = Object.values(FAKE_USERS);
	return {
		findActiveCredentialsByEmail: async () => null,
		findActiveSessionUserById: async (id) =>
			users.find((user) => user.id === id) ?? null,
		findActiveCredentialsById: async () => null,
		updatePassword: async () => {},
		listRecords: async () => ({ rows: [], total: 0 }),
		findRecordById: async () => null,
		findLedTeamIds: async () => [],
		createRecord: async (input) => ({
			...input,
			id: 999,
			is_active: true,
			must_change_password: true,
			created_at: new Date(0),
			updated_at: new Date(0),
		}),
		lockActiveAdminIds: async () => [],
		anonymizeRecord: async () => {},
		updateRecord: async () => null,
	};
}

/** Builds fake dependencies, replacing the given use cases. */
export function createFakeDependencies(
	overrides: Partial<AppDependencies> = {},
): AppDependencies {
	const users = fakeUserRepository();
	// In-memory refresh tokens: the session routes work without a database.
	const { sessions, refreshTokens, opaqueTokens, time } =
		createMemorySessions();
	// In-memory reset tokens: the forgot / reset routes work without a database.
	const resetTokens = memoryResetTokenRepository();
	const tokens = {
		verifyAccessToken: (token: string) => {
			const user = Object.values(FAKE_USERS).find(
				(candidate) => fakeTokenFor(candidate.role) === token,
			);
			return user ? { userId: user.id, role: user.role } : null;
		},
	};

	return {
		login: new LoginCommand({
			users,
			passwords: { hash: async () => "hash", verify: async () => false },
			sessions,
			audit: { record: async () => {} },
		}),
		refreshSession: new RefreshSessionCommand({
			refreshTokens,
			opaqueTokens,
			users,
			sessions,
			transactions: immediateTransactions,
			clock: time.clock,
			audit: { record: async () => {} },
		}),
		logout: new LogoutCommand({
			refreshTokens,
			opaqueTokens,
			clock: time.clock,
			audit: { record: async () => {} },
		}),
		logoutAll: new LogoutAllCommand({
			refreshTokens,
			clock: time.clock,
			audit: { record: async () => {} },
		}),
		changePassword: new ChangePasswordCommand({
			users,
			passwords: { hash: async () => "hash", verify: async () => false },
			refreshTokens,
			opaqueTokens,
			transactions: immediateTransactions,
			clock: time.clock,
			audit: { record: async () => {} },
		}),
		requestPasswordReset: new RequestPasswordResetCommand({
			users,
			resetTokens,
			opaqueTokens,
			notifier: new InMemoryPasswordResetNotifier(),
			transactions: immediateTransactions,
			clock: time.clock,
			audit: { record: async () => {} },
		}),
		resetPassword: new ResetPasswordCommand({
			users,
			passwords: { hash: async () => "hash", verify: async () => false },
			resetTokens,
			refreshTokens,
			opaqueTokens,
			transactions: immediateTransactions,
			clock: time.clock,
			audit: { record: async () => {} },
		}),
		// Microsoft sign-in disabled: its routes answer 503 OAUTH_NOT_CONFIGURED.
		microsoft: null,
		frontendUrl: "http://localhost/",
		authenticate: new AuthenticateAccessTokenQuery({ tokens, users }),
		users: {
			listUsers: new ListUsersQuery(users),
			getUser: new GetUserQuery(users),
			createUser: new CreateUserCommand({
				users,
				passwords: { hash: async () => "hash", verify: async () => false },
				opaqueTokens,
				notifier: new InMemoryTemporaryPasswordNotifier(),
				transactions: immediateTransactions,
				audit: { record: async () => {} },
			}),
			updateUser: new UpdateUserCommand({
				users,
				transactions: immediateTransactions,
				audit: { record: async () => {} },
			}),
			activateUser: new ActivateUserCommand({
				users,
				transactions: immediateTransactions,
				audit: { record: async () => {} },
			}),
			updateOwnProfile: new UpdateOwnProfileCommand({
				users,
				transactions: immediateTransactions,
				audit: { record: async () => {} },
			}),
			deleteOwnAccount: new DeleteOwnAccountCommand({
				users,
				...fakeAccountDeletion(users),
				oauthAccounts: memoryOAuthAccountRepository(),
				refreshTokens,
				transactions: immediateTransactions,
				clock: time.clock,
				audit: { record: async () => {} },
			}),
			getAccountHandover: fakeAccountDeletion(users).handover,
			deactivateUser: new DeactivateUserCommand({
				users,
				refreshTokens,
				transactions: immediateTransactions,
				clock: time.clock,
				audit: { record: async () => {} },
			}),
		},
		teams: fakeTeamsUseCases(users),
		refreshCookie: { secure: false },
		...overrides,
	};
}
