/**
 * Composition root: the only place where the infrastructure adapters
 * (Sequelize repositories, scrypt, JWT, node:crypto) are plugged into the
 * use cases.
 *
 * Tests can call `createApp` with their own dependencies to replace any
 * adapter with a fake, without touching the HTTP layer, or call
 * `createDependencies` with a few adapters replaced (CreateDependenciesOptions).
 */
import { randomUUID } from "node:crypto";
import { getJwtSecret, loadSessionConfig } from "./config/auth.js";
import { logger } from "./config/logger.js";
import { loadMicrosoftSettings } from "./config/microsoft.js";
import type { MicrosoftAuthUseCases } from "./controllers/microsoft-auth.controller.js";
import type { RefreshCookieConfig } from "./controllers/refresh-cookie.js";
import type { TeamsUseCases } from "./controllers/teams.controller.js";
import type { UsersUseCases } from "./controllers/users.controller.js";
import { systemClock } from "./domain/services/clock.js";
import type { ManagerReplacementNotifier } from "./domain/services/manager-replacement-notifier.js";
import type { MicrosoftIdentityProvider } from "./domain/services/microsoft-identity-provider.js";
import type { PasswordResetNotifier } from "./domain/services/password-reset-notifier.js";
import type { TemporaryPasswordNotifier } from "./domain/services/temporary-password-notifier.js";
import { LoggingManagerReplacementNotifier } from "./infrastructure/notifications/logging-manager-replacement-notifier.js";
import { LoggingPasswordResetNotifier } from "./infrastructure/notifications/logging-password-reset-notifier.js";
import { LoggingTemporaryPasswordNotifier } from "./infrastructure/notifications/logging-temporary-password-notifier.js";
import { OpenIdMicrosoftIdentityProvider } from "./infrastructure/oauth/openid-microsoft-identity-provider.js";
import { createAesGcmSecretBox } from "./infrastructure/security/aes-gcm-secret-box.js";
import { createJwtTokenIssuer } from "./infrastructure/security/jwt-token-issuer.js";
import { cryptoOpaqueTokenGenerator } from "./infrastructure/security/opaque-token.js";
import { scryptPasswordHasher } from "./infrastructure/security/password.js";
import { SequelizeAuditLogRepository } from "./infrastructure/sequelize/repositories/sequelize-audit-log.repository.js";
import { SequelizeOAuthAccountRepository } from "./infrastructure/sequelize/repositories/sequelize-oauth-account.repository.js";
import { SequelizePasswordResetTokenRepository } from "./infrastructure/sequelize/repositories/sequelize-password-reset-token.repository.js";
import { SequelizeRefreshTokenRepository } from "./infrastructure/sequelize/repositories/sequelize-refresh-token.repository.js";
import { SequelizeTeamRepository } from "./infrastructure/sequelize/repositories/sequelize-team.repository.js";
import { SequelizeUserRepository } from "./infrastructure/sequelize/repositories/sequelize-user.repository.js";
import { sequelize } from "./infrastructure/sequelize/sequelize.js";
import { SequelizeTransactionManager } from "./infrastructure/sequelize/transaction-manager.js";
import { ActivateUserCommand } from "./usecases/commands/activate-user.command.js";
import { AddTeamMemberCommand } from "./usecases/commands/add-team-member.command.js";
import { ChangePasswordCommand } from "./usecases/commands/change-password.command.js";
import { ChangeTeamManagerCommand } from "./usecases/commands/change-team-manager.command.js";
import { CompleteMicrosoftSignInCommand } from "./usecases/commands/complete-microsoft-sign-in.command.js";
import { CreateTeamCommand } from "./usecases/commands/create-team.command.js";
import { CreateUserCommand } from "./usecases/commands/create-user.command.js";
import { DeactivateUserCommand } from "./usecases/commands/deactivate-user.command.js";
import { DeleteOwnAccountCommand } from "./usecases/commands/delete-own-account.command.js";
import { DeleteTeamCommand } from "./usecases/commands/delete-team.command.js";
import { LoginCommand } from "./usecases/commands/login.command.js";
import { LogoutCommand } from "./usecases/commands/logout.command.js";
import { LogoutAllCommand } from "./usecases/commands/logout-all.command.js";
import { RefreshSessionCommand } from "./usecases/commands/refresh-session.command.js";
import { RemoveTeamMemberCommand } from "./usecases/commands/remove-team-member.command.js";
import { RequestPasswordResetCommand } from "./usecases/commands/request-password-reset.command.js";
import { ResetPasswordCommand } from "./usecases/commands/reset-password.command.js";
import { StartMicrosoftSignInCommand } from "./usecases/commands/start-microsoft-sign-in.command.js";
import { UnlinkMicrosoftAccountCommand } from "./usecases/commands/unlink-microsoft-account.command.js";
import { UpdateOwnProfileCommand } from "./usecases/commands/update-own-profile.command.js";
import { UpdateTeamCommand } from "./usecases/commands/update-team.command.js";
import { UpdateUserCommand } from "./usecases/commands/update-user.command.js";
import { AuthenticateAccessTokenQuery } from "./usecases/queries/authenticate-access-token.query.js";
import { GetAccountHandoverQuery } from "./usecases/queries/get-account-handover.query.js";
import { GetTeamQuery } from "./usecases/queries/get-team.query.js";
import { GetUserQuery } from "./usecases/queries/get-user.query.js";
import { ListTeamCandidatesQuery } from "./usecases/queries/list-team-candidates.query.js";
import { ListTeamMembersQuery } from "./usecases/queries/list-team-members.query.js";
import { ListTeamsQuery } from "./usecases/queries/list-teams.query.js";
import { ListUsersQuery } from "./usecases/queries/list-users.query.js";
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
	/** Sends a reset link (POST /api/auth/password/forgot, KAN-99). */
	requestPasswordReset: RequestPasswordResetCommand;
	/** Sets a new password from a reset link (POST /api/auth/password/reset). */
	resetPassword: ResetPasswordCommand;
	/**
	 * Microsoft sign-in and account linking (KAN-38), null when the
	 * MICROSOFT_* variables are not set (its routes then answer 503).
	 */
	microsoft: MicrosoftAuthUseCases | null;
	/** Frontend URL the Microsoft callback redirects to (FRONTEND_URL). */
	frontendUrl: string;
	/** Resolves the user of an access token (used by requireAuth). */
	authenticate: AuthenticateAccessTokenQuery;
	/** Users resource (GET/POST /api/users, GET/PATCH/DELETE /api/users/:id). */
	users: UsersUseCases;
	/** Teams resource and its members (/api/teams). */
	teams: TeamsUseCases;
	/**
	 * Settings of the refresh token cookie. Not a use case, but it depends on
	 * the environment like the adapters, so it is wired here too.
	 */
	refreshCookie: RefreshCookieConfig;
}

