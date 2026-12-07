import pino from "pino";

const redactedFields = [
	"req.headers.authorization",
	"req.headers.cookie",
	"authorization",
	"*.authorization",
	"cookie",
	"*.cookie",
	"password",
	"*.password",
	"token",
	"*.token",
	"accessToken",
	"*.accessToken",
	"access_token",
	"*.access_token",
	"secret",
	"*.secret",
	"clientSecret",
	"*.clientSecret",
	"client_secret",
	"*.client_secret",
	"refreshToken",
	"*.refreshToken",
	"refresh_token",
	"*.refresh_token",
	"err.details",
	"*.details",
	"err.body",
];

export function createLogger(
	level = process.env.LOG_LEVEL || "info",
	destination?: pino.DestinationStream,
): pino.Logger {
	const options: pino.LoggerOptions = {
		level,
		redact: {
			paths: redactedFields,
			censor: "[REDACTED]",
		},
	};

	return destination ? pino(options, destination) : pino(options);
}

export const logger = createLogger();
