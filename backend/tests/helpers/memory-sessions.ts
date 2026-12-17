/**
 * In-memory session collaborators for the tests that run without a database:
 * a RefreshTokenRepository keeping its rows in an array (with the same
 * revocation rules as the Sequelize one), a predictable opaque token
 * generator, a movable clock and a SessionIssuer wired on them.
 */
import type {
	NewRefreshToken,
	StoredRefreshToken,
} from "../../src/domain/entities/refresh-token.js";
import type { RefreshTokenRepository } from "../../src/domain/repositories/refresh-token.repository.js";
import type { Clock } from "../../src/domain/services/clock.js";
import type { OpaqueTokenGenerator } from "../../src/domain/services/opaque-token.js";
import type { TokenIssuer } from "../../src/domain/services/token-issuer.js";
import type { TransactionManager } from "../../src/domain/transaction.js";
import { SessionIssuer } from "../../src/usecases/services/session-issuer.service.js";

/** A stored row, hash included (only the tests read it). */
export interface MemoryRefreshTokenRow extends StoredRefreshToken {
	token_hash: string;
}

/** The in-memory repository, with its rows exposed for assertions. */
export interface MemoryRefreshTokenRepository extends RefreshTokenRepository {
	rows: MemoryRefreshTokenRow[];
}

/** Copies a row without its hash, like the Sequelize mapping. */
function toStored({
	token_hash: _hash,
	...token
}: MemoryRefreshTokenRow): StoredRefreshToken {
	return { ...token };
}

/** Builds an empty in-memory refresh token repository. */
export function memoryRefreshTokenRepository(): MemoryRefreshTokenRepository {
	const rows: MemoryRefreshTokenRow[] = [];

	/** Revokes the active rows matching `predicate`; returns their count. */
	function revokeWhere(
		predicate: (row: MemoryRefreshTokenRow) => boolean,
		revokedAt: Date,
	): number {
		let count = 0;
		for (const row of rows) {
			if (row.revoked_at === null && predicate(row)) {
				row.revoked_at = revokedAt;
				count += 1;
			}
		}
		return count;
	}

	return {
		rows,
		findByHash: async (tokenHash) => {
			const row = rows.find((candidate) => candidate.token_hash === tokenHash);
			return row ? toStored(row) : null;
		},
		create: async (token: NewRefreshToken) => {
			const row: MemoryRefreshTokenRow = {
				...token,
				id: rows.length + 1,
				revoked_at: null,
				replaced_by_id: null,
			};
			rows.push(row);
			return toStored(row);
		},
		markRotated: async (id, replacedById, revokedAt) => {
			const row = rows.find((candidate) => candidate.id === id);
			if (row) {
				row.revoked_at = revokedAt;
				row.replaced_by_id = replacedById;
			}
		},
		revokeFamily: async (familyId, revokedAt) =>
			revokeWhere((row) => row.family_id === familyId, revokedAt),
		revokeAllForUser: async (userId, revokedAt, options = {}) =>
			revokeWhere(
				(row) =>
					row.user_id === userId && row.family_id !== options.exceptFamilyId,
				revokedAt,
			),
	};
}

/**
 * Opaque token generator returning "refresh-1", "refresh-2"... and hashing
 * them as "hash:<token>", so assertions stay readable.
 */
export function sequentialOpaqueTokens(): OpaqueTokenGenerator {
	let sequence = 0;
	return {
		generate: () => {
			sequence += 1;
			return `refresh-${sequence}`;
		},
		hash: (token) => `hash:${token}`,
	};
}

/** A clock frozen at `start`, moved forward with `advance(seconds)`. */
export function movableClock(start = new Date("2026-06-01T08:00:00.000Z")) {
	let now = start.getTime();
	const clock: Clock = () => new Date(now);
	return {
		clock,
		advance(seconds: number) {
			now += seconds * 1000;
		},
	};
}

/** Transaction manager fake: runs the work directly (no rollback). */
export const immediateTransactions: TransactionManager = {
	run: (work) => work({} as Parameters<typeof work>[0]),
};

/** Token issuer fake: "access-<userId>-<n>", valid 900 seconds. */
export function fakeAccessTokens(): TokenIssuer {
	let sequence = 0;
	return {
		issueAccessToken: ({ userId }) => {
			sequence += 1;
			return { token: `access-${userId}-${sequence}`, expiresInSeconds: 900 };
		},
	};
}

/** Refresh token lifetime used by the in-memory sessions (7 days). */
export const TEST_REFRESH_TTL_SECONDS = 7 * 86_400;

/** Everything a session use case test needs, wired together. */
export function createMemorySessions() {
	const refreshTokens = memoryRefreshTokenRepository();
	const opaqueTokens = sequentialOpaqueTokens();
	const time = movableClock();
	let family = 0;
	const sessions = new SessionIssuer({
		tokens: fakeAccessTokens(),
		refreshTokens,
		opaqueTokens,
		clock: time.clock,
		refreshTokenTtlSeconds: TEST_REFRESH_TTL_SECONDS,
		newFamilyId: () => {
			family += 1;
			return `family-${family}`;
		},
	});
	return { refreshTokens, opaqueTokens, time, sessions };
}
