/**
 * Composition root: the only place where the infrastructure adapters
 * (Sequelize repositories, scrypt, JWT) are plugged into the use cases.
 *
 * Tests can call `createApp` with their own dependencies to replace any
 * adapter with a fake, without touching the HTTP layer.
 */
import { getJwtSecret, loadSessionConfig } from "./config/auth.js";
import { createJwtTokenIssuer } from "./infrastructure/security/jwt-token-issuer.js";
import { scryptPasswordHasher } from "./infrastructure/security/password.js";
import { SequelizeAuditLogRepository } from "./infrastructure/sequelize/repositories/sequelize-audit-log.repository.js";
import { SequelizeUserRepository } from "./infrastructure/sequelize/repositories/sequelize-user.repository.js";
import { LoginCommand } from "./usecases/commands/login.command.js";
import { AuthenticateAccessTokenQuery } from "./usecases/queries/authenticate-access-token.query.js";
import { ListActiveUsersQuery } from "./usecases/queries/list-active-users.query.js";
import { AuditService } from "./usecases/services/audit.service.js";

/** The use cases exposed to the HTTP layer. */
export interface AppDependencies {
	login: LoginCommand;
	/** Resolves the user of an access token (used by requireAuth). */
	authenticate: AuthenticateAccessTokenQuery;
	listActiveUsers: ListActiveUsersQuery;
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

	return {
		login: new LoginCommand({
			users,
			passwords: scryptPasswordHasher,
			tokens,
			audit,
		}),
		authenticate: new AuthenticateAccessTokenQuery({ tokens, users }),
		listActiveUsers: new ListActiveUsersQuery(users),
	};
}