/** Adapters that a caller (the integration tests) may replace. */
export interface CreateDependenciesOptions {
	/**
	 * Delivers the reset links. Defaults to the logging placeholder (no real
	 * mailer yet); the tests pass an in-memory one to read the token.
	 */
	passwordResetNotifier?: PasswordResetNotifier;
	/**
	 * Microsoft identity provider. Defaults to the openid-client adapter
	 * when the MICROSOFT_* variables are set, null (disabled) otherwise; the
	 * tests pass the in-memory fake.
	 */
	microsoftIdentityProvider?: MicrosoftIdentityProvider | null;
	/**
	 * Delivers the temporary passwords of new accounts. Defaults to the
	 * logging placeholder; the tests pass an in-memory one to read them.
	 */
	temporaryPasswordNotifier?: TemporaryPasswordNotifier;
	/**
	 * Warns the admins that teams lost their manager. Defaults to the logging
	 * placeholder; the tests pass an in-memory one.
	 */
	managerReplacementNotifier?: ManagerReplacementNotifier;
}

/** Wires the production adapters into the use cases. */
export function createDependencies(
	options: CreateDependenciesOptions = {},
): AppDependencies {
	// Session lifetimes (JWT_ACCESS_TTL...), already validated at startup.
	const session = loadSessionConfig();
	const users = new SequelizeUserRepository();
	const teams = new SequelizeTeamRepository();
	const getAccountHandover = new GetAccountHandoverQuery({ teams, users });
	const managerReplacementNotifier =
		options.managerReplacementNotifier ??
		new LoggingManagerReplacementNotifier(logger);
	const tokens = createJwtTokenIssuer(
		() => getJwtSecret(),
		session.accessTokenTtlSeconds,
	);
	const audit = new AuditService(new SequelizeAuditLogRepository());
	const refreshTokens = new SequelizeRefreshTokenRepository();
	const transactions = new SequelizeTransactionManager(sequelize);
	const resetTokens = new SequelizePasswordResetTokenRepository();
	// TODO(mailer): replace the logging placeholder with a real email adapter.
	const passwordResetNotifier =
		options.passwordResetNotifier ?? new LoggingPasswordResetNotifier(logger);
	const temporaryPasswordNotifier =
		options.temporaryPasswordNotifier ??
		new LoggingTemporaryPasswordNotifier(logger);
	// Microsoft settings (redirect and frontend URLs), validated at startup.
	const microsoftSettings = loadMicrosoftSettings();
	const microsoftProvider =
		options.microsoftIdentityProvider !== undefined
			? options.microsoftIdentityProvider
			: microsoftSettings.oauth &&
				new OpenIdMicrosoftIdentityProvider(microsoftSettings.oauth);
	const oauthAccounts = new SequelizeOAuthAccountRepository();
	// Seals the Microsoft flow cookie with a key derived from JWT_SECRET.
	const microsoftFlowBox = createAesGcmSecretBox(
		() => getJwtSecret(),
		"microsoft-oauth-flow",
	);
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
		requestPasswordReset: new RequestPasswordResetCommand({
			users,
			resetTokens,
			opaqueTokens: cryptoOpaqueTokenGenerator,
			notifier: passwordResetNotifier,
			transactions,
			clock: systemClock,
			audit,
		}),
		resetPassword: new ResetPasswordCommand({
			users,
			passwords: scryptPasswordHasher,
			resetTokens,
			refreshTokens,
			opaqueTokens: cryptoOpaqueTokenGenerator,
			transactions,
			clock: systemClock,
			audit,
		}),
		microsoft: microsoftProvider
			? {
					startMicrosoftSignIn: new StartMicrosoftSignInCommand({
						provider: microsoftProvider,
						flowBox: microsoftFlowBox,
						clock: systemClock,
					}),
					completeMicrosoftSignIn: new CompleteMicrosoftSignInCommand({
						provider: microsoftProvider,
						flowBox: microsoftFlowBox,
						users,
						oauthAccounts,
						sessions,
						transactions,
						clock: systemClock,
						audit,
					}),
					unlinkMicrosoftAccount: new UnlinkMicrosoftAccountCommand({
						users,
						oauthAccounts,
						transactions,
						audit,
					}),
				}
			: null,
		frontendUrl: microsoftSettings.frontendUrl,
		authenticate: new AuthenticateAccessTokenQuery({ tokens, users }),
		users: {
			listUsers: new ListUsersQuery(users),
			getUser: new GetUserQuery(users),
			createUser: new CreateUserCommand({
				users,
				passwords: scryptPasswordHasher,
				opaqueTokens: cryptoOpaqueTokenGenerator,
				notifier: temporaryPasswordNotifier,
				transactions,
				audit,
			}),
			updateUser: new UpdateUserCommand({ users, transactions, audit }),
			activateUser: new ActivateUserCommand({ users, transactions, audit }),
			updateOwnProfile: new UpdateOwnProfileCommand({
				users,
				transactions,
				audit,
			}),
			deleteOwnAccount: new DeleteOwnAccountCommand({
				users,
				teams,
				handover: getAccountHandover,
				oauthAccounts,
				refreshTokens,
				notifier: managerReplacementNotifier,
				transactions,
				clock: systemClock,
				audit,
			}),
			getAccountHandover,
			deactivateUser: new DeactivateUserCommand({
				users,
				refreshTokens,
				transactions,
				clock: systemClock,
				audit,
			}),
		},
		teams: {
			listTeams: new ListTeamsQuery({ teams, users }),
			getTeam: new GetTeamQuery({ teams, users }),
			createTeam: new CreateTeamCommand({ teams, users, transactions, audit }),
			updateTeam: new UpdateTeamCommand({ teams, transactions, audit }),
			deleteTeam: new DeleteTeamCommand({ teams, transactions, audit }),
			listTeamMembers: new ListTeamMembersQuery({ teams, users }),
			listTeamCandidates: new ListTeamCandidatesQuery({ teams, users }),
			addTeamMember: new AddTeamMemberCommand({
				teams,
				users,
				transactions,
				audit,
			}),
			removeTeamMember: new RemoveTeamMemberCommand({
				teams,
				transactions,
				audit,
			}),
			changeTeamManager: new ChangeTeamManagerCommand({
				teams,
				users,
				transactions,
				audit,
			}),
		},
		refreshCookie: { secure: session.refreshCookieSecure },
	};
}
