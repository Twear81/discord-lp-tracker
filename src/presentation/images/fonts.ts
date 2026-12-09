// The vendored fonts (assets/fonts, OFL) used by the images drawn locally.
// Registered once; if that fails the images fall back to the default sans
// serif — a missing font must never cost a message.
import path from 'node:path';
import { GlobalFonts } from '@napi-rs/canvas';
import logger from '../../logger/logger';
import { FONTS_DIR } from '../../paths';

export const TEXT_FONT = 'Inter';
export const TITLE_FONT = 'Cinzel';

const FONT_FILES: Array<[file: string, family: string]> = [
	['inter-latin-400-normal.woff', TEXT_FONT],
	['inter-latin-600-normal.woff', TEXT_FONT],
	['inter-latin-700-normal.woff', TEXT_FONT],
	['cinzel-latin-600-normal.woff', TITLE_FONT],
	['cinzel-latin-700-normal.woff', TITLE_FONT],
];

let registered = false;

export const ensureFonts = (): void => {
	if (registered) return;
	registered = true;
	for (const [file, family] of FONT_FILES) {
		try {
			if (!GlobalFonts.registerFromPath(path.join(FONTS_DIR, file), family)) throw new Error('font not registered');
		} catch (error) {
			logger.warn(`⚠️ Font ${file} unavailable, falling back to the default one.`, error);
		}
	}
};

// "Cinzel", then a generic family for when the font could not be loaded.
export const fontStack = (family: string): string => `${family}, sans-serif`;
