/**
 * Domain view of the organization: departments and their teams, each team
 * being led by one manager. Timestamps are Date objects; the output DTO
 * mappers turn them into ISO strings.
 */

/** A department as stored. */
export interface DepartmentRecord {
	id: number;
	name: string;
	created_at: Date;
	updated_at: Date;
}

/** A team as stored. */
export interface TeamRecord {
	id: number;
	name: string;
	description: string | null;
	department_id: number;
	/** The manager leading the team. */
	id_manager: number;
	created_at: Date;
	updated_at: Date;
}
