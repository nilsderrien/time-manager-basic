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

describe("MicrosoftAuthErrorCodeSchema", () => {
	it("accepts every documented code", () => {
		for (const code of MICROSOFT_AUTH_ERROR_CODES) {
			assert.equal(MicrosoftAuthErrorCodeSchema.safeParse(code).success, true);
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
