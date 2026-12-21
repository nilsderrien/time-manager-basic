import { z } from "zod";
import {
	IdSchema,
	paginatedResponseSchema,
	paginationFields,
} from "./common.schema.js";
import { AuditLogGravitySchema } from "./database-enums.schema.js";

export const AuditLogSchema = z.object({
	id: z.number().int().positive(),
	actor_user_id: z.number().int().positive().nullable(),
	target_type: z.string().max(50).nullable(),
	target_id: z.number().int().nullable(),
	gravity: AuditLogGravitySchema,
	action: z.string().min(1).max(100),
	reason: z.string().nullable(),
	message: z.string().min(1),
	changes: z.json().nullable(),
	created_at: z.iso.datetime(),
});

export const AuditLogQuerySchema = z
	.strictObject({
		actorId: IdSchema.optional(),
		action: z.string().min(1).max(100).optional(),
		resourceType: z.string().max(50).optional(),
		resourceId: IdSchema.optional(),
		gravity: AuditLogGravitySchema.optional(),
		from: z.iso.datetime({ offset: true }).optional(),
		to: z.iso.datetime({ offset: true }).optional(),
		...paginationFields,
	})
	.refine(
		({ from, to }) => !from || !to || Date.parse(from) <= Date.parse(to),
		{
			message: "`from` must be earlier than or equal to `to`.",
			path: ["to"],
		},
	);

export const AuditLogListResponseSchema =
	paginatedResponseSchema(AuditLogSchema);

export type AuditLog = z.infer<typeof AuditLogSchema>;
export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;
export type AuditLogListResponse = z.infer<typeof AuditLogListResponseSchema>;
