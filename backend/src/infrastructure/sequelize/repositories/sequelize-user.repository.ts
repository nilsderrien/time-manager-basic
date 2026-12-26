/**
 * Sequelize implementation of the UserRepository port.
 *
 * Every query goes through the ORM (bound parameters, no SQL concatenation)
 * and selects explicit columns, so a sensitive column can only be read where
 * it is really needed (the password hash for the login).
 */
import { col, fn, Op, type WhereOptions, where } from "sequelize";
import {
	anonymizedEmail,
	type SessionUser,
	type UserCredentials,
	type UserRecord,
} from "../../../domain/entities/user.js";
import {
	type PageRequest,
	type PageSlice,
	toLimitOffset,
} from "../../../domain/pagination.js";
import type {
	NewUserRecord,
	UserListFilter,
	UserRecordPatch,
	UserRepository,
} from "../../../domain/repositories/user.repository.js";
import type { TransactionOptions } from "../../../domain/transaction.js";
import { Team, User } from "../models/index.js";
import { toSequelizeTransaction } from "../transaction-manager.js";

/** Columns of the SessionUser identity. */
const SESSION_USER_ATTRIBUTES = [
	"id",
	"first_name",
	"last_name",
	"email",
	"role",
	"must_change_password",
] as const;

/** Maps a user row (loaded with SESSION_USER_ATTRIBUTES) to its identity. */
function toSessionUser(user: User): SessionUser {
	return {
		id: user.id,
		first_name: user.first_name,
		last_name: user.last_name,
		email: user.email,
		role: user.role,
		must_change_password: user.must_change_password,
	};
}

/** Maps a full user row (password excluded by the default scope). */
function toUserRecord(user: User): UserRecord {
	return {
		id: user.id,
		first_name: user.first_name,
		last_name: user.last_name,
		email: user.email,
		phone_number: user.phone_number,
		role: user.role,
		profile_picture: user.profile_picture,
		contract_start_date: user.contract_start_date,
		contract_end_date: user.contract_end_date,
		team_id: user.team_id,
		is_active: user.is_active,
		must_change_password: user.must_change_password,
		created_at: user.created_at,
		updated_at: user.updated_at,
	};
}

export class SequelizeUserRepository implements UserRepository {
	async findActiveCredentialsByEmail(
		email: string,
	): Promise<UserCredentials | null> {
		// lower(email) = lower($1) matches the unique index on lower(email).
		const user = await User.scope("withPassword").findOne({
			attributes: [...SESSION_USER_ATTRIBUTES, "password"],
			where: [
				where(fn("lower", col("email")), fn("lower", email)),
				{ is_active: true },
			],
		});

		if (!user) return null;
		return { ...toSessionUser(user), passwordHash: user.password };
	}

	async findActiveSessionUserById(id: number): Promise<SessionUser | null> {
		const user = await User.findOne({
			attributes: [...SESSION_USER_ATTRIBUTES],
			where: { id, is_active: true },
		});
		return user ? toSessionUser(user) : null;
	}

	async findActiveCredentialsById(id: number): Promise<UserCredentials | null> {
		// The password hash is hidden by the default scope: opt in explicitly.
		const user = await User.scope("withPassword").findOne({
			attributes: [...SESSION_USER_ATTRIBUTES, "password"],
			where: { id, is_active: true },
		});

		if (!user) return null;
		return { ...toSessionUser(user), passwordHash: user.password };
	}

	async updatePassword(
		id: number,
		passwordHash: string,
		{ transaction }: TransactionOptions = {},
	): Promise<void> {
		const sequelizeTransaction = toSequelizeTransaction(transaction);
		// One UPDATE: the new hash and the end of the temporary password.
		await User.update(
			{ password: passwordHash, must_change_password: false },
			{
				where: { id },
				...(sequelizeTransaction ? { transaction: sequelizeTransaction } : {}),
			},
		);
	}

