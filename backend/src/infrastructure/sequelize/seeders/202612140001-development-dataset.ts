/**
 * Development dataset (port of the former database/populate.sql).
 *
 * Creates 2 departments, 4 users (admin, manager, 2 employees), one team,
 * weekday schedules, yesterday's time entries, a pending late justification,
 * a pending leave request and an audit entry.
 *
 * Every seeded account gets the development password `Password123!`, hashed
 * with the application's scrypt format so `POST /api/login` works with it.
 * This file must never run outside development: the CLI refuses it and the
 * seeder checks NODE_ENV again before inserting anything.
 *
 * All statements are static SQL with bind parameters ($1, $2...): no value
 * is ever concatenated into the SQL text.
 */
import type { QueryInterface, Transaction } from "sequelize";
import { hashPassword } from "../../../security/password.js";
import { inTransaction, type Migration } from "../migration.js";

/** Development password shared by every seeded account. */
export const DEVELOPMENT_PASSWORD = "Password123!";

/** Seeded accounts; emails also identify the rows removed by `down`. */
const USERS = [
	{
		first_name: "Alice",
		last_name: "Martin",
		email: "alice.martin@example.com",
		phone_number: null,
		role: "admin",
		contract_start_date: "2024-01-01",
	},
	{
		first_name: "Bruno",
		last_name: "Durand",
		email: "bruno.durand@example.com",
		phone_number: "0600000001",
		role: "manager",
		contract_start_date: "2024-02-01",
	},
	{
		first_name: "Chloé",
		last_name: "Petit",
		email: "chloe.petit@example.com",
		phone_number: null,
		role: "employee",
		contract_start_date: "2025-03-01",
	},
	{
		first_name: "David",
		last_name: "Leroy",
		email: "david.leroy@example.com",
		phone_number: null,
		role: "employee",
		contract_start_date: "2025-09-01",
	},
] as const;

const DEPARTMENTS = ["Engineering", "Human Resources"];
const TEAM_NAME = "Backend";
const MANAGER_EMAIL = "bruno.durand@example.com";
const SEEDED_EMAILS = USERS.map((user) => user.email);

/** Throws unless NODE_ENV is "development" (defense in depth). */
function assertDevelopment(): void {
	if (process.env.NODE_ENV !== "development") {
		throw new Error("Development seeders only run with NODE_ENV=development");
	}
}

/** Runs one static SQL statement with bind parameters in the transaction. */
function execute(
	queryInterface: QueryInterface,
	transaction: Transaction,
	sql: string,
	bind: unknown[] = [],
): Promise<unknown> {
	return queryInterface.sequelize.query(sql, { bind, transaction });
}

export const developmentDataset: Migration = {
	name: "202612140001-development-dataset",

	async up({ context: queryInterface }) {
		assertDevelopment();

		// Hash before opening the transaction: scrypt is deliberately slow.
		const hashes = await Promise.all(
			USERS.map(() => hashPassword(DEVELOPMENT_PASSWORD)),
		);

		await inTransaction(queryInterface, async (transaction) => {
			const run = (sql: string, bind: unknown[] = []) =>
				execute(queryInterface, transaction, sql, bind);

			for (const name of DEPARTMENTS) {
				await run("INSERT INTO departments (name) VALUES ($1)", [name]);
			}

			for (const [index, user] of USERS.entries()) {
				await run(
					`INSERT INTO users
						(first_name, last_name, email, phone_number, password, role, contract_start_date)
					VALUES ($1, $2, $3, $4, $5, $6, $7)`,
					[
						user.first_name,
						user.last_name,
						user.email,
						user.phone_number,
						hashes[index],
						user.role,
						user.contract_start_date,
					],
				);
			}

			await run(
				`INSERT INTO teams (name, description, id_manager, department_id)
				VALUES (
					$1,
					'Backend development team',
					(SELECT id FROM users WHERE email = $2),
					(SELECT id FROM departments WHERE name = 'Engineering')
				)`,
				[TEAM_NAME, MANAGER_EMAIL],
			);

			// The manager and both employees belong to the team.
			await run(
				`UPDATE users SET team_id = (SELECT id FROM teams WHERE name = $1)
				WHERE email = ANY($2::text[]) AND role <> 'admin'`,
				[TEAM_NAME, SEEDED_EMAILS],
			);

			// Employees work Monday to Friday, 09:00-17:00.
			await run(
				`INSERT INTO employee_schedules (user_id, day_of_week, start_time, end_time)
				SELECT u.id, d, '09:00', '17:00'
				FROM users u, generate_series(1, 5) AS d
				WHERE u.role = 'employee' AND u.email = ANY($1::text[])`,
				[SEEDED_EMAILS],
			);

			// Yesterday (business time zone Europe/Paris): arrived at 09:10
			// for a 09:00 start, i.e. 10 minutes late.
			await run(
				`WITH day AS (
					SELECT ((now() AT TIME ZONE 'Europe/Paris')::date - 1) AS work_date
				)
				INSERT INTO time_entries (user_id, h_in, h_out, scheduled_start_at, scheduled_end_at, date)
				SELECT u.id,
					(day.work_date + time '09:10') AT TIME ZONE 'Europe/Paris',
					(day.work_date + time '17:00') AT TIME ZONE 'Europe/Paris',
					(day.work_date + time '09:00') AT TIME ZONE 'Europe/Paris',
					(day.work_date + time '17:00') AT TIME ZONE 'Europe/Paris',
					day.work_date
				FROM users u, day
				WHERE u.role = 'employee' AND u.email = ANY($1::text[])`,
				[SEEDED_EMAILS],
			);

			await run(
				`INSERT INTO late_justifications (time_entry_id, user_id, manager_id, reason)
				SELECT te.id, te.user_id, (SELECT id FROM users WHERE email = $1), 'Transport en retard'
				FROM time_entries te
				JOIN users u ON u.id = te.user_id
				WHERE u.email = 'chloe.petit@example.com'`,
				[MANAGER_EMAIL],
			);

			await run(
				`INSERT INTO leave_requests (user_id, manager_id, start_date, end_date)
				SELECT u.id, (SELECT id FROM users WHERE email = $1),
					CURRENT_DATE + 30, CURRENT_DATE + 34
				FROM users u WHERE u.email = 'david.leroy@example.com'`,
				[MANAGER_EMAIL],
			);

			await run(
				`INSERT INTO audit_logs (actor_user_id, target_type, target_id, gravity, action, message)
				SELECT id, 'user', id, 'low', 'seed', 'Jeu de données initial chargé'
				FROM users WHERE email = 'alice.martin@example.com'`,
			);
		});
	},

	async down({ context: queryInterface }) {
		assertDevelopment();

		await inTransaction(queryInterface, async (transaction) => {
			const run = (sql: string, bind: unknown[] = []) =>
				execute(queryInterface, transaction, sql, bind);
			// Children first; time entry corrections and justifications follow
			// their time entry (ON DELETE CASCADE).
			for (const sql of [
				"DELETE FROM audit_logs WHERE actor_user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))",
				"DELETE FROM leave_requests WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))",
				"DELETE FROM time_entries WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))",
				"DELETE FROM employee_schedules WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))",
			]) {
				await run(sql, [SEEDED_EMAILS]);
			}
			await run("DELETE FROM teams WHERE name = $1", [TEAM_NAME]);
			await run("DELETE FROM users WHERE email = ANY($1::text[])", [
				SEEDED_EMAILS,
			]);
			await run("DELETE FROM departments WHERE name = ANY($1::text[])", [
				DEPARTMENTS,
			]);
		});
	},
};
