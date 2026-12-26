/**
 * Response schemas of the organization resources (departments and teams).
 * They mirror the `departments` and `teams` tables after migration
 * 202612140006-fix-schema-gaps (team description, updated_at columns).
 */
import { z } from 'zod';

const idSchema = z.number().int().positive();
const timestampSchema = z.iso.datetime();

export const DepartmentSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

export const TeamSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  description: z.string().nullable(),
  department_id: idSchema,
  id_manager: idSchema,
  proposed_manager_id: idSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

export type Department = z.infer<typeof DepartmentSchema>;
export type Team = z.infer<typeof TeamSchema>;