	async listRecords(
		filter: UserListFilter,
		page: PageRequest,
	): Promise<PageSlice<UserRecord>> {
		const conditions: WhereOptions<User>[] = [];
		if (filter.scopeTeamIds !== null) {
			conditions.push({ team_id: { [Op.in]: filter.scopeTeamIds } });
		}
		if (filter.teamId !== undefined)
			conditions.push({ team_id: filter.teamId });
		if (filter.withoutTeam) conditions.push({ team_id: null });
		if (filter.role !== undefined) conditions.push({ role: filter.role });
		if (filter.isActive !== undefined) {
			conditions.push({ is_active: filter.isActive });
		}
		if (filter.search !== undefined) {
			// Escapes the LIKE wildcards so the search is a plain substring.
			const pattern = `%${filter.search.replace(/[\\%_]/g, "\\$&")}%`;
			conditions.push({
				[Op.or]: [
					{ first_name: { [Op.iLike]: pattern } },
					{ last_name: { [Op.iLike]: pattern } },
					{ email: { [Op.iLike]: pattern } },
				],
			});
		}

		const { rows, count } = await User.findAndCountAll({
			where: { [Op.and]: conditions },
			include:
				filter.departmentId === undefined
					? []
					: [
							{
								model: Team,
								as: "team",
								attributes: [],
								required: true,
								where: { department_id: filter.departmentId },
							},
						],
			order: [["id", "ASC"]],
			...toLimitOffset(page),
		});
		return { rows: rows.map(toUserRecord), total: count };
	}

	async findRecordById(id: number): Promise<UserRecord | null> {
		const user = await User.findByPk(id);
		return user ? toUserRecord(user) : null;
	}

	async findLedTeamIds(managerId: number): Promise<number[]> {
		const teams = await Team.findAll({
			attributes: ["id"],
			where: { id_manager: managerId },
		});
		return teams.map((team) => team.id);
	}

	async createRecord(
		input: NewUserRecord,
		passwordHash: string,
		{ transaction }: TransactionOptions = {},
	): Promise<UserRecord> {
		const sequelizeTransaction = toSequelizeTransaction(transaction);
		const user = await User.create(
			{ ...input, password: passwordHash, must_change_password: true },
			sequelizeTransaction ? { transaction: sequelizeTransaction } : {},
		);
		return toUserRecord(user);
	}

	async lockActiveAdminIds({
		transaction,
	}: TransactionOptions = {}): Promise<number[]> {
		const sequelizeTransaction = toSequelizeTransaction(transaction);
		const admins = await User.findAll({
			attributes: ["id"],
			where: { role: "admin", is_active: true },
			order: [["id", "ASC"]],
			...(sequelizeTransaction
				? { transaction: sequelizeTransaction, lock: true }
				: {}),
		});
		return admins.map((admin) => admin.id);
	}

	async anonymizeRecord(
		id: number,
		{ transaction }: TransactionOptions = {},
	): Promise<void> {
		const sequelizeTransaction = toSequelizeTransaction(transaction);
		await User.update(
			{
				first_name: "Utilisateur",
				last_name: "supprimé",
				email: anonymizedEmail(id),
				phone_number: null,
				profile_picture: null,
				password: null,
				must_change_password: false,
				is_active: false,
				team_id: null,
			},
			{
				where: { id },
				// The placeholder email (deleted-<id>@invalid) is not a valid address.
				validate: false,
				...(sequelizeTransaction ? { transaction: sequelizeTransaction } : {}),
			},
		);
	}

	async updateRecord(
		id: number,
		patch: UserRecordPatch,
		{ transaction }: TransactionOptions = {},
	): Promise<UserRecord | null> {
		const sequelizeTransaction = toSequelizeTransaction(transaction);
		const user = await User.findByPk(
			id,
			sequelizeTransaction ? { transaction: sequelizeTransaction } : {},
		);
		if (!user) return null;
		await user.update(
			patch,
			sequelizeTransaction ? { transaction: sequelizeTransaction } : {},
		);
		return toUserRecord(user);
	}
}
