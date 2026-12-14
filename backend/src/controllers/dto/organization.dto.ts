/**
 * Output DTO mappers of the departments and teams. Like every mapper, they
 * copy an explicit whitelist of fields (see user.dto.ts).
 */
import type { Department, Team } from "@time-manager/contracts/database";
import type {
	DepartmentRecord,
	TeamRecord,
} from "../../domain/entities/organization.js";
import { toIsoDateTime } from "./serialization.js";

/** A department (DepartmentSchema). */
export function toDepartmentDto(department: DepartmentRecord): Department {
	return {
		id: department.id,
		name: department.name,
		created_at: toIsoDateTime(department.created_at),
		updated_at: toIsoDateTime(department.updated_at),
	};
}

/** A team (TeamSchema). */
export function toTeamDto(team: TeamRecord): Team {
	return {
		id: team.id,
		name: team.name,
		description: team.description,
		department_id: team.department_id,
		id_manager: team.id_manager,
		created_at: toIsoDateTime(team.created_at),
		updated_at: toIsoDateTime(team.updated_at),
	};
}
