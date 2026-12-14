/**
 * Small helpers shared by the output DTO mappers.
 */

/**
 * Columns that must never appear in an API response, whatever the resource.
 * The DTO mappers pick their fields explicitly, so these keys cannot leak;
 * the list is used by the tests to prove it.
 */
export const FORBIDDEN_OUTPUT_KEYS = ["password", "token_hash"] as const;

/**
 * Serializes a timestamp as an ISO 8601 UTC string, the format of the
 * `z.iso.datetime()` contract fields.
 */
export function toIsoDateTime(value: Date): string {
	return value.toISOString();
}

/** Same as `toIsoDateTime` for a nullable timestamp. */
export function toIsoDateTimeOrNull(value: Date | null): string | null {
	return value === null ? null : value.toISOString();
}
