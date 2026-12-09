// /leaderboard as an ephemeral Components V2 message: queue select, the top 3
// highlighted, the players of the page, a player select (opens the profile)
// and the pagination.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from 'discord.js';
import { GameQueueType } from '../../tracking/GameQueueType';
import { clampPage, LEADERBOARD_PAGE_SIZE, type LeaderboardEntry, pageCount } from '../../tracking/leaderboardData';
import { getTranslations } from '../../translation/translation';
import { QUEUE_COLORS } from '../colors';
import { clampText, V2_LIMITS } from '../components/limits';
import { type Child, containerOf, divider, type MessageView, text, textWithThumbnail } from '../components/v2';
import { formatRank, formatSignedLP, medalOf } from '../formatting';
import { rankEmblemUrl } from '../links';
import { safeRiotId } from '../notifications/shared';
import { noopId, pageId, playerSelectId, queueSelectId } from './ids';

export const TOP_HIGHLIGHTED = 3;

export interface LeaderboardViewInput {
	queueType: GameQueueType;
	// Every ranked player of the queue, best first.
	entries: LeaderboardEntry[];
	page: number;
	// The queues the server can switch between (those with ranked players).
	queues: GameQueueType[];
	lang: string;
}

const entryLines = (lang: string, entry: LeaderboardEntry, position: number): string[] => {
	const t = getTranslations(lang);
	const played = entry.wins + entry.losses;
	const progression = [
		entry.lpChange !== null ? t.ui.leaderboard.progress(formatSignedLP(t, entry.lpChange)) : null,
		played > 0 ? t.recap.winsLosses(entry.wins, entry.losses) : null,
	].filter(part => part !== null).join(' · ');
	return [
		`${medalOf(position)} **${safeRiotId(entry.account)}** · ${formatRank(t, entry.rank)}`,
		progression ? `-# ${progression}` : null,
	].filter((line): line is string => line !== null);
};

const queueSelect = (lang: string, queueType: GameQueueType, queues: GameQueueType[]): ActionRowBuilder<StringSelectMenuBuilder> => {
	const t = getTranslations(lang);
	return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
		new StringSelectMenuBuilder()
			.setCustomId(queueSelectId())
			.setPlaceholder(t.ui.leaderboard.queuePlaceholder)
			.addOptions(queues.slice(0, V2_LIMITS.selectOptions).map(queue =>
				new StringSelectMenuOptionBuilder().setLabel(clampText(t.queueNames[queue], 100)).setValue(queue).setDefault(queue === queueType))),
	);
};

const playerSelect = (lang: string, queueType: GameQueueType, page: number, entries: LeaderboardEntry[]): ActionRowBuilder<StringSelectMenuBuilder> => {
	const t = getTranslations(lang);
	return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
		new StringSelectMenuBuilder()
			.setCustomId(playerSelectId(queueType, page))
			.setPlaceholder(t.ui.leaderboard.playerPlaceholder)
			.addOptions(entries.map(entry =>
				new StringSelectMenuOptionBuilder()
					.setLabel(clampText(`${entry.account.gameName}#${entry.account.tagLine}`, 100))
					.setDescription(clampText(formatRank(t, entry.rank), 100))
					.setValue(String(entry.account.id)))),
	);
};

const pagination = (lang: string, queueType: GameQueueType, page: number, pages: number): ActionRowBuilder<ButtonBuilder> => {
	const t = getTranslations(lang);
	return new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder().setCustomId(pageId(queueType, Math.max(0, page - 1))).setLabel(`◀ ${t.ui.leaderboard.previous}`).setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
		new ButtonBuilder().setCustomId(noopId()).setLabel(t.ui.leaderboard.page(page + 1, pages)).setStyle(ButtonStyle.Secondary).setDisabled(true),
		new ButtonBuilder().setCustomId(pageId(queueType, Math.min(pages - 1, page + 1))).setLabel(`${t.ui.leaderboard.next} ▶`).setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1),
	);
};

export const buildLeaderboardView = ({ queueType, entries, page: requestedPage, queues, lang }: LeaderboardViewInput): MessageView => {
	const t = getTranslations(lang);
	const page = clampPage(requestedPage, entries.length);
	const pages = pageCount(entries.length);
	const first = page * LEADERBOARD_PAGE_SIZE;
	const shown = entries.slice(first, first + LEADERBOARD_PAGE_SIZE);

	const rows: Child[] = shown.map((entry, index) => {
		const position = first + index;
		const lines = entryLines(lang, entry, position).join('\n');
		// The podium gets its emblem; the rest stays compact.
		return position < TOP_HIGHLIGHTED ? textWithThumbnail(lines, rankEmblemUrl(entry.rank.tier), entry.rank.tier) : text(lines)!;
	});

	const container = containerOf(QUEUE_COLORS[queueType], [
		text(`**${t.ui.leaderboard.title} · ${t.ui.queueTag[queueType]}**`, `## ${t.ui.leaderboard.heading}`, `-# ${t.ui.leaderboard.total(entries.length)}`),
		divider(),
		...rows,
		divider(),
		queues.length > 1 ? queueSelect(lang, queueType, queues) : null,
		playerSelect(lang, queueType, page, shown),
		pagination(lang, queueType, page, pages),
	]);
	return { components: [container], files: [] };
};

// Nothing ranked anywhere.
export const buildEmptyLeaderboardView = (lang: string): MessageView => {
	const t = getTranslations(lang);
	return { components: [containerOf(QUEUE_COLORS[GameQueueType.RANKED_SOLO_5x5], [text(t.leaderboard.noPlayers)])], files: [] };
};
