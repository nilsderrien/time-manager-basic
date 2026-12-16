/**
 * Backend-internal Zod schemas of the identity records (refresh tokens,
 * password reset tokens, OAuth accounts).
 *
 * They describe rows that hold secrets (token hashes) or link external
 * identities, so they deliberately live in the backend domain and are never
 * exported through shared/contracts: no API response may expose them.
 */
import { z } from "zod";

const idSchema = z.number().int().positive();
const timestampSchema = z.iso.datetime();

export const refreshTokenSchema = z.object({
	id: idSchema,
	user_id: idSchema,
	token_hash: z.string().min(1).max(255),
	family_id: z.uuid(),
	replaced_by_id: idSchema.nullable(),
	expires_at: timestampSchema,
	revoked_at: timestampSchema.nullable(),
	created_at: timestampSchema,
});

export const passwordResetTokenSchema = z.object({
	id: idSchema,
	user_id: idSchema,
	token_hash: z.string().min(1).max(255),
	purpose: z.enum(["reset", "invitation"]),
	expires_at: timestampSchema,
	used_at: timestampSchema.nullable(),
	revoked_at: timestampSchema.nullable(),
	failed_attempts: z.number().int().nonnegative(),
	created_at: timestampSchema,
});

export const oauthAccountSchema = z.object({
	id: idSchema,
	user_id: idSchema,
	provider: z.string().min(1).max(50),
	provider_user_id: z.string().min(1).max(255),
	created_at: timestampSchema,
});

export type RefreshToken = z.infer<typeof refreshTokenSchema>;
export type PasswordResetToken = z.infer<typeof passwordResetTokenSchema>;
export type OAuthAccount = z.infer<typeof oauthAccountSchema>;
