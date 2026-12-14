/**
 * Output DTO mappers of the users resource.
 *
 * Each mapper copies an explicit whitelist of fields into a new object typed
 * by the shared contract, so a column added to the table (or a password hash
 * loaded by mistake) can never reach a response: it would have to be added
 * here on purpose. Never `response.json()` a model instance directly.
 */
import type { User, UserSummary } from "@time-manager/contracts/users";
import type {
	UserRecord,
	UserSummary as UserSummaryRecord,
} from "../../domain/entities/user.js";
import { toIsoDateTime } from "./serialization.js";

/** Full profile of a user (UserSchema), without any credential. */
export function toUserDto(user: UserRecord): User {
	return {
		id: user.id,
		first_name: user.first_name,
		last_name: user.last_name,
		email: user.email,
		phone_number: user.phone_number,
		role: user.role,
		profile_picture: user.profile_picture,
		contract_start_date: user.contract_start_date,
		contract_end_date: user.contract_end_date,
		team_id: user.team_id,
		is_active: user.is_active,
		must_change_password: user.must_change_password,
		created_at: toIsoDateTime(user.created_at),
		updated_at: toIsoDateTime(user.updated_at),
	};
}

/** Public summary of a user (UserSummarySchema), used by listings. */
export function toUserSummaryDto(user: UserSummaryRecord): UserSummary {
	return {
		id: user.id,
		first_name: user.first_name,
		last_name: user.last_name,
		role: user.role,
	};
}
