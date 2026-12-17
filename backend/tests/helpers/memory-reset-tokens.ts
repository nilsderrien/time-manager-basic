/**
 * In-memory PasswordResetTokenRepository for the tests that run without a
 * database (KAN-99), with the same rules as the Sequelize implementation:
 * lookups never return the hash, revocations skip used or already revoked
 * rows, and a null revocation date never clears an existing one.
 */
import type {
	NewPasswordResetToken,
	StoredPasswordResetToken,
} from "../../src/domain/entities/password-reset-token.js";
import type { PasswordResetTokenRepository } from "../../src/domain/repositories/password-reset-token.repository.js";

/** A stored row, hash included (only the tests read it). */
export interface MemoryResetTokenRow extends StoredPasswordResetToken {
	token_hash: string;
}

/** The in-memory repository, with its rows exposed for assertions. */
export interface MemoryResetTokenRepository
	extends PasswordResetTokenRepository {
	rows: MemoryResetTokenRow[];
	/** Every `findByHash` call that asked for a lock, for assertions. */
	lockedLookups: number;
}

/** Copies a row without its hash, like the Sequelize mapping. */
function toStored({
	token_hash: _hash,
	...token
}: MemoryResetTokenRow): StoredPasswordResetToken {
	return { ...token };
}

/** Builds an empty in-memory reset token repository. */
export function memoryResetTokenRepository(): MemoryResetTokenRepository {
	const rows: MemoryResetTokenRow[] = [];
	const find = (id: number) => rows.find((row) => row.id === id);

	const repository: MemoryResetTokenRepository = {
		rows,
		lockedLookups: 0,
		findByHash: async (tokenHash, options = {}) => {
			if (options.lock) repository.lockedLookups += 1;
			const row = rows.find((candidate) => candidate.token_hash === tokenHash);
			return row ? toStored(row) : null;
		},
		create: async (token: NewPasswordResetToken) => {
			const row: MemoryResetTokenRow = {
				...token,
				id: rows.length + 1,
				used_at: null,
				revoked_at: null,
				failed_attempts: 0,
			};
			rows.push(row);
			return toStored(row);
		},
		revokePendingForUser: async (userId, purpose, revokedAt) => {
			let count = 0;
			for (const row of rows) {
				if (
					row.user_id === userId &&
					row.purpose === purpose &&
					row.used_at === null &&
					row.revoked_at === null
				) {
					row.revoked_at = revokedAt;
					count += 1;
				}
			}
			return count;
		},
		markUsed: async (id, usedAt) => {
			const row = find(id);
			if (row) row.used_at = usedAt;
		},
		recordFailedAttempt: async (id, failedAttempts, revokedAt) => {
			const row = find(id);
			if (!row) return;
			row.failed_attempts = failedAttempts;
			if (revokedAt !== null) row.revoked_at = revokedAt;
		},
	};
	return repository;
}
