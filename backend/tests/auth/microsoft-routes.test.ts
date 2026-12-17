/**
 * HTTP tests of the Microsoft sign-in routes (KAN-38) that need no
 * database: every route answers 503 OAUTH_NOT_CONFIGURED while the
 * MICROSOFT_* variables are missing, the composition root enables the
 * sign-in only when they are all set (without contacting Microsoft), and
 * the frontend redirect keeps the configured path and query.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createApp } from "../../src/app.js";
import { createDependencies } from "../../src/composition-root.js";
import { logger } from "../../src/config/logger.js";
import { frontendRedirect } from "../../src/controllers/microsoft-auth.controller.js";
import {
	createFakeDependencies,
	fakeTokenFor,
} from "../helpers/fake-dependencies.js";
import {
	type HttpMethod,
	startTestServer,
	type TestServer,
} from "../helpers/http.js";

/** The four Microsoft routes. */
const ROUTES: Array<[HttpMethod, string]> = [
	["GET", "/api/auth/microsoft"],
	["GET", "/api/auth/microsoft/callback?code=c&state=s"],
	["GET", "/api/auth/microsoft/link"],
	["DELETE", "/api/auth/microsoft/link"],
];

describe("Microsoft routes without configuration", () => {
	let server: TestServer;

	before(async () => {
		server = await startTestServer(
			createApp(async () => {}, logger, createFakeDependencies()),
		);
	});

	after(() => server.close());

	it("answer 503 OAUTH_NOT_CONFIGURED, authenticated or not", async () => {
		for (const [method, path] of ROUTES) {
			for (const token of [undefined, fakeTokenFor("employee")]) {
				const response = await server.request(method, path, {
					redirect: "manual",
					...(token ? { token } : {}),
				});
				assert.equal(response.status, 503, `${method} ${path}`);
				assert.equal(response.body.error.code, "OAUTH_NOT_CONFIGURED");
			}
		}
	});
});

describe("createDependencies and the Microsoft settings", () => {
	const NAMES = [
		"MICROSOFT_CLIENT_ID",
		"MICROSOFT_CLIENT_SECRET",
		"MICROSOFT_TENANT_ID",
		"FRONTEND_URL",
	] as const;

	/** Runs `work` with the given variables, restoring them afterwards. */
	function withEnv(
		values: Partial<Record<(typeof NAMES)[number], string>>,
		work: () => void,
	) {
		const saved = NAMES.map((name) => [name, process.env[name]] as const);
		for (const name of NAMES) delete process.env[name];
		Object.assign(process.env, values);
		try {
			work();
		} finally {
			for (const [name, value] of saved) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		}
	}

	it("disables the sign-in without credentials", () => {
		withEnv({}, () => {
			const dependencies = createDependencies();
			assert.equal(dependencies.microsoft, null);
			assert.equal(dependencies.frontendUrl, "http://localhost/");
		});
	});

	it("enables the openid-client adapter when the three credentials are set", () => {
		withEnv(
			{
				MICROSOFT_CLIENT_ID: "client-id",
				MICROSOFT_CLIENT_SECRET: "client-secret", // gitleaks:allow
				MICROSOFT_TENANT_ID: "common",
				FRONTEND_URL: "https://tm.example.com/app",
			},
			() => {
				// Building it contacts nobody: discovery is lazy.
				const dependencies = createDependencies();
				assert.ok(dependencies.microsoft);
				assert.equal(dependencies.frontendUrl, "https://tm.example.com/app");
			},
		);
	});

	it("lets the caller disable it explicitly", () => {
		withEnv(
			{
				MICROSOFT_CLIENT_ID: "id",
				MICROSOFT_CLIENT_SECRET: "s",
				MICROSOFT_TENANT_ID: "common",
			},
			() => {
				assert.equal(
					createDependencies({ microsoftIdentityProvider: null }).microsoft,
					null,
				);
			},
		);
	});
});

describe("frontendRedirect", () => {
	it("adds the parameter and keeps the frontend path and query", () => {
		assert.equal(
			frontendRedirect(
				"http://localhost/",
				"auth_error",
				"MICROSOFT_CANCELLED",
			),
			"http://localhost/?auth_error=MICROSOFT_CANCELLED",
		);
		assert.equal(
			frontendRedirect(
				"https://tm.example.com/app/login?lang=fr",
				"microsoft_linked",
				"1",
			),
			"https://tm.example.com/app/login?lang=fr&microsoft_linked=1",
		);
	});
});
