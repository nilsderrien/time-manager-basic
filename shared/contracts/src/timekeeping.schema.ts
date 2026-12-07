import { z } from 'zod';

const idSchema = z.number().int().positive();
const timestampSchema = z.iso.datetime();
const timeSchema = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/);

function timeToMilliseconds(value: string): number {
  const [hours, minutes, seconds = '0'] = value.split(':');
  return (
    Number(hours) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1_000
  );
}

export const EmployeeScheduleSchema = z
  .object({
    id: idSchema,
    user_id: idSchema,
    day_of_week: z.number().int().min(1).max(7),
    start_time: timeSchema,
    end_time: timeSchema,
    updated_at: timestampSchema,
  })
  .refine(
    (schedule) =>
      timeToMilliseconds(schedule.end_time) >
      timeToMilliseconds(schedule.start_time),
    {
      message: 'end_time doit être postérieure à start_time',
      path: ['end_time'],
    },
  );

export const TimeEntrySchema = z
  .object({
    id: idSchema,
    user_id: idSchema,
    h_in: timestampSchema,
    h_out: timestampSchema.nullable(),
    scheduled_start_at: timestampSchema,
    scheduled_end_at: timestampSchema,
    date: z.iso.date(),
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .refine(
    (entry) => entry.h_out === null || Date.parse(entry.h_out) > Date.parse(entry.h_in),
    {
      message: 'h_out doit être postérieure à h_in',
      path: ['h_out'],
    },
  )
  .refine(
    (entry) => Date.parse(entry.scheduled_end_at) > Date.parse(entry.scheduled_start_at),
    {
      message: 'scheduled_end_at doit être postérieure à scheduled_start_at',
      path: ['scheduled_end_at'],
    },
  );

export const TimeEntryCorrectionSchema = z.object({
  id: idSchema,
  time_entry_id: idSchema,
  corrected_by: idSchema.nullable(),
  reason: z.string().min(1),
  old_h_in: timestampSchema.nullable(),
  old_h_out: timestampSchema.nullable(),
  new_h_in: timestampSchema.nullable(),
  new_h_out: timestampSchema.nullable(),
  created_at: timestampSchema,
});

export type EmployeeSchedule = z.infer<typeof EmployeeScheduleSchema>;
export type TimeEntry = z.infer<typeof TimeEntrySchema>;
export type TimeEntryCorrection = z.infer<typeof TimeEntryCorrectionSchema>;
