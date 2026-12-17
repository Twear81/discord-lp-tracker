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
	failures: number;
	sending: boolean;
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
		if (existing.accountIds.includes(accountId)) return;
		existing.entries.push(entry);
		existing.accountIds.push(accountId);
		return;
	}
	groups.set(key, {
		key, kind, server, matchId, endTimestamp, since: now, failures: 0, sending: false, accountIds: [accountId], entries: [entry],
		send: send as (entries: unknown[]) => Promise<void>,
	});
};

// Retry on the next tracking cycle, at most twice. A timeout after sending
// the request is ambiguous: Discord may already have published the message.
const shouldRetry = (error: unknown): boolean => {
	if (!(error instanceof Error)) return false;
	const { status, code } = error as Error & { status?: number; code?: string };
	if (status !== undefined) return status === 429 || status >= 500;
	if (error.name === 'AbortError' || error.name === 'TimeoutError') return false;
	return !code || ['ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND', 'UND_ERR_CONNECT_TIMEOUT'].includes(code);
};

const send = async (group: Group, now: number): Promise<boolean> => {
	group.sending = true;
	try {
		await group.send(group.entries);
		return true;
	} catch (error) {
		group.failures++;
		const retry = group.failures < 3 && now - group.since < 60 * 60_000 && shouldRetry(error);
		logger.error(`Announcement ${group.key} failed (attempt ${group.failures}, ${retry ? 'retry next cycle' : 'giving up'})`, error);
		return !retry;
	} finally {
		group.sending = false;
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
		if (groups.get(group.key) !== group) continue;
		if (held || group.sending || !(await send(group, now))) {
			playerKeys.forEach(playerKey => heldPlayers.add(playerKey));
			continue;
		}
		groups.delete(group.key);
	}
};

// Shutdown: nothing waits any more.
export const flushAllAnnouncements = async (): Promise<void> => {
	const everything = [...groups.values()].sort((a, b) => a.endTimestamp - b.endTimestamp);
	groups.clear();
	for (const group of everything) {
		if (!group.sending) await send(group, Number.POSITIVE_INFINITY);
	}
};

// Tests only.
export const clearAnnouncements = (): void => groups.clear();
export const pendingAnnouncementCount = (): number => groups.size;
