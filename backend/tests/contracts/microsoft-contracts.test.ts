/**
 * Unit tests of the Microsoft sign-in contracts (KAN-38): the list of the
 * `auth_error` redirect codes and the body of GET /api/auth/microsoft/link.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	MICROSOFT_AUTH_ERROR_CODES,
	MicrosoftAuthErrorCodeSchema,
	MicrosoftAuthorizationResponseSchema,
} from "@time-manager/contracts/auth";
import type { MicrosoftSignInErrorCode } from "../../src/domain/entities/microsoft-sign-in-flow.js";

describe("MicrosoftAuthErrorCodeSchema", () => {
	it("accepts every documented code", () => {
		for (const code of MICROSOFT_AUTH_ERROR_CODES) {
			assert.equal(MicrosoftAuthErrorCodeSchema.safeParse(code).success, true);
		}
	});

	it("lists every code the backend can send", () => {
		// Exhaustive record: adding a domain code breaks the type check here.
		const domainCodes: Record<MicrosoftSignInErrorCode, true> = {
			MICROSOFT_INVALID_STATE: true,
			MICROSOFT_CANCELLED: true,
			MICROSOFT_PROVIDER_ERROR: true,
			MICROSOFT_LOGIN_REFUSED: true,
			MICROSOFT_ACCOUNT_ALREADY_LINKED: true,
			MICROSOFT_LINK_ALREADY_EXISTS: true,
			MICROSOFT_LINK_REFUSED: true,
		};
		// SERVER_ERROR is added by the controller for unexpected failures.
		for (const code of [...Object.keys(domainCodes), "SERVER_ERROR"]) {
			assert.ok(
				(MICROSOFT_AUTH_ERROR_CODES as readonly string[]).includes(code),
				code,
			);
		}
	});

	it("rejects an unknown code", () => {
		assert.equal(
			MicrosoftAuthErrorCodeSchema.safeParse("UNKNOWN_EMAIL").success,
			false,
		);
	});
});

describe("MicrosoftAuthorizationResponseSchema", () => {
	it("accepts an absolute authorization URL", () => {
		const result = MicrosoftAuthorizationResponseSchema.safeParse({
			authorization_url:
				"https://login.microsoftonline.com/common/oauth2/v2.0/authorize?x=1",
		});
		assert.equal(result.success, true);
	});

	it("rejects a missing or malformed URL", () => {
		for (const body of [{}, { authorization_url: "not a url" }, null]) {
			assert.equal(
				MicrosoftAuthorizationResponseSchema.safeParse(body).success,
				false,
				JSON.stringify(body),
			);
		}
	});
});
