/**
 * Unit tests of the Microsoft sign-in configuration (KAN-38): defaults of
 * the redirect URI and the frontend URL, the three variables that enable
 * the sign-in, the tenant validation and the startup warnings.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	assertMicrosoftConfig,
	loadMicrosoftSettings,
	parseTenantId,
} from "../../src/config/microsoft.js";

const TENANT = "11111111-2222-3333-4444-555555555555";

/** A complete configuration, overridable. */
const complete = (overrides: Record<string, string | undefined> = {}) => ({
	MICROSOFT_CLIENT_ID: "client-id",
	MICROSOFT_CLIENT_SECRET: "client-secret", // gitleaks:allow
	MICROSOFT_TENANT_ID: TENANT,
	...overrides,
});

describe("loadMicrosoftSettings", () => {
	it("is disabled with local defaults when nothing is set", () => {
		assert.deepEqual(loadMicrosoftSettings({}), {
			oauth: null,
			frontendUrl: "http://localhost/",
		});
	});

	it("is enabled when the three credentials are set", () => {
		assert.deepEqual(loadMicrosoftSettings(complete()), {
			oauth: {
				clientId: "client-id",
				clientSecret: "client-secret",
				tenantId: TENANT,
				redirectUri: "http://localhost/api/auth/microsoft/callback",
			},
			frontendUrl: "http://localhost/",
		});
	});

	it("stays disabled when any credential is missing or blank", () => {
		for (const name of [
			"MICROSOFT_CLIENT_ID",
			"MICROSOFT_CLIENT_SECRET",
			"MICROSOFT_TENANT_ID",
		]) {
			assert.equal(
				loadMicrosoftSettings(complete({ [name]: "  " })).oauth,
				null,
			);
			assert.equal(
				loadMicrosoftSettings(complete({ [name]: undefined })).oauth,
				null,
			);
		}
	});

	it("reads custom redirect and frontend URLs", () => {
		const settings = loadMicrosoftSettings(
			complete({
				MICROSOFT_REDIRECT_URI:
					"https://tm.example.com/api/auth/microsoft/callback",
				FRONTEND_URL: "https://tm.example.com/app",
			}),
		);
		assert.equal(
			settings.oauth?.redirectUri,
			"https://tm.example.com/api/auth/microsoft/callback",
		);
		assert.equal(settings.frontendUrl, "https://tm.example.com/app");
	});

	it("rejects URLs that are not absolute http(s) URLs", () => {
		for (const value of ["/relative", "ftp://host/x", "not a url"]) {
			assert.throws(
				() => loadMicrosoftSettings({ FRONTEND_URL: value }),
				/FRONTEND_URL/,
			);
			assert.throws(
				() => loadMicrosoftSettings({ MICROSOFT_REDIRECT_URI: value }),
				/MICROSOFT_REDIRECT_URI/,
			);
		}
	});

	it("rejects a malformed tenant even without the other values", () => {
		assert.throws(
			() => loadMicrosoftSettings({ MICROSOFT_TENANT_ID: "contoso" }),
			/MICROSOFT_TENANT_ID/,
		);
	});
});

describe("parseTenantId", () => {
	it("accepts a GUID (lower-cased) and the three aliases", () => {
		assert.equal(parseTenantId(TENANT.toUpperCase()), TENANT);
		for (const alias of ["common", "organizations", "consumers"]) {
			assert.equal(parseTenantId(alias), alias);
		}
		assert.equal(parseTenantId("Common"), "common");
	});

	it("rejects anything else", () => {
		for (const value of ["contoso.onmicrosoft.com", "1234", `${TENANT}x`]) {
			assert.throws(() => parseTenantId(value), /MICROSOFT_TENANT_ID/);
		}
	});
});

describe("assertMicrosoftConfig", () => {
	it("reports nothing when enabled or entirely unset", () => {
		assert.deepEqual(assertMicrosoftConfig(complete()), []);
		assert.deepEqual(assertMicrosoftConfig({}), []);
	});

	it("warns about a partial configuration, naming the missing variables", () => {
		const [problem] = assertMicrosoftConfig({ MICROSOFT_CLIENT_ID: "id" });
		assert.match(
			problem ?? "",
			/MICROSOFT_CLIENT_SECRET, MICROSOFT_TENANT_ID not set/,
		);
		assert.ok(!(problem ?? "").includes("MICROSOFT_CLIENT_ID,"));
	});

	it("throws on a malformed value", () => {
		assert.throws(
			() => assertMicrosoftConfig({ FRONTEND_URL: "nope" }),
			/FRONTEND_URL/,
		);
	});
});
