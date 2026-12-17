/**
 * Unit tests of the authentication chain without a database: the JWT
 * verifier, the AuthenticateAccessTokenQuery use case (in-memory fakes) and
 * the `requireAuth` middleware mounted on a minimal Express application,
 * including its temporary password guard (KAN-39).
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import type { SessionUser } from "../../src/domain/entities/user.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";
import { createJwtTokenIssuer } from "../../src/infrastructure/security/jwt-token-issuer.js";
import {
	createRequireAuth,
	getAuthenticatedUser,
	readBearerToken,
} from "../../src/middlewares/authenticate.js";
import { errorHandler } from "../../src/middlewares/error-handler.js";
import { AuthenticateAccessTokenQuery } from "../../src/usecases/queries/authenticate-access-token.query.js";

const SECRET = "unit-test-secret";
/** Access token lifetime used by these tests (15 minutes). */
const TTL_SECONDS = 900;
const tokens = createJwtTokenIssuer(() => SECRET, TTL_SECONDS);

/** Signs an access token for `userId` and returns only the JWT string. */
function signFor(userId: number, role: SessionUser["role"]): string {
	return tokens.issueAccessToken({ userId, role }).token;
}

const ALICE: SessionUser = {
	id: 7,
	first_name: "Alice",
	last_name: "Martin",
	email: "alice@test.local",
	role: "manager",
	must_change_password: false,
};

/** Same account, still holding a temporary password. */
const BOB: SessionUser = {
	...ALICE,
	id: 8,
	email: "bob@test.local",
	must_change_password: true,
};

/** Repository fake that only knows the given active accounts. */
function usersWith(...accounts: SessionUser[]): UserRepository {
	return {
		findActiveCredentialsByEmail: async () => null,
		findActiveSessionUserById: async (id) =>
			accounts.find((account) => account.id === id) ?? null,
		findActiveCredentialsById: async () => null,
		updatePassword: async () => {},
		listActiveSummaries: async () => [],
	};
}

describe("JWT access token verifier", () => {
	it("round-trips the subject of an issued token", () => {
		const token = signFor(7, "admin");
		assert.deepEqual(tokens.verifyAccessToken(token), {
			userId: 7,
			role: "admin",
		});
	});

	it("issues tokens living exactly the configured lifetime", () => {
		const issued = tokens.issueAccessToken({ userId: 7, role: "admin" });
		assert.equal(issued.expiresInSeconds, TTL_SECONDS);
		// exp - iat is the lifetime written in the JWT itself.
		const claims = jwt.decode(issued.token) as { iat: number; exp: number };
		assert.equal(claims.exp - claims.iat, TTL_SECONDS);
	});

	it("rejects a token signed with another secret", () => {
		const forged = createJwtTokenIssuer(
			() => "other",
			TTL_SECONDS,
		).issueAccessToken({
			userId: 7,
			role: "admin",
		}).token;
		assert.equal(tokens.verifyAccessToken(forged), null);
	});

	it("rejects an expired token", () => {
		const expired = jwt.sign(
			{ sub: "7", role: "admin", exp: Math.floor(Date.now() / 1000) - 10 },
			SECRET,
		);
		assert.equal(tokens.verifyAccessToken(expired), null);
	});

	it("rejects an unsigned token (alg none)", () => {
		const unsigned = jwt.sign({ sub: "7", role: "admin" }, "", {
			algorithm: "none",
		});
		assert.equal(tokens.verifyAccessToken(unsigned), null);
	});

	it("rejects malformed tokens and unexpected claims", () => {
		assert.equal(tokens.verifyAccessToken("not-a-jwt"), null);
		for (const claims of [
			{ sub: "abc", role: "admin" },
			{ sub: "0", role: "admin" },
			{ sub: "7", role: "superuser" },
			{ role: "admin" },
		]) {
			assert.equal(tokens.verifyAccessToken(jwt.sign(claims, SECRET)), null);
		}
	});
});

describe("readBearerToken", () => {
	it("extracts the token of a Bearer header, whatever the scheme case", () => {
		assert.equal(readBearerToken("Bearer abc.def"), "abc.def");
		assert.equal(readBearerToken("bearer abc"), "abc");
	});

	it("returns null for a missing, empty or non-Bearer header", () => {
		for (const header of [undefined, "", "Bearer", "Bearer ", "Basic abc"]) {
			assert.equal(readBearerToken(header), null);
		}
		assert.equal(readBearerToken("Bearer a b"), null);
	});
});

