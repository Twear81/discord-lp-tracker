import type { SendableChannels } from 'discord.js';
import { client } from '../client';
import type { ServerInfo } from '../database/types';
import logger from '../logger/logger';

/**
 * The server's output channel, or null (logged) when it can't be used:
 * deleted (channels.fetch throws Unknown Channel), no access, or not a
 * channel messages can be sent to.
 */
export const fetchOutputChannel = async (server: ServerInfo): Promise<SendableChannels | null> => {
	try {
		const channel = await client.channels.fetch(server.channelId);
		if (channel?.isSendable()) {
			return channel;
		}
		logger.error(`❌ Channel ${server.channelId} of server ${server.id} can't receive messages.`);
	} catch (error) {
		logger.error(`❌ Failed to fetch channel ${server.channelId} of server ${server.id}:`, error);
	}
	return null;
};
