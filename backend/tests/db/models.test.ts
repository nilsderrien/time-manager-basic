/**
 * Integration tests of the Sequelize models against a migrated PostgreSQL
 * database. Skipped unless DB_HOST is set; run them with, for example:
 *
 *   DB_HOST=localhost DB_PORT=55432 DB_USER=tm DB_PASSWORD=... DB_NAME=tm npm test
 *
 * after `npm run db:migrate` on that database. Every test works inside a
 * transaction that is rolled back, so the database is left untouched.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import type { Transaction } from "sequelize";
import {
	Department,
	RefreshToken,
	Team,
	TimeEntry,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";
import { sequelize } from "../../src/infrastructure/sequelize/sequelize.js";

/** Runs `body` in a transaction that is always rolled back. */
async function withRollback(
	body: (transaction: Transaction) => Promise<void>,
): Promise<void> {
	const transaction = await sequelize.transaction();
	try {
		await body(transaction);
	} finally {
		await transaction.rollback();
	}
}

/** Creates a user with the minimal required columns. */
function createUser(transaction: Transaction, email: string) {
	return User.create(
		{
			first_name: "Test",
			last_name: "User",
			email,
			password: "salt:hash",
			contract_start_date: "2026-01-01",
		},
		{ transaction },
	);
}

describe("Sequelize models", { skip: !process.env.DB_HOST }, () => {
	after(() => sequelize.close());

	it("hides the password hash unless the withPassword scope is used", async () => {
		await withRollback(async (transaction) => {
			const created = await createUser(transaction, "scope@test.local");
			assert.equal("password" in created.toJSON(), false);

			const found = await User.findByPk(created.id, { transaction });
			assert.ok(found);
			assert.equal(found.password, undefined);
			assert.equal(found.must_change_password, false);

			const withPassword = await User.scope("withPassword").findByPk(
				created.id,
				{ transaction },
			);
			assert.equal(withPassword?.password, "salt:hash");
		});
	});

	it("rejects an email differing only by case", async () => {
		await withRollback(async (transaction) => {
			await createUser(transaction, "case@test.local");
			await assert.rejects(
				// Savepoint, so the outer transaction stays usable.
				sequelize.transaction({ transaction }, (savepoint) =>
					createUser(savepoint, "CASE@test.local"),
				),
				{ name: "SequelizeUniqueConstraintError" },
			);
		});
	});

	it("allows only one open time entry per user", async () => {
		await withRollback(async (transaction) => {
			const user = await createUser(transaction, "clock@test.local");
			const entry = {
				user_id: user.id,
				h_in: new Date("2026-01-05T08:00:00Z"),
				scheduled_start_at: new Date("2026-01-05T08:00:00Z"),
				scheduled_end_at: new Date("2026-01-05T16:00:00Z"),
				date: "2026-01-05",
			};
			await TimeEntry.create(entry, { transaction });
			await assert.rejects(
				sequelize.transaction({ transaction }, (savepoint) =>
					TimeEntry.create(entry, { transaction: savepoint }),
				),
				{ name: "SequelizeUniqueConstraintError" },
			);
		});
	});

	it("loads associations between teams, managers and departments", async () => {
		await withRollback(async (transaction) => {
			const manager = await createUser(transaction, "lead@test.local");
			const department = await Department.create(
				{ name: "Test department" },
				{ transaction },
			);
			const team = await Team.create(
				{
					name: "Test team",
					description: "Integration test",
					id_manager: manager.id,
					department_id: department.id,
				},
				{ transaction },
			);
			await manager.update({ team_id: team.id }, { transaction });

			const loaded = await Team.findByPk(team.id, {
				include: ["manager", "department", "members"],
				transaction,
			});
			assert.equal(loaded?.manager?.email, "lead@test.local");
			assert.equal(loaded?.manager?.password, undefined);
			assert.equal(loaded?.department?.name, "Test department");
			assert.equal(loaded?.members?.length, 1);
		});
	});

	it("chains rotated refresh tokens of one family", async () => {
		await withRollback(async (transaction) => {
			const user = await createUser(transaction, "refresh@test.local");
			const familyId = randomUUID();
			const expiresAt = new Date(Date.now() + 60_000);
			const first = await RefreshToken.create(
				{
					user_id: user.id,
					token_hash: "h1",
					family_id: familyId,
					expires_at: expiresAt,
				},
				{ transaction },
			);
			const second = await RefreshToken.create(
				{
					user_id: user.id,
					token_hash: "h2",
					family_id: familyId,
					expires_at: expiresAt,
				},
				{ transaction },
			);
			await first.update(
				{ revoked_at: new Date(), replaced_by_id: second.id },
				{ transaction },
			);

			const reloaded = await RefreshToken.findByPk(first.id, { transaction });
			assert.equal(reloaded?.family_id, familyId);
			assert.equal(reloaded?.replaced_by_id, second.id);
			// The hash stays hidden outside the dedicated scope.
			assert.equal(reloaded?.token_hash, undefined);

			// Deleting the successor unlinks it instead of failing.
			await second.destroy({ transaction });
			await reloaded?.reload({ transaction });
			assert.equal(reloaded?.replaced_by_id, null);
		});
	});
});
