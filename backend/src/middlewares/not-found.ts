/**
 * Fallback middleware for unknown routes: answers 404 NOT_FOUND in the API
 * error format.
 */
import type { RequestHandler } from "express";
import { NotFoundError } from "../domain/errors.js";

export const notFound: RequestHandler = (_request, _response, next) => {
	next(new NotFoundError("Route introuvable"));
};
