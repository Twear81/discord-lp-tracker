import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import { backupDatabase } from './backup';
import { closeDatabase, openDatabase } from './db';

it('rotates only LP daily backups and preserves the latest committed data', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'lp-backup-'));
	vi.stubEnv('DAILY_BACKUPS_KEPT', '2');
	try {
		const db = openDatabase(join(directory, 'source.sqlite'));
		db.exec('CREATE TABLE sample (n INTEGER)');
		writeFileSync(join(directory, 'other.sqlite'), 'untouched');
		for (const day of [1, 2, 3, 3]) {
			db.exec('INSERT INTO sample VALUES (1)');
			await backupDatabase(new Date(2026, 11, day), directory);
		}
		expect(readdirSync(directory).filter(name => !name.startsWith('source')).sort()).toEqual([
			'lp-daily-2026-12-02.sqlite', 'lp-daily-2026-12-03.sqlite', 'other.sqlite',
		]);
		const copy = new DatabaseSync(join(directory, 'lp-daily-2026-12-03.sqlite'), { readOnly: true });
		try {
			expect(copy.prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' });
			expect(copy.prepare('SELECT COUNT(*) AS n FROM sample').get()).toMatchObject({ n: 4 });
		} finally {
			copy.close();
		}
	} finally {
		closeDatabase();
		vi.unstubAllEnvs();
		rmSync(directory, { recursive: true, force: true });
	}
});
