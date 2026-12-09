// Holds the end-of-game notifications of a cycle until every tracked player of
// the same game on a server has been processed, so friends who played together
// get one message instead of one each (see presentation/notifications/grouped).
//
// A notification waits only when a teammate's own result is still on its way
// (Riot hasn't applied their LP change yet), and for HOLD_MS at most: nobody's
// announcement is delayed indefinitely.
import type { ServerInfo } from '../database/types';
import logger from '../logger/logger';

// Longer than a tracking cycle (5 min) so one retry fits, shorter than the
// rank-update grace (20 min) after which the teammate is announced regardless.
export const HOLD_MS = 10 * 60 * 1000;

export const announcementKey = (serverId: string, kind: string, matchId: string): string => `${serverId}|${kind}|${matchId}`;

interface Group {
	key: string;
	kind: string;
	server: ServerInfo;
	matchId: string;
	// Of the first entry: orders the groups chronologically.
	endTimestamp: number;
	since: number;
	accountIds: number[];
	entries: unknown[];
	send: (entries: unknown[]) => Promise<void>;
}

const groups = new Map<string, Group>();

/**
 * Queues the announcement of one player. `send` receives all the entries of
 * the group (one or several players) in arrival order.
 */
export const queueAnnouncement = <TEntry>(
	kind: string, server: ServerInfo, matchId: string, accountId: number, endTimestamp: number, entry: TEntry,
	send: (entries: TEntry[]) => Promise<void>, now = Date.now(),
): void => {
	const key = announcementKey(server.id, kind, matchId);
	const existing = groups.get(key);
	if (existing) {
		existing.entries.push(entry);
		existing.accountIds.push(accountId);
		return;
	}
	groups.set(key, {
		key, kind, server, matchId, endTimestamp, since: now, accountIds: [accountId], entries: [entry],
		send: send as (entries: unknown[]) => Promise<void>,
	});
};

const send = async (group: Group): Promise<void> => {
	try {
		await group.send(group.entries);
		logger.info(`✅ Match ${group.matchId} announced on server ${group.server.id} (${group.entries.length} player(s)).`);
	} catch (error) {
		logger.error(`❌ Failed to announce match ${group.matchId} on server ${group.server.id}:`, error);
	}
};

/**
 * Sends what is ready, oldest game first. A group stays when a teammate is
 * still waiting for Riot (`waiting` holds their keys) and it is younger than
 * HOLD_MS. A player's later announcements stay behind a held one, so their
 * games keep their chronological order.
 */
export const flushAnnouncements = async (kind: string, waiting: ReadonlySet<string>, now = Date.now()): Promise<void> => {
	const candidates = [...groups.values()].filter(group => group.kind === kind).sort((a, b) => a.endTimestamp - b.endTimestamp);
	const heldPlayers = new Set<string>();
	for (const group of candidates) {
		const playerKeys = group.accountIds.map(id => `${group.server.id}|${id}`);
		const held = (waiting.has(group.key) && now - group.since < HOLD_MS) || playerKeys.some(playerKey => heldPlayers.has(playerKey));
		if (held) {
			playerKeys.forEach(playerKey => heldPlayers.add(playerKey));
			continue;
		}
		groups.delete(group.key);
		await send(group);
	}
};

// Shutdown: nothing waits any more.
export const flushAllAnnouncements = async (): Promise<void> => {
	const everything = [...groups.values()].sort((a, b) => a.endTimestamp - b.endTimestamp);
	groups.clear();
	for (const group of everything) await send(group);
};

// Tests only.
export const clearAnnouncements = (): void => groups.clear();
export const pendingAnnouncementCount = (): number => groups.size;
