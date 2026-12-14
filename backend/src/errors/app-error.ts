/**
 * HTTP-specific error with an explicit status code, for cases that are not
 * business errors (for example 501 NOT_IMPLEMENTED). Business rules throw the
 * typed errors of domain/errors.ts instead, which carry no HTTP status.
 */
/** Additional information returned in `error.details`. */
export type AppErrorDetails = readonly unknown[];

export class AppError extends Error {
	constructor(
		message: string,
		public readonly statusCode: number,
		public readonly code: string,
		public readonly details?: AppErrorDetails,
	) {
		super(message);
		this.name = "AppError";
	}
}
