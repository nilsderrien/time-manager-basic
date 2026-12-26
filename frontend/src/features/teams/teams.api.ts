import {
  type AddTeamMemberInput,
  type CreateTeamInput,
  type ListTeamsQuery,
  type TeamCandidatePage,
  TeamCandidatePageSchema,
  type TeamMemberPage,
  TeamMemberPageSchema,
  type TeamPage,
  TeamPageSchema,
  type TeamView,
  TeamViewSchema,
  type UpdateTeamInput,
} from '@time-manager/contracts/teams';
import { api } from '../../lib/api';

export type TeamFilters = Partial<ListTeamsQuery>;

/** Fired on `window` once a team got another manager. */
export const MANAGER_CHANGED = 'team-manager-changed';

export async function listTeams(filters: TeamFilters = {}): Promise<TeamPage> {
  const { data } = await api.get<unknown>('/teams', { params: filters });
  return TeamPageSchema.parse(data);
}

export async function getTeam(id: number): Promise<TeamView> {
  const { data } = await api.get<unknown>(`/teams/${id}`);
  return TeamViewSchema.parse(data);
}

export async function createTeam(input: CreateTeamInput): Promise<TeamView> {
  const { data } = await api.post<unknown>('/teams', input);
  return TeamViewSchema.parse(data);
}

export async function updateTeam(
  id: number,
  input: UpdateTeamInput,
): Promise<TeamView> {
  const { data } = await api.patch<unknown>(`/teams/${id}`, input);
  return TeamViewSchema.parse(data);
}

export async function changeTeamManager(
  id: number,
  managerId: number,
): Promise<TeamView> {
  const { data } = await api.patch<unknown>(`/teams/${id}/manager`, {
    id_manager: managerId,
  });
  window.dispatchEvent(new Event(MANAGER_CHANGED));
  return TeamViewSchema.parse(data);
}

export async function deleteTeam(id: number): Promise<void> {
  await api.delete(`/teams/${id}`);
}

export async function listTeamMembers(
  teamId: number,
  page: number,
  limit: number,
): Promise<TeamMemberPage> {
  const { data } = await api.get<unknown>(`/teams/${teamId}/members`, {
    params: { page, limit },
  });
  return TeamMemberPageSchema.parse(data);
}

export async function listTeamCandidates(
  teamId: number,
  search: string,
): Promise<TeamCandidatePage> {
  const { data } = await api.get<unknown>(`/teams/${teamId}/candidates`, {
    params: search ? { search } : {},
  });
  return TeamCandidatePageSchema.parse(data);
}

export async function addTeamMember(
  teamId: number,
  userId: number,
): Promise<void> {
  const body: AddTeamMemberInput = { user_id: userId };
  await api.post(`/teams/${teamId}/members`, body);
}

export async function removeTeamMember(
  teamId: number,
  userId: number,
): Promise<void> {
  await api.delete(`/teams/${teamId}/members/${userId}`);
}
