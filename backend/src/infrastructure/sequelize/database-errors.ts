/**
 * Translation of Sequelize / PostgreSQL errors into typed business errors.
 *
 * Constraint violations are expected outcomes (duplicate email, deleting a
 * department that still has teams...) and must reach the client as clean
 * 4xx errors instead of a 500. Only the column names are returned in
 * `details`: never the offending values, the SQL or the constraint names.
 */
import {
	ExclusionConstraintError,
	ForeignKeyConstraintError,
	DatabaseError as SequelizeDatabaseError,
	ValidationError as SequelizeValidationError,
	UniqueConstraintError,
} from "sequelize";
import {
	ConflictError,
	type DomainError,
	ValidationError,
} from "../../domain/errors.js";

/** PostgreSQL error codes translated to a validation error. */
const POSTGRES_VALIDATION_CODES = new Set([
	"23502", // not_null_violation
	"23514", // check_violation
]);

/**
 * Extracts a column name from a unique index key. Functional indexes report
 * their expression, for example "lower(email::text)" becomes "email".
 */
function toColumnName(key: string): string {
	return key
		.replace(/^.*\(/, "")
		.replace(/::.*$/, "")
		.replace(/\)+$/, "")
		.trim();
}

/** Reads the PostgreSQL error code ("SQLSTATE") of a database error. */
function postgresCode(error: SequelizeDatabaseError): string | undefined {
	const parent = error.parent as { code?: unknown } | undefined;
	return typeof parent?.code === "string" ? parent.code : undefined;
}

/**
 * Returns the business error matching a Sequelize error, or undefined when
 * the error is not a known constraint violation (it then stays a 500).
 */
export function translateDatabaseError(
	error: unknown,
): DomainError | undefined {
	// UniqueConstraintError extends ValidationError: it must be tested first.
	if (error instanceof UniqueConstraintError) {
		const fields = Object.keys(error.fields ?? {}).map(toColumnName);
		return new ConflictError("Cette ressource existe déjà", {
			code: "RESOURCE_ALREADY_EXISTS",
			details: fields.map((field) => ({ field })),
			cause: error,
		});
	}

	if (error instanceof ForeignKeyConstraintError) {
		// PostgreSQL reports both directions with 23503; the message tells
		// whether a referenced row is missing or a row is still referenced.
		const stillReferenced = /^update or delete on table/i.test(
			error.parent?.message ?? "",
		);
		return stillReferenced
			? new ConflictError(
					"La ressource est encore utilisée par d’autres données",
					{ code: "RESOURCE_IN_USE", cause: error },
				)
			: new ValidationError("Une ressource référencée n’existe pas", {
					code: "INVALID_REFERENCE",
					cause: error,
				});
	}

	if (error instanceof ExclusionConstraintError) {
		return new ConflictError(undefined, { cause: error });
	}

	if (error instanceof SequelizeValidationError) {
		// Model-level validators (for example isEmail): field and rule only.
		return new ValidationError(undefined, {
			details: error.errors.map((item) => ({
				field: item.path,
				rule: item.validatorKey,
			})),
			cause: error,
		});
	}

	if (error instanceof SequelizeDatabaseError) {
		const code = postgresCode(error);
		if (code && POSTGRES_VALIDATION_CODES.has(code)) {
			return new ValidationError(undefined, {
				code: "CONSTRAINT_VIOLATION",
				cause: error,
			});
		}
	}

	return undefined;
}