describe("AuthenticateAccessTokenQuery", () => {
	it("returns the user as stored, with the current role", async () => {
		const query = new AuthenticateAccessTokenQuery({
			tokens,
			users: usersWith(ALICE),
		});
		// The token still says "employee": the database role wins.
		const token = signFor(7, "employee");
		assert.deepEqual(await query.execute(token), ALICE);
	});

	it("rejects a valid token of an inactive or deleted account", async () => {
		const query = new AuthenticateAccessTokenQuery({
			tokens,
			users: usersWith(),
		});
		const token = signFor(7, "manager");
		await assert.rejects(query.execute(token), {
			kind: "unauthorized",
			code: "UNAUTHORIZED",
		});
	});

	it("rejects an invalid token without querying the database", async () => {
		let queried = false;
		const users = usersWith(ALICE);
		const query = new AuthenticateAccessTokenQuery({
			tokens,
			users: {
				...users,
				findActiveSessionUserById: async (id) => {
					queried = true;
					return users.findActiveSessionUserById(id);
				},
			},
		});
		await assert.rejects(query.execute("garbage"), { code: "UNAUTHORIZED" });
		assert.equal(queried, false);
	});
});

describe("requireAuth middleware", () => {
	let server: Server;
	let baseUrl: string;

	before(async () => {
		const app = express();
		const authenticate = new AuthenticateAccessTokenQuery({
			tokens,
			users: usersWith(ALICE, BOB),
		});
		const requireAuth = createRequireAuth(authenticate);
		app.get("/protected", requireAuth, (request, response) => {
			response.json(getAuthenticatedUser(request));
		});
		// Route open to a user who must still change his password.
		app.get(
			"/password-change-allowed",
			createRequireAuth(authenticate, { allowPasswordChangeRequired: true }),
			(request, response) => {
				response.json(getAuthenticatedUser(request));
			},
		);
		// A handler that forgot requireAuth must fail, never serve anonymously.
		app.get("/forgotten", (request, response) => {
			response.json(getAuthenticatedUser(request));
		});
		app.use(errorHandler);

		server = await new Promise((resolve) => {
			const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
		});
		baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	after(() => {
		server.close();
	});

	/** GETs `path` with an optional Authorization header. */
	async function get(path: string, authorization?: string) {
		const response = await fetch(`${baseUrl}${path}`, {
			headers: authorization ? { Authorization: authorization } : {},
		});
		return { status: response.status, body: await response.json() };
	}

	it("attaches the authenticated user for a valid token", async () => {
		const token = signFor(7, "manager");
		const response = await get("/protected", `Bearer ${token}`);
		assert.equal(response.status, 200);
		assert.deepEqual(response.body, ALICE);
	});

	it("answers the same generic 401 without, or with a bad, token", async () => {
		const unknown = signFor(99, "admin");
		for (const header of [
			undefined,
			"Basic abc",
			"Bearer nope",
			`Bearer ${unknown}`,
		]) {
			const response = await get("/protected", header);
			assert.equal(response.status, 401);
			assert.deepEqual(response.body, {
				error: { code: "UNAUTHORIZED", message: "Authentification requise" },
			});
		}
	});

	it("answers 403 PASSWORD_CHANGE_REQUIRED to a user with a temporary password", async () => {
		const response = await get("/protected", `Bearer ${signFor(8, "manager")}`);
		assert.equal(response.status, 403);
		assert.equal(response.body.error.code, "PASSWORD_CHANGE_REQUIRED");
	});

	it("lets that user through where allowPasswordChangeRequired is set", async () => {
		const bob = await get(
			"/password-change-allowed",
			`Bearer ${signFor(8, "manager")}`,
		);
		assert.equal(bob.status, 200);
		assert.deepEqual(bob.body, BOB);
		// Authentication itself is still required there.
		const anonymous = await get("/password-change-allowed");
		assert.equal(anonymous.status, 401);
	});

	it("fails with a 500 when a route forgot requireAuth", async () => {
		const response = await get("/forgotten");
		assert.equal(response.status, 500);
	});
});
