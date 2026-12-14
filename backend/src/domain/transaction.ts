/**
 * Database transactions, seen from the use cases.
 *
 * Multi-table writes must be atomic (backend plan, section 5). Use cases open
 * a transaction through the TransactionManager port and pass the opaque
 * handle to every repository call that must belong to it, without ever
 * importing Sequelize. The infrastructure converts the handle back to a
 * Sequelize transaction (see infrastructure/sequelize/transaction-manager.ts).
 */

declare const transactionBrand: unique symbol;

/** Opaque handle of an open transaction (only the infrastructure reads it). */
export interface TransactionHandle {
	readonly [transactionBrand]: true;
}

/** Options accepted by repository writes that can join a transaction. */
export interface TransactionOptions {
	/** Transaction to join; the write runs on its own when omitted. */
	transaction?: TransactionHandle;
}

export interface TransactionManager {
	/**
	 * Runs `work` in a new transaction: committed when it resolves, rolled
	 * back when it throws (the error is then re-thrown).
	 */
	run<Result>(
		work: (transaction: TransactionHandle) => Promise<Result>,
	): Promise<Result>;
}
