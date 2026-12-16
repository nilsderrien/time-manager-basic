/**
 * Zod validation middlewares for the three inputs of a request: body, URL
 * params and query string (backend plan, decision D8).
 *
 * Each middleware parses its input with the given schema and answers 400 with
 * the Zod issues in `error.details` when it is invalid, so a controller only
 * ever sees validated and typed data:
 *
 * - the parsed body replaces `request.body`;
 * - the parsed params and query are stored aside (Express 5 exposes
 *   `request.query` as a read-only getter) and read back with
 *   `validatedParams` / `validatedQuery`, which also give them a static type.
 *
 * Use strict schemas (`z.strictObject`) so unknown fields are rejected
 * instead of being silently passed to the use cases (mass assignment).
 */
import type { Request, RequestHandler } from "express";
import type { ZodType } from "zod";
import { ValidationError } from "../domain/errors.js";

/** The request inputs these middlewares can validate. */
type RequestPart = "body" | "params" | "query";

/** Error code and message returned for each invalid request part. */
const INVALID_PART: Record<RequestPart, { code: string; message: string }> = {
	body: {
		code: "INVALID_REQUEST_BODY",
		message: "Le corps de la requête est invalide",
	},
	params: {
		code: "INVALID_REQUEST_PARAMS",
		message: "Les paramètres de l’URL sont invalides",
	},
	query: {
		code: "INVALID_REQUEST_QUERY",
		message: "Les paramètres de la requête sont invalides",
	},
};

/** Parsed params and query of each request, released with the request. */
const validatedInputs = new WeakMap<
	Request,
	{ params?: unknown; query?: unknown }
>();

/** Options of a validation middleware. */
export interface ValidateOptions {
	/**
	 * Called with the raw request when the input is invalid, before the 400
	 * is sent: lets a route react to a rejected input (for example the
	 * failed_attempts counter of the password reset, KAN-99). The 400 is
	 * sent once it resolves; if it rejects, that error is sent instead.
	 */
	onInvalid?: (request: Request) => Promise<void>;
}

/** Builds the middleware validating one part of the request. */
function validate<T>(
	part: RequestPart,
	schema: ZodType<T>,
	{ onInvalid }: ValidateOptions = {},
): RequestHandler {
	return (request, _response, next) => {
		const result = schema.safeParse(request[part]);

		if (!result.success) {
			const { code, message } = INVALID_PART[part];
			const error = new ValidationError(message, {
				code,
				details: result.error.issues,
			});
			// Without a hook the middleware stays synchronous.
			if (!onInvalid) {
				next(error);
				return;
			}
			return onInvalid(request).then(() => next(error), next);
		}

		if (part === "body") {
			request.body = result.data;
		} else {
			const inputs = validatedInputs.get(request) ?? {};
			inputs[part] = result.data;
			validatedInputs.set(request, inputs);
		}
		next();
	};
}

/**
 * Validates `request.body` and replaces it with the parsed value.
 *
 * @param options See ValidateOptions (`onInvalid` hook).
 */
export function validateBody<T>(
	schema: ZodType<T>,
	options: ValidateOptions = {},
): RequestHandler {
	return validate("body", schema, options);
}

/** Validates the URL params (for example `:userId`) of the route. */
export function validateParams<T>(schema: ZodType<T>): RequestHandler {
	return validate("params", schema);
}

/** Validates the query string (filters, `page`, `limit`...). */
export function validateQuery<T>(schema: ZodType<T>): RequestHandler {
	return validate("query", schema);
}

/** Reads back a value stored by `validateParams` or `validateQuery`. */
function readValidated<T>(request: Request, part: "params" | "query"): T {
	const inputs = validatedInputs.get(request);
	if (!inputs || !(part in inputs)) {
		// Programming error: the route forgot the validation middleware.
		throw new Error(`Request ${part} were not validated for this route`);
	}
	return inputs[part] as T;
}

/**
 * Returns the params parsed by `validateParams(schema)` on this route. The
 * schema argument only provides the static type of the result.
 */
export function validatedParams<T>(request: Request, _schema: ZodType<T>): T {
	return readValidated(request, "params");
}

/**
 * Returns the query parsed by `validateQuery(schema)` on this route (defaults
 * such as `page=1` already applied). The schema argument only provides the
 * static type of the result.
 */
export function validatedQuery<T>(request: Request, _schema: ZodType<T>): T {
	return readValidated(request, "query");
}
