/**
 * Integration tests of the Sequelize refresh token repository against the
 * migrated test database (skipped unless DB_HOST and NODE_ENV=test are set):
 * lookup by hash (the hash is never read back), rotation bookkeeping and the
 * family / user wide revocations.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { RefreshToken } from "../../src/infrastructure/sequelize/models/index.js";
import { SequelizeRefreshTokenRepository } from "../../src/infrastructure/sequelize/repositories/sequelize-refresh-token.repository.js";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";
import { SequelizeTransactionManager } from "../../src/infrastructure/sequelize/transaction-manager.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";

const repository = new SequelizeRefreshTokenRepository();
const inOneDay = () => new Date(Date.now() + 86_400_000);

/** Inserts a token of `userId` in `familyId` under the given hash. */
function insert(userId: number, familyId: string, tokenHash: string) {
	return repository.create({
		user_id: userId,
		token_hash: tokenHash,
		family_id: familyId,
		expires_at: inOneDay(),
	});
}

describe("SequelizeRefreshTokenRepository", databaseSuite, () => {
	useTestDatabase();

	it("finds a token by its hash without ever returning the hash", async () => {
		const user = await createTestUser();
		const family = randomUUID();
		const created = await insert(user.id, family, "a".repeat(64));

		const found = await repository.findByHash("a".repeat(64));
		assert.deepEqual(found, created);
		assert.equal(found?.family_id, family);
		assert.equal(found?.revoked_at, null);
		assert.equal(found?.replaced_by_id, null);
		assert.ok(!("token_hash" in (found ?? {})));
		assert.equal(await repository.findByHash("b".repeat(64)), null);
	});

	it("records a rotation and its successor", async () => {
		const user = await createTestUser();
		const family = randomUUID();
		const first = await insert(user.id, family, "1".repeat(64));
		const second = await insert(user.id, family, "2".repeat(64));
		const now = new Date();

		await repository.markRotated(first.id, second.id, now);

		const rotated = await repository.findByHash("1".repeat(64));
		assert.equal(rotated?.replaced_by_id, second.id);
		assert.equal(rotated?.revoked_at?.getTime(), now.getTime());
	});

	it("revokes only the active tokens of one family", async () => {
		const user = await createTestUser();
		const family = randomUUID();
		const other = randomUUID();
		const old = await insert(user.id, family, "1".repeat(64));
		await insert(user.id, family, "2".repeat(64));
		await insert(user.id, other, "3".repeat(64));
		const earlier = new Date(Date.now() - 60_000);
		await RefreshToken.update(
			{ revoked_at: earlier },
			{ where: { id: old.id } },
		);

		const count = await repository.revokeFamily(family, new Date());

		assert.equal(count, 1);
		// An already revoked token keeps its original revocation date.
		const kept = await repository.findByHash("1".repeat(64));
		assert.equal(kept?.revoked_at?.getTime(), earlier.getTime());
		assert.notEqual(
			(await repository.findByHash("2".repeat(64)))?.revoked_at,
			null,
		);
		assert.equal(
			(await repository.findByHash("3".repeat(64)))?.revoked_at,
			null,
		);
	});

	it("revokes every active token of one user only", async () => {
		const alice = await createTestUser();
		const bob = await createTestUser();
		await insert(alice.id, randomUUID(), "1".repeat(64));
		await insert(alice.id, randomUUID(), "2".repeat(64));
		await insert(bob.id, randomUUID(), "3".repeat(64));

		assert.equal(await repository.revokeAllForUser(alice.id, new Date()), 2);
		assert.equal(await repository.revokeAllForUser(alice.id, new Date()), 0);
		assert.equal(
			(await repository.findByHash("3".repeat(64)))?.revoked_at,
			null,
		);
	});

	it("spares the excepted family in a user wide revocation", async () => {
		const user = await createTestUser();
		const current = randomUUID();
		await insert(user.id, current, "1".repeat(64));
		await insert(user.id, randomUUID(), "2".repeat(64));
		await insert(user.id, randomUUID(), "3".repeat(64));

		const revoked = await repository.revokeAllForUser(user.id, new Date(), {
			exceptFamilyId: current,
		});
		assert.equal(revoked, 2);
		// Only the excepted family is still active.
		assert.equal(
			(await repository.findByHash("1".repeat(64)))?.revoked_at,
			null,
		);
		assert.notEqual(
			(await repository.findByHash("2".repeat(64)))?.revoked_at,
			null,
		);
	});

	it("can lock the row inside a transaction", async () => {
		const user = await createTestUser();
		await insert(user.id, randomUUID(), "1".repeat(64));
		const transactions = new SequelizeTransactionManager(sequelize);

		const found = await transactions.run((transaction) =>
			repository.findByHash("1".repeat(64), { transaction, lock: true }),
		);
		assert.equal(found?.user_id, user.id);
	});
});
