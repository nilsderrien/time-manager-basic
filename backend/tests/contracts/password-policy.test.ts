/**
 * Unit tests of the shared password policy (KAN-39): PasswordSchema accepts
 * only passwords following PASSWORD_POLICY, and ChangePasswordRequestSchema
 * also requires a new password different from the current one and rejects
 * unknown fields.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ChangePasswordRequestSchema,
	PASSWORD_POLICY,
	PasswordSchema,
} from "@time-manager/contracts/auth";

describe("PasswordSchema", () => {
	it("accepts passwords meeting every rule, accented letters included", () => {
		for (const password of [
			"Password123!",
			"Été-Solide-2026",
			`Aa1!${"x".repeat(PASSWORD_POLICY.maxLength - 4)}`,
		]) {
			assert.equal(PasswordSchema.safeParse(password).success, true, password);
		}
	});

	it("rejects a password breaking one rule, with a message per rule", () => {
		const cases: Array<[string, string]> = [
			["Short1!a", "au moins 12 caractères"],
			[`Aa1!${"x".repeat(PASSWORD_POLICY.maxLength)}`, "au plus 128"],
			["PASSWORD123!", "minuscule"],
			["password123!", "majuscule"],
			["Password!!!!", "chiffre"],
			["Password1234", "caractère spécial"],
		];
		for (const [password, expected] of cases) {
			const result = PasswordSchema.safeParse(password);
			assert.equal(result.success, false, password);
			assert.ok(
				result.error?.issues.some((issue) => issue.message.includes(expected)),
				`${password} should fail with "${expected}"`,
			);
		}
	});

	it("rejects non-string values", () => {
		for (const value of [undefined, null, 123456789012, ["Password123!"]]) {
			assert.equal(PasswordSchema.safeParse(value).success, false);
		}
	});
});

describe("ChangePasswordRequestSchema", () => {
	it("accepts a valid body", () => {
		const result = ChangePasswordRequestSchema.safeParse({
			current_password: "temp",
			new_password: "Password123!",
		});
		assert.equal(result.success, true);
	});

	it("rejects a new password equal to the current one, on new_password", () => {
		const result = ChangePasswordRequestSchema.safeParse({
			current_password: "Password123!",
			new_password: "Password123!",
		});
		assert.equal(result.success, false);
		assert.deepEqual(result.error?.issues[0]?.path, ["new_password"]);
	});

	it("rejects a missing field, an empty current password and unknown fields", () => {
		for (const body of [
			{ new_password: "Password123!" },
			{ current_password: "old" },
			{ current_password: "", new_password: "Password123!" },
			{
				current_password: "old",
				new_password: "Password123!",
				must_change_password: false,
			},
		]) {
			assert.equal(ChangePasswordRequestSchema.safeParse(body).success, false);
		}
	});
});
