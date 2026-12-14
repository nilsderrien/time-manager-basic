/**
 * Integration tests of the Sequelize error translation against real
 * PostgreSQL constraint violations. Skipped unless DB_HOST is set; every test
 * runs in a transaction that is rolled back, so the database is untouched.
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type { Transaction } from "sequelize";
import { translateDatabaseError } from "../../src/infrastructure/sequelize/database-errors.js";
import {
	Department,
	Team,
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

/**
 * Runs `operation` in a savepoint (so the outer transaction stays usable) and
 * returns the translated error it raised.
 */
async function translatedFailure(
	transaction: Transaction,
	operation: (savepoint: Transaction) => Promise<unknown>,
) {
	try {
		await sequelize.transaction({ transaction }, operation);
	} catch (error) {
		return translateDatabaseError(error);
	}
	assert.fail("the operation should have failed");
}

describe("database error translation", { skip: !process.env.DB_HOST }, () => {
	after(() => sequelize.close());

	it("maps a duplicate department name to 409 RESOURCE_ALREADY_EXISTS", async () => {
		await withRollback(async (transaction) => {
			await Department.create({ name: "Duplicated" }, { transaction });
			const error = await translatedFailure(transaction, (savepoint) =>
				Department.create({ name: "Duplicated" }, { transaction: savepoint }),
			);
			assert.equal(error?.kind, "conflict");
			assert.equal(error?.code, "RESOURCE_ALREADY_EXISTS");
			assert.deepEqual(error?.details, [{ field: "name" }]);
		});
	});

	it("maps a case-insensitive duplicate email to the email field", async () => {
		await withRollback(async (transaction) => {
			const user = {
				first_name: "A",
				last_name: "B",
				email: "dup@test.local",
				contract_start_date: "2026-01-01",
			};
			await User.create(user, { transaction });
			const error = await translatedFailure(transaction, (savepoint) =>
				User.create(
					{ ...user, email: "DUP@test.local" },
					{ transaction: savepoint },
				),
			);
			assert.equal(error?.code, "RESOURCE_ALREADY_EXISTS");
			assert.deepEqual(error?.details, [{ field: "email" }]);
		});
	});

	it("maps a missing referenced row to 400 INVALID_REFERENCE", async () => {
		await withRollback(async (transaction) => {
			const error = await translatedFailure(transaction, (savepoint) =>
				Team.create(
					{ name: "Orphan", id_manager: 999_999, department_id: 999_999 },
					{ transaction: savepoint },
				),
			);
			assert.equal(error?.kind, "validation");
			assert.equal(error?.code, "INVALID_REFERENCE");
		});
	});

	it("maps the deletion of a referenced row to 409 RESOURCE_IN_USE", async () => {
		await withRollback(async (transaction) => {
			const manager = await User.create(
				{
					first_name: "M",
					last_name: "M",
					email: "manager-fk@test.local",
					contract_start_date: "2026-01-01",
				},
				{ transaction },
			);
			const department = await Department.create(
				{ name: "Referenced" },
				{ transaction },
			);
			await Team.create(
				{ name: "T", id_manager: manager.id, department_id: department.id },
				{ transaction },
			);
			const error = await translatedFailure(transaction, (savepoint) =>
				department.destroy({ transaction: savepoint }),
			);
			assert.equal(error?.kind, "conflict");
			assert.equal(error?.code, "RESOURCE_IN_USE");
		});
	});
});
