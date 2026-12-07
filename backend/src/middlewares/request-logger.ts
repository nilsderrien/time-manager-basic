import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { logger } from "../config/logger.js";

export function createRequestLogger(appLogger: Logger = logger) {
	return pinoHttp({
		logger: appLogger,
		autoLogging: {
			ignore: (request) => {
				const path = request.url?.split("?")[0] ?? "";
				return path === "/api/health" || path.startsWith("/api/health/");
			},
		},
		serializers: {
			req: (request) => ({
				id: request.id,
				method: request.method,
				url: request.url?.split("?")[0] ?? "/",
			}),
			res: (response) => ({ statusCode: response.statusCode }),
		},
		customLogLevel: (_request, response) => {
			if (response.statusCode >= 500) {
				return "silent";
			}
			return response.statusCode >= 400 ? "warn" : "info";
		},
	});
}
