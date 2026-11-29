import { REST, Routes } from "discord.js";
import { commands } from "./commands";
import logger from "./logger/logger";

const commandsData = Object.values(commands).map((command) => command.data);

// Presence checked at startup by src/env.ts.
const DISCORD_TOKEN = process.env.DISCORD_TOKEN!;
const DISCORD_CLIENTID = process.env.DISCORD_CLIENTID!;

const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

export async function deployCommands() {
	try {
		logger.info('Started refreshing application (/) commands.');

		await rest.put(Routes.applicationCommands(DISCORD_CLIENTID), {
			body: commandsData
		});

		logger.info('Successfully reloaded application (/) commands.');
	} catch (error) {
		logger.error('❌ Failed to deploy commands:', error);
		throw error;
	}
}