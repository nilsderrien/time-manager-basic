/**
 * Initial migration 4/5: authentication related tables (refresh tokens,
 * password reset / invitation tokens and linked OAuth identities). Faithful
 * to documentation/schema.dbml.
 *
 * Tokens are never stored in clear text: only a hash (`token_hash`) is kept.
 * No Microsoft token is stored, only the external account identifier.
 *
 * Foreign key behaviour on delete: CASCADE everywhere, these rows are
 * credentials owned by the user and are useless without the account.
 */
import { DataTypes } from "sequelize";
import { inTransaction, type Migration } from "../migration.js";
import { foreignKey, primaryKey, timestampNow } from "./columns.js";

export const createSecurityTokens: Migration = {
	name: "202612140004-create-security-tokens",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.createTable(
				"refresh_tokens",
				{
					id: primaryKey(),
					user_id: foreignKey("users", false, "CASCADE"),
					token_hash: {
						type: DataTypes.STRING(255),
						allowNull: false,
						unique: true,
					},
					expires_at: { type: DataTypes.DATE, allowNull: false },
					revoked_at: { type: DataTypes.DATE, allowNull: true },
					created_at: timestampNow(),
				},
				{ transaction },
			);

			await queryInterface.createTable(
				"password_reset_tokens",
				{
					id: primaryKey(),
					user_id: foreignKey("users", false, "CASCADE"),
					token_hash: {
						type: DataTypes.STRING(255),
						allowNull: false,
						unique: true,
					},
					// "reset" (forgotten password) or "invitation" (new account).
					purpose: {
						type: DataTypes.STRING(20),
						allowNull: false,
						defaultValue: "reset",
					},
					expires_at: { type: DataTypes.DATE, allowNull: false },
					used_at: { type: DataTypes.DATE, allowNull: true },
					revoked_at: { type: DataTypes.DATE, allowNull: true },
					failed_attempts: {
						type: DataTypes.INTEGER,
						allowNull: false,
						defaultValue: 0,
					},
					created_at: timestampNow(),
				},
				{ transaction },
			);
			await queryInterface.sequelize.query(
				`ALTER TABLE password_reset_tokens
					ADD CONSTRAINT password_reset_tokens_purpose_check CHECK (purpose IN ('reset', 'invitation'))`,
				{ transaction },
			);

			await queryInterface.createTable(
				"oauth_accounts",
				{
					id: primaryKey(),
					user_id: foreignKey("users", false, "CASCADE"),
					provider: { type: DataTypes.STRING(50), allowNull: false },
					provider_user_id: { type: DataTypes.STRING(255), allowNull: false },
					created_at: timestampNow(),
				},
				{ transaction },
			);
			await queryInterface.addIndex(
				"oauth_accounts",
				["provider", "provider_user_id"],
				{
					name: "oauth_accounts_provider_provider_user_id_key",
					unique: true,
					transaction,
				},
			);
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.dropTable("oauth_accounts", { transaction });
			await queryInterface.dropTable("password_reset_tokens", { transaction });
			await queryInterface.dropTable("refresh_tokens", { transaction });
		});
	},
};
