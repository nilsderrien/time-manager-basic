import type { ErrorRequestHandler } from "express";
import { logger } from "../config/logger.js";
import { AppError } from "../errors/app-error.js";

function isInvalidJsonError(error: unknown): boolean {
	return (
		error instanceof SyntaxError &&
		typeof error === "object" &&
		error !== null &&
		"body" in error
	);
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
		response.status(400).json({
			error: {
				code: "INVALID_JSON",
				message: "Le corps de la requête doit contenir un JSON valide",
			},
		});
		return;
	}

	if (error instanceof AppError) {
		if (error.statusCode >= 500) {
			logger.error(
				{ err: error, code: error.code, ...requestContext },
				"Request failed",
			);
		}

		const errorResponse = {
			code: error.code,
			message: error.message,
			...(error.details === undefined ? {} : { details: error.details }),
		};

		response.status(error.statusCode).json({ error: errorResponse });
		return;
	}

	logger.error({ err: error, ...requestContext }, "Unhandled request error");
	response.status(500).json({
		error: {
			code: "INTERNAL_ERROR",
			message: "Une erreur interne est survenue",
		},
	});
};
