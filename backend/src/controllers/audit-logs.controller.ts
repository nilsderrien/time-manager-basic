import { AuditLogQuerySchema } from "@time-manager/contracts";
import type { RequestHandler } from "express";
import { validatedQuery } from "../middlewares/validate-request.js";
import type { ListAuditLogsQuery } from "../usecases/queries/list-audit-logs.query.js";

/** Builds the handlers of the read-only audit log resource. */
export function createAuditLogsController(listAuditLogs: ListAuditLogsQuery) {
	const list: RequestHandler = async (request, response) => {
		const filters = validatedQuery(request, AuditLogQuerySchema);
		response.json(await listAuditLogs.execute(filters));
	};

	return { list };
}
