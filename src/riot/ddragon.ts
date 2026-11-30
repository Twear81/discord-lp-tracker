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
// Champion lists per "<version>/<locale>", keyed by numeric champion id.
const championLists = new Map<string, Promise<Map<number, ChampionInfo>>>();

const fetchChampionList = async (version: string, locale: string): Promise<Map<number, ChampionInfo>> => {
	const url = `https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/champion.json`;
	const response = await fetch(url, { signal: AbortSignal.timeout(DDRAGON_TIMEOUT_MS) });
	if (!response.ok) {
		throw new Error(`DDragon champion list fetch failed: ${response.status} ${response.statusText}`);
	}
	const body = await response.json() as { data: Record<string, { id: string; key: string; name: string }> };
	return new Map(Object.values(body.data).map(({ id, key, name }) => [Number(key), { id, name }]));
};

// Champion `championId` in the server's language. Null when DDragon is
// unreachable: the notification then falls back to the match data.
export async function getChampionInfo(championId: number, lang: string): Promise<ChampionInfo | null> {
	try {
		const version = await getLatestDDragonVersion();
		const cacheKey = `${version}/${lang === 'fr' ? 'fr_FR' : 'en_US'}`;
		let list = championLists.get(cacheKey);
		if (!list) {
			// A new patch makes the previous lists stale.
			for (const key of championLists.keys()) {
				if (!key.startsWith(`${version}/`)) championLists.delete(key);
			}
			list = fetchChampionList(version, lang === 'fr' ? 'fr_FR' : 'en_US');
			championLists.set(cacheKey, list);
			// Failures are retried on the next notification.
			list.catch(() => championLists.delete(cacheKey));
		}
		return (await list).get(championId) ?? null;
	} catch (error) {
		logger.warn(`⚠️ No DDragon data for champion ${championId}.`, error);
		return null;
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
