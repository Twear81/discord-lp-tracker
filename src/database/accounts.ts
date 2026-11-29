import { AppError, ErrorTypes } from '../error/error';
import type { GameQueueType } from '../tracking/GameQueueType';
import { execute, queryAll, queryOne, transaction } from './db';
import { initializeRank } from './ranks';
import type { Account, RankValue } from './types';

const ACCOUNT_COLUMNS = 'a.id, a.puuid, a.tftPuuid, a.region, a.gameName, a.tagLine, a.lastLeagueMatchId, a.lastTftMatchId';

export const findAccountByPuuid = (puuid: string): Account | undefined =>
	queryOne<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.puuid = ?`, [puuid]);

// Every account followed by at least one server.
export const listTrackedAccounts = (): Account[] =>
	queryAll<Account>(`
		SELECT ${ACCOUNT_COLUMNS} FROM accounts a
		WHERE EXISTS (SELECT 1 FROM subscriptions s WHERE s.accountId = a.id)
		ORDER BY a.id
	`);

// In the order the server added them.
export const listAccountsOfServer = (serverId: string): Account[] =>
	queryAll<Account>(`
		SELECT ${ACCOUNT_COLUMNS} FROM accounts a
		JOIN subscriptions s ON s.accountId = a.id
		WHERE s.serverId = ?
		ORDER BY s.createdAt, a.id
	`, [serverId]);

export const countAccountsOfServer = (serverId: string): number =>
	queryOne<{ count: number }>('SELECT count(*) AS count FROM subscriptions WHERE serverId = ?', [serverId])!.count;

export interface NewAccount {
	puuid: string;
	tftPuuid: string;
	region: string;
	gameName: string;
	tagLine: string;
	// Latest match of each game when the account was added: older ones are
	// never announced.
	lastLeagueMatchId: string | null;
	lastTftMatchId: string | null;
}

/**
 * Makes `serverId` follow the account. An account another server already
 * follows is reused as is (its tracking state and history are shared);
 * otherwise it is created with its current ranks. Throws
 * DATABASE_ALREADY_INSIDE when this server already follows it.
 */
export const subscribe = (serverId: string, newAccount: NewAccount, ranks: ReadonlyMap<GameQueueType, RankValue>): { account: Account; created: boolean } => transaction(() => {
	const now = Date.now();
	let account = findAccountByPuuid(newAccount.puuid);
	const created = account === undefined;

	if (!account) {
		account = queryOne<Account>(`
			INSERT INTO accounts (puuid, tftPuuid, region, gameName, tagLine, lastLeagueMatchId, lastTftMatchId, createdAt)
			VALUES (:puuid, :tftPuuid, :region, :gameName, :tagLine, :lastLeagueMatchId, :lastTftMatchId, :now)
			RETURNING id, puuid, tftPuuid, region, gameName, tagLine, lastLeagueMatchId, lastTftMatchId
		`, { ...newAccount, now })!;
		for (const [queueType, rank] of ranks) {
			initializeRank(account.id, queueType, rank, now);
		}
	}

	const inserted = execute('INSERT OR IGNORE INTO subscriptions (serverId, accountId, createdAt) VALUES (?, ?, ?)', [serverId, account.id, now]);
	if (inserted === 0) {
		throw new AppError(ErrorTypes.DATABASE_ALREADY_INSIDE, `Server ${serverId} already follows ${newAccount.gameName}#${newAccount.tagLine}`);
	}
	return { account, created };
});

// Stops following an account; an account no server follows anymore is
// deleted along with its ranks and games.
export const unsubscribe = (serverId: string, accountId: number): void => transaction(() => {
	const deleted = execute('DELETE FROM subscriptions WHERE serverId = ? AND accountId = ?', [serverId, accountId]);
	if (deleted === 0) {
		throw new AppError(ErrorTypes.PLAYER_NOT_FOUND, `Server ${serverId} doesn't follow account ${accountId}`);
	}
	deleteOrphanAccounts();
});

export const deleteOrphanAccounts = (): number =>
	execute('DELETE FROM accounts WHERE NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.accountId = accounts.id)');

export const updateAccountName = (accountId: number, gameName: string, tagLine: string): void => {
	execute('UPDATE accounts SET gameName = ?, tagLine = ? WHERE id = ?', [gameName, tagLine, accountId]);
};

export type GameKind = 'league' | 'tft';

export const setLastMatchId = (accountId: number, kind: GameKind, matchId: string): void => {
	const column = kind === 'league' ? 'lastLeagueMatchId' : 'lastTftMatchId';
	execute(`UPDATE accounts SET ${column} = ? WHERE id = ?`, [matchId, accountId]);
};
