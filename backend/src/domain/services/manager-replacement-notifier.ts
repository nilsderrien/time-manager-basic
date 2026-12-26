/**
 * Port used to warn an admin that a manager deleted his account and that his
 * teams need a new one.
 *
 * TODO(mailer): no real email is sent yet; a mail adapter replaces the
 * logging one in composition-root.ts (see password-reset-notifier.ts). The
 * admins also see the vacant teams in the application.
 */

export interface VacantTeam {
	teamId: number;
	teamName: string;
	/** Successor proposed by the leaving manager, when there was one. */
	proposedManagerId: number | null;
}

/** Everything needed to write the email sent to one admin. */
export interface ManagerReplacementMessage {
	adminId: number;
	email: string;
	teams: VacantTeam[];
}

export interface ManagerReplacementNotifier {
	sendManagerReplacementNeeded(
		message: ManagerReplacementMessage,
	): Promise<void>;
}
