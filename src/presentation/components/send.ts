import type { SendableChannels } from 'discord.js';
import { type MessageView, V2_FLAGS } from './v2';

// Riot IDs are user input: a message never pings anyone.
export const sendViews = async (channel: SendableChannels, views: MessageView[], progress = { sent: 0 }): Promise<void> => {
	// A grouped announcement may resume after a rejected page.
	for (const { components, files } of views.slice(progress.sent)) {
		await channel.send({ components, files, flags: V2_FLAGS, allowedMentions: { parse: [] } });
		progress.sent++;
	}
};
