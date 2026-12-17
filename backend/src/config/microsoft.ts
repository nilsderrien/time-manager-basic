/**
 * Configuration of the Microsoft sign-in (KAN-38), read from the
 * environment.
 *
 * - MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET: "Application (client) ID"
 *   and client secret value of the Microsoft Entra app registration.
 * - MICROSOFT_TENANT_ID: who may sign in. A tenant GUID (production: only
 *   the company's directory), or `organizations` (any work or school
 *   account), `consumers` (personal accounts only) or `common` (both; handy
 *   for a demo). The authority is
 *   https://login.microsoftonline.com/<MICROSOFT_TENANT_ID>/v2.0.
 * - MICROSOFT_REDIRECT_URI: the callback URL registered in Azure ("Web"
 *   platform). Defaults to http://localhost/api/auth/microsoft/callback,
 *   the local compose stack behind its proxy.
 * - FRONTEND_URL: where the browser is sent back after the callback, with
 *   `?auth_error=<code>` on failure. Defaults to http://localhost/.
 *
 * The three MICROSOFT_* values are optional: when any is missing the
 * Microsoft sign-in is disabled (its routes answer 503 OAUTH_NOT_CONFIGURED)
 * and the API still starts. A malformed value is always fatal at startup.
 * The client secret is never logged.
 */

type Environment = Record<string, string | undefined>;

/** Tenant aliases of the Microsoft identity platform (multi-tenant apps). */
export const MICROSOFT_TENANT_ALIASES = [
	"common",
	"organizations",
	"consumers",
] as const;

/** Credentials and endpoints of an enabled Microsoft sign-in. */
export interface MicrosoftOAuthConfig {
	clientId: string;
	clientSecret: string;
	/** A tenant GUID (lower-cased) or one of MICROSOFT_TENANT_ALIASES. */
	tenantId: string;
	/** Callback URL, exactly as registered in Azure. */
	redirectUri: string;
}

/** Everything the Microsoft routes need. */
export interface MicrosoftSettings {
	/** Null when the Microsoft sign-in is not configured. */
	oauth: MicrosoftOAuthConfig | null;
	/** Frontend URL the callback redirects to. */
	frontendUrl: string;
}

/** Local defaults (compose stack served on http://localhost). */
const DEFAULT_REDIRECT_URI = "http://localhost/api/auth/microsoft/callback";
const DEFAULT_FRONTEND_URL = "http://localhost/";

/** A tenant id: GUID, 8-4-4-4-12 hexadecimal digits. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The three variables that enable the Microsoft sign-in. */
const CREDENTIAL_VARIABLES = [
	"MICROSOFT_CLIENT_ID",
	"MICROSOFT_CLIENT_SECRET",
	"MICROSOFT_TENANT_ID",
] as const;

/** Reads a variable, trimmed; empty counts as missing. */
function read(env: Environment, name: string): string | undefined {
	const value = env[name]?.trim();
	return value ? value : undefined;
}

/**
 * Parses an absolute http(s) URL.
 *
 * @throws Error naming the variable when the value is not one.
 */
function parseHttpUrl(value: string, name: string): string {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`${name} must be an absolute http(s) URL`);
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw new Error(`${name} must be an absolute http(s) URL`);
	}
	return url.href;
}

/**
 * Validates MICROSOFT_TENANT_ID: a GUID or a known alias.
 *
 * @throws Error for any other value (a typo would silently open or close
 *   the sign-in to the wrong population).
 */
export function parseTenantId(value: string): string {
	const tenant = value.toLowerCase();
	if (
		GUID.test(tenant) ||
		(MICROSOFT_TENANT_ALIASES as readonly string[]).includes(tenant)
	) {
		return tenant;
	}
	throw new Error(
		"MICROSOFT_TENANT_ID must be a tenant GUID or one of common, organizations, consumers",
	);
}

/**
 * Builds the Microsoft settings from the environment.
 *
 * @throws Error when a value is malformed.
 */
export function loadMicrosoftSettings(
	env: Environment = process.env,
): MicrosoftSettings {
	const redirectUri = parseHttpUrl(
		read(env, "MICROSOFT_REDIRECT_URI") ?? DEFAULT_REDIRECT_URI,
		"MICROSOFT_REDIRECT_URI",
	);
	const frontendUrl = parseHttpUrl(
		read(env, "FRONTEND_URL") ?? DEFAULT_FRONTEND_URL,
		"FRONTEND_URL",
	);
	const clientId = read(env, "MICROSOFT_CLIENT_ID");
	const clientSecret = read(env, "MICROSOFT_CLIENT_SECRET");
	const tenant = read(env, "MICROSOFT_TENANT_ID");
	// A malformed tenant is fatal even when the other values are missing.
	const tenantId = tenant === undefined ? undefined : parseTenantId(tenant);

	const oauth =
		clientId && clientSecret && tenantId
			? { clientId, clientSecret, tenantId, redirectUri }
			: null;
	return { oauth, frontendUrl };
}

/**
 * Validates the Microsoft configuration at startup (server.ts).
 *
 * @returns Problems worth a warning (empty when the sign-in is enabled, or
 *   deliberately disabled with all three variables empty).
 * @throws Error when a value is malformed.
 */
export function assertMicrosoftConfig(
	env: Environment = process.env,
): string[] {
	const { oauth } = loadMicrosoftSettings(env);
	if (oauth) return [];
	const missing = CREDENTIAL_VARIABLES.filter((name) => !read(env, name));
	// All three empty: the sign-in is simply not used, nothing to report.
	if (missing.length === CREDENTIAL_VARIABLES.length) return [];
	return [
		`Microsoft sign-in disabled: ${missing.join(", ")} not set (routes answer 503)`,
	];
}
