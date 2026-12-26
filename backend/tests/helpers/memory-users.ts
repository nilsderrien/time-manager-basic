/**
 * In-memory UserRepository for the user use case tests (no database): users
 * and the teams they lead, with the filtering and paging of the real one.
 */
import type { UserRecord, UserRole } from "../../src/domain/entities/user.js";
import { toLimitOffset } from "../../src/domain/pagination.js";
import type { UserRepository } from "../../src/domain/repositories/user.repository.js";

export interface MemoryUserRepository extends UserRepository {
	rows: UserRecord[];
	/** Team id -> id of its manager. */
	teams: Map<number, number>;
	/** Hash given to each created account, by user id. */
	passwordHashes: Map<number, string>;
}

/** Builds a user record, overriding any field. */
export function userRecord(overrides: Partial<UserRecord> = {}): UserRecord {
	return {
		id: 1,
		first_name: "Test",
		last_name: "User",
		email: "test@example.com",
		phone_number: null,
		role: "employee" as UserRole,
		profile_picture: null,
		contract_start_date: "2026-01-01",
		contract_end_date: null,
		team_id: null,
		is_active: true,
		must_change_password: false,
		created_at: new Date(0),
		updated_at: new Date(0),
		...overrides,
	};
}

export function memoryUserRepository(
	rows: UserRecord[] = [],
	teams: Array<[teamId: number, managerId: number]> = [],
): MemoryUserRepository {
	const teamMap = new Map(teams);
	const passwordHashes = new Map<number, string>();
	const repository: MemoryUserRepository = {
		rows,
		teams: teamMap,
		passwordHashes,
		findActiveCredentialsByEmail: async () => null,
		findActiveSessionUserById: async () => null,
		findActiveCredentialsById: async () => null,
		updatePassword: async () => {},
		findRecordById: async (id) => rows.find((row) => row.id === id) ?? null,
		findLedTeamIds: async (managerId) =>
			[...teamMap]
				.filter(([, manager]) => manager === managerId)
				.map(([id]) => id),
		listRecords: async (filter, page) => {
			const search = filter.search?.toLowerCase();
			const matching = rows.filter(
				(row) =>
					(filter.scopeTeamIds === null ||
						(row.team_id !== null &&
							filter.scopeTeamIds.includes(row.team_id))) &&
					(filter.teamId === undefined || row.team_id === filter.teamId) &&
					(!filter.withoutTeam || row.team_id === null) &&
					(filter.role === undefined || row.role === filter.role) &&
					(filter.isActive === undefined ||
						row.is_active === filter.isActive) &&
					(search === undefined ||
						[row.first_name, row.last_name, row.email].some((value) =>
							value.toLowerCase().includes(search),
						)),
			);
			const { limit, offset } = toLimitOffset(page);
			return {
				rows: matching.slice(offset, offset + limit),
				total: matching.length,
			};
		},
		createRecord: async (input, passwordHash) => {
			const record = userRecord({
				...input,
				id: Math.max(0, ...rows.map((row) => row.id)) + 1,
				must_change_password: true,
			});
			rows.push(record);
			passwordHashes.set(record.id, passwordHash);
			return record;
		},
		lockActiveAdminIds: async () =>
			rows
				.filter((row) => row.role === "admin" && row.is_active)
				.map((row) => row.id),
		anonymizeRecord: async (id) => {
			const index = rows.findIndex((row) => row.id === id);
			const current = rows[index];
			if (!current) return;
			rows[index] = {
				...current,
				first_name: "Utilisateur",
				last_name: "supprimé",
				email: `deleted-${id}@invalid`,
				phone_number: null,
				profile_picture: null,
				is_active: false,
				team_id: null,
			};
			passwordHashes.delete(id);
		},
		updateRecord: async (id, patch) => {
			const index = rows.findIndex((row) => row.id === id);
			const current = rows[index];
			if (!current) return null;
			const updated = { ...current, ...patch };
			rows[index] = updated;
			return updated;
		},
	};
	return repository;
}
