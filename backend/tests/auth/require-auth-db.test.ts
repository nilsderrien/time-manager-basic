/**
 * Integration tests of `requireAuth` with the production wiring
 * (composition-root.ts) against the test database (skipped unless DB_HOST
 * and NODE_ENV=test are set): a deactivated account loses access with its
 * very next request, even though its access token has not expired (KAN-40).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import express from "express";
import { createDependencies } from "../../src/composition-root.js";
import {
	createRequireAuth,
	getAuthenticatedUser,
} from "../../src/middlewares/authenticate.js";
import { errorHandler } from "../../src/middlewares/error-handler.js";
import { authenticate } from "../helpers/auth.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

describe("requireAuth on the database", databaseSuite, () => {
	useTestDatabase();
	let server: TestServer;

	before(async () => {
		// The real API, plus one protected probe route using the real wiring.
		const dependencies = createDependencies();
		const app = express();
		app.get(
			"/probe",
			createRequireAuth(dependencies.authenticate),
			(request, response) => {
				response.json(getAuthenticatedUser(request));
			},
		);
		app.use(errorHandler);
		server = await startTestServer(app);
	});

	after(() => server.close());

	it("rejects the token of a user deactivated after the login", async () => {
		const user = await createTestUser({ role: "manager" });
		// Log in through the real API, then reuse the token on the probe.
		const api = await startTestServer();
		const client = await authenticate(api, user);
		await api.close();

		const beforeDeactivation = await server.request("GET", "/probe", {
			token: client.token,
		});
		assert.equal(beforeDeactivation.status, 200);
		assert.equal(beforeDeactivation.body.id, user.id);
		assert.equal(beforeDeactivation.body.role, "manager");
		assert.equal(beforeDeactivation.body.must_change_password, false);

		await user.update({ is_active: false });

		const afterDeactivation = await server.request("GET", "/probe", {
			token: client.token,
		});
		assert.equal(afterDeactivation.status, 401);
		assert.equal(afterDeactivation.body.error.code, "UNAUTHORIZED");
	});

	it("uses the current role, not the one in the token", async () => {
		const user = await createTestUser({ role: "manager" });
		const api = await startTestServer();
		const client = await authenticate(api, user);
		await api.close();

		await user.update({ role: "employee" });

		const response = await server.request("GET", "/probe", {
			token: client.token,
		});
		assert.equal(response.status, 200);
		assert.equal(response.body.role, "employee");
	});
});
