import {
  type CreateUserInput,
  type UpdateUserInput,
  type User,
  UserDetailListSchema,
  UserSchema,
} from '@time-manager/contracts/users';
import { api } from '../../lib/api';

export async function listUsers(): Promise<User[]> {
  const { data } = await api.get<unknown>('/users');
  return UserDetailListSchema.parse(data);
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

export async function setUserActive(
  id: number,
  isActive: boolean,
): Promise<User> {
  const { data } = await api.patch<unknown>(`/users/${id}/status`, {
    is_active: isActive,
  });
  return UserSchema.parse(data);
}

export async function deleteUser(id: number): Promise<void> {
  await api.delete(`/users/${id}`);
}
