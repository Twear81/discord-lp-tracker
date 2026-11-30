import { describe, expect, it } from 'vitest';
import { formatPlayTime, formatRankProgression, getDivisionMove, medalOf } from './messageFormat';
import { getTranslations } from '../translation/translation';

const rank = (tier: string, division: string, leaguePoints = 50) => ({ tier, rank: division, leaguePoints });

describe('getDivisionMove', () => {
	it('compares tiers, then divisions, never LP', () => {
		expect(getDivisionMove(rank('GOLD', 'I'), rank('PLATINUM', 'IV'))).toBe('up');
		expect(getDivisionMove(rank('GOLD', 'III'), rank('GOLD', 'II'))).toBe('up');
		expect(getDivisionMove(rank('GOLD', 'II'), rank('GOLD', 'III'))).toBe('down');
		expect(getDivisionMove(rank('GOLD', 'II', 10), rank('GOLD', 'II', 90))).toBeNull();
		expect(getDivisionMove(rank('MASTER', 'I'), rank('GRANDMASTER', 'I'))).toBe('up');
	});
});

describe('formatRankProgression', () => {
	const t = getTranslations('fr');

	it('marks promotions and demotions', () => {
		expect(formatRankProgression(t, rank('GOLD', 'I', 80), rank('PLATINUM', 'IV', 0))).toBe('🟨 Or I · 80 LP ➡️ 🟩 Platine IV · 0 LP 🎉');
		expect(formatRankProgression(t, rank('GOLD', 'IV', 0), rank('SILVER', 'I', 75))).toBe('🟨 Or IV · 0 LP ➡️ ⬜ Argent I · 75 LP ⬇️');
		expect(formatRankProgression(t, rank('GOLD', 'II', 10), rank('GOLD', 'II', 40))).toBe('🟨 Or II · 10 LP ➡️ 🟨 Or II · 40 LP');
	});

	it('starts from unranked when the start is unknown, shows nothing without an end', () => {
		expect(formatRankProgression(t, null, rank('GOLD', 'IV', 0))).toBe('Non classé ➡️ 🟨 Or IV · 0 LP');
		expect(formatRankProgression(t, rank('GOLD', 'IV', 0), null)).toBeNull();
	});
});

describe('formatPlayTime', () => {
	it('shows hours only when there are some', () => {
		expect(formatPlayTime(45 * 60)).toBe('45min');
		expect(formatPlayTime(2 * 3600 + 5 * 60 + 59)).toBe('2h 05min');
	});
});

describe('medalOf', () => {
	it('gives medals to the podium, then a position', () => {
		expect([0, 1, 2, 3].map(medalOf)).toEqual(['🥇', '🥈', '🥉', '#4']);
	});
});
