import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as sharedContracts from "@time-manager/contracts";
import {
	AuditLogSchema,
	CreateUserSchema,
	DepartmentSchema,
	EmployeeScheduleSchema,
	LateJustificationSchema,
	LeaveRequestSchema,
	TeamSchema,
	TimeEntryCorrectionSchema,
	TimeEntrySchema,
	UserSchema,
	UserStatsSchema,
} from "@time-manager/contracts";
import {
	oauthAccountSchema,
	passwordResetTokenSchema,
	refreshTokenSchema,
} from "../../src/domain/entities/identity-records.js";

describe("database model schemas", () => {
	it("accepts representative rows matching each database table", () => {
		const timestamp = "2026-01-05T09:00:00.000Z";

		assert.equal(
			UserSchema.safeParse({
				id: 2,
				first_name: "Alex",
				last_name: "Martin",
				email: "alex@example.com",
				phone_number: null,
				role: "employee",
				profile_picture: null,
				contract_start_date: "2025-01-01",
				contract_end_date: null,
				team_id: null,
				is_active: true,
				must_change_password: false,
				created_at: timestamp,
				updated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			CreateUserSchema.safeParse({
				first_name: "Alex",
				last_name: "Martin",
				email: "alex@example.com",
				contract_start_date: "2025-01-01",
			}).success,
			true,
		);
		assert.equal(
			DepartmentSchema.safeParse({
				id: 1,
				name: "Finance",
				created_at: timestamp,
				updated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			TeamSchema.safeParse({
				id: 1,
				name: "Payroll",
				description: null,
				department_id: 1,
				id_manager: 2,
				proposed_manager_id: null,
				created_at: timestamp,
				updated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			EmployeeScheduleSchema.safeParse({
				id: 1,
				user_id: 2,
				day_of_week: 1,
				start_time: "09:00:00",
				end_time: "17:00:00",
				updated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			TimeEntrySchema.safeParse({
				id: 1,
				user_id: 2,
				h_in: timestamp,
				h_out: null,
				scheduled_start_at: timestamp,
				scheduled_end_at: "2026-01-05T17:00:00.000Z",
				date: "2026-01-05",
				created_at: timestamp,
				updated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			TimeEntryCorrectionSchema.safeParse({
				id: 1,
				time_entry_id: 1,
				corrected_by: null,
				reason: "Correction requested",
				old_h_in: timestamp,
				old_h_out: null,
				new_h_in: "2026-01-05T09:05:00.000Z",
				new_h_out: null,
				created_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			UserStatsSchema.safeParse({
				id: 1,
				user_id: 2,
				period_start: "2026-01-01",
				period_end: "2026-01-31",
				total_worked_minutes: 9600,
				average_lateness_minutes: 2.5,
				calculated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			LateJustificationSchema.safeParse({
				id: 1,
				time_entry_id: 1,
				user_id: 2,
				manager_id: 3,
				reason: "Public transport delay",
				status: "pending",
				manager_comment: null,
				reviewed_at: null,
				created_at: timestamp,
				updated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			LeaveRequestSchema.safeParse({
				id: 1,
				user_id: 2,
				manager_id: 3,
				start_date: "2026-02-01",
				end_date: "2026-02-05",
				status: "pending",
				manager_comment: null,
				reviewed_at: null,
				created_at: timestamp,
				updated_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			refreshTokenSchema.safeParse({
				id: 1,
				user_id: 2,
				token_hash: "hashed-token",
				family_id: "5b3f8a52-8f0e-4c55-9b7e-3f1d2c4a6e01",
				replaced_by_id: null,
				expires_at: timestamp,
				revoked_at: null,
				created_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			passwordResetTokenSchema.safeParse({
				id: 1,
				user_id: 2,
				token_hash: "hashed-token",
				purpose: "reset",
				expires_at: timestamp,
				used_at: null,
				revoked_at: null,
				failed_attempts: 0,
				created_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			oauthAccountSchema.safeParse({
				id: 1,
				user_id: 2,
				provider: "microsoft",
				provider_user_id: "external-id",
				created_at: timestamp,
			}).success,
			true,
		);
		assert.equal(
			AuditLogSchema.safeParse({
				id: 1,
				actor_user_id: null,
				target_type: "user",
				target_id: 2,
				gravity: "low",
				action: "login",
				reason: null,
				message: "User signed in",
				changes: null,
				created_at: timestamp,
			}).success,
			true,
		);
	});

	it("rejects invalid database constraints and reversed intervals", () => {
		assert.equal(
			EmployeeScheduleSchema.safeParse({
				id: 1,
				user_id: 2,
				day_of_week: 8,
				start_time: "09:00:00",
				end_time: "17:00:00",
				updated_at: "2026-01-05T09:00:00.000Z",
			}).success,
			false,
		);
		assert.equal(
			EmployeeScheduleSchema.safeParse({
				id: 1,
				user_id: 2,
				day_of_week: 1,
				start_time: "17:00:00",
				end_time: "09:00:00",
				updated_at: "2026-01-05T09:00:00.000Z",
			}).success,
			false,
		);
		assert.equal(
			LeaveRequestSchema.safeParse({
				id: 1,
				user_id: 2,
				manager_id: 3,
				start_date: "2026-02-05",
				end_date: "2026-02-01",
				status: "pending",
				manager_comment: null,
				reviewed_at: null,
				created_at: "2026-01-05T09:00:00.000Z",
				updated_at: "2026-01-05T09:00:00.000Z",
			}).success,
			false,
		);
		assert.equal(
			TimeEntrySchema.safeParse({
				id: 1,
				user_id: 2,
				h_in: "2026-01-05T09:00:00.000Z",
				h_out: "2026-01-05T08:00:00.000Z",
				scheduled_start_at: "2026-01-05T09:00:00.000Z",
				scheduled_end_at: "2026-01-05T17:00:00.000Z",
				date: "2026-01-05",
				created_at: "2026-01-05T09:00:00.000Z",
				updated_at: "2026-01-05T09:00:00.000Z",
			}).success,
			false,
		);
	});

	it("keeps sensitive identity record schemas backend-internal", () => {
		assert.equal("refreshTokenSchema" in sharedContracts, false);
		assert.equal("passwordResetTokenSchema" in sharedContracts, false);
		assert.equal("oauthAccountSchema" in sharedContracts, false);
	});
});
