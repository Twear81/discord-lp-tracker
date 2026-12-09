import type { SendableChannels } from 'discord.js';
import { type MessageView, V2_FLAGS } from './v2';

// Riot IDs are user input: a message never pings anyone.
export const sendViews = async (channel: SendableChannels, views: MessageView[]): Promise<void> => {
	for (const { components, files } of views) {
		await channel.send({ components, files, flags: V2_FLAGS, allowedMentions: { parse: [] } });
	}
};
