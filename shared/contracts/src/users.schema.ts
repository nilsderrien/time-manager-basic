import { z } from 'zod';

export const UserRoleSchema = z.enum(['admin', 'manager', 'employee']);

export const UserSummarySchema = z.object({
  id: z.number().int().positive(),
  first_name: z.string(),
  last_name: z.string(),
  role: UserRoleSchema,
});

export const UserListSchema = z.array(UserSummarySchema);

const userFields = {
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  email: z.email().max(255),
  phone_number: z.string().max(20).nullable(),
  role: UserRoleSchema,
  profile_picture: z.string().max(255).nullable(),
  contract_start_date: z.iso.date(),
  contract_end_date: z.iso.date().nullable(),
  team_id: z.number().int().positive().nullable(),
};

export const UserSchema = z.object({
  id: z.number().int().positive(),
  ...userFields,
  is_active: z.boolean(),
  // True while the user must replace a temporary password (KAN-39).
  must_change_password: z.boolean(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

export const CreateUserSchema = z.object({
  first_name: userFields.first_name,
  last_name: userFields.last_name,
  email: userFields.email,
  role: UserRoleSchema.optional(),
  phone_number: z.string().max(20).nullable().optional(),
  profile_picture: z.string().max(255).nullable().optional(),
  contract_start_date: userFields.contract_start_date,
  contract_end_date: z.iso.date().nullable().optional(),
  team_id: z.number().int().positive().nullable().optional(),
});

export const UserDetailListSchema = z.array(UserSchema);

// Role and activation are separate operations: only an admin changes a role.
export const UpdateUserSchema = CreateUserSchema.omit({ role: true })
  .partial()
  .extend({ role: UserRoleSchema.optional() });

export const SetUserActiveSchema = z.object({ is_active: z.boolean() });

export type UserRole = z.infer<typeof UserRoleSchema>;
export type UserSummary = z.infer<typeof UserSummarySchema>;
export type User = z.infer<typeof UserSchema>;
export type CreateUserInput = z.infer<typeof CreateUserSchema>;
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;
