import "dotenv/config";
import { createApp } from "./app.js";
import { logger } from "./config/logger.js";
import { seedDevelopmentDatabase } from "./db/development-seed.js";

const app = createApp();
const server = await startServer().catch((error: unknown) => {
	logger.fatal({ err: error }, "Backend startup failed");
	process.exitCode = 1;
	return undefined;
});

async function startServer() {
	const port = Number(process.env.PORT ?? 3000);

	if (!Number.isInteger(port) || port < 1 || port > 65_535) {
		throw new Error("PORT must be an integer between 1 and 65535");
	}

	await seedDevelopmentDatabase();

	return app.listen(port, () => {
		logger.info({ port }, "Backend listening");
	});
}

if (server) {
	const activeServer = server;

	activeServer.on("error", (error: Error) => {
		logger.error({ err: error }, "Unable to start the HTTP server");
		process.exitCode = 1;
	});

	function shutdown(signal: string): void {
		logger.info({ signal }, "Shutdown signal received");

		activeServer.close((error?: Error) => {
			if (error) {
				logger.error({ err: error }, "Unable to close the HTTP server");
				process.exitCode = 1;
				return;
			}

			process.exitCode = 0;
		});
	}

	process.once("SIGTERM", () => shutdown("SIGTERM"));
	process.once("SIGINT", () => shutdown("SIGINT"));
}
