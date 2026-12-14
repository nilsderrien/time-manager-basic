/**
 * Sequelize implementation of the UserRepository port.
 *
 * Every query goes through the ORM (bound parameters, no SQL concatenation)
 * and selects explicit columns, so a sensitive column can only be read where
 * it is really needed (the password hash for the login).
 */
import { col, fn, where } from "sequelize";
import type {
	UserCredentials,
	UserSummary,
} from "../../../domain/entities/user.js";
import type { UserRepository } from "../../../domain/repositories/user.repository.js";
import { User } from "../models/index.js";

export class SequelizeUserRepository implements UserRepository {
	async findActiveCredentialsByEmail(
		email: string,
	): Promise<UserCredentials | null> {
		// lower(email) = lower($1) matches the unique index on lower(email).
		const user = await User.scope("withPassword").findOne({
			attributes: ["id", "role", "password"],
			where: [
				where(fn("lower", col("email")), fn("lower", email)),
				{ is_active: true },
			],
		});

		if (!user) return null;
		return { id: user.id, role: user.role, passwordHash: user.password };
	}

	async listActiveSummaries(): Promise<UserSummary[]> {
		const users = await User.findAll({
			attributes: ["id", "first_name", "last_name", "role"],
			where: { is_active: true },
			order: [["id", "ASC"]],
		});

		return users.map((user) => ({
			id: user.id,
			first_name: user.first_name,
			last_name: user.last_name,
			role: user.role,
		}));
	}
}
