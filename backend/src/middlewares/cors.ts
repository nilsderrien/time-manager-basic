/**
 * CORS middleware driven by the allowlist of config/cors.ts.
 *
 * - An allowed origin is echoed back in Access-Control-Allow-Origin, with
 *   Access-Control-Allow-Credentials so the browser can send the refresh
 *   token cookie planned for Phase 3. Other origins get no CORS header and
 *   the browser blocks the response.
 * - With the "*" configuration, any origin is allowed but credentials never.
 * - Preflight requests (OPTIONS) are answered directly with 204 and the
 *   allowed methods (PATCH included) and headers.
 */
import type { RequestHandler } from "express";
import type { CorsConfig } from "../config/cors.js";

/** Methods a cross-origin client may use. */
export const CORS_ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";

/** Request headers a cross-origin client may send. */
export const CORS_ALLOWED_HEADERS = "Content-Type, Authorization";

/** How long (seconds) browsers may cache a preflight response. */
const PREFLIGHT_MAX_AGE_SECONDS = "600";

/** Builds the CORS middleware for the given configuration. */
export function createCorsMiddleware(config: CorsConfig): RequestHandler {
	const anyOrigin = config.allowedOrigins === "*";
	const allowlist = new Set(anyOrigin ? [] : config.allowedOrigins);

	return (request, response, next) => {
		const origin = request.headers.origin;
		let allowed = false;

		if (anyOrigin) {
			response.setHeader("Access-Control-Allow-Origin", "*");
			allowed = true;
		} else {
			// The answer depends on the Origin header: shared caches must not
			// serve the response of one origin to another.
			response.append("Vary", "Origin");
			if (origin !== undefined && allowlist.has(origin)) {
				response.setHeader("Access-Control-Allow-Origin", origin);
				response.setHeader("Access-Control-Allow-Credentials", "true");
				allowed = true;
			}
		}

		if (request.method !== "OPTIONS") {
			next();
			return;
		}

		if (allowed) {
			response.setHeader("Access-Control-Allow-Methods", CORS_ALLOWED_METHODS);
			response.setHeader("Access-Control-Allow-Headers", CORS_ALLOWED_HEADERS);
			response.setHeader("Access-Control-Max-Age", PREFLIGHT_MAX_AGE_SECONDS);
		}
		response.sendStatus(204);
	};
}
