/**
 * Typed business errors thrown by the use cases (and by the validation
 * middlewares).
 *
 * They carry no HTTP status: each error has a `kind` that the HTTP error
 * handler maps to a status code (validation 400, unauthorized 401,
 * forbidden 403, not_found 404, conflict 409), plus a stable machine-readable
 * `code`, a user-facing `message` and optional `details`. They are serialized
 * as `{ error: { code, message, details? } }`.
 *
 * Messages are returned to the client: they must stay generic and never
 * contain secrets or internal identifiers.
 */

/** Additional information returned in `error.details`. */
export type DomainErrorDetails = readonly unknown[];

/** Categories of business errors, each mapped to one HTTP status. */
export type DomainErrorKind =
	| "validation"
	| "unauthorized"
	| "forbidden"
	| "not_found"
	| "conflict";

/** Optional overrides of a business error. */
export interface DomainErrorOptions {
	/** Specific code, for example "INVALID_CREDENTIALS" instead of "UNAUTHORIZED". */
	code?: string;
	details?: DomainErrorDetails;
	/** Underlying error, kept for the logs only. */
	cause?: unknown;
}

/** Base class of every business error. */
export abstract class DomainError extends Error {
	abstract readonly kind: DomainErrorKind;
	readonly code: string;
	readonly details: DomainErrorDetails | undefined;

	protected constructor(
		message: string,
		defaultCode: string,
		options: DomainErrorOptions = {},
	) {
		super(
			message,
			options.cause === undefined ? undefined : { cause: options.cause },
		);
		this.name = new.target.name;
		this.code = options.code ?? defaultCode;
		this.details = options.details;
	}
}

/** The input is invalid (400). */
export class ValidationError extends DomainError {
	readonly kind = "validation";

	constructor(
		message = "La requête est invalide",
		options: DomainErrorOptions = {},
	) {
		super(message, "VALIDATION_ERROR", options);
	}
}

/** Authentication is missing, invalid or expired (401). */
export class UnauthorizedError extends DomainError {
	readonly kind = "unauthorized";

	constructor(
		message = "Authentification requise",
		options: DomainErrorOptions = {},
	) {
		super(message, "UNAUTHORIZED", options);
	}
}

/** The authenticated user lacks the required role or scope (403). */
export class ForbiddenError extends DomainError {
	readonly kind = "forbidden";

	constructor(message = "Accès refusé", options: DomainErrorOptions = {}) {
		super(message, "FORBIDDEN", options);
	}
}

/**
 * The resource does not exist (404). Also used for a resource outside the
 * user's scope, so its existence is not revealed (backend plan, section 2).
 */
export class NotFoundError extends DomainError {
	readonly kind = "not_found";

	constructor(
		message = "Ressource introuvable",
		options: DomainErrorOptions = {},
	) {
		super(message, "NOT_FOUND", options);
	}
}

/** The request conflicts with the current state (409), e.g. a duplicate. */
export class ConflictError extends DomainError {
	readonly kind = "conflict";

	constructor(
		message = "La requête est en conflit avec l’état actuel de la ressource",
		options: DomainErrorOptions = {},
	) {
		super(message, "CONFLICT", options);
	}
}
