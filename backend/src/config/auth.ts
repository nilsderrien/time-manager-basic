/**
 * Authentication secrets, read from the environment.
 *
 * `assertAuthConfig` runs once at startup (server.ts) so a production
 * deployment without a signing secret crashes immediately instead of failing
 * on the first login. Secret values are never logged.
 */

type Environment = Record<string, string | undefined>;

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
 * Validates the authentication configuration at startup.
 *
 * In production a missing JWT_SECRET is fatal. In development and test it is
 * tolerated (the login then answers 500) so the API can start without any
 * secret, for example to work on unrelated routes.
 *
 * @returns The list of problems found outside production (empty when valid).
 * @throws Error in production when a required secret is missing.
 */
export function assertAuthConfig(env: Environment = process.env): string[] {
	const problems = env.JWT_SECRET ? [] : ["JWT_SECRET is not set"];

	if (problems.length > 0 && env.NODE_ENV === "production") {
		throw new Error(`Invalid authentication configuration: ${problems[0]}`);
	}
	return problems;
}
