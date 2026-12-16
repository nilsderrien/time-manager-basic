/**
 * Integration tests of the Sequelize password reset token repository
 * (KAN-99) against the migrated test database (skipped unless DB_HOST and
 * NODE_ENV=test are set): lookup by hash (the hash is never read back),
 * single use, revocation of the pending tokens of a user, failed attempts
 * bookkeeping, row locking and the database constraints of the table.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PasswordResetToken } from "../../src/infrastructure/sequelize/models/index.js";
import { SequelizePasswordResetTokenRepository } from "../../src/infrastructure/sequelize/repositories/sequelize-password-reset-token.repository.js";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";
import { SequelizeTransactionManager } from "../../src/infrastructure/sequelize/transaction-manager.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";

const repository = new SequelizePasswordResetTokenRepository();
const inHalfAnHour = () => new Date(Date.now() + 30 * 60_000);

/** Inserts a token of `userId` under the given hash. */
function insert(
	userId: number,
	tokenHash: string,
	purpose: "reset" | "invitation" = "reset",
) {
	return repository.create({
		user_id: userId,
		token_hash: tokenHash,
		purpose,
		expires_at: inHalfAnHour(),
	});
}

describe("SequelizePasswordResetTokenRepository", databaseSuite, () => {
	useTestDatabase();

	it("creates and finds a token by its hash without returning the hash", async () => {
		const user = await createTestUser();
		const created = await insert(user.id, "a".repeat(64));

		assert.equal(created.user_id, user.id);
		assert.equal(created.purpose, "reset");
		assert.equal(created.used_at, null);
		assert.equal(created.revoked_at, null);
		assert.equal(created.failed_attempts, 0);

		const found = await repository.findByHash("a".repeat(64));
		assert.deepEqual(found, created);
		assert.ok(!("token_hash" in (found ?? {})));
		assert.equal(await repository.findByHash("b".repeat(64)), null);
	});

	it("supports the invitation purpose", async () => {
		const user = await createTestUser();
		const created = await insert(user.id, "c".repeat(64), "invitation");
		assert.equal(created.purpose, "invitation");
	});

	it("marks a token as used", async () => {
		const user = await createTestUser();
		const created = await insert(user.id, "a".repeat(64));
		const now = new Date();

		await repository.markUsed(created.id, now);

		const used = await repository.findByHash("a".repeat(64));
		assert.equal(used?.used_at?.getTime(), now.getTime());
	});

	it("revokes only the pending tokens of the user for the purpose", async () => {
		const user = await createTestUser();
		const other = await createTestUser();
		await insert(user.id, "1".repeat(64));
		const used = await insert(user.id, "2".repeat(64));
		const invitation = await insert(user.id, "3".repeat(64), "invitation");
		await insert(other.id, "4".repeat(64));
		const earlier = new Date(Date.now() - 60_000);
		await repository.markUsed(used.id, earlier);
		const now = new Date();

		const count = await repository.revokePendingForUser(user.id, "reset", now);

		assert.equal(count, 1);
		const revoked = await repository.findByHash("1".repeat(64));
		assert.equal(revoked?.revoked_at?.getTime(), now.getTime());
		// A used token, another purpose and another user are untouched.
		assert.equal(
			(await repository.findByHash("2".repeat(64)))?.revoked_at,
			null,
		);
		assert.equal(
			(await repository.findByHash("3".repeat(64)))?.revoked_at,
			null,
			`invitation ${invitation.id} must stay pending`,
		);
		assert.equal(
			(await repository.findByHash("4".repeat(64)))?.revoked_at,
			null,
		);
	});

	it("records failed attempts, with or without revocation", async () => {
		const user = await createTestUser();
		const created = await insert(user.id, "a".repeat(64));

		await repository.recordFailedAttempt(created.id, 1, null);
		let found = await repository.findByHash("a".repeat(64));
		assert.equal(found?.failed_attempts, 1);
		assert.equal(found?.revoked_at, null);

		const now = new Date();
		await repository.recordFailedAttempt(created.id, 5, now);
		found = await repository.findByHash("a".repeat(64));
		assert.equal(found?.failed_attempts, 5);
		assert.equal(found?.revoked_at?.getTime(), now.getTime());

		// A null revocation never clears an existing one.
		await repository.recordFailedAttempt(created.id, 6, null);
		found = await repository.findByHash("a".repeat(64));
		assert.equal(found?.revoked_at?.getTime(), now.getTime());
	});

	it("joins the caller's transaction and locks the row on demand", async () => {
		const user = await createTestUser();
		const created = await insert(user.id, "a".repeat(64));
		const transactions = new SequelizeTransactionManager(sequelize);

		// Rolled back: the write inside the transaction disappears.
		await assert.rejects(
			transactions.run(async (transaction) => {
				const locked = await repository.findByHash("a".repeat(64), {
					transaction,
					lock: true,
				});
				assert.equal(locked?.id, created.id);
				await repository.markUsed(created.id, new Date(), { transaction });
				throw new Error("rollback");
			}),
			/rollback/,
		);
		assert.equal((await repository.findByHash("a".repeat(64)))?.used_at, null);

		// `lock` without a transaction is ignored instead of failing.
		const unlocked = await repository.findByHash("a".repeat(64), {
			lock: true,
		});
		assert.equal(unlocked?.id, created.id);
	});

	it("enforces a unique hash and the purpose check constraint", async () => {
		const user = await createTestUser();
		await insert(user.id, "a".repeat(64));

		await assert.rejects(insert(user.id, "a".repeat(64)));
		// Bypass the model validation to reach the CHECK constraint.
		await assert.rejects(
			sequelize.query(
				`INSERT INTO password_reset_tokens (user_id, token_hash, purpose, expires_at)
				 VALUES (:userId, :hash, 'other', NOW())`,
				{ replacements: { userId: user.id, hash: "b".repeat(64) } },
			),
		);
		assert.equal(await PasswordResetToken.count(), 1);
	});

	it("deletes the tokens with their user (ON DELETE CASCADE)", async () => {
		const user = await createTestUser();
		await insert(user.id, "a".repeat(64));

		await user.destroy();

		assert.equal(await PasswordResetToken.count(), 0);
	});
});
