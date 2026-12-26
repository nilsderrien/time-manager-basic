/**
 * Inputs and list responses of the teams routes (`/api/teams`). The team
 * itself is TeamSchema (organization.schema.ts).
 */
import { z } from "zod";
import {
	IdSchema,
	paginatedResponseSchema,
	paginationFields,
} from "./common.schema.js";
import { TeamSchema } from "./organization.schema.js";
import { UserSchema, UserSummarySchema } from "./users.schema.js";

// A body carries a JSON number: no coercion, unlike URL params.
const bodyIdSchema = z.number().int().positive().max(2_147_483_647);

const teamFields = {
	name: z.string().trim().min(1).max(100),
	description: z.string().trim().max(2000).nullable(),
};

export const CreateTeamSchema = z.strictObject({
	name: teamFields.name,
	description: teamFields.description.optional(),
	department_id: bodyIdSchema,
	id_manager: bodyIdSchema,
});

export const UpdateTeamSchema = z.strictObject({
	name: teamFields.name.optional(),
	description: teamFields.description.optional(),
});

export const ChangeTeamManagerSchema = z.strictObject({
	id_manager: bodyIdSchema,
});

export const AddTeamMemberSchema = z.strictObject({ user_id: bodyIdSchema });

/** Query of `GET /api/teams`: pagination and filters. */
export const ListTeamsQuerySchema = z.strictObject({
	...paginationFields,
	departmentId: IdSchema.optional(),
	managerId: IdSchema.optional(),
	needsManager: z
	  .enum(['true', 'false'])
	  .transform((value) => value === 'true')
	  .optional(),
});

/** A team as returned by the API. */
export const TeamViewSchema = TeamSchema.extend({
	// True when `id_manager` is no longer an active manager.
	needs_manager: z.boolean(),
});

export const TeamPageSchema = paginatedResponseSchema(TeamViewSchema);

/** Query of `GET /api/teams/:teamId/candidates`. */
export const ListTeamCandidatesQuerySchema = z.strictObject({
  ...paginationFields,
  search: z.string().trim().min(1).max(100).optional(),
});

/** Accounts that can join a team: summaries only. */
export const TeamCandidatePageSchema = paginatedResponseSchema(UserSummarySchema);

/**
 * Members of a team: full profiles for its manager and the admins, summaries
 * for the other members.
 */
export const TeamMemberPageSchema = paginatedResponseSchema(
	z.union([UserSchema, UserSummarySchema]),
);

export type CreateTeamInput = z.infer<typeof CreateTeamSchema>;
export type UpdateTeamInput = z.infer<typeof UpdateTeamSchema>;
export type ChangeTeamManagerInput = z.infer<typeof ChangeTeamManagerSchema>;
export type AddTeamMemberInput = z.infer<typeof AddTeamMemberSchema>;
export type ListTeamsQuery = z.infer<typeof ListTeamsQuerySchema>;
export type TeamPage = z.infer<typeof TeamPageSchema>;
export type TeamView = z.infer<typeof TeamViewSchema>;
export type TeamMemberPage = z.infer<typeof TeamMemberPageSchema>;
export type ListTeamCandidatesQuery = z.infer<typeof ListTeamCandidatesQuerySchema>;
export type TeamCandidatePage = z.infer<typeof TeamCandidatePageSchema>;
