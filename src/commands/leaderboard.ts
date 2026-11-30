import { SlashCommandBuilder, ChatInputCommandInteraction, EmbedBuilder, MessageFlags, InteractionContextType } from 'discord.js';
import { listAccountsOfServer } from '../database/accounts';
import { listQueueRanksOfServer } from '../database/ranks';
import { getServer } from '../database/servers';
import type { Account, QueueRank } from '../database/types';
import { getCommandLang, replyCommandError } from './commandError';
import { GameQueueType } from '../tracking/GameQueueType';
import { sortPlayersByRank } from '../tracking/rank';
import { QUEUE_COLORS } from '../tracking/messageFormat';
import { EMBED_LIMITS, paginateLines } from '../tracking/embedPages';
import { GameTranslations, getTranslations } from '../translation/translation';
import logger from '../logger/logger';

export const data = new SlashCommandBuilder()
	.setName('leaderboard')
	.setContexts(InteractionContextType.Guild)
	.setDescription('Check who is the best from player watched!');

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
	const serverId = interaction.guildId as string;
	const t = getTranslations(getCommandLang(serverId));
	try {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const serverInfo = getServer(serverId);

		// SoloQ goes last so it ends up closest to the input box.
		const queueTypes: GameQueueType[] = [
			...(serverInfo.flexToggle ? [GameQueueType.RANKED_FLEX_SR] : []),
			GameQueueType.RANKED_CLASH,
			GameQueueType.RANKED_5v5,
			...(serverInfo.tftToggle ? [GameQueueType.RANKED_TFT, GameQueueType.RANKED_TFT_DOUBLE_UP] : []),
			GameQueueType.RANKED_SOLO_5x5,
		];

		const players = listAccountsOfServer(serverId);
		const rankings = queueTypes.map(queueType => ({
			queueType,
			ranked: sortPlayersByRank(listQueueRanksOfServer(serverId, queueType)),
		}));

		// Queues nobody is ranked in are skipped instead of each printing "no players".
		const embeds = rankings.flatMap(({ queueType, ranked }) => buildLeaderboardEmbeds(t, players, ranked, queueType));
		if (embeds.length === 0) {
			await interaction.editReply({ content: t.leaderboard.noPlayers });
			return;
		}

		// One message per embed: Discord caps the combined size of a message's
		// embeds at 6000 characters, which a few full leaderboards can exceed.
		// A long leaderboard is itself split over several embeds.
		const [first, ...rest] = embeds;
		await interaction.editReply({ embeds: [first] });
		for (const embed of rest) {
			await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
		}
		logger.info('The leaderboard has been demanded');
	} catch (error) {
		await replyCommandError(interaction, error, t);
	}
}

const buildLeaderboardEmbeds = (t: GameTranslations, players: Account[], ranked: QueueRank[], queueType: GameQueueType): EmbedBuilder[] => {
	const playersById = new Map(players.map(player => [player.id, player]));
	const playerLines: string[] = [];
	for (const entry of ranked) {
		const player = playersById.get(entry.accountId);
		if (!player) continue;
		playerLines.push(t.leaderboard.playerLine(
			playerLines.length + 1,
			player.gameName,
			player.tagLine,
			player.region,
			entry.currentRank!,
			entry.currentTier!,
			entry.currentLP!,
		));
	}

	const intro = `${t.leaderboard.description}\n\n`;
	const pages = paginateLines(playerLines, "\n\n", EMBED_LIMITS.description - intro.length);
	return pages.map(page => new EmbedBuilder()
		.setTitle(t.leaderboardTitles[queueType])
		.setColor(QUEUE_COLORS[queueType])
		.setDescription(`${intro}${page}`)
		.setFooter({ text: t.leaderboard.total(playerLines.length) })
		.setTimestamp());
};
