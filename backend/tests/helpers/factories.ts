/**
 * Data factories for the integration tests: users of each role, departments
 * and teams, created through the Sequelize models with the application's
 * real password hashing. Unique values (emails, names) come from a counter,
 * so factories can be called any number of times in one test.
 */
import type { UserRole } from "../../src/domain/entities/user.js";
import { hashPassword } from "../../src/infrastructure/security/password.js";
import {
	Department,
	Team,
	User,
} from "../../src/infrastructure/sequelize/models/index.js";

/** Password of every user created by the factories. */
export const TEST_PASSWORD = "Password123!";

/** Hash of TEST_PASSWORD, computed once (scrypt is deliberately slow). */
let testPasswordHash: Promise<string> | undefined;

let sequence = 0;

/** Returns a number unique within the test process. */
function nextId(): number {
	sequence += 1;
	return sequence;
}

/** Options of `createTestUser`. */
export interface TestUserOptions {
	role?: UserRole;
	email?: string;
	teamId?: number | null;
	isActive?: boolean;
	mustChangePassword?: boolean;
}

/** Creates a user whose password is TEST_PASSWORD. */
export async function createTestUser(options: TestUserOptions = {}) {
	const role = options.role ?? "employee";
	const id = nextId();
	testPasswordHash ??= hashPassword(TEST_PASSWORD);

	return User.create({
		first_name: `${role}-${id}`,
		last_name: "Test",
		email: options.email ?? `${role}.${id}@test.local`,
		password: await testPasswordHash,
		role,
		contract_start_date: "2026-01-01",
		team_id: options.teamId ?? null,
		is_active: options.isActive ?? true,
		must_change_password: options.mustChangePassword ?? false,
	});
}

/** Creates a department with a unique name. */
export function createTestDepartment(name = `Department ${nextId()}`) {
	return Department.create({ name });
}

/**
 * Creates a team led by `managerId` in a new department (or the given one).
 */
export async function createTestTeam(managerId: number, departmentId?: number) {
	return Team.create({
		name: `Team ${nextId()}`,
		description: "Created by the tests",
		id_manager: managerId,
		department_id: departmentId ?? (await createTestDepartment()).id,
	});
}
