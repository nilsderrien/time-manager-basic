import { z } from 'zod';
import { LateJustificationStatusSchema } from './database-enums.schema.js';

const idSchema = z.number().int().positive();
const timestampSchema = z.iso.datetime();

export const LateJustificationSchema = z.object({
  id: idSchema,
  time_entry_id: idSchema,
  user_id: idSchema,
  manager_id: idSchema,
  reason: z.string().min(1),
  status: LateJustificationStatusSchema,
  manager_comment: z.string().nullable(),
  reviewed_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

export type LateJustification = z.infer<typeof LateJustificationSchema>;
