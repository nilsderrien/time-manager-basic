import { z } from 'zod';
import { IdSchema, paginatedResponseSchema, paginationFields } from './common.schema.js';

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

// An anonymized account keeps `deleted-<id>@invalid`, which is not a valid
// address: accepted in responses only, never as an input.
const accountEmailSchema = z.union([
  userFields.email,
  z.string().regex(/^deleted-\d+@invalid$/),
]);

export const UserSchema = z.object({
  id: z.number().int().positive(),
  ...userFields,
  email: accountEmailSchema,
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

// Only an admin changes a role (checked by the use case).
export const UpdateUserSchema = z.strictObject({
  first_name: userFields.first_name.optional(),
  last_name: userFields.last_name.optional(),
  email: userFields.email.optional(),
  phone_number: userFields.phone_number.optional(),
  role: UserRoleSchema.optional(),
  profile_picture: userFields.profile_picture.optional(),
  contract_start_date: userFields.contract_start_date.optional(),
  contract_end_date: userFields.contract_end_date.optional(),
  team_id: userFields.team_id.optional(),
});

// Self-service profile: nothing else (email, role, team...) is editable.
export const UpdateMeSchema = z.strictObject({
  first_name: userFields.first_name.optional(),
  last_name: userFields.last_name.optional(),
  phone_number: userFields.phone_number.optional(),
});

/**
 * Optional body of `DELETE /api/users/me`: the successor a manager proposes
 * for each team he leads.
 */
export const DeleteMeSchema = z
  .strictObject({
    successors: z
      .array(
        z.strictObject({
          team_id: z.number().int().positive(),
          manager_id: z.number().int().positive(),
        }),
      )
      .max(100)
      .default([]),
  })
  .default({ successors: [] });

/** `GET /api/users/me/handover`: what a leaving manager has to hand over. */
export const AccountHandoverSchema = z.object({
  teams: z.array(z.object({ id: z.number().int().positive(), name: z.string() })),
  candidates: UserListSchema,
});

/** Query of `GET /api/users`: pagination and filters. */
export const ListUsersQuerySchema = z.strictObject({
  ...paginationFields,
  search: z.string().trim().min(1).max(100).optional(),
  role: UserRoleSchema.optional(),
  teamId: IdSchema.optional(),
  departmentId: IdSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export const UserPageSchema = paginatedResponseSchema(UserSchema);

export const SetUserActiveSchema = z.strictObject({ is_active: z.literal(true) });

export type UserRole = z.infer<typeof UserRoleSchema>;
export type UserSummary = z.infer<typeof UserSummarySchema>;
export type User = z.infer<typeof UserSchema>;
export type CreateUserInput = z.infer<typeof CreateUserSchema>;
export type ListUsersQuery = z.infer<typeof ListUsersQuerySchema>;
export type UserPage = z.infer<typeof UserPageSchema>;
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;
export type UpdateMeInput = z.infer<typeof UpdateMeSchema>;
export type DeleteMeInput = z.infer<typeof DeleteMeSchema>;
export type AccountHandover = z.infer<typeof AccountHandoverSchema>;
