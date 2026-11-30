import { SlashCommandBuilder, MessageFlags, ChatInputCommandInteraction, InteractionContextType, PermissionFlagsBits } from 'discord.js';
import { updateServerSettings } from '../database/servers';
import { getCommandLang, replyCommandError } from './commandError';
import { getTranslations } from '../translation/translation';
import logger from '../logger/logger';

export const data = new SlashCommandBuilder()
	.setName('inhousetoggle')
	.setContexts(InteractionContextType.Guild)
	.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
	.setDescription('Whether or not the inhouse games (tournament-code custom games, e.g. DPM) are tracked!')
	.addBooleanOption(option =>
		option.setName('inhousetoggle')
			.setDescription('Whether or not the inhouse games are tracked')
			.setRequired(true)
	);

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
	const serverId = interaction.guildId as string;
	const t = getTranslations(getCommandLang(serverId));
	try {
		const inhouseToggle = interaction.options.getBoolean('inhousetoggle')!;

		updateServerSettings(serverId, { inhouseToggle });

		await interaction.reply({
			content: t.commands.inhouseToggle(inhouseToggle),
			flags: MessageFlags.Ephemeral,
		});
		logger.info(`The inhousetoggle has been changed for serverId: ${serverId}`);
	} catch (error) {
		await replyCommandError(interaction, error, t);
	}
}
