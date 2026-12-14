import { z } from 'zod';
import { LeaveRequestStatusSchema } from './database-enums.schema.js';

const idSchema = z.number().int().positive();
const timestampSchema = z.iso.datetime();
const dateSchema = z.iso.date();

export const LeaveRequestSchema = z
  .object({
    id: idSchema,
    user_id: idSchema,
    manager_id: idSchema,
    start_date: dateSchema,
    end_date: dateSchema,
    status: LeaveRequestStatusSchema,
    manager_comment: z.string().nullable(),
    reviewed_at: timestampSchema.nullable(),
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .refine((request) => request.start_date <= request.end_date, {
    message: 'start_date doit être antérieure ou égale à end_date',
    path: ['end_date'],
  });

export type LeaveRequest = z.infer<typeof LeaveRequestSchema>;
