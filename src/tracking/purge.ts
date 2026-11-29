import { deleteGamesBefore } from '../database/games';
import logger from '../logger/logger';
import { getPurgeCutoffDate } from './util';

export const purgeOldGames = (yearsToKeep: number): void => {
	const purgeDate = getPurgeCutoffDate(new Date(), yearsToKeep);
	logger.info(`🗑️ Purging games older than ${purgeDate.toISOString()} (keeping ${yearsToKeep} year(s))...`);
	const { league, tft } = deleteGamesBefore(purgeDate);
	logger.info(`✅ Purge completed: ${league} League game(s) and ${tft} TFT game(s) deleted.`);
};
