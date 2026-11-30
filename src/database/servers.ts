import { AppError, ErrorTypes } from '../error/error';
import { execute, fromBoolean, queryAll, queryOne, toBoolean, transaction } from './db';
import { deleteOrphanAccounts } from './accounts';
import type { ServerInfo } from './types';

interface ServerRow {
	id: string;
	channelId: string;
	flexToggle: number;
	tftToggle: number;
	inhouseToggle: number;
	lang: string;
}

const toServer = (row: ServerRow): ServerInfo => ({
	id: row.id,
	channelId: row.channelId,
	flexToggle: toBoolean(row.flexToggle),
	tftToggle: toBoolean(row.tftToggle),
	inhouseToggle: toBoolean(row.inhouseToggle),
	lang: row.lang,
});

const SERVER_COLUMNS = 'id, channelId, flexToggle, tftToggle, inhouseToggle, lang';

export const upsertServer = (server: ServerInfo): void => {
	execute(`
		INSERT INTO servers (id, channelId, flexToggle, tftToggle, inhouseToggle, lang, createdAt)
		VALUES (:id, :channelId, :flexToggle, :tftToggle, :inhouseToggle, :lang, :now)
		ON CONFLICT (id) DO UPDATE SET
			channelId = excluded.channelId,
			flexToggle = excluded.flexToggle,
			tftToggle = excluded.tftToggle,
			inhouseToggle = excluded.inhouseToggle,
			lang = excluded.lang
	`, {
		id: server.id,
		channelId: server.channelId,
		flexToggle: fromBoolean(server.flexToggle),
		tftToggle: fromBoolean(server.tftToggle),
		inhouseToggle: fromBoolean(server.inhouseToggle),
		lang: server.lang,
		now: Date.now(),
	});
};

export const findServer = (serverId: string): ServerInfo | undefined => {
	const row = queryOne<ServerRow>(`SELECT ${SERVER_COLUMNS} FROM servers WHERE id = ?`, [serverId]);
	return row && toServer(row);
};

// Throws SERVER_NOT_INITIALIZE so the commands can point to /init.
export const getServer = (serverId: string): ServerInfo => {
	const server = findServer(serverId);
	if (!server) {
		throw new AppError(ErrorTypes.SERVER_NOT_INITIALIZE, `Server ${serverId} not initialized`);
	}
	return server;
};

export const listServers = (): ServerInfo[] =>
	queryAll<ServerRow>(`SELECT ${SERVER_COLUMNS} FROM servers ORDER BY createdAt`).map(toServer);

// accountId -> the servers that follow it.
export const listServersByAccount = (): Map<number, ServerInfo[]> => {
	const rows = queryAll<ServerRow & { accountId: number }>(`
		SELECT s.id, s.channelId, s.flexToggle, s.tftToggle, s.inhouseToggle, s.lang, sub.accountId
		FROM subscriptions sub JOIN servers s ON s.id = sub.serverId
		ORDER BY s.createdAt
	`);
	const byAccount = new Map<number, ServerInfo[]>();
	for (const row of rows) {
		const servers = byAccount.get(row.accountId) ?? [];
		servers.push(toServer(row));
		byAccount.set(row.accountId, servers);
	}
	return byAccount;
};

export type ServerSettings = Partial<Pick<ServerInfo, 'flexToggle' | 'tftToggle' | 'inhouseToggle' | 'lang'>>;

export const updateServerSettings = (serverId: string, settings: ServerSettings): void => {
	const changes = execute(`
		UPDATE servers SET
			flexToggle = coalesce(:flexToggle, flexToggle),
			tftToggle = coalesce(:tftToggle, tftToggle),
			inhouseToggle = coalesce(:inhouseToggle, inhouseToggle),
			lang = coalesce(:lang, lang)
		WHERE id = :id
	`, {
		id: serverId,
		flexToggle: settings.flexToggle === undefined ? null : fromBoolean(settings.flexToggle),
		tftToggle: settings.tftToggle === undefined ? null : fromBoolean(settings.tftToggle),
		inhouseToggle: settings.inhouseToggle === undefined ? null : fromBoolean(settings.inhouseToggle),
		lang: settings.lang ?? null,
	});
	if (changes === 0) {
		throw new AppError(ErrorTypes.SERVER_NOT_INITIALIZE, `Server ${serverId} not initialized`);
	}
};

// The bot left the guild: its subscriptions go with it (ON DELETE CASCADE),
// and so do the accounts no other server follows. Returns whether a row existed.
export const deleteServer = (serverId: string): boolean => transaction(() => {
	const deleted = execute('DELETE FROM servers WHERE id = ?', [serverId]) > 0;
	deleteOrphanAccounts();
	return deleted;
});
