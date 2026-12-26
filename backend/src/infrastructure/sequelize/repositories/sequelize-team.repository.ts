/** Sequelize implementation of the TeamRepository port. */
import { Op, type WhereOptions } from "sequelize";
import type { TeamRecord } from "../../../domain/entities/organization.js";
import {
	type PageRequest,
	type PageSlice,
	toLimitOffset,
} from "../../../domain/pagination.js";
import type {
	NewTeamRecord,
	TeamListFilter,
	TeamRecordPatch,
	TeamRepository,
} from "../../../domain/repositories/team.repository.js";
import type { TransactionOptions } from "../../../domain/transaction.js";
import { Team, User } from "../models/index.js";
import { toSequelizeTransaction } from "../transaction-manager.js";

function toTeamRecord(team: Team): TeamRecord {
	return {
		id: team.id,
		name: team.name,
		description: team.description,
		department_id: team.department_id,
		id_manager: team.id_manager,
		created_at: team.created_at,
		updated_at: team.updated_at,
	};
}

function inTransactionOf({ transaction }: TransactionOptions) {
	const sequelizeTransaction = toSequelizeTransaction(transaction);
	return sequelizeTransaction ? { transaction: sequelizeTransaction } : {};
}

export class SequelizeTeamRepository implements TeamRepository {
	async listRecords(
		filter: TeamListFilter,
		page: PageRequest,
	): Promise<PageSlice<TeamRecord>> {
		const conditions: WhereOptions<Team>[] = [];
		if (filter.scopeTeamIds !== null) {
			conditions.push({ id: { [Op.in]: filter.scopeTeamIds } });
		}
		if (filter.departmentId !== undefined) {
			conditions.push({ department_id: filter.departmentId });
		}
		if (filter.managerId !== undefined) {
			conditions.push({ id_manager: filter.managerId });
		}

		const { rows, count } = await Team.findAndCountAll({
			where: { [Op.and]: conditions },
			order: [["id", "ASC"]],
			...toLimitOffset(page),
		});
		return { rows: rows.map(toTeamRecord), total: count };
	}

	async findRecordById(id: number): Promise<TeamRecord | null> {
		const team = await Team.findByPk(id);
		return team ? toTeamRecord(team) : null;
	}

	async createRecord(
		input: NewTeamRecord,
		options: TransactionOptions = {},
	): Promise<TeamRecord> {
		const team = await Team.create(input, inTransactionOf(options));
		return toTeamRecord(team);
	}

	async updateRecord(
		id: number,
		patch: TeamRecordPatch,
		options: TransactionOptions = {},
	): Promise<TeamRecord | null> {
		const team = await Team.findByPk(id, inTransactionOf(options));
		if (!team) return null;
		await team.update(patch, inTransactionOf(options));
		return toTeamRecord(team);
	}

	async deleteRecord(
		id: number,
		options: TransactionOptions = {},
	): Promise<void> {
		await Team.destroy({ where: { id }, ...inTransactionOf(options) });
	}

	async lockRecord(
		id: number,
		options: TransactionOptions = {},
	): Promise<boolean> {
		const transaction = toSequelizeTransaction(options.transaction);
		const team = await Team.findByPk(
			id,
			transaction ? { transaction, lock: true } : {},
		);
		return team !== null;
	}

	countMembers(id: number, options: TransactionOptions = {}): Promise<number> {
		return User.count({ where: { team_id: id }, ...inTransactionOf(options) });
	}

	async addMember(
		teamId: number,
		userId: number,
		options: TransactionOptions = {},
	): Promise<boolean> {
		// The condition on team_id makes two concurrent additions exclusive.
		const [updated] = await User.update(
			{ team_id: teamId },
			{
				where: { id: userId, team_id: null },
				...inTransactionOf(options),
			},
		);
		return updated === 1;
	}

	async removeMember(
		teamId: number,
		userId: number,
		options: TransactionOptions = {},
	): Promise<boolean> {
		const [updated] = await User.update(
			{ team_id: null },
			{
				where: { id: userId, team_id: teamId },
				...inTransactionOf(options),
			},
		);
		return updated === 1;
	}
}
