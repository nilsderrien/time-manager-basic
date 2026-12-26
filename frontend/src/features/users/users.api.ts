import {
  type AccountHandover,
  AccountHandoverSchema,
  type CreateUserInput,
  type DeleteMeInput,
  type ListUsersQuery,
  type UpdateMeInput,
  type UpdateUserInput,
  type User,
  type UserPage,
  UserPageSchema,
  UserSchema,
} from '@time-manager/contracts/users';
import { api } from '../../lib/api';

export type UserFilters = Partial<
  Pick<ListUsersQuery, 'search' | 'role' | 'isActive' | 'page' | 'limit'>
>;

export async function listUsers(filters: UserFilters = {}): Promise<UserPage> {
  const { data } = await api.get<unknown>('/users', { params: filters });
  return UserPageSchema.parse(data);
}

export async function getUser(id: number): Promise<User> {
  const { data } = await api.get<unknown>(`/users/${id}`);
  return UserSchema.parse(data);
}

export async function createUser(input: CreateUserInput): Promise<User> {
  const { data } = await api.post<unknown>('/users', input);
  return UserSchema.parse(data);
}

export async function updateUser(
  id: number,
  input: UpdateUserInput,
): Promise<User> {
  const { data } = await api.patch<unknown>(`/users/${id}`, input);
  return UserSchema.parse(data);
}

/** Soft deletion: the account is deactivated, its history is kept. */
export async function deactivateUser(id: number): Promise<void> {
  await api.delete(`/users/${id}`);
}

export async function reactivateUser(id: number): Promise<User> {
  const { data } = await api.patch<unknown>(`/users/${id}/status`, {
    is_active: true,
  });
  return UserSchema.parse(data);
}

export async function getMe(): Promise<User> {
  const { data } = await api.get<unknown>('/users/me');
  return UserSchema.parse(data);
}

/** Self-service edit: first name, last name and phone number only. */
export async function updateMe(input: UpdateMeInput): Promise<User> {
  const { data } = await api.patch<unknown>('/users/me', input);
  return UserSchema.parse(data);
}

/** What a manager has to hand over before deleting his account. */
export async function getHandover(): Promise<AccountHandover> {
  const { data } = await api.get<unknown>('/users/me/handover');
  return AccountHandoverSchema.parse(data);
}

/** GDPR deletion: the account is anonymized, time entries are kept. */
export async function deleteMe(input: DeleteMeInput): Promise<void> {
  await api.delete('/users/me', { data: input });
}
