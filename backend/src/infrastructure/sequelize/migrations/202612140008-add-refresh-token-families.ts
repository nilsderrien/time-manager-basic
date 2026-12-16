/**
 * Refresh token rotation and reuse detection (KAN-36, backend plan D6).
 *
 * - `family_id`: every refresh token issued by a login starts a family; each
 *   rotation issues the next token of the same family. When a token that was
 *   already rotated is presented again (it was stolen, or replayed), the
 *   whole family is revoked at once.
 * - `replaced_by_id`: the token that replaced this one at its rotation. It
 *   tells a reuse (rotated token presented again) apart from a token that
 *   was simply revoked by a logout.
 *
 * Existing rows are backfilled with a new family each (they were issued
 * before rotation existed), then the default is dropped: the application
 * always sets the family explicitly.
 */
import { DataTypes } from "sequelize";
import { inTransaction, type Migration } from "../migration.js";

/** Index used to revoke a whole family. */
const FAMILY_INDEX = "refresh_tokens_family_id_idx";

export const addRefreshTokenFamilies: Migration = {
	name: "202612140008-add-refresh-token-families",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			// gen_random_uuid() is built into PostgreSQL since version 13.
			await queryInterface.addColumn(
				"refresh_tokens",
				"family_id",
				{
					type: DataTypes.UUID,
					allowNull: false,
					defaultValue: queryInterface.sequelize.fn("gen_random_uuid"),
				},
				{ transaction },
			);
			await queryInterface.sequelize.query(
				"ALTER TABLE refresh_tokens ALTER COLUMN family_id DROP DEFAULT",
				{ transaction },
			);

			await queryInterface.addColumn(
				"refresh_tokens",
				"replaced_by_id",
				{
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "refresh_tokens", key: "id" },
					onUpdate: "CASCADE",
					// Purging old tokens must not be blocked by the chain.
					onDelete: "SET NULL",
				},
				{ transaction },
			);

			await queryInterface.addIndex("refresh_tokens", ["family_id"], {
				name: FAMILY_INDEX,
				transaction,
			});
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.removeIndex("refresh_tokens", FAMILY_INDEX, {
				transaction,
			});
			await queryInterface.removeColumn("refresh_tokens", "replaced_by_id", {
				transaction,
			});
			await queryInterface.removeColumn("refresh_tokens", "family_id", {
				transaction,
			});
		});
	},
};
