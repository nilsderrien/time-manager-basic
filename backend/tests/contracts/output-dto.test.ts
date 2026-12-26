/**
 * Tests of the output DTO mappers (no database): every mapped object matches
 * its shared contract exactly (no extra key) and never contains a password
 * or a token hash, even when the source object carries one.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	DepartmentSchema,
	LoginResponseSchema,
	SessionResponseSchema,
	SessionUserSchema,
	TeamViewSchema,
	UserSchema,
	UserSummarySchema,
} from "@time-manager/contracts";
import {
	toDepartmentDto,
	toTeamDto,
} from "../../src/controllers/dto/organization.dto.js";
import { FORBIDDEN_OUTPUT_KEYS } from "../../src/controllers/dto/serialization.js";
import {
	toLoginResponseDto,
	toSessionResponseDto,
	toSessionUserDto,
} from "../../src/controllers/dto/session.dto.js";
import {
	toUserDto,
	toUserSummaryDto,
} from "../../src/controllers/dto/user.dto.js";
import type { UserRecord } from "../../src/domain/entities/user.js";

const created = new Date("2026-01-05T09:00:00.000Z");
const updated = new Date("2026-01-06T10:30:00.000Z");

/** A user record polluted with credentials, as a careless query could load. */
const user = {
	id: 2,
	first_name: "Alex",
	last_name: "Martin",
	email: "alex@example.com",
	phone_number: null,
	role: "employee",
	profile_picture: null,
	contract_start_date: "2025-01-01",
	contract_end_date: null,
	team_id: 4,
	is_active: true,
	must_change_password: true,
	created_at: created,
	updated_at: updated,
	password: "salt:hash",
	token_hash: "abcdef",
} satisfies UserRecord & Record<string, unknown>;

/** Asserts that no forbidden key appears anywhere in the serialized value. */
function assertNoCredentials(value: unknown): void {
	const json = JSON.stringify(value);
	for (const key of FORBIDDEN_OUTPUT_KEYS) {
		assert.ok(!json.includes(`"${key}"`), `${key} leaked`);
	}
	assert.ok(!json.includes("salt:hash") && !json.includes("abcdef"));
}

describe("output DTO mappers", () => {
	it("maps a user to the exact UserSchema contract", () => {
		const dto = toUserDto(user);

		assert.equal(UserSchema.strict().safeParse(dto).success, true);
		assert.equal(dto.created_at, "2026-01-05T09:00:00.000Z");
		assert.equal(dto.must_change_password, true);
		assertNoCredentials(dto);
	});

	it("maps a user summary to the exact UserSummarySchema contract", () => {
		const dto = toUserSummaryDto(user);

		assert.deepEqual(dto, {
			id: 2,
			first_name: "Alex",
			last_name: "Martin",
			role: "employee",
		});
		assert.equal(UserSummarySchema.strict().safeParse(dto).success, true);
		assertNoCredentials(dto);
	});

	it("maps departments and teams to their contracts", () => {
		const department = toDepartmentDto({
			id: 1,
			name: "Finance",
			created_at: created,
			updated_at: updated,
		});
		const team = toTeamDto({
			id: 3,
			name: "Payroll",
			description: null,
			department_id: 1,
			id_manager: 2,
			proposed_manager_id: null,
			needs_manager: false,
			created_at: created,
			updated_at: updated,
		});

		assert.equal(DepartmentSchema.strict().safeParse(department).success, true);
		assert.equal(TeamViewSchema.strict().safeParse(team).success, true);
		assert.equal(team.updated_at, "2026-01-06T10:30:00.000Z");
	});

	it("maps a session to the login and refresh contracts, without the refresh token", () => {
		const session = {
			user,
			accessToken: "jwt",
			accessTokenExpiresInSeconds: 900,
			refreshToken: "opaque-refresh-token",
			refreshTokenExpiresAt: updated,
			storedRefreshToken: {
				id: 1,
				user_id: 2,
				family_id: "f",
				expires_at: updated,
				revoked_at: null,
				replaced_by_id: null,
			},
		};

		const identity = toSessionUserDto(user);
		const refreshed = toSessionResponseDto(session);
		const login = toLoginResponseDto(session);

		assert.equal(SessionUserSchema.strict().safeParse(identity).success, true);
		assert.equal(
			SessionResponseSchema.strict().safeParse(refreshed).success,
			true,
		);
		assert.equal(LoginResponseSchema.strict().safeParse(login).success, true);
		assert.equal(login.token, "jwt");
		assert.equal(login.role, "employee");
		for (const dto of [identity, refreshed, login]) {
			assertNoCredentials(dto);
			assert.ok(!JSON.stringify(dto).includes("opaque-refresh-token"));
		}
	});
});
