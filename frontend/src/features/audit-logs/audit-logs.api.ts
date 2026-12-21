import {
  type AuditLogListResponse,
  AuditLogListResponseSchema,
  type AuditLogQuery,
} from '@time-manager/contracts';
import { api } from '../../lib/api';

export async function listAuditLogs(
  query: AuditLogQuery,
): Promise<AuditLogListResponse> {
  const { data } = await api.get<unknown>('/audit-logs', { params: query });
  return AuditLogListResponseSchema.parse(data);
}
