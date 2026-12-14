/**
 * CORS configuration, read from the environment.
 *
 * CORS_ORIGINS is a comma-separated list of allowed browser origins, for
 * example "http://localhost:5173,https://time-manager.example.com". Each
 * entry must be a bare http(s) origin (scheme, host and optional port, no
 * path). "*" allows any origin but then never allows credentials.
 *
 * Defaults when the variable is unset: the Vite dev server in development and
 * test, and no cross-origin access at all in production, where the frontend
 * and the API share the same origin behind the nginx reverse proxy.
 */

type Environment = Record<string, string | undefined>;

/** Allowed origins: an explicit allowlist or any origin ("*"). */
export interface CorsConfig {
	allowedOrigins: readonly string[] | "*";
}

/** Origins of the Vite dev server, allowed by default outside production. */
const DEVELOPMENT_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"];

/**
 * Checks that a value is a bare http(s) origin such as
 * "https://app.example.com:8443" (no path, query or trailing slash).
 */
function isValidOrigin(value: string): boolean {
	try {
		const url = new URL(value);
		return (
			(url.protocol === "http:" || url.protocol === "https:") &&
			url.origin === value
		);
	} catch {
		return false;
	}
}

/**
 * Builds the CORS configuration from the environment.
 *
 * @throws Error when an entry of CORS_ORIGINS is not a valid origin, so a
 *   typo fails at startup instead of silently blocking the frontend.
 */
export function loadCorsConfig(env: Environment = process.env): CorsConfig {
	const raw = env.CORS_ORIGINS;

	if (raw === undefined) {
		return {
			allowedOrigins: env.NODE_ENV === "production" ? [] : DEVELOPMENT_ORIGINS,
		};
	}

	const origins = raw
		.split(",")
		.map((origin) => origin.trim())
		.filter((origin) => origin.length > 0);

	if (origins.includes("*")) {
		return { allowedOrigins: "*" };
	}

	const invalid = origins.filter((origin) => !isValidOrigin(origin));
	if (invalid.length > 0) {
		throw new Error(
			`CORS_ORIGINS contains invalid origins: ${invalid.join(", ")}`,
		);
	}
	return { allowedOrigins: origins };
}
