/**
 * Sequelize implementation of the TransactionManager port, plus the
 * conversion of the opaque domain handle back to a Sequelize transaction for
 * the repositories.
 */
import type { Sequelize, Transaction } from "sequelize";
import type {
	TransactionHandle,
	TransactionManager,
} from "../../domain/transaction.js";

/**
 * Returns the Sequelize transaction behind a domain handle (undefined when
 * the caller did not give one). Only repositories should call this.
 */
export function toSequelizeTransaction(
	handle: TransactionHandle | undefined,
): Transaction | undefined {
	return handle as unknown as Transaction | undefined;
}

export class SequelizeTransactionManager implements TransactionManager {
	constructor(private readonly sequelize: Sequelize) {}

	/** Managed transaction: commit on success, rollback on error. */
	run<Result>(
		work: (transaction: TransactionHandle) => Promise<Result>,
	): Promise<Result> {
		return this.sequelize.transaction((transaction) =>
			work(transaction as unknown as TransactionHandle),
		);
	}
}
