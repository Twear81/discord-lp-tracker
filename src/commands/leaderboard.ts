import {
	type ChatInputCommandInteraction,
	InteractionContextType,
	type MessageComponentInteraction,
	MessageFlags,
	SlashCommandBuilder,
} from 'discord.js';
import { AppError } from '../error/error';
import logger from '../logger/logger';
import type { MessageView } from '../presentation/components/v2';
import { V2_FLAGS } from '../presentation/components/v2';
import { parseLeaderboardId } from '../presentation/leaderboard/ids';
import { isGameQueueType, isUnrankedQueue } from '../tracking/GameQueueType';
import { getTranslations } from '../translation/translation';
import { getCommandLang, replyCommandError } from './commandError';
import { leaderboardScreen, profileScreen } from './leaderboardScreens';

export const data = new SlashCommandBuilder()
	.setName('leaderboard')
	.setContexts(InteractionContextType.Guild)
	.setDescription('Check who is the best from player watched!');

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
	const serverId = interaction.guildId as string;
	const t = getTranslations(getCommandLang(serverId));
	try {
		const view = leaderboardScreen(serverId, undefined, 0);
		await interaction.reply({ components: view.components, flags: V2_FLAGS | MessageFlags.Ephemeral });
		logger.info('The leaderboard has been demanded');
	} catch (error) {
		await replyCommandError(interaction, error, t);
	}
}

// Replaces the content of the message the component belongs to. No file
// stays from the previous screen (the profile's chart).
const show = async (interaction: MessageComponentInteraction, view: MessageView): Promise<void> => {
	await interaction.editReply({ components: view.components, files: view.files, attachments: [], flags: V2_FLAGS });
};

// Buttons and selects of the leaderboard and the profile (custom ids `lb:…`).
export async function handleLeaderboardComponent(interaction: MessageComponentInteraction): Promise<void> {
	const serverId = interaction.guildId;
	const action = parseLeaderboardId(interaction.customId);
	if (!serverId || !action || action.kind === 'noop') {
		// Nothing to do, but the click must be acknowledged.
		await interaction.deferUpdate().catch(() => undefined);
		return;
	}
	const t = getTranslations(getCommandLang(serverId));
	try {
		// The profile draws an image: acknowledge within Discord's 3 seconds first.
		await interaction.deferUpdate();
		if (action.kind === 'queue') {
			const value = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
			const queueType = value !== undefined && isGameQueueType(value) && !isUnrankedQueue(value) ? value : undefined;
			await show(interaction, leaderboardScreen(serverId, queueType, 0));
		} else if (action.kind === 'player') {
			const accountId = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : NaN;
			await show(interaction, await profileScreen(serverId, action.queueType, accountId, action.page));
		} else {
			// 'page' and 'back': a page of the leaderboard.
			await show(interaction, leaderboardScreen(serverId, action.queueType, action.page));
		}
	} catch (error) {
		if (!(error instanceof AppError)) logger.error('❌ Leaderboard interaction failed:', error);
		try {
			await interaction.followUp({ content: error instanceof AppError ? t.commands.initRequired : t.commands.unexpectedError, flags: MessageFlags.Ephemeral });
		} catch (replyError) {
			logger.error('❌ Leaderboard interaction: failed to send the error reply:', replyError);
		}
	}
}
