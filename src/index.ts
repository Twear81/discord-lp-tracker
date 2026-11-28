
import { CacheType, ChatInputCommandInteraction, Events, Guild } from "discord.js";
import cron from "node-cron";
import { promises as fs } from "fs";
import { inspect } from "util";
import dotenv from 'dotenv';
import { commands } from "./commands";
import { getCommandLang, replyCommandError } from "./commands/commandError";
import { getTranslations } from "./translation/translation";
import { getLatestDDragonVersion } from "./riot/ddragon";
import { invalidateTacticianCache } from "./riot/tactician";
import { deployCommands } from "./deploy-commands";
import { initDB } from './database/init_database';
import { generateRecapOfTheDay, initLastDayInfo, trackPlayers } from "./tracking/tracking";
import { RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE } from "./tracking/util";
import { generateMonthlyRecap, generateYearlyRecap } from "./tracking/periodRecap";
import { getPreviousMonth } from "./tracking/recapStats";
import { runExclusive } from "./tracking/lock";
import { client } from "./client";
import { TACTICIAN_FILE_PATH } from "./paths";
import { deleteAllPlayersOfServer, deleteServer } from "./database/databaseHelper";
import logger from "./logger/logger";
import { purgeOldGames } from "./tracking/purge";

dotenv.config({ quiet: true });

// Crons and the recap window (isTimestampInRecapRange) use local time. Pin it
// so the 6:33 recap doesn't depend on the host's timezone; set TZ in .env to
// override.
process.env.TZ ||= 'Europe/Paris';

process.on('uncaughtException', (error, origin) => {
	logger.error('💀 uncaughtException — bot va crasher', { error, origin });
	logger.on('finish', () => process.exit(1));
	logger.end();
});

process.on('unhandledRejection', (reason) => {
	logger.error('💀 unhandledRejection', {
		reason: inspect(reason, { depth: 5, showHidden: true }),
		type: reason instanceof Error ? reason.constructor.name : typeof reason,
		stack: reason instanceof Error ? reason.stack : undefined,
	});
});

client.on(Events.Error, (error) => {
	logger.error('💀 Discord client error:', error);
});

client.on(Events.Warn, (message) => {
	logger.warn('⚠️ Discord client warning:', message);
});

client.once(Events.ClientReady, () => {
	void (async () => {
		try {
			await deployCommands();
			await initDB();
			logger.info("Discord bot is ready! 🤖");

			// Startup snapshot + first tracking run, in the shared lock so a
			// daily reset can't interleave with them.
			await runExclusive(async () => {
				logger.info("Init LastDay start");
				await initLastDayInfo(false);
				logger.info("Init LastDay end");

				logger.info("First tracking start");
				await trackPlayers(true);
				logger.info("First tracking end");
			});

			// Tracking each 5 min
			// noOverlap: a cycle can outlast 5 min under the Riot rate limit;
			// starting a second one would read the same lastGameID and send
			// every new game notification twice.
			const trackingTask = cron.schedule("*/5 * * * *", async () => {
				try {
					logger.info("Tracking start");
					await runExclusive(() => trackPlayers(false));
					logger.info("Tracking end");
				} catch (error) {
					logger.error("❌ An error occurred during player tracking:", error);
				}
			}, { noOverlap: true });
			trackingTask.on('execution:overlap', () => {
				logger.warn("⏭️ Previous tracking cycle still running, skipping this one.");
			});
			// Daily recap
			cron.schedule(`${RECAP_CUTOFF_MINUTE} ${RECAP_CUTOFF_HOUR} * * *`, () => {
				void dailyRecapAndReset();
			});

			// Update tft-tactician json
			void updateTFTTacticianFile();
			cron.schedule("0 10 * * *", () => {
				void updateTFTTacticianFile();
			});

			// Monthly recap - 1st of each month at 8:00
			cron.schedule("0 8 1 * *", () => {
				void (async () => {
					const { month, year } = getPreviousMonth(new Date());
					try {
						logger.info(`📊 Generating monthly recap for ${month}/${year}...`);
						await generateMonthlyRecap(month, year);
						logger.info(`✅ Monthly recap for ${month}/${year} completed`);
					} catch (error) {
						logger.error(`❌ Failed to generate monthly recap:`, error);
					}
				})();
			});

			// Yearly recap - January 1st at 9:00, after December's monthly recap
			cron.schedule("0 9 1 1 *", () => {
				void (async () => {
					const year = new Date().getFullYear() - 1;
					try {
						logger.info(`🎆 Generating yearly recap for ${year}...`);
						await generateYearlyRecap(year);
						logger.info(`✅ Yearly recap for ${year} completed`);
					} catch (error) {
						logger.error(`❌ Failed to generate yearly recap:`, error);
					}
				})();
			});

			// Cleanup task - 1st of month: Prune records > 24 months old
			cron.schedule("0 0 1 * *", () => {
				void (async () => {
					try {
						const yearsToKeep = 2;
						await purgeOldGames(yearsToKeep);
					} catch (error) {
						logger.error(`❌ Failed to purge old games:`, error);
					}
				})();
			});
		} catch (error) {
			logger.error("❌ Fatal error during bot startup:", error);
			process.exit(1);
		}
	})();
});

