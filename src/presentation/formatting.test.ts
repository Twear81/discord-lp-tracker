import { describe, expect, it } from 'vitest';
import { getTranslations } from '../translation/translation';
import { formatGameDuration, formatNumber, formatPercent, formatPlayTime, formatRank, formatRankProgression, formatSignedLP, getDivisionMove, lastSquares, medalOf, tftSquare } from './formatting';

const fr = getTranslations('fr');
const en = getTranslations('en');
const rank = (tier: string, division: string, leaguePoints = 50) => ({ tier, rank: division, leaguePoints });
const nb = (value: string) => value.replace(/ /g, ' ');

describe('numbers', () => {
	it('uses the decimal and thousands separators of each language', () => {
		expect(formatNumber(fr, 6.666, 2)).toBe('6,67');
		expect(formatNumber(en, 6.666, 2)).toBe('6.67');
		expect(formatNumber(fr, 1228)).toBe(nb('1 228'));
		expect(formatNumber(en, 1228)).toBe('1,228');
	});

	it('formats percents per language', () => {
		expect(formatPercent(fr, 68.6)).toBe('69 %');
		expect(formatPercent(en, 68.6)).toBe('69%');
	});

	it('signs LP with a real minus sign', () => {
		expect(formatSignedLP(fr, 26)).toBe('+26 LP');
		expect(formatSignedLP(fr, -22)).toBe('−22 LP');
		expect(formatSignedLP(fr, 0)).toBe('0 LP');
		expect(formatSignedLP(fr, 1684)).toBe('+1 684 LP');
	});
});

describe('ranks', () => {
	it('shows the rank in the server language, without emoji, Master+ without division', () => {
		expect(formatRank(fr, rank('DIAMOND', 'III', 85))).toBe('Diamant III 85 LP');
		expect(formatRank(en, rank('EMERALD', 'I', 60))).toBe('Emerald I 60 LP');
		expect(formatRank(fr, rank('GRANDMASTER', 'I', 520))).toBe('Grand Maître 520 LP');
		expect(formatRank(fr, null)).toBe('Non classé');
	});

	it('compares tiers, then divisions, never LP', () => {
		expect(getDivisionMove(rank('GOLD', 'I'), rank('PLATINUM', 'IV'))).toBe('up');
		expect(getDivisionMove(rank('GOLD', 'III'), rank('GOLD', 'II'))).toBe('up');
		expect(getDivisionMove(rank('GOLD', 'II'), rank('GOLD', 'III'))).toBe('down');
		expect(getDivisionMove(rank('GOLD', 'II', 10), rank('GOLD', 'II', 90))).toBeNull();
		expect(getDivisionMove(rank('MASTER', 'I'), rank('GRANDMASTER', 'I'))).toBe('up');
	});

	it('draws the progression, from the end alone when the start is unknown', () => {
		expect(formatRankProgression(fr, rank('GOLD', 'I', 80), rank('PLATINUM', 'IV', 0))).toBe('Or I 80 LP → Platine IV 0 LP');
		expect(formatRankProgression(fr, null, rank('GOLD', 'IV', 0))).toBe('Or IV 0 LP');
		expect(formatRankProgression(fr, rank('GOLD', 'IV', 0), null)).toBeNull();
	});
});

describe('durations and series', () => {
	it('formats game and play times', () => {
		expect(formatGameDuration(32 * 60 + 18)).toBe('32 min 18 s');
		expect(formatGameDuration(5 * 60 + 3.4)).toBe('5 min 03 s');
		expect(formatPlayTime(45 * 60)).toBe('45min');
		expect(formatPlayTime(2 * 3600 + 5 * 60 + 59)).toBe('2h 05min');
	});

	it('gives medals to the podium, then a position', () => {
		expect([0, 1, 2, 3].map(medalOf)).toEqual(['🥇', '🥈', '🥉', '#4']);
	});

	it('colors TFT placements and counts the squares it leaves out', () => {
		expect([1, 2, 4, 5, 8].map(tftSquare)).toEqual(['🟨', '🟩', '🟩', '🟥', '🟥']);
		expect(lastSquares(['a', 'b', 'c', 'd'], 3)).toEqual({ shown: ['b', 'c', 'd'], hidden: 1 });
		expect(lastSquares(['a'], 3)).toEqual({ shown: ['a'], hidden: 0 });
	});
});
