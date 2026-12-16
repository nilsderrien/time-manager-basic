/**
 * Composition root: the only place where the infrastructure adapters
 * (Sequelize repositories, scrypt, JWT, node:crypto) are plugged into the
 * use cases.
 *
 * Tests can call `createApp` with their own dependencies to replace any
 * adapter with a fake, without touching the HTTP layer.
 */
import { randomUUID } from "node:crypto";
import { getJwtSecret, loadSessionConfig } from "./config/auth.js";
import type { RefreshCookieConfig } from "./controllers/refresh-cookie.js";
import { systemClock } from "./domain/services/clock.js";
import { createJwtTokenIssuer } from "./infrastructure/security/jwt-token-issuer.js";
import { cryptoOpaqueTokenGenerator } from "./infrastructure/security/opaque-token.js";
import { scryptPasswordHasher } from "./infrastructure/security/password.js";
import { SequelizeAuditLogRepository } from "./infrastructure/sequelize/repositories/sequelize-audit-log.repository.js";
import { SequelizeRefreshTokenRepository } from "./infrastructure/sequelize/repositories/sequelize-refresh-token.repository.js";
import { SequelizeUserRepository } from "./infrastructure/sequelize/repositories/sequelize-user.repository.js";
import { sequelize } from "./infrastructure/sequelize/sequelize.js";
import { SequelizeTransactionManager } from "./infrastructure/sequelize/transaction-manager.js";
import { ChangePasswordCommand } from "./usecases/commands/change-password.command.js";
import { LoginCommand } from "./usecases/commands/login.command.js";
import { LogoutCommand } from "./usecases/commands/logout.command.js";
import { LogoutAllCommand } from "./usecases/commands/logout-all.command.js";
import { RefreshSessionCommand } from "./usecases/commands/refresh-session.command.js";
import { AuthenticateAccessTokenQuery } from "./usecases/queries/authenticate-access-token.query.js";
import { ListActiveUsersQuery } from "./usecases/queries/list-active-users.query.js";
import { AuditService } from "./usecases/services/audit.service.js";
import { SessionIssuer } from "./usecases/services/session-issuer.service.js";

/** The use cases exposed to the HTTP layer. */
export interface AppDependencies {
	login: LoginCommand;
	/** Rotates the refresh token cookie (POST /api/auth/refresh). */
	refreshSession: RefreshSessionCommand;
	/** Revokes the session of the refresh cookie (POST /api/auth/logout). */
	logout: LogoutCommand;
	/** Revokes every session of a user (POST /api/auth/logout-all). */
	logoutAll: LogoutAllCommand;
	/** Replaces the password of the current user (PATCH /api/auth/password). */
	changePassword: ChangePasswordCommand;
	/** Resolves the user of an access token (used by requireAuth). */
	authenticate: AuthenticateAccessTokenQuery;
	listActiveUsers: ListActiveUsersQuery;
	/**
	 * Settings of the refresh token cookie. Not a use case, but it depends on
	 * the environment like the adapters, so it is wired here too.
	 */
	refreshCookie: RefreshCookieConfig;
}

/** Wires the production adapters into the use cases. */
export function createDependencies(): AppDependencies {
	// Session lifetimes (JWT_ACCESS_TTL...), already validated at startup.
	const session = loadSessionConfig();
	const users = new SequelizeUserRepository();
	const tokens = createJwtTokenIssuer(
		() => getJwtSecret(),
		session.accessTokenTtlSeconds,
	);
	const audit = new AuditService(new SequelizeAuditLogRepository());
	const refreshTokens = new SequelizeRefreshTokenRepository();
	const transactions = new SequelizeTransactionManager(sequelize);
	// Issues the access + refresh token pair of the login and the refresh.
	const sessions = new SessionIssuer({
		tokens,
		refreshTokens,
		opaqueTokens: cryptoOpaqueTokenGenerator,
		clock: systemClock,
		refreshTokenTtlSeconds: session.refreshTokenTtlSeconds,
		newFamilyId: randomUUID,
	});

	return {
		login: new LoginCommand({
			users,
			passwords: scryptPasswordHasher,
			sessions,
			audit,
		}),
		refreshSession: new RefreshSessionCommand({
			refreshTokens,
			opaqueTokens: cryptoOpaqueTokenGenerator,
			users,
			sessions,
			transactions,
			clock: systemClock,
			audit,
		}),
		logout: new LogoutCommand({
			refreshTokens,
			opaqueTokens: cryptoOpaqueTokenGenerator,
			clock: systemClock,
			audit,
		}),
		logoutAll: new LogoutAllCommand({
			refreshTokens,
			clock: systemClock,
			audit,
		}),
		changePassword: new ChangePasswordCommand({
			users,
			passwords: scryptPasswordHasher,
			refreshTokens,
			opaqueTokens: cryptoOpaqueTokenGenerator,
			transactions,
			clock: systemClock,
			audit,
		}),
		authenticate: new AuthenticateAccessTokenQuery({ tokens, users }),
		listActiveUsers: new ListActiveUsersQuery(users),
		refreshCookie: { secure: session.refreshCookieSecure },
	};
}
