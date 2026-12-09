// custom_ids of the leaderboard / profile components. The state (queue, page)
// travels in the id, so a message keeps working without any session storage.
import { GameQueueType, isGameQueueType, isUnrankedQueue } from '../../tracking/GameQueueType';

const PREFIX = 'lb';

export type LeaderboardAction =
	| { kind: 'queue' }
	| { kind: 'page' | 'player' | 'back'; queueType: GameQueueType; page: number }
	| { kind: 'noop' };

export const isLeaderboardId = (customId: string): boolean => customId.startsWith(`${PREFIX}:`);

export const queueSelectId = (): string => `${PREFIX}:q`;
export const noopId = (): string => `${PREFIX}:noop`;
export const pageId = (queueType: GameQueueType, page: number): string => `${PREFIX}:pg:${queueType}:${page}`;
export const playerSelectId = (queueType: GameQueueType, page: number): string => `${PREFIX}:pl:${queueType}:${page}`;
export const backId = (queueType: GameQueueType, page: number): string => `${PREFIX}:back:${queueType}:${page}`;

const KINDS = { pg: 'page', pl: 'player', back: 'back' } as const;

// Null for anything that is not a well-formed id (an old message, a forged one).
export const parseLeaderboardId = (customId: string): LeaderboardAction | null => {
	const [prefix, kind, queue, page, ...rest] = customId.split(':');
	if (prefix !== PREFIX || rest.length > 0) return null;
	if (kind === 'q' && queue === undefined) return { kind: 'queue' };
	if (kind === 'noop' && queue === undefined) return { kind: 'noop' };
	if (!(kind in KINDS) || queue === undefined || page === undefined) return null;
	const pageNumber = Number(page);
	if (!isGameQueueType(queue) || isUnrankedQueue(queue) || !Number.isInteger(pageNumber) || pageNumber < 0) return null;
	return { kind: KINDS[kind as keyof typeof KINDS], queueType: queue, page: pageNumber };
};
