import { describe, expect, it } from 'vitest';
import { GameQueueType } from '../../tracking/GameQueueType';
import { backId, isLeaderboardId, noopId, pageId, parseLeaderboardId, playerSelectId, queueSelectId } from './ids';

const SOLO = GameQueueType.RANKED_SOLO_5x5;

describe('leaderboard custom ids', () => {
	it('round-trips every kind', () => {
		expect(parseLeaderboardId(queueSelectId())).toEqual({ kind: 'queue' });
		expect(parseLeaderboardId(noopId())).toEqual({ kind: 'noop' });
		expect(parseLeaderboardId(pageId(SOLO, 2))).toEqual({ kind: 'page', queueType: SOLO, page: 2 });
		expect(parseLeaderboardId(playerSelectId(GameQueueType.RANKED_TFT, 0))).toEqual({ kind: 'player', queueType: GameQueueType.RANKED_TFT, page: 0 });
		expect(parseLeaderboardId(backId(SOLO, 3))).toEqual({ kind: 'back', queueType: SOLO, page: 3 });
	});

	it('rejects malformed, forged and unranked ids', () => {
		for (const id of ['lb:pg:UNKNOWN:1', `lb:pg:${SOLO}:-1`, `lb:pg:${SOLO}:x`, `lb:pg:${SOLO}`, `lb:pg:${SOLO}:1:2`, 'lb:zz:1', `lb:pg:${GameQueueType.INHOUSE}:0`, 'other:q']) {
			expect(parseLeaderboardId(id), id).toBeNull();
		}
	});

	it('recognizes its own ids', () => {
		expect(isLeaderboardId(pageId(SOLO, 0))).toBe(true);
		expect(isLeaderboardId('init:confirm')).toBe(false);
	});
});
