/**
 * Last Express middleware: turns every error into the API error format
 * `{ error: { code, message, details? } }`.
 *
 * - malformed JSON body: 400 INVALID_JSON;
 * - typed business errors (domain/errors.ts): status from their kind;
 * - Sequelize constraint violations: translated to business errors first
 *   (unique -> 409, foreign key -> 400 or 409, check/not null -> 400);
 * - AppError: HTTP-specific errors with an explicit status (501...);
 * - anything else: logged with its stack and answered with a generic 500,
 *   so no internal detail (SQL, stack, secrets) reaches the client.
 */
import type { ErrorRequestHandler, Response } from "express";
import { logger } from "../config/logger.js";
import { DomainError, type DomainErrorKind } from "../domain/errors.js";
import { AppError } from "../errors/app-error.js";
import { translateDatabaseError } from "../infrastructure/sequelize/database-errors.js";

/** HTTP status of each kind of business error. */
const STATUS_BY_KIND: Record<DomainErrorKind, number> = {
	validation: 400,
	unauthorized: 401,
	forbidden: 403,
	not_found: 404,
	conflict: 409,
};

/** True for the SyntaxError raised by express.json() on an invalid body. */
function isInvalidJsonError(error: unknown): boolean {
	return (
		error instanceof SyntaxError &&
		typeof error === "object" &&
		error !== null &&
		"body" in error
	);
}

/** Writes an error response in the API format. */
function sendError(
	response: Response,
	status: number,
	code: string,
	message: string,
	details?: readonly unknown[],
): void {
	response.status(status).json({
		error: {
			code,
			message,
			...(details === undefined ? {} : { details }),
		},
	});
}

export const errorHandler: ErrorRequestHandler = (
	error,
	request,
	response,
	next,
) => {
	const requestContext = {
		requestId: request.id,
		method: request.method,
		path: request.path,
	};

	if (response.headersSent) {
		logger.error(
			{ err: error, ...requestContext },
			"Request failed after response headers were sent",
		);
		next(error);
		return;
	}

	if (isInvalidJsonError(error)) {
		sendError(
			response,
			400,
			"INVALID_JSON",
			"Le corps de la requête doit contenir un JSON valide",
		);
		return;
	}

	const domainError =
		error instanceof DomainError ? error : translateDatabaseError(error);
	if (domainError) {
		sendError(
			response,
			STATUS_BY_KIND[domainError.kind],
			domainError.code,
			domainError.message,
			domainError.details,
		);
		return;
	}

	if (error instanceof AppError) {
		if (error.statusCode >= 500) {
			logger.error(
				{ err: error, code: error.code, ...requestContext },
				"Request failed",
			);
		}
		sendError(
			response,
			error.statusCode,
			error.code,
			error.message,
			error.details,
		);
		return;
	}

	logger.error({ err: error, ...requestContext }, "Unhandled request error");
	sendError(response, 500, "INTERNAL_ERROR", "Une erreur interne est survenue");
};