// Runs in the shared lock: a tracking cycle in progress at 6:33 finishes
// first, and the next one waits for the reset.
const dailyRecapAndReset = () => runExclusive(async () => {
	try {
		logger.info("Generate recap of the day start");
		await generateRecapOfTheDay();
		logger.info("Recap generated");

		await initLastDayInfo(true);
		logger.info("Last day info reseted");

		logger.info("Generate recap of the day end");
	} catch (error) {
		logger.error("❌ A fatal error occurred during daily recap and reset:", error);
	}
});

const updateTFTTacticianFile = async () => {
	try {
		logger.info("➡️ Starting the daily update of tft-tactician.json...");

		const latestVersion = await getLatestDDragonVersion();
		let currentVersion = null;
		// Try to read the file
		try {
			const currentFileContent = await fs.readFile(TACTICIAN_FILE_PATH, "utf-8");
			const currentTacticianData = JSON.parse(currentFileContent);
			currentVersion = currentTacticianData.version;
		} catch (readErr) {
			if (
				typeof readErr === "object" &&
				readErr !== null &&
				"code" in readErr &&
				(readErr as NodeJS.ErrnoException).code === "ENOENT"
			) {
				logger.info("⚠️ File does not exist, will create a new one.");
			} else {
				throw readErr;
			}
		}

		if (latestVersion === currentVersion) {
			logger.info(`✅ tft-tactician.json is already up to date (version: ${latestVersion}). No update needed.`);
			return;
		}

		logger.info(`🆕 New version found! Updating from ${currentVersion} to ${latestVersion}.`);

		const newTacticianDataUrl = `https://ddragon.leagueoflegends.com/cdn/${latestVersion}/data/en_US/tft-tactician.json`;
		const tacticianResponse = await fetch(newTacticianDataUrl);
		if (!tacticianResponse.ok) {
			throw new Error(`DDragon tactician fetch failed: ${tacticianResponse.status} ${tacticianResponse.statusText}`);
		}
		const tacticianBody = await tacticianResponse.json() as { data: Record<string, unknown> };

		const updatedData = {
			version: latestVersion,
			data: tacticianBody.data,
		};

		await fs.writeFile(TACTICIAN_FILE_PATH, JSON.stringify(updatedData));
		invalidateTacticianCache();
		logger.info("✅ tft-tactician.json has been successfully updated!");
	} catch (error) {
		logger.error("❌ An error occurred during the update of tft-tactician.json:", error);
	}
};

client.on(Events.GuildDelete, (guild: Guild) => {
	void (async () => {
		try {
			const serverId = guild.id;

			await deleteAllPlayersOfServer(serverId);
			await deleteServer(serverId);
		} catch (error) {
			logger.error("❌ A fatal error occurred during server delete:", error);
		}
	})();
});

client.on(Events.InteractionCreate, (interaction) => {
	void (async () => {
		if (interaction.isAutocomplete()) {
			const command = commands[interaction.commandName as keyof typeof commands];
			if (command && 'autocomplete' in command) {
				await command.autocomplete(interaction);
			}
			return;
		}
		if (!interaction.isCommand()) {
			logger.warn(`Ignoring non-command interaction (type ${interaction.type}).`);
			return;
		}
		const { commandName } = interaction;
		const command = commands[commandName as keyof typeof commands];
		if (!command) {
			logger.warn(`Received unknown command "${commandName}", ignoring.`);
			return;
		}
		try {
			await command.execute(interaction as ChatInputCommandInteraction<CacheType>);
		} catch (error) {
			// Commands handle their own errors; this only catches what escapes them.
			const t = getTranslations(await getCommandLang(interaction.guildId));
			await replyCommandError(interaction, error, t);
		}
	})();
});

void client.login(process.env.DISCORD_TOKEN);