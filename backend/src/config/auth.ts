/**
 * Authentication configuration, read from the environment.
 *
 * - JWT_SECRET: signing secret of the access tokens (mandatory in
 *   production, see `assertAuthConfig`). Secret values are never logged.
 * - JWT_ACCESS_TTL: lifetime of an access token, 15 minutes by default
 *   (backend plan D6).
 * - REFRESH_TOKEN_TTL: lifetime of a refresh token (and of its cookie),
 *   7 days by default. Refresh tokens are opaque random values, not JWTs, so
 *   they need no signing secret.
 * - REFRESH_COOKIE_SECURE: "true" or "false", whether the refresh cookie gets
 *   the `Secure` attribute. Defaults to true in production and false
 *   elsewhere, so a local stack served over plain http (e.g. through the
 *   docker compose proxy on http://localhost) still receives the cookie.
 *
 * Durations are a positive integer followed by an optional unit: `s`
 * (default), `m`, `h` or `d`, for example "900", "15m" or "7d".
 *
 * `assertAuthConfig` runs once at startup (server.ts) so a production
 * deployment without a signing secret, or any deployment with a malformed
 * duration, crashes immediately instead of failing on the first login.
 */

type Environment = Record<string, string | undefined>;

/** Lifetimes and cookie settings of the sessions. */
export interface SessionConfig {
	/** Lifetime of an access token, in seconds. */
	accessTokenTtlSeconds: number;
	/** Lifetime of a refresh token, in seconds. */
	refreshTokenTtlSeconds: number;
	/** Whether the refresh cookie carries the `Secure` attribute. */
	refreshCookieSecure: boolean;
}

/** Defaults of the backend plan (D6). */
const DEFAULT_ACCESS_TTL = "15m";
const DEFAULT_REFRESH_TTL = "7d";

/** Seconds in each supported duration unit. */
const UNIT_SECONDS: Record<string, number> = {
	s: 1,
	m: 60,
	h: 3600,
	d: 86_400,
};

/**
 * Returns the JWT signing secret.
 *
 * @throws Error when JWT_SECRET is missing or empty.
 */
export function getJwtSecret(env: Environment = process.env): string {
	const secret = env.JWT_SECRET;
	if (!secret) {
		throw new Error("JWT_SECRET is not set");
	}
	return secret;
}

/**
 * Parses a duration such as "900", "15m" or "7d" into seconds.
 *
 * @param name Name of the variable, used in the error message.
 * @throws Error when the value is not a positive integer with a known unit.
 */
export function parseDurationSeconds(value: string, name: string): number {
	const match = /^(\d+)([smhd]?)$/.exec(value.trim());
	const amount = Number(match?.[1]);
	if (!match || !Number.isSafeInteger(amount) || amount <= 0) {
		throw new Error(
			`${name} must be a positive duration such as 900, 15m or 7d`,
		);
	}
	return amount * (UNIT_SECONDS[match[2] || "s"] ?? 1);
}

/** Parses an optional boolean flag ("true" or "false"). */
function parseBoolean(
	value: string | undefined,
	name: string,
	fallback: boolean,
): boolean {
	if (value === undefined || value.trim() === "") return fallback;
	const normalized = value.trim().toLowerCase();
	if (normalized === "true") return true;
	if (normalized === "false") return false;
	throw new Error(`${name} must be "true" or "false"`);
}

/**
 * Builds the session configuration from the environment.
 *
 * @throws Error when a value is malformed, or when the refresh tokens would
 *   not outlive the access tokens (the session could not be renewed).
 */
export function loadSessionConfig(
	env: Environment = process.env,
): SessionConfig {
	const accessTokenTtlSeconds = parseDurationSeconds(
		env.JWT_ACCESS_TTL || DEFAULT_ACCESS_TTL,
		"JWT_ACCESS_TTL",
	);
	const refreshTokenTtlSeconds = parseDurationSeconds(
		env.REFRESH_TOKEN_TTL || DEFAULT_REFRESH_TTL,
		"REFRESH_TOKEN_TTL",
	);
	if (refreshTokenTtlSeconds <= accessTokenTtlSeconds) {
		throw new Error("REFRESH_TOKEN_TTL must be longer than JWT_ACCESS_TTL");
	}

	return {
		accessTokenTtlSeconds,
		refreshTokenTtlSeconds,
		refreshCookieSecure: parseBoolean(
			env.REFRESH_COOKIE_SECURE,
			"REFRESH_COOKIE_SECURE",
			env.NODE_ENV === "production",
		),
	};
}

/**
 * Validates the authentication configuration at startup.
 *
 * In production a missing JWT_SECRET is fatal. In development and test it is
 * tolerated (the login then answers 500) so the API can start without any
 * secret, for example to work on unrelated routes. A malformed session
 * setting is always fatal.
 *
 * @returns The list of problems found outside production (empty when valid).
 * @throws Error in production when a required secret is missing, and in any
 *   environment when a session setting is malformed.
 */
export function assertAuthConfig(env: Environment = process.env): string[] {
	loadSessionConfig(env);
	const problems = env.JWT_SECRET ? [] : ["JWT_SECRET is not set"];

	if (problems.length > 0 && env.NODE_ENV === "production") {
		throw new Error(`Invalid authentication configuration: ${problems[0]}`);
	}
	return problems;
}
