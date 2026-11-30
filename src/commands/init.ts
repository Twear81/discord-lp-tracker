import { ChannelType, SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags, InteractionContextType, PermissionFlagsBits } from 'discord.js';
import { findServer, upsertServer } from '../database/servers';
import logger from '../logger/logger';
import { getTranslations } from '../translation/translation';
import { replyCommandError } from './commandError';

export const data = new SlashCommandBuilder()
	.setName('init')
	.setContexts(InteractionContextType.Guild)
	.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
	.setDescription('Init the bot for your server!')
	.addChannelOption(option =>
		option.setName('channel')
			.setDescription('The channel to echo into')
			.setRequired(true)
			.addChannelTypes(ChannelType.GuildText)
	)
	.addBooleanOption(option =>
		option.setName('flextoggle')
			.setDescription('Whether or not the flex games are tracked')
			.setRequired(true)
	)
	.addBooleanOption(option =>
		option.setName('tfttoggle')
			.setDescription('Whether or not the tft games are tracked')
			.setRequired(true)
	)
	.addStringOption(option =>
		option.setName('lang')
			.setDescription('The language used by the bot')
			.setRequired(true)
			.addChoices(
				{ name: 'fr', value: 'fr' },
				{ name: 'en', value: 'en' }
			)
	)
	// Optional (Discord wants them after the required ones): omitted, the
	// current setting is kept, off for a new server.
	.addBooleanOption(option =>
		option.setName('inhousetoggle')
			.setDescription('Whether or not the inhouse games (tournament-code custom games, e.g. DPM) are tracked')
			.setRequired(false)
	);

const REQUIRED_CHANNEL_PERMISSIONS = [
	PermissionFlagsBits.ViewChannel,
	PermissionFlagsBits.SendMessages,
	PermissionFlagsBits.EmbedLinks,
];

// Names of the permissions the bot lacks in the channel. Returns [] when the
// check itself can't be done (guild not cached…), so it never blocks /init.
const getMissingChannelPermissions = async (interaction: ChatInputCommandInteraction, channelId: string): Promise<string[]> => {
	if (!interaction.inCachedGuild()) return [];
	try {
		const channel = await interaction.guild.channels.fetch(channelId);
		const me = interaction.guild.members.me ?? await interaction.guild.members.fetchMe();
		const permissions = channel?.permissionsFor(me);
		return permissions ? permissions.missing(REQUIRED_CHANNEL_PERMISSIONS) : [];
	} catch (error) {
		logger.warn(`⚠️ Could not check the bot permissions in channel ${channelId}:`, error);
		return [];
	}
};

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
	const lang: string = interaction.options.getString('lang', true);
	const t = getTranslations(lang);
	try {
		const serverId: string = interaction.guildId as string;
		const channel = interaction.options.getChannel('channel', true);
		const channelId: string = channel.id;
		const flexToggle: boolean = interaction.options.getBoolean('flextoggle', true);
		const tftToggle: boolean = interaction.options.getBoolean('tfttoggle', true);
		const inhouseToggle: boolean = interaction.options.getBoolean('inhousetoggle') ?? findServer(serverId)?.inhouseToggle ?? false;

		// Every notification and recap is posted there: refuse a channel the
		// bot can't write to instead of failing silently later.
		const missingPermissions = await getMissingChannelPermissions(interaction, channelId);
		if (missingPermissions.length > 0) {
			await interaction.reply({
				content: t.commands.initMissingPermissions(channel.name ?? channelId, missingPermissions.join(', ')),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		upsertServer({ id: serverId, channelId, flexToggle, tftToggle, inhouseToggle, lang });

		await interaction.reply({
			content: t.commands.init(channel.name ?? channelId, flexToggle, tftToggle, inhouseToggle),
			flags: MessageFlags.Ephemeral,
		});
		logger.info(`Bot has been setup for serverId: ${serverId}`);
	} catch (error) {
		await replyCommandError(interaction, error, t);
	}
}
