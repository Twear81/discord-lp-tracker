// Champion and trait names of the recaps, in the server's language.
import { getChampionIconUrl, getChampionNameResolver, getTraitNameResolver, type NameResolver } from '../../riot/ddragon';

export interface RecapNames {
	champion: NameResolver;
	trait: NameResolver;
}

// Raw Riot names: what a message falls back to when DDragon is unreachable.
export const RAW_NAMES: RecapNames = { champion: raw => raw, trait: raw => raw };

export const loadNames = async (lang: string): Promise<RecapNames> => {
	const [champion, trait] = await Promise.all([getChampionNameResolver(lang), getTraitNameResolver(lang)]);
	return { champion, trait };
};

// Names and champion portraits a monthly / yearly recap needs.
export interface RecapAssets {
	names: RecapNames;
	// Riot champion name (DDragon id) -> portrait URL. A champion without one is shown as text.
	championIcons: Map<string, string>;
}

export const RAW_ASSETS: RecapAssets = { names: RAW_NAMES, championIcons: new Map() };

export const loadRecapAssets = async (lang: string, championNames: Iterable<string>): Promise<RecapAssets> => {
	const unique = [...new Set(championNames)];
	const [names, icons] = await Promise.all([
		loadNames(lang),
		Promise.all(unique.map(async name => [name, await getChampionIconUrl(name)] as const)),
	]);
	return { names, championIcons: new Map(icons.filter((entry): entry is readonly [string, string] => entry[1] !== null)) };
};
