import { Client, GatewayIntentBits } from "discord.js";

// Shared Discord client. Kept out of index.ts so the tracking modules can use
// it without importing the entry point (which logs in and schedules crons).
export const client = new Client({
	// The bot only answers slash commands and posts to a channel: it never
	// reads messages, so it needs neither GuildMessages nor the privileged
	// MessageContent intent.
	intents: [GatewayIntentBits.Guilds]
});
