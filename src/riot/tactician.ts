import { promises as fs } from "fs";
import { TACTICIAN_FILE_PATH } from "../paths";
import logger from "../logger/logger";
import { getLatestDDragonVersion } from "./ddragon";

interface TacticianImage {
	full: string;
	sprite: string;
	group: string;
	x: number;
	y: number;
	w: number;
	h: number;
}

interface Tactician {
	id: string;
	tier: string;
	name: string;
	image: TacticianImage;
}

interface TacticianDataFile {
	type: string;
	version: string;
	data: Record<string, Tactician>;
}

// The tactician file is several hundred KB — read and parse it once, then
// serve every icon lookup from memory. The daily DDragon refresh in
// index.ts calls invalidateTacticianCache() after rewriting the file.
let tacticianDataPromise: Promise<TacticianDataFile | null> | null = null;

async function loadTacticianData(): Promise<TacticianDataFile | null> {
	try {
		const raw = await fs.readFile(TACTICIAN_FILE_PATH, "utf-8");
		return JSON.parse(raw);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			logger.error("⚠️ tft-tactician.json not found.");
			return null;
		}
		throw error;
	}
}

export function invalidateTacticianCache(): void {
	tacticianDataPromise = null;
}

function getTacticianData(): Promise<TacticianDataFile | null> {
	if (!tacticianDataPromise) {
		tacticianDataPromise = loadTacticianData();
		// Don't memoize a transient read failure — retry on next call.
		tacticianDataPromise.catch(() => { tacticianDataPromise = null; });
	}
	return tacticianDataPromise;
}

export async function getLittleLegendIconUrl(skinId: number): Promise<string> {
	const tacticianData = await getTacticianData();
	if (!tacticianData) {
		return "";
	}

	const tactician = tacticianData.data[skinId.toString()];

	if (!tactician) {
		logger.error(`No companion found for skinId: ${skinId}`);
		return "";
	}

	const latestVersion = await getLatestDDragonVersion().catch(() => null);
	if (!latestVersion) {
		return "";
	}
	return `https://ddragon.leagueoflegends.com/cdn/${latestVersion}/img/tft-tactician/${tactician.image.full}`;
}

const DDRAGON_TIMEOUT_MS = 30_000;

// Refreshes tft-tactician.json from DDragon when a new version is out. The
// file is a runtime cache (gitignored): it is created on first run.
export async function updateTacticianFile(): Promise<void> {
	try {
		const latestVersion = await getLatestDDragonVersion();
		let currentVersion: string | null = null;
		try {
			currentVersion = (JSON.parse(await fs.readFile(TACTICIAN_FILE_PATH, "utf-8")) as { version?: string }).version ?? null;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			logger.info("⚠️ tft-tactician.json does not exist yet, downloading it.");
		}

		if (latestVersion === currentVersion) {
			logger.info(`✅ tft-tactician.json is up to date (version ${latestVersion}).`);
			return;
		}

		const url = `https://ddragon.leagueoflegends.com/cdn/${latestVersion}/data/en_US/tft-tactician.json`;
		const response = await fetch(url, { signal: AbortSignal.timeout(DDRAGON_TIMEOUT_MS) });
		if (!response.ok) {
			throw new Error(`DDragon tactician fetch failed: ${response.status} ${response.statusText}`);
		}
		const body = await response.json() as { data: Record<string, Tactician> };

		await fs.writeFile(TACTICIAN_FILE_PATH, JSON.stringify({ version: latestVersion, data: body.data }));
		invalidateTacticianCache();
		logger.info(`🆕 tft-tactician.json updated from ${currentVersion} to ${latestVersion}.`);
	} catch (error) {
		logger.error("❌ Failed to update tft-tactician.json:", error);
	}
}
