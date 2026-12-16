/**
 * Contracts of the authentication and session routes (backend plan D6, D9):
 * login request, session responses (login and refresh) and the identity
 * returned by `GET /api/auth/me`.
 *
 * The refresh token never appears in a body: it travels in an httpOnly
 * cookie (`Path=/api/auth`) that the browser handles on its own.
 */
import { z } from 'zod';
import { UserRoleSchema } from './users.schema.js';

/** Body of `POST /api/auth/login` (and of its legacy alias `/api/login`). */
export const LoginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

/**
 * Identity of the authenticated user: `user` of the session responses and
 * body of `GET /api/auth/me`.
 */
export const SessionUserSchema = z.object({
  id: z.number().int().positive(),
  first_name: z.string(),
  last_name: z.string(),
  email: z.email(),
  role: UserRoleSchema,
  // True while the user must replace a temporary password (KAN-39).
  must_change_password: z.boolean(),
});

/**
 * Body of a successful `POST /api/auth/refresh`: a new access token (to send
 * as `Authorization: Bearer <access_token>`) and the current identity. The
 * rotated refresh token is set in the cookie.
 */
export const SessionResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.literal('Bearer'),
  /** Lifetime of the access token, in seconds. */
  expires_in: z.number().int().positive(),
  user: SessionUserSchema,
});

/**
 * Body of a successful login: the session response, plus the two fields of
 * the original contract kept until the frontend has migrated.
 *
 * @deprecated `token` (same value as `access_token`) and `role` (same value
 *   as `user.role`) will be removed with the `/api/login` alias (Phase 11).
 */
export const LoginResponseSchema = SessionResponseSchema.extend({
  token: z.string().min(1),
  role: UserRoleSchema,
});

/** Body of `GET /api/auth/me`. */
export const MeResponseSchema = SessionUserSchema;

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type SessionUser = z.infer<typeof SessionUserSchema>;
export type SessionResponse = z.infer<typeof SessionResponseSchema>;
export type LoginResponse = z.infer<typeof LoginResponseSchema>;
export type MeResponse = z.infer<typeof MeResponseSchema>;
