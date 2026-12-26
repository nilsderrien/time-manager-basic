/**
 * Ordered list of every schema migration.
 *
 * Add new migrations at the end of the array and never rename or edit one
 * that has already been applied somewhere: its name is what `SequelizeMeta`
 * records. Each migration must provide a working `down`.
 */
import type { Migration } from "../migration.js";
import { createEnumsAndOrganization } from "./202612140001-create-enums-and-organization.js";
import { createSchedulingAndTimeTracking } from "./202612140002-create-scheduling-and-time-tracking.js";
import { createRequests } from "./202612140003-create-requests.js";
import { createSecurityTokens } from "./202612140004-create-security-tokens.js";
import { createAuditLogs } from "./202612140005-create-audit-logs.js";
import { fixSchemaGaps } from "./202612140006-fix-schema-gaps.js";
import { addForeignKeyIndexes } from "./202612140007-add-foreign-key-indexes.js";
import { addRefreshTokenFamilies } from "./202612140008-add-refresh-token-families.js";
import { addTeamManagerHandover } from "./202612260001-add-team-manager-handover.js";

export const migrations: Migration[] = [
	createEnumsAndOrganization,
	createSchedulingAndTimeTracking,
	createRequests,
	createSecurityTokens,
	createAuditLogs,
	fixSchemaGaps,
	addForeignKeyIndexes,
	addRefreshTokenFamilies,
	addTeamManagerHandover,
];
