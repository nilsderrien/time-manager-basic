/**
 * Unit tests of the forgotten password contracts (KAN-99): the bodies of
 * POST /api/auth/password/forgot and POST /api/auth/password/reset are
 * strict, the email must be valid, the token bounded and the new password
 * must follow the shared policy.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ForgotPasswordRequestSchema,
	RESET_TOKEN_LIMITS,
	ResetPasswordRequestSchema,
	ResetTokenSchema,
} from "@time-manager/contracts/auth";

describe("ForgotPasswordRequestSchema", () => {
	it("accepts a valid email", () => {
		const result = ForgotPasswordRequestSchema.safeParse({
			email: "someone@test.local",
		});
		assert.equal(result.success, true);
	});

	it("rejects a missing, malformed or oversized email", () => {
		for (const body of [
			{},
			{ email: "" },
			{ email: "not-an-email" },
			{ email: 42 },
			{ email: `${"a".repeat(250)}@test.local` },
			null,
			"someone@test.local",
		]) {
			assert.equal(
				ForgotPasswordRequestSchema.safeParse(body).success,
				false,
				JSON.stringify(body),
			);
		}
	});

	it("rejects unknown fields (strict)", () => {
		const result = ForgotPasswordRequestSchema.safeParse({
			email: "someone@test.local",
			role: "admin",
		});
		assert.equal(result.success, false);
	});
});

describe("ResetTokenSchema", () => {
	it("accepts a token within the bounds", () => {
		assert.equal(ResetTokenSchema.safeParse("a".repeat(43)).success, true);
		assert.equal(
			ResetTokenSchema.safeParse("a".repeat(RESET_TOKEN_LIMITS.maxLength))
				.success,
			true,
		);
	});

	it("rejects an empty, oversized or non-string token", () => {
		for (const value of [
			"",
			"a".repeat(RESET_TOKEN_LIMITS.maxLength + 1),
			123,
			null,
		]) {
			assert.equal(ResetTokenSchema.safeParse(value).success, false);
		}
	});
});

describe("ResetPasswordRequestSchema", () => {
	it("accepts a token and a new password following the policy", () => {
		const result = ResetPasswordRequestSchema.safeParse({
			token: "opaque-token",
			new_password: "Password123!",
		});
		assert.equal(result.success, true);
	});

	it("rejects a new password breaking the policy, on new_password", () => {
		const result = ResetPasswordRequestSchema.safeParse({
			token: "opaque-token",
			new_password: "weakpassword",
		});
		assert.equal(result.success, false);
		assert.ok(
			result.error?.issues.every((issue) => issue.path[0] === "new_password"),
		);
	});

	it("rejects a missing token or password", () => {
		for (const body of [
			{ new_password: "Password123!" },
			{ token: "opaque-token" },
			{ token: "", new_password: "Password123!" },
			{},
		]) {
			assert.equal(ResetPasswordRequestSchema.safeParse(body).success, false);
		}
	});

	it("rejects unknown fields (strict)", () => {
		const result = ResetPasswordRequestSchema.safeParse({
			token: "opaque-token",
			new_password: "Password123!",
			user_id: 1,
		});
		assert.equal(result.success, false);
	});
});
