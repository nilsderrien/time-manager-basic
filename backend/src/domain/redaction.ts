/**
 * Removes secrets from arbitrary data before it is persisted or logged, in
 * particular the `changes` column of the audit log (backend plan, D12).
 *
 * A value is replaced by "[REDACTED]" when:
 * - its key contains a sensitive word (password, secret, token, hash...),
 *   whatever the case style: "password", "token_hash", "refreshToken",
 *   "client_secret" and "Authorization" are all redacted;
 * - it looks like a credential by itself (a JWT or a "Bearer ..." value),
 *   wherever it appears.
 *
 * The result is always JSON-compatible: dates become ISO strings, functions
 * and symbols are dropped, cycles and very deep structures are cut.
 */

/** Replacement of every redacted value. */
export const REDACTED = "[REDACTED]";

/** A JSON-compatible value. */
export type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| JsonObject;

/** A JSON object (the shape stored in `audit_logs.changes`). */
export type JsonObject = { [key: string]: JsonValue };

/** Words that make a key sensitive. */
const SENSITIVE_WORDS = new Set([
	"password",
	"passwd",
	"pwd",
	"secret",
	"token",
	"hash",
	"salt",
	"authorization",
	"cookie",
	"credential",
	"credentials",
	"otp",
	"verifier",
	"apikey",
	"privatekey",
]);

/** Keys that contain a sensitive word but only hold non-secret flags. */
const NON_SECRET_KEYS = new Set(["must_change_password", "mustChangePassword"]);

/** Values that are credentials by themselves. */
const CREDENTIAL_VALUE = /^(?:bearer\s+\S+|eyJ[\w-]+\.[\w-]+\.[\w-]+)$/i;

/** Maximum nesting depth kept; deeper values are replaced. */
const MAX_DEPTH = 10;

/**
 * Splits a key into lowercase words: "refreshToken" -> ["refresh", "token"],
 * "client_secret" -> ["client", "secret"]. "apiKey" also yields "apikey".
 */
function keyWords(key: string): string[] {
	const words = key
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((word) => word.length > 0);
	return [...words, words.join("")];
}

/** True when the value stored under `key` must be hidden. */
export function isSensitiveKey(key: string): boolean {
	if (NON_SECRET_KEYS.has(key)) return false;
	return keyWords(key).some((word) => SENSITIVE_WORDS.has(word));
}

/** Recursive worker of `redactSecrets`. */
function redact(value: unknown, depth: number, seen: WeakSet<object>): unknown {
	if (typeof value === "string") {
		return CREDENTIAL_VALUE.test(value.trim()) ? REDACTED : value;
	}
	if (typeof value === "number") {
		return Number.isFinite(value) ? value : null;
	}
	if (typeof value === "boolean" || value === null) return value;
	if (typeof value === "bigint") return value.toString();
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value.toISOString();
	}
	if (typeof value !== "object") return undefined; // function, symbol, undefined

	if (seen.has(value)) return "[CIRCULAR]";
	if (depth >= MAX_DEPTH) return "[TRUNCATED]";
	seen.add(value);

	try {
		if (Array.isArray(value)) {
			// JSON turns missing array items into null.
			return value.map((item) => redact(item, depth + 1, seen) ?? null);
		}

		const result: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value)) {
			if (isSensitiveKey(key)) {
				result[key] = REDACTED;
				continue;
			}
			const redacted = redact(item, depth + 1, seen);
			if (redacted !== undefined) result[key] = redacted;
		}
		return result;
	} finally {
		// Only ancestors count as cycles; a shared object may appear twice.
		seen.delete(value);
	}
}

/**
 * Returns a JSON-compatible deep copy of `value` with every secret replaced
 * by "[REDACTED]". The input is never modified.
 */
export function redactSecrets(value: unknown): JsonValue {
	return (redact(value, 0, new WeakSet()) ?? null) as JsonValue;
}

/** Same as `redactSecrets`, for an object (the result stays an object). */
export function redactObject(value: Record<string, unknown>): JsonObject {
	return redactSecrets(value) as JsonObject;
}
