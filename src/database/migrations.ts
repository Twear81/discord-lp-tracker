import { backup, type DatabaseSync } from 'node:sqlite';
import logger from '../logger/logger';
import { getDatabase } from './db';
import { SCHEMA_V1 } from './schema';
import { dropLegacyTables, hasLegacyTables, importLegacyData, renameLegacyTables } from './legacyImport';

// Versioned schema migrations. The applied version is SQLite's
// `PRAGMA user_version`; each migration runs once, in order, in its own
// transaction. To change the schema, append a migration — never edit one
// that has shipped.
interface Migration {
	version: number;
	description: string;
	up: (db: DatabaseSync) => void;
}

export const MIGRATIONS: readonly Migration[] = [
	{
		version: 1,
		description: 'accounts shared between servers, one queue_ranks table (imports the Sequelize database if present)',
		up: (db) => {
			const legacy = hasLegacyTables(db);
			if (legacy) renameLegacyTables(db);
			db.exec(SCHEMA_V1);
			if (legacy) {
				const imported = importLegacyData(db);
				logger.info(`📦 Imported the previous database: ${imported.servers} server(s), ${imported.accounts} account(s), ${imported.subscriptions} subscription(s), ${imported.leagueGames} League game(s), ${imported.tftGames} TFT game(s).`);
				dropLegacyTables(db);
			}
		},
	},
	{
		version: 2,
		description: 'servers.inhouseToggle (tournament-code custom games, off by default)',
		up: (db) => {
			db.exec('ALTER TABLE servers ADD COLUMN inhouseToggle INTEGER NOT NULL DEFAULT 0');
		},
	},
];

export const LATEST_VERSION = MIGRATIONS.at(-1)!.version;

export const getSchemaVersion = (db: DatabaseSync): number =>
	(db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

const hasAnyTable = (db: DatabaseSync): boolean =>
	db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' LIMIT 1`).get() !== undefined;

// Synchronous core, usable on any connection (tests use :memory:).
export const applyMigrations = (db: DatabaseSync): number[] => {
	const current = getSchemaVersion(db);
	if (current > LATEST_VERSION) {
		throw new Error(`Database schema version ${current} is newer than this build supports (${LATEST_VERSION}). Refusing to start.`);
	}

	const applied: number[] = [];
	for (const migration of MIGRATIONS.filter(m => m.version > current)) {
		// Table rebuilds and renames must not trip foreign keys midway; the
		// pragma is a no-op inside a transaction, hence outside it.
		db.exec('PRAGMA foreign_keys = OFF');
		db.exec('BEGIN IMMEDIATE');
		try {
			migration.up(db);
			const violations = db.prepare('PRAGMA foreign_key_check').all();
			if (violations.length > 0) {
				throw new Error(`Migration ${migration.version} left ${violations.length} foreign key violation(s)`);
			}
			db.exec(`PRAGMA user_version = ${migration.version}`);
			db.exec('COMMIT');
		} catch (error) {
			db.exec('ROLLBACK');
			throw error;
		} finally {
			db.exec('PRAGMA foreign_keys = ON');
		}
		applied.push(migration.version);
		logger.info(`🗄️ Applied migration ${migration.version}: ${migration.description}`);
	}
	return applied;
};

/**
 * Brings the open database up to date. A database that already holds data
 * is copied to `database.backup-v<version>-<timestamp>.sqlite` first, so a
 * failed or regretted migration can be rolled back by restoring the copy.
 */
export const migrateDatabase = async (): Promise<void> => {
	const db = getDatabase();
	const current = getSchemaVersion(db);
	if (current === LATEST_VERSION) {
		logger.info(`🗄️ Database schema up to date (v${current}).`);
		return;
	}

	if (current > LATEST_VERSION) throw new Error(`Database schema v${current} is newer than this build`);
	if (hasAnyTable(db)) {
		const stamp = new Date().toISOString().replace(/[:.]/g, '-');
		const backupPath = `database.backup-v${current}-${stamp}.sqlite`;
		await backup(db, backupPath);
		logger.info(`💾 Database backed up to ${backupPath} before migrating from v${current} to v${LATEST_VERSION}.`);
	}

	applyMigrations(db);
};
