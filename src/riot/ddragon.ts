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
