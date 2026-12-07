import { z } from 'zod';

const idSchema = z.number().int().positive();

export const UserStatsSchema = z
  .object({
    id: idSchema,
    user_id: idSchema,
    period_start: z.iso.date(),
    period_end: z.iso.date(),
    total_worked_minutes: z.number().int().nonnegative(),
    average_lateness_minutes: z.number().min(0).max(999999.99),
    calculated_at: z.iso.datetime(),
  })
  .refine((stats) => stats.period_start <= stats.period_end, {
    message: 'period_start doit être antérieure ou égale à period_end',
    path: ['period_end'],
  });

export type UserStats = z.infer<typeof UserStatsSchema>;
