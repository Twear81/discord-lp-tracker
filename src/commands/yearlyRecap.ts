import { SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags, SlashCommandIntegerOption, InteractionContextType, PermissionFlagsBits } from 'discord.js';
import { generateYearlyRecap } from '../tracking/periodRecap';
import { getTranslations } from '../translation/translation';
import logger from '../logger/logger';
import { getCommandLang, replyCommandError } from './commandError';

export const data = new SlashCommandBuilder()
	.setName('yearlyrecap')
	.setContexts(InteractionContextType.Guild)
	.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
	.setDescription('Generate the yearly recap of all tracked players')
	.addIntegerOption((option: SlashCommandIntegerOption) =>
		option
			.setName('year')
			.setDescription('The year (the current one gives the year to date)')
			.setRequired(true)
			.setMinValue(2020)
	);

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
	const serverId = interaction.guildId as string;
	const t = getTranslations(await getCommandLang(serverId));
	try {
		const year = interaction.options.getInteger('year', true);

		if (year > new Date().getFullYear()) {
			await interaction.reply({
				content: t.yearlyRecapCommand.futureError,
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		logger.info(`📊 Generating yearly recap for ${year} on server ${serverId}`);
		await generateYearlyRecap(year, serverId);

		await interaction.editReply({ content: t.yearlyRecapCommand.success(year) });
		logger.info(`✅ Yearly recap for ${year} sent successfully.`);
	} catch (error) {
		await replyCommandError(interaction, error, t, {}, t.yearlyRecapCommand.failure);
	}
}
