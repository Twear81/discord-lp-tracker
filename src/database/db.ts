import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

// Node 24's built-in SQLite driver: synchronous, no native module to build.
// Every query runs to completion before the event loop moves on, so a
// transaction() can't interleave with another job — but it can't await
// anything either: fetch from Riot first, then write in one go.

export const DATABASE_PATH = 'database.sqlite';

let db: DatabaseSync | null = null;
let statements = new Map<string, StatementSync>();

export const openDatabase = (path: string = DATABASE_PATH): DatabaseSync => {
	if (db) {
		throw new Error('Database already open');
	}
	db = new DatabaseSync(path);
	// WAL: readers never block the writer (and vice versa); NORMAL is safe
	// with WAL and avoids an fsync per commit.
	db.exec('PRAGMA journal_mode = WAL');
	db.exec('PRAGMA synchronous = NORMAL');
	db.exec('PRAGMA foreign_keys = ON');
	db.exec('PRAGMA busy_timeout = 5000');
	return db;
};

export const getDatabase = (): DatabaseSync => {
	if (!db) {
		throw new Error('Database not open: call openDatabase() first');
	}
	return db;
};

export const closeDatabase = (): void => {
	if (!db) return;
	if (db.isOpen) {
		// Folds the WAL back into the main file so a copy of database.sqlite
		// alone is a complete backup.
		db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
		db.close();
	}
	db = null;
	statements = new Map();
};

// Prepared statements are cached by SQL text: the queries are static strings.
const statement = (sql: string): StatementSync => {
	let prepared = statements.get(sql);
	if (!prepared) {
		prepared = getDatabase().prepare(sql);
		statements.set(sql, prepared);
	}
	return prepared;
};

export type Params = Record<string, SQLInputValue> | SQLInputValue[];

// node:sqlite takes either positional values or one object of named values
// (`:name` in the SQL).
const withParams = <R>(params: Params | undefined, positional: (...values: SQLInputValue[]) => R, named: (values: Record<string, SQLInputValue>) => R): R => {
	if (params === undefined) return positional();
	return Array.isArray(params) ? positional(...params) : named(params);
};

// Rows come back as plain objects keyed by column name. The casts below are
// the one place where the database's shape meets the TypeScript types: each
// repository selects exactly the columns of the row type it declares.
export const queryAll = <T>(sql: string, params?: Params): T[] => {
	const prepared = statement(sql);
	return withParams(params, (...values) => prepared.all(...values), values => prepared.all(values)) as T[];
};

export const queryOne = <T>(sql: string, params?: Params): T | undefined => {
	const prepared = statement(sql);
	return withParams(params, (...values) => prepared.get(...values), values => prepared.get(values)) as T | undefined;
};

export const execute = (sql: string, params?: Params): number => {
	const prepared = statement(sql);
	return Number(withParams(params, (...values) => prepared.run(...values), values => prepared.run(values)).changes);
};

/**
 * Runs `fn` in a transaction: everything it writes is committed together, or
 * rolled back if it throws. Nested calls join the outer transaction.
 */
export const transaction = <T>(fn: () => T): T => {
	const database = getDatabase();
	if (database.isTransaction) {
		return fn();
	}
	database.exec('BEGIN IMMEDIATE');
	try {
		const result = fn();
		database.exec('COMMIT');
		return result;
	} catch (error) {
		database.exec('ROLLBACK');
		throw error;
	}
};

export const toBoolean = (value: number | bigint | null): boolean => Number(value) !== 0;
export const fromBoolean = (value: boolean): number => (value ? 1 : 0);
