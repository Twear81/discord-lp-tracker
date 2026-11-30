import { describe, expect, it } from 'vitest';
import { generateMessages, LEAGUE_MESSAGE_RULES, MAX_CUSTOM_MESSAGES, type LoLMessageInfo, type MessageRule } from './customMessages';

const info = (overrides: Partial<LoLMessageInfo> = {}): LoLMessageInfo => ({
	championName: 'Ahri', puuid: 'p1', win: true, kills: 5, deaths: 4, assists: 6, damage: 15_000,
	visionScore: 20, wardsPlaced: 8, timeCCingOthers: 10, gameEndedInSurrender: false,
	pentaKills: 0, quadraKills: 0, tripleKills: 0, teamRankPosition: 2, isLateNight: false,
	...overrides,
});

const matchingRules = (i: LoLMessageInfo) => LEAGUE_MESSAGE_RULES.filter(rule => rule.condition(i)).map(rule => rule.id);

describe('LEAGUE_MESSAGE_RULES', () => {
	it('ignores the team rank rules when the position is unknown', () => {
		expect(matchingRules(info({ win: false, teamRankPosition: null }))).toEqual([]);
		expect(matchingRules(info({ win: true, teamRankPosition: null }))).toEqual([]);
	});

	it('only celebrates the best multikill', () => {
		expect(matchingRules(info({ pentaKills: 1, quadraKills: 1, tripleKills: 2 }))).toEqual(['penta-kill']);
		expect(matchingRules(info({ quadraKills: 1, tripleKills: 1 }))).toEqual(['quadra-kill']);
	});

	it('picks one carried-win rule for the last of the team', () => {
		expect(matchingRules(info({ win: true, teamRankPosition: 4 }))).toEqual(['win-carried']);
	});
});

describe('generateMessages', () => {
	const rule = (id: string, matches = true): MessageRule<null> => ({ id, condition: () => matches, messages: [id] });

	it('keeps the highest-priority rules, in priority order', () => {
		const rules = [rule('a'), rule('skipped', false), rule('b'), rule('c'), rule('d'), rule('e')];
		expect(generateMessages(rules, null)).toBe(['a', 'b', 'c', 'd', 'e'].slice(0, MAX_CUSTOM_MESSAGES).join('\n'));
	});

	it('returns undefined when no rule matches', () => {
		expect(generateMessages([rule('a', false)], null)).toBeUndefined();
	});

	it('caps a big game and leads with its highlight', () => {
		const lines = generateMessages(LEAGUE_MESSAGE_RULES, info({
			win: true, kills: 18, deaths: 0, assists: 9, damage: 45_000, visionScore: 5, wardsPlaced: 0,
			timeCCingOthers: 90, pentaKills: 1, teamRankPosition: 0, isLateNight: true,
		}))?.split('\n');
		expect(lines).toHaveLength(MAX_CUSTOM_MESSAGES);
		expect(LEAGUE_MESSAGE_RULES.find(r => r.id === 'penta-kill')?.messages).toContain(lines?.[0]);
	});

	it('does not stack the two vision rules', () => {
		expect(matchingRules(info({ visionScore: 5, wardsPlaced: 0 }))).toEqual(['vision-low']);
	});
});
