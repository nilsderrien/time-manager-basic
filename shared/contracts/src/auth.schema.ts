/**
 * Contracts of the authentication and session routes (backend plan D6, D9):
 * login request, session responses (login and refresh), the identity
 * returned by `GET /api/auth/me`, the password policy, the body of
 * `PATCH /api/auth/password` (KAN-39) and the bodies of the forgotten
 * password flow (`POST /api/auth/password/forgot` and
 * `POST /api/auth/password/reset`, KAN-99) and the Microsoft sign-in
 * redirect codes and linking response (KAN-38).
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

/**
 * Complexity rules of every new password (KAN-39), shared by the backend
 * (validation) and the frontend (hints shown next to the field). They apply
 * whenever a password is chosen: password change, and later the reset
 * (KAN-99) and the temporary passwords of account creation (KAN-47).
 *
 * The maximum length bounds the cost of the scrypt hash for a single
 * request.
 */
export const PASSWORD_POLICY = {
  minLength: 12,
  maxLength: 128,
} as const;

/**
 * A new password satisfying PASSWORD_POLICY: 12 to 128 characters with at
 * least one lowercase letter, one uppercase letter, one digit and one
 * special character (anything that is neither a letter nor a digit).
 * Unicode classes are used so accented letters count as letters.
 */
export const PasswordSchema = z
  .string()
  .min(PASSWORD_POLICY.minLength, {
    message: `Le mot de passe doit contenir au moins ${PASSWORD_POLICY.minLength} caractères`,
  })
  .max(PASSWORD_POLICY.maxLength, {
    message: `Le mot de passe doit contenir au plus ${PASSWORD_POLICY.maxLength} caractères`,
  })
  .regex(/\p{Ll}/u, {
    message: 'Le mot de passe doit contenir au moins une lettre minuscule',
  })
  .regex(/\p{Lu}/u, {
    message: 'Le mot de passe doit contenir au moins une lettre majuscule',
  })
  .regex(/\p{Nd}/u, {
    message: 'Le mot de passe doit contenir au moins un chiffre',
  })
  .regex(/[^\p{L}\p{N}]/u, {
    message: 'Le mot de passe doit contenir au moins un caractère spécial',
  });

/**
 * Body of `PATCH /api/auth/password`. The current password is only checked
 * against the stored hash (no policy: it may be an old or temporary one);
 * the new one must follow PasswordSchema and differ from the current one.
 * Strict: unknown fields are rejected.
 */
export const ChangePasswordRequestSchema = z
  .strictObject({
    current_password: z.string().min(1),
    new_password: PasswordSchema,
  })
  .refine((body) => body.new_password !== body.current_password, {
    message: "Le nouveau mot de passe doit être différent de l'actuel",
    path: ['new_password'],
  });

/**
 * Body of `POST /api/auth/password/forgot` (KAN-99): the email of the
 * account to recover. The answer is always 202, whatever the email, so the
 * route never reveals whether an account exists. Strict: unknown fields are
 * rejected.
 */
export const ForgotPasswordRequestSchema = z.strictObject({
  email: z.email().max(255),
});

/**
 * Bounds of the reset token sent back by the client. The backend issues
 * 43-character base64url tokens (256 random bits); the bounds only reject
 * absurd inputs early, the token itself is checked against its stored hash.
 */
export const RESET_TOKEN_LIMITS = { minLength: 1, maxLength: 256 } as const;

/** The opaque reset token received by email (KAN-99). */
export const ResetTokenSchema = z
  .string()
  .min(RESET_TOKEN_LIMITS.minLength)
  .max(RESET_TOKEN_LIMITS.maxLength);

/**
 * Body of `POST /api/auth/password/reset` (KAN-99): the token received by
 * email and the new password, which must follow PasswordSchema. Strict:
 * unknown fields are rejected.
 */
export const ResetPasswordRequestSchema = z.strictObject({
  token: ResetTokenSchema,
  new_password: PasswordSchema,
});

/**
 * Codes of the `?auth_error=<code>` query parameter set on the frontend URL
 * when a Microsoft sign-in or account linking fails (KAN-38). The backend
 * redirects the browser there instead of answering an error body, because
 * the callback is a top-level navigation coming back from Microsoft.
 *
 * MICROSOFT_LOGIN_REFUSED deliberately covers every "no usable account"
 * case (Microsoft account not linked, email not trustworthy, unknown email,
 * deactivated user): the frontend must never learn whether an email exists.
 */
export const MICROSOFT_AUTH_ERROR_CODES = [
  // Missing, expired, tampered or mismatching `state` (or flow cookie).
  'MICROSOFT_INVALID_STATE',
  // The user cancelled on the Microsoft page (error=access_denied).
  'MICROSOFT_CANCELLED',
  // Microsoft answered an error, or the code / ID token was rejected.
  'MICROSOFT_PROVIDER_ERROR',
  // No active account can be signed in with this Microsoft account.
  'MICROSOFT_LOGIN_REFUSED',
  // Linking: this Microsoft account is already linked to another user.
  'MICROSOFT_ACCOUNT_ALREADY_LINKED',
  // Linking: the user already has another Microsoft account linked.
  'MICROSOFT_LINK_ALREADY_EXISTS',
  // Linking: the user who started the linking is no longer active.
  'MICROSOFT_LINK_REFUSED',
  // Unexpected server failure (database down...), details in the logs.
  'SERVER_ERROR',
] as const;

/** One of MICROSOFT_AUTH_ERROR_CODES. */
export const MicrosoftAuthErrorCodeSchema = z.enum(MICROSOFT_AUTH_ERROR_CODES);

/**
 * Body of `GET /api/auth/microsoft/link` (KAN-38): the Microsoft
 * authorization URL the frontend navigates to (`window.location.assign`).
 * The route is called with the bearer token, so it cannot be a redirect: a
 * script cannot follow a cross-origin 302 to Microsoft.
 */
export const MicrosoftAuthorizationResponseSchema = z.object({
  authorization_url: z.url(),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type SessionUser = z.infer<typeof SessionUserSchema>;
export type SessionResponse = z.infer<typeof SessionResponseSchema>;
export type LoginResponse = z.infer<typeof LoginResponseSchema>;
export type MeResponse = z.infer<typeof MeResponseSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;
export type MicrosoftAuthErrorCode = z.infer<typeof MicrosoftAuthErrorCodeSchema>;
export type MicrosoftAuthorizationResponse = z.infer<
  typeof MicrosoftAuthorizationResponseSchema
>;
