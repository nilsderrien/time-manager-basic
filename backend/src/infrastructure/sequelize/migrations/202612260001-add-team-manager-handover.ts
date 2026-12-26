/**
 * Manager handover when an account is deleted:
 *
 * - teams: `proposed_manager_id`, the successor a leaving manager proposes,
 *   until an admin assigns a manager;
 * - users: the accounts anonymized before this migration leave their team.
 *   This data change is not reverted by `down`.
 */
import { inTransaction, type Migration } from "../migration.js";
import { foreignKey } from "./columns.js";

export const addTeamManagerHandover: Migration = {
	name: "202612260001-add-team-manager-handover",

	async up({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.addColumn(
				"teams",
				"proposed_manager_id",
				foreignKey("users", true, "SET NULL"),
				{ transaction },
			);
			await queryInterface.addIndex("teams", ["proposed_manager_id"], {
				name: "teams_proposed_manager_id_idx",
				transaction,
			});
			await queryInterface.sequelize.query(
				`UPDATE users SET team_id = NULL, updated_at = now()
				WHERE team_id IS NOT NULL AND email = 'deleted-' || id || '@invalid'`,
				{ transaction },
			);
		});
	},

	async down({ context: queryInterface }) {
		await inTransaction(queryInterface, async (transaction) => {
			await queryInterface.removeColumn("teams", "proposed_manager_id", {
				transaction,
			});
		});
	},
};
