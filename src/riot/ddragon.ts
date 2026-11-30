import { lolApi } from "./config";
import logger from "../logger/logger";

// DDragon's version list changes at most once every couple of weeks. It was
// previously fetched per sent notification, uncached and outside the rate
// limiter — cache it for an hour instead.
let cached: { version: string; expires: number } | null = null;
const TTL_MS = 60 * 60 * 1000;

export async function getLatestDDragonVersion(): Promise<string> {
	if (cached && cached.expires > Date.now()) {
		return cached.version;
	}
	try {
		const versions = await lolApi.DataDragon.getVersions();
		const version = versions[0];
		cached = { version, expires: Date.now() + TTL_MS };
		return version;
	} catch (error) {
		// A DDragon hiccup must not cost a game notification (it only feeds
		// image URLs): keep serving the last known version when there is one.
		if (cached) {
			logger.warn('⚠️ DDragon version fetch failed, reusing the last known version.', error);
			return cached.version;
		}
		throw error;
	}
}

export interface ChampionInfo {
	// DDragon id, used in image URLs (not always Riot's match `championName`).
	id: string;
	// Display name in the requested language ("Wukong", not "MonkeyKing").
	name: string;
}

const DDRAGON_TIMEOUT_MS = 10_000;
const localeOf = (lang: string): string => lang === 'fr' ? 'fr_FR' : 'en_US';

// Parsed DDragon data files per "<file>/<version>/<locale>". A new patch
// makes the previous entries stale; failures are retried on the next call.
const dataFiles = new Map<string, Promise<unknown>>();

const getDataFile = async <T>(file: string, lang: string, parse: (body: unknown) => T): Promise<T> => {
	const version = await getLatestDDragonVersion();
	const locale = localeOf(lang);
	const cacheKey = `${file}/${version}/${locale}`;
	let entry = dataFiles.get(cacheKey);
	if (!entry) {
		for (const key of dataFiles.keys()) {
			if (key.startsWith(`${file}/`) && !key.startsWith(`${file}/${version}/`)) dataFiles.delete(key);
		}
		entry = (async () => {
			const url = `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/${file}`;
			const response = await fetch(url, { signal: AbortSignal.timeout(DDRAGON_TIMEOUT_MS) });
			if (!response.ok) {
				throw new Error(`DDragon ${file} fetch failed: ${response.status} ${response.statusText}`);
			}
			return parse(await response.json());
		})();
		dataFiles.set(cacheKey, entry);
		entry.catch(() => dataFiles.delete(cacheKey));
	}
	return entry as Promise<T>;
};

type ChampionList = { byKey: Map<number, ChampionInfo>; byId: Map<string, ChampionInfo> };

const getChampionList = (lang: string): Promise<ChampionList> => getDataFile('champion.json', lang, body => {
	const champions = Object.values((body as { data: Record<string, { id: string; key: string; name: string }> }).data);
	return {
		byKey: new Map(champions.map(({ id, key, name }) => [Number(key), { id, name }])),
		// Lower-cased: match-v5 and DDragon don't always agree on case (FiddleSticks).
		byId: new Map(champions.map(({ id, name }) => [id.toLowerCase(), { id, name }])),
	};
});

// Champion `championId` in the server's language. Null when DDragon is
// unreachable: the notification then falls back to the match data.
export async function getChampionInfo(championId: number, lang: string): Promise<ChampionInfo | null> {
	try {
		return (await getChampionList(lang)).byKey.get(championId) ?? null;
	} catch (error) {
		logger.warn(`⚠️ No DDragon data for champion ${championId}.`, error);
		return null;
	}
}

export type NameResolver = (raw: string) => string;

// Match-v5 `championName` ("MonkeyKing") -> display name ("Wukong"). Falls
// back to the raw name when DDragon is unreachable or doesn't know it.
export async function getChampionNameResolver(lang: string): Promise<NameResolver> {
	try {
		const { byId } = await getChampionList(lang);
		return raw => byId.get(raw.toLowerCase())?.name ?? raw;
	} catch (error) {
		logger.warn('⚠️ No DDragon champion names, using the raw ones.', error);
		return raw => raw;
	}
}

// TFT trait id -> display name. Stored traits are either full DDragon keys
// ("DA_18_Executioner") or keys without their "TFT<set>_" prefix ("Explorer"
// for "TFT16_Explorer", see getMainTrait): the latter map to the most recent
// set that has them ("Ixtal").
export async function getTraitNameResolver(lang: string): Promise<NameResolver> {
	try {
		const names = await getDataFile('tft-trait.json', lang, body => {
			const byKey = new Map<string, string>();
			const bySuffix = new Map<string, { set: number; name: string }>();
			for (const [key, { name }] of Object.entries((body as { data: Record<string, { name: string }> }).data)) {
				byKey.set(key, name);
				const match = /^TFT(\d+)_(.+)$/.exec(key);
				if (!match) continue;
				const set = Number(match[1]);
				const current = bySuffix.get(match[2]);
				if (!current || set > current.set) bySuffix.set(match[2], { set, name });
			}
			for (const [suffix, { name }] of bySuffix) {
				if (!byKey.has(suffix)) byKey.set(suffix, name);
			}
			return byKey;
		});
		return raw => names.get(raw) ?? raw;
	} catch (error) {
		logger.warn('⚠️ No DDragon trait names, using the raw ones.', error);
		return raw => raw;
	}
}

// Champion square image for a DDragon champion id.
export async function getChampionIconUrl(ddragonId: string): Promise<string | null> {
	try {
		return `https://ddragon.leagueoflegends.com/cdn/${await getLatestDDragonVersion()}/img/champion/${ddragonId}.png`;
	} catch {
		return null;
	}
}
