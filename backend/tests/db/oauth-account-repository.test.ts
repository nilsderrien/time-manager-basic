/**
 * Integration tests of the Sequelize OAuth account repository (KAN-38)
 * against the migrated test database (skipped unless DB_HOST and
 * NODE_ENV=test are set): lookups by identity and by user, duplicate
 * identities reported as null (alone and inside a transaction, which must
 * stay usable), deletion, and the cascade when the user is deleted.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OAuthAccount } from "../../src/infrastructure/sequelize/models/index.js";
import { SequelizeOAuthAccountRepository } from "../../src/infrastructure/sequelize/repositories/sequelize-oauth-account.repository.js";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";
import { SequelizeTransactionManager } from "../../src/infrastructure/sequelize/transaction-manager.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser } from "../helpers/factories.js";

const repository = new SequelizeOAuthAccountRepository();
const transactions = new SequelizeTransactionManager(sequelize);

describe("SequelizeOAuthAccountRepository", databaseSuite, () => {
	useTestDatabase();

	it("creates a link and finds it by identity and by user", async () => {
		const user = await createTestUser();

		const created = await repository.create({
			user_id: user.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});

		assert.ok(created);
		assert.equal(created.user_id, user.id);
		assert.equal(created.provider, "microsoft");
		assert.equal(created.provider_user_id, "tid:oid-1");
		assert.ok(created.created_at instanceof Date);
		assert.deepEqual(
			await repository.findByProviderUserId("microsoft", "tid:oid-1"),
			created,
		);
		assert.deepEqual(
			await repository.findByUser(user.id, "microsoft"),
			created,
		);
	});

	it("returns null for an unknown identity, provider or user", async () => {
		const user = await createTestUser();
		await repository.create({
			user_id: user.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});

		assert.equal(
			await repository.findByProviderUserId("microsoft", "tid:other"),
			null,
		);
		assert.equal(
			await repository.findByProviderUserId("google", "tid:oid-1"),
			null,
		);
		assert.equal(await repository.findByUser(user.id + 1, "microsoft"), null);
		assert.equal(await repository.findByUser(user.id, "google"), null);
	});

	it("returns null instead of throwing for an identity already linked", async () => {
		const first = await createTestUser();
		const second = await createTestUser();
		await repository.create({
			user_id: first.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});

		const duplicate = await repository.create({
			user_id: second.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});

		assert.equal(duplicate, null);
		assert.equal(await OAuthAccount.count(), 1);
	});

	it("keeps the caller's transaction usable after a duplicate", async () => {
		const first = await createTestUser();
		const second = await createTestUser();
		await repository.create({
			user_id: first.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});

		await transactions.run(async (transaction) => {
			const duplicate = await repository.create(
				{
					user_id: second.id,
					provider: "microsoft",
					provider_user_id: "tid:oid-1",
				},
				{ transaction },
			);
			assert.equal(duplicate, null);
			// The savepoint was rolled back: the transaction still accepts writes.
			const other = await repository.create(
				{
					user_id: second.id,
					provider: "microsoft",
					provider_user_id: "tid:oid-2",
				},
				{ transaction },
			);
			assert.ok(other);
			assert.deepEqual(
				await repository.findByUser(second.id, "microsoft", { transaction }),
				other,
			);
		});

		assert.equal(await OAuthAccount.count(), 2);
	});

	it("rethrows any other database error", async () => {
		await assert.rejects(
			repository.create({
				user_id: 999_999,
				provider: "microsoft",
				provider_user_id: "tid:oid-1",
			}),
			(error: Error) => error.name === "SequelizeForeignKeyConstraintError",
		);
	});

	it("rolls the link back with the caller's transaction", async () => {
		const user = await createTestUser();

		await assert.rejects(
			transactions.run(async (transaction) => {
				await repository.create(
					{
						user_id: user.id,
						provider: "microsoft",
						provider_user_id: "tid:oid-1",
					},
					{ transaction },
				);
				throw new Error("rollback");
			}),
			/rollback/,
		);

		assert.equal(await OAuthAccount.count(), 0);
	});

	it("returns the oldest link of a user when several exist", async () => {
		const user = await createTestUser();
		const oldest = await repository.create({
			user_id: user.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});
		await repository.create({
			user_id: user.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-2",
		});

		assert.deepEqual(await repository.findByUser(user.id, "microsoft"), oldest);
	});

	it("deletes only the links of the user for the provider", async () => {
		const user = await createTestUser();
		const other = await createTestUser();
		await repository.create({
			user_id: user.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});
		await repository.create({
			user_id: user.id,
			provider: "google",
			provider_user_id: "google-1",
		});
		await repository.create({
			user_id: other.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-2",
		});

		assert.equal(await repository.deleteForUser(user.id, "microsoft"), 1);
		assert.equal(await repository.deleteForUser(user.id, "microsoft"), 0);
		assert.equal(await repository.findByUser(user.id, "microsoft"), null);
		assert.ok(await repository.findByUser(user.id, "google"));
		assert.ok(await repository.findByUser(other.id, "microsoft"));
	});

	it("deletes inside the caller's transaction", async () => {
		const user = await createTestUser();
		await repository.create({
			user_id: user.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});

		await assert.rejects(
			transactions.run(async (transaction) => {
				assert.equal(
					await repository.deleteForUser(user.id, "microsoft", { transaction }),
					1,
				);
				throw new Error("rollback");
			}),
			/rollback/,
		);

		assert.ok(await repository.findByUser(user.id, "microsoft"));
	});

	it("drops the links of a deleted user (ON DELETE CASCADE)", async () => {
		const user = await createTestUser();
		await repository.create({
			user_id: user.id,
			provider: "microsoft",
			provider_user_id: "tid:oid-1",
		});

		await user.destroy();

		assert.equal(await OAuthAccount.count(), 0);
	});
});
