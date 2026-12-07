import { z } from 'zod';

const idSchema = z.number().int().positive();
const timestampSchema = z.iso.datetime();

export const DepartmentSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  created_at: timestampSchema,
});

export const TeamSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  department_id: idSchema,
  id_manager: idSchema,
  created_at: timestampSchema,
});

export type Department = z.infer<typeof DepartmentSchema>;
export type Team = z.infer<typeof TeamSchema>;
