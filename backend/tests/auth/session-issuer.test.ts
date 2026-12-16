/**
 * Unit tests of the SessionIssuer service with in-memory fakes: token pair,
 * refresh token expiry, token family and storage of the hash only.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FAKE_USERS } from "../helpers/fake-dependencies.js";
import {
	createMemorySessions,
	TEST_REFRESH_TTL_SECONDS,
} from "../helpers/memory-sessions.js";

const EVE = FAKE_USERS.employee;

describe("SessionIssuer", () => {
	it("issues an access token and a refresh token expiring after the TTL", async () => {
		const { sessions, time } = createMemorySessions();
		const now = time.clock().getTime();

		const issued = await sessions.issue(EVE);

		assert.deepEqual(issued.user, EVE);
		assert.equal(issued.accessToken, `access-${EVE.id}-1`);
		assert.equal(issued.accessTokenExpiresInSeconds, 900);
		assert.equal(issued.refreshToken, "refresh-1");
		assert.equal(
			issued.refreshTokenExpiresAt.getTime(),
			now + TEST_REFRESH_TTL_SECONDS * 1000,
		);
	});

	it("stores only the hash of the refresh token", async () => {
		const { sessions, refreshTokens } = createMemorySessions();

		const issued = await sessions.issue(EVE);

		assert.equal(refreshTokens.rows.length, 1);
		const [row] = refreshTokens.rows;
		assert.equal(row?.token_hash, `hash:${issued.refreshToken}`);
		assert.equal(row?.user_id, EVE.id);
		assert.equal(
			row?.expires_at.getTime(),
			issued.refreshTokenExpiresAt.getTime(),
		);
		// The returned stored row never carries the hash.
		assert.equal("token_hash" in issued.storedRefreshToken, false);
		assert.equal(issued.storedRefreshToken.id, row?.id);
	});

	it("starts a new family on each login", async () => {
		const { sessions } = createMemorySessions();

		const first = await sessions.issue(EVE);
		const second = await sessions.issue(EVE);

		assert.equal(first.storedRefreshToken.family_id, "family-1");
		assert.equal(second.storedRefreshToken.family_id, "family-2");
	});

	it("keeps the given family on a rotation", async () => {
		const { sessions } = createMemorySessions();
		const login = await sessions.issue(EVE);

		const rotated = await sessions.issue(EVE, {
			familyId: login.storedRefreshToken.family_id,
		});

		assert.equal(rotated.storedRefreshToken.family_id, "family-1");
		assert.notEqual(rotated.refreshToken, login.refreshToken);
	});
});
