/**
 * Authenticated request helpers: create a user of a given role, log in
 * through the real login route and get a client that sends every request
 * with the user's access token.
 *
 * Only this file knows the shape of the login response
 * (`{ access_token, user }` + the refresh token cookie).
 */

import type { UserRole } from "../../src/domain/entities/user.js";
import type { User } from "../../src/infrastructure/sequelize/models/index.js";
import {
	createTestTeam,
	createTestUser,
	TEST_PASSWORD,
	type TestUserOptions,
} from "./factories.js";
import type {
	HttpMethod,
	RequestOptions,
	TestResponse,
	TestServer,
} from "./http.js";

/** A logged-in user and its request helpers. */
export interface AuthenticatedClient {
	user: User;
	/** Access token, sent as `Authorization: Bearer`. */
	token: string;
	/** Refresh token read from the `refresh_token` cookie of the login. */
	refreshToken: string;
	request(
		method: HttpMethod,
		path: string,
		options?: Omit<RequestOptions, "token">,
	): Promise<TestResponse>;
	get(path: string): Promise<TestResponse>;
	post(path: string, body?: unknown): Promise<TestResponse>;
	put(path: string, body?: unknown): Promise<TestResponse>;
	patch(path: string, body?: unknown): Promise<TestResponse>;
	delete(path: string): Promise<TestResponse>;
}

/**
 * Returns the value of the `refresh_token` cookie set by a response, or null
 * when the response sets none (or clears it with an empty value).
 */
export function readRefreshTokenCookie(response: TestResponse): string | null {
	for (const cookie of response.headers.getSetCookie()) {
		const match = /^refresh_token=([^;]*)/.exec(cookie);
		if (match) return match[1] ? decodeURIComponent(match[1]) : null;
	}
	return null;
}

/** `Cookie` request header sending `refreshToken`. */
export function refreshCookieHeader(refreshToken: string) {
	return { Cookie: `refresh_token=${encodeURIComponent(refreshToken)}` };
}

/**
 * Logs `user` in through `POST /api/auth/login` (its password must be
 * TEST_PASSWORD) and returns its authenticated client.
 *
 * @throws Error when the login does not answer 200.
 */
export async function authenticate(
	server: TestServer,
	user: User,
): Promise<AuthenticatedClient> {
	const response = await server.request("POST", "/api/auth/login", {
		body: { email: user.email, password: TEST_PASSWORD },
	});
	if (response.status !== 200) {
		throw new Error(`Test login failed with status ${response.status}`);
	}
	const token: string = response.body.access_token;
	const refreshToken = readRefreshTokenCookie(response);
	if (!refreshToken) {
		throw new Error("Test login did not set the refresh token cookie");
	}

	const request: AuthenticatedClient["request"] = (method, path, options) =>
		server.request(method, path, { ...options, token });

	return {
		user,
		token,
		refreshToken,
		request,
		get: (path) => request("GET", path),
		post: (path, body) => request("POST", path, { body }),
		put: (path, body) => request("PUT", path, { body }),
		patch: (path, body) => request("PATCH", path, { body }),
		delete: (path) => request("DELETE", path),
	};
}

/** Creates a user of `role` and returns its authenticated client. */
export async function loginAs(
	server: TestServer,
	role: UserRole,
	options: Omit<TestUserOptions, "role"> = {},
): Promise<AuthenticatedClient> {
	const user = await createTestUser({ ...options, role });
	return authenticate(server, user);
}

/**
 * Creates the usual cast of a test: an admin, a manager leading a team and
 * an employee member of that team, all logged in.
 */
export async function loginAllRoles(server: TestServer) {
	const admin = await loginAs(server, "admin");
	const managerUser = await createTestUser({ role: "manager" });
	const team = await createTestTeam(managerUser.id);
	await managerUser.update({ team_id: team.id });
	const manager = await authenticate(server, managerUser);
	const employee = await loginAs(server, "employee", { teamId: team.id });

	return { admin, manager, employee, team };
}
