/**
 * Entry point of the Sequelize models: imports every model (which registers
 * it on the shared instance) and declares the associations between them.
 *
 * Always import models from this module so associations are set up before
 * any query. The schema itself is owned by the migrations: associations here
 * only describe joins (`include`) and never create constraints, because
 * `sync()` is never called.
 */
import { AuditLog } from "./audit-log.model.js";
import { Department } from "./department.model.js";
import { EmployeeSchedule } from "./employee-schedule.model.js";
import { LateJustification } from "./late-justification.model.js";
import { LeaveRequest } from "./leave-request.model.js";
import { OAuthAccount } from "./oauth-account.model.js";
import { PasswordResetToken } from "./password-reset-token.model.js";
import { RefreshToken } from "./refresh-token.model.js";
import { Team } from "./team.model.js";
import { TimeEntry } from "./time-entry.model.js";
import { TimeEntryCorrection } from "./time-entry-correction.model.js";
import { User } from "./user.model.js";
import { UserStats } from "./user-stats.model.js";

// Organization: departments -> teams -> members, each team led by a manager.
Department.hasMany(Team, { as: "teams", foreignKey: "department_id" });
Team.belongsTo(Department, { as: "department", foreignKey: "department_id" });
User.hasMany(Team, { as: "managedTeams", foreignKey: "id_manager" });
Team.belongsTo(User, { as: "manager", foreignKey: "id_manager" });
Team.hasMany(User, { as: "members", foreignKey: "team_id" });
User.belongsTo(Team, { as: "team", foreignKey: "team_id" });

// Scheduling and time tracking.
User.hasMany(EmployeeSchedule, { as: "schedules", foreignKey: "user_id" });
EmployeeSchedule.belongsTo(User, { as: "user", foreignKey: "user_id" });
User.hasMany(TimeEntry, { as: "timeEntries", foreignKey: "user_id" });
TimeEntry.belongsTo(User, { as: "user", foreignKey: "user_id" });
TimeEntry.hasMany(TimeEntryCorrection, {
	as: "corrections",
	foreignKey: "time_entry_id",
});
TimeEntryCorrection.belongsTo(TimeEntry, {
	as: "timeEntry",
	foreignKey: "time_entry_id",
});
TimeEntryCorrection.belongsTo(User, {
	as: "corrector",
	foreignKey: "corrected_by",
});
User.hasMany(UserStats, { as: "stats", foreignKey: "user_id" });
UserStats.belongsTo(User, { as: "user", foreignKey: "user_id" });

// Requests reviewed by managers.
TimeEntry.hasOne(LateJustification, {
	as: "lateJustification",
	foreignKey: "time_entry_id",
});
LateJustification.belongsTo(TimeEntry, {
	as: "timeEntry",
	foreignKey: "time_entry_id",
});
LateJustification.belongsTo(User, { as: "user", foreignKey: "user_id" });
LateJustification.belongsTo(User, { as: "manager", foreignKey: "manager_id" });
User.hasMany(LateJustification, {
	as: "lateJustifications",
	foreignKey: "user_id",
});
LeaveRequest.belongsTo(User, { as: "user", foreignKey: "user_id" });
LeaveRequest.belongsTo(User, { as: "manager", foreignKey: "manager_id" });
User.hasMany(LeaveRequest, { as: "leaveRequests", foreignKey: "user_id" });

// Authentication.
User.hasMany(RefreshToken, { as: "refreshTokens", foreignKey: "user_id" });
RefreshToken.belongsTo(User, { as: "user", foreignKey: "user_id" });
User.hasMany(PasswordResetToken, {
	as: "passwordResetTokens",
	foreignKey: "user_id",
});
PasswordResetToken.belongsTo(User, { as: "user", foreignKey: "user_id" });
User.hasMany(OAuthAccount, { as: "oauthAccounts", foreignKey: "user_id" });
OAuthAccount.belongsTo(User, { as: "user", foreignKey: "user_id" });

// Audit.
AuditLog.belongsTo(User, { as: "actor", foreignKey: "actor_user_id" });

export * from "./enums.js";
export {
	AuditLog,
	Department,
	EmployeeSchedule,
	LateJustification,
	LeaveRequest,
	OAuthAccount,
	PasswordResetToken,
	RefreshToken,
	Team,
	TimeEntry,
	TimeEntryCorrection,
	User,
	UserStats,
};
