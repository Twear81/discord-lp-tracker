// Must stay the first import: loads .env and checks the required variables
// before any other module reads process.env.
import "./env";

import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import { type CacheType, type ChatInputCommandInteraction, Events, type Guild } from "discord.js";
import cron from "node-cron";
import { client } from "./client";
import { commands } from "./commands";
import { handleLeaderboardComponent } from "./commands/leaderboard";
import { getCommandLang, replyCommandError } from "./commands/commandError";
import { backupDatabase } from "./database/backup";
import { closeDatabase, openDatabase } from "./database/db";
import { migrateDatabase } from "./database/migrations";
import { deleteServer } from "./database/servers";
import { deployCommands } from "./deploy-commands";
import logger from "./logger/logger";
import { isLeaderboardId } from "./presentation/leaderboard/ids";
import { updateTacticianFile } from "./riot/tactician";
import { flushAllAnnouncements } from "./tracking/announcements";
import { runExclusive, whenIdle } from "./tracking/lock";
import { generateMonthlyRecap, generateYearlyRecap } from "./tracking/periodRecap";
import { purgeOldGames } from "./tracking/purge";
import { getPreviousMonth } from "./tracking/recapStats";
import { generateRecapOfTheDay, initLastDayInfo, trackPlayers } from "./tracking/tracking";
import { RECAP_CUTOFF_HOUR, RECAP_CUTOFF_MINUTE } from "./tracking/util";
import { getTranslations } from "./translation/translation";

// Months of games kept for the recaps (purged on the 1st of each month).
const YEARS_OF_GAMES_TO_KEEP = 2;
// How long a stop waits for the running job before closing anyway.
const SHUTDOWN_GRACE_MS = 25_000;

process.on('uncaughtException', (error, origin) => {
	logger.error('💀 uncaughtException — bot va crasher', { error, origin });
	closeDatabase();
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

// Runs a scheduled job, logging instead of throwing: a failed run must not
// take the process down, the next one will retry.
const runJob = async (name: string, job: () => unknown): Promise<void> => {
	try {
		logger.info(`▶️ ${name} start`);
		await job();
		logger.info(`⏹️ ${name} end`);
	} catch (error) {
		logger.error(`❌ ${name} failed:`, error);
	}
};

const scheduleJobs = (): void => {
	// Tracking every 5 min. noOverlap: a cycle can outlast 5 min under the
	// Riot rate limit; starting a second one would announce games twice.
	const trackingTask = cron.schedule("*/5 * * * *", () =>
		runJob("Tracking", () => runExclusive(() => trackPlayers(false))), { noOverlap: true });
	trackingTask.on('execution:overlap', () => {
		logger.warn("⏭️ Previous tracking cycle still running, skipping this one.");
	});

	// Daily recap, then reset of the daily counters. In the shared lock: a
	// tracking cycle in progress finishes first, and the next one waits.
	cron.schedule(`${RECAP_CUTOFF_MINUTE} ${RECAP_CUTOFF_HOUR} * * *`, () =>
		runJob("Daily recap and reset", () => runExclusive(async () => {
			await generateRecapOfTheDay();
			await initLastDayInfo(true);
		})));

	cron.schedule("15 4 * * *", () => runJob("Database backup", () => runExclusive(() => backupDatabase())));

	cron.schedule("0 10 * * *", () => runJob("TFT tactician update", updateTacticianFile));

	// Monthly recap of the previous month - 1st of each month at 8:00
	cron.schedule("0 8 1 * *", () => {
		const { month, year } = getPreviousMonth(new Date());
		return runJob(`Monthly recap ${month}/${year}`, () => generateMonthlyRecap(month, year));
	});

	// Yearly recap - January 1st at 9:00, after December's monthly recap
	cron.schedule("0 9 1 1 *", () => {
		const year = new Date().getFullYear() - 1;
		return runJob(`Yearly recap ${year}`, () => generateYearlyRecap(year));
	});

	// 1st of each month at midnight. In the lock: never mid-cycle.
	cron.schedule("0 0 1 * *", () =>
		runJob("Old games purge", () => runExclusive(async () => purgeOldGames(YEARS_OF_GAMES_TO_KEEP))));
};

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
			logger.info("Discord bot is ready! 🤖");

			// Startup snapshot + first tracking run (silent catch-up of the
			// games played while the bot was down), in the shared lock so a
			// daily reset can't interleave with them.
			await runExclusive(async () => {
				await runJob("Startup day snapshot", () => initLastDayInfo(false));
				await runJob("First tracking", () => trackPlayers(true));
			});

			void runJob("TFT tactician update", updateTacticianFile);
			scheduleJobs();
		} catch (error) {
			logger.error("❌ Fatal error during bot startup:", error);
			await shutdown(1);
		}
	})();
});

// The bot left the guild: drop its settings and subscriptions.
client.on(Events.GuildDelete, (guild: Guild) => {
	try {
		if (deleteServer(guild.id)) {
			logger.info(`👋 Left server ${guild.id}, its data has been deleted.`);
		}
	} catch (error) {
		logger.error(`❌ Failed to delete the data of server ${guild.id}:`, error);
	}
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
		if (interaction.isMessageComponent() && isLeaderboardId(interaction.customId)) {
			await handleLeaderboardComponent(interaction);
			return;
		}
		if (!interaction.isChatInputCommand()) {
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
			const t = getTranslations(getCommandLang(interaction.guildId));
			await replyCommandError(interaction, error, t);
		}
	})();
});

let shuttingDown = false;

// Stops the crons, lets the running job finish (bounded), then closes
// Discord and the database so nothing is cut mid-write.
const shutdown = async (exitCode: number): Promise<void> => {
	if (shuttingDown) return;
	shuttingDown = true;
	for (const task of cron.getTasks().values()) {
		await task.stop();
	}
	await Promise.race([whenIdle(), sleep(SHUTDOWN_GRACE_MS)]);
	// Notifications held for a teammate's rank update go out now: their games are saved.
	await Promise.race([flushAllAnnouncements(), sleep(SHUTDOWN_GRACE_MS)]);
	await client.destroy();
	closeDatabase();
	logger.info('👋 Bot stopped.');
	logger.on('finish', () => process.exit(exitCode));
	logger.end();
};

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.once(signal, () => {
		logger.info(`🛑 ${signal} received, stopping...`);
		void shutdown(0);
	});
}

const main = async (): Promise<void> => {
	// The database is ready before the first interaction can arrive.
	openDatabase();
	await migrateDatabase();
	await client.login(process.env.DISCORD_TOKEN);
};

main().catch(async (error: unknown) => {
	logger.error("❌ Fatal error during bot startup:", error);
	await shutdown(1);
});
