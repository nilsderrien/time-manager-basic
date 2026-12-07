import { z } from 'zod';
import { AuditLogGravitySchema } from './database-enums.schema.js';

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

export type AuditLog = z.infer<typeof AuditLogSchema>;
