/**
 * Integration tests of the password related methods of the Sequelize user
 * repository against the migrated test database (skipped unless DB_HOST and
 * NODE_ENV=test are set): credentials lookup by id and password update.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { verifyPassword } from "../../src/infrastructure/security/password.js";
import { User } from "../../src/infrastructure/sequelize/models/index.js";
import { SequelizeUserRepository } from "../../src/infrastructure/sequelize/repositories/sequelize-user.repository.js";
import { databaseSuite, useTestDatabase } from "../helpers/database.js";
import { createTestUser, TEST_PASSWORD } from "../helpers/factories.js";

const repository = new SequelizeUserRepository();

describe("SequelizeUserRepository (passwords)", databaseSuite, () => {
	useTestDatabase();

	it("finds the credentials of an active account by id only", async () => {
		const active = await createTestUser({ mustChangePassword: true });
		const inactive = await createTestUser({ isActive: false });

		const credentials = await repository.findActiveCredentialsById(active.id);
		assert.equal(credentials?.id, active.id);
		assert.equal(credentials?.must_change_password, true);
		assert.ok(credentials?.passwordHash);
		assert.equal(
			await verifyPassword(TEST_PASSWORD, credentials.passwordHash),
			true,
		);
		assert.equal(await repository.findActiveCredentialsById(inactive.id), null);
		assert.equal(await repository.findActiveCredentialsById(999_999), null);
	});

	it("replaces the hash and clears must_change_password", async () => {
		const user = await createTestUser({ mustChangePassword: true });
		const other = await createTestUser({ mustChangePassword: true });

		await repository.updatePassword(user.id, "new-salt:new-hash");

		const updated = await User.scope("withPassword").findByPk(user.id);
		assert.equal(updated?.password, "new-salt:new-hash");
		assert.equal(updated?.must_change_password, false);
		// Other accounts are untouched.
		const untouched = await User.findByPk(other.id);
		assert.equal(untouched?.must_change_password, true);
	});
});
