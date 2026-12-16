/**
 * Output DTO mappers of the session routes (login, refresh, me).
 *
 * As for the other resources, every field is copied explicitly from a
 * whitelist, so neither a password hash nor the refresh token itself can
 * reach a response body: the refresh token only travels in its cookie.
 */
import type {
	LoginResponse,
	SessionResponse,
	SessionUser as SessionUserDto,
} from "@time-manager/contracts/auth";
import type { SessionUser } from "../../domain/entities/user.js";
import type { IssuedSession } from "../../usecases/services/session-issuer.service.js";

/** Identity of the authenticated user (SessionUserSchema). */
export function toSessionUserDto(user: SessionUser): SessionUserDto {
	return {
		id: user.id,
		first_name: user.first_name,
		last_name: user.last_name,
		email: user.email,
		role: user.role,
		must_change_password: user.must_change_password,
	};
}

/** Body of a refresh (SessionResponseSchema): never the refresh token. */
export function toSessionResponseDto(session: IssuedSession): SessionResponse {
	return {
		access_token: session.accessToken,
		token_type: "Bearer",
		expires_in: session.accessTokenExpiresInSeconds,
		user: toSessionUserDto(session.user),
	};
}

/**
 * Body of a login (LoginResponseSchema): the session response plus the
 * deprecated `token` and `role` fields that the current frontend reads
 * (features/auth/LoginPage.tsx), kept until it has migrated.
 */
export function toLoginResponseDto(session: IssuedSession): LoginResponse {
	return {
		...toSessionResponseDto(session),
		token: session.accessToken,
		role: session.user.role,
	};
}
