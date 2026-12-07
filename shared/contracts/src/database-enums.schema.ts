import { z } from 'zod';

export const LateJustificationStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
]);

export const LeaveRequestStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
]);

export const AuditLogGravitySchema = z.enum([
  'low',
  'medium',
  'high',
  'fatal',
]);

export type LateJustificationStatus = z.infer<
  typeof LateJustificationStatusSchema
>;
export type LeaveRequestStatus = z.infer<typeof LeaveRequestStatusSchema>;
export type AuditLogGravity = z.infer<typeof AuditLogGravitySchema>;
