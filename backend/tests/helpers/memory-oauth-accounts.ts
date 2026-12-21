/**
 * In-memory collaborators of the Microsoft sign-in tests that run without a
 * database (KAN-38): an OAuthAccountRepository keeping its rows in an array
 * (with the unique (provider, provider_user_id) rule of the real table) and
 * a readable SecretBox fake.
 */
import type {
	NewOAuthAccountLink,
	OAuthAccountLink,
} from "../../src/domain/entities/oauth-account.js";
import type { OAuthAccountRepository } from "../../src/domain/repositories/oauth-account.repository.js";
import type { SecretBox } from "../../src/domain/services/secret-box.js";

/** The in-memory repository, with its rows exposed for assertions. */
export interface MemoryOAuthAccountRepository extends OAuthAccountRepository {
	rows: OAuthAccountLink[];
	/** When true, the next `create` reports a duplicate (concurrent link). */
	failNextCreate: boolean;
}

/** Builds an in-memory repository, optionally with initial links. */
export function memoryOAuthAccountRepository(
	initial: NewOAuthAccountLink[] = [],
): MemoryOAuthAccountRepository {
	const rows: OAuthAccountLink[] = [];
	const insert = (link: NewOAuthAccountLink): OAuthAccountLink => {
		const row = {
			...link,
			id: rows.length + 1,
			created_at: new Date("2026-06-01T08:00:00.000Z"),
		};
		rows.push(row);
		return { ...row };
	};
	for (const link of initial) insert(link);

	const repository: MemoryOAuthAccountRepository = {
		rows,
		failNextCreate: false,
		findByProviderUserId: async (provider, providerUserId) => {
			const row = rows.find(
				(candidate) =>
					candidate.provider === provider &&
					candidate.provider_user_id === providerUserId,
			);
			return row ? { ...row } : null;
		},
		findByUser: async (userId, provider) => {
			const row = rows.find(
				(candidate) =>
					candidate.user_id === userId && candidate.provider === provider,
			);
			return row ? { ...row } : null;
		},
		create: async (link) => {
			if (repository.failNextCreate) {
				repository.failNextCreate = false;
				return null;
			}
			const duplicate = rows.some(
				(row) =>
					row.provider === link.provider &&
					row.provider_user_id === link.provider_user_id,
			);
			return duplicate ? null : insert(link);
		},
		deleteAllForUser: async (userId) => {
			const before = rows.length;
			for (let index = rows.length - 1; index >= 0; index--) {
				if (rows[index]?.user_id === userId) rows.splice(index, 1);
			}
			return before - rows.length;
		},
		deleteForUser: async (userId, provider) => {
			let deleted = 0;
			for (let index = rows.length - 1; index >= 0; index--) {
				const row = rows[index];
				if (row?.user_id === userId && row.provider === provider) {
					rows.splice(index, 1);
					deleted += 1;
				}
			}
			return deleted;
		},
	};
	return repository;
}

/**
 * SecretBox fake: "sealed:<plaintext>", readable in assertions; anything
 * without the prefix is refused like a tampered value.
 */
export const readableSecretBox: SecretBox = {
	seal: (plaintext) => `sealed:${plaintext}`,
	open: (sealed) =>
		sealed.startsWith("sealed:") ? sealed.slice("sealed:".length) : null,
};
