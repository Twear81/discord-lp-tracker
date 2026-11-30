import { afterEach, describe, expect, it, vi } from 'vitest';
import { getChampionNameResolver, getTraitNameResolver } from './ddragon';

vi.mock('./config', () => ({ lolApi: { DataDragon: { getVersions: vi.fn(async () => ['16.23.1']) } } }));

const respond = (data: unknown) => vi.fn(async () => ({ ok: true, json: async () => ({ data }) }));

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('getTraitNameResolver', () => {
	it('resolves full keys and set-less keys to the latest set, raw names otherwise', async () => {
		vi.stubGlobal('fetch', respond({
			DA_18_Executioner: { name: 'Exécuteur' },
			TFT15_Bruiser: { name: 'Ancien colosse' },
			TFT16_Bruiser: { name: 'Colosse' },
			TFT16_Explorer: { name: 'Ixtal' },
		}));
		const trait = await getTraitNameResolver('fr');
		expect(['DA_18_Executioner', 'Bruiser', 'Explorer', 'Unknown'].map(trait)).toEqual(['Exécuteur', 'Colosse', 'Ixtal', 'Unknown']);
	});

	it('falls back to the raw names when DDragon fails', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
		expect((await getTraitNameResolver('en'))('Explorer')).toBe('Explorer');
	});
});

describe('getChampionNameResolver', () => {
	it('maps match-v5 champion names case-insensitively', async () => {
		vi.stubGlobal('fetch', respond({
			MonkeyKing: { id: 'MonkeyKing', key: '62', name: 'Wukong' },
			Fiddlesticks: { id: 'Fiddlesticks', key: '9', name: 'Fiddlesticks' },
		}));
		const champion = await getChampionNameResolver('en');
		expect(['MonkeyKing', 'FiddleSticks', 'NewChamp'].map(champion)).toEqual(['Wukong', 'Fiddlesticks', 'NewChamp']);
	});
});
