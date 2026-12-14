import { z } from 'zod';

export const LateJustificationStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
]);

// Mirrors the PostgreSQL enum leave_request_status ("cancelled" = withdrawn
// by its author, added by migration 202612140006-fix-schema-gaps).
export const LeaveRequestStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  'cancelled',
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
