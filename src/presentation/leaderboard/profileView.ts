// A player's profile: replaces the leaderboard in the same ephemeral message.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { isTftQueue } from '../../tracking/GameQueueType';
import type { ProfileData } from '../../tracking/leaderboardData';
import { getTranslations } from '../../translation/translation';
import { QUEUE_COLORS } from '../colors';
import { attachmentUrl, type Child, containerOf, divider, image, type MessageView, pngAttachment, text, textWithThumbnail } from '../components/v2';
import { formatNumber, formatPercent, formatPlayTime, formatRank, formatSignedLP } from '../formatting';
import { rankEmblemUrl } from '../links';
import { safeRiotId } from '../notifications/shared';
import { backId } from './ids';

export const CHART_FILE_NAME = 'lp-chart.png';

export interface ProfileAssets {
	// Display name and portrait of the favorite champion (League only).
	favoriteName: string | null;
	favoriteIconUrl: string | null;
	// The drawn chart, or null (not enough games, drawing failed).
	chart: Buffer | null;
}

export interface ProfileViewInput {
	profile: ProfileData;
	// Page of the leaderboard the back button returns to.
	page: number;
	lang: string;
	assets: ProfileAssets;
}

export const buildProfileView = ({ profile, page, lang, assets }: ProfileViewInput): MessageView => {
	const t = getTranslations(lang);
	const ui = t.ui.profile;
	const tft = isTftQueue(profile.queueType);

	const header = [
		`**${ui.title} · ${t.ui.queueTag[profile.queueType]}**`,
		`## ${safeRiotId(profile.account)}`,
		profile.rank ? `# ${formatRank(t, profile.rank)}` : null,
		profile.lpChange !== null ? `-# ${ui.progress(formatSignedLP(t, profile.lpChange))}` : null,
	].filter(line => line !== null).join('\n');

	const children: Child[] = [textWithThumbnail(header, profile.rank ? rankEmblemUrl(profile.rank.tier) : null, profile.rank?.tier)];

	if (profile.totalGames === 0) {
		children.push(divider(), text(ui.noGames)!);
	} else {
		const best = profile.bestRank ?? profile.rank ?? undefined;
		const statLines = [
			ui.gamesLine(
				t.recap.games(profile.totalGames),
				t.recap.winsLosses(profile.wins, profile.losses),
				formatPercent(t, profile.winrate),
				formatPlayTime(profile.timePlayedSeconds),
			),
			best ? `${ui.bestRank} : ${formatRank(t, best)}` : null,
			profile.league
				? ui.averageKda(
					`${formatNumber(t, profile.league.averageKDA.kills, 1)} / ${formatNumber(t, profile.league.averageKDA.deaths, 1)} / ${formatNumber(t, profile.league.averageKDA.assists, 1)}`,
					`${formatNumber(t, profile.league.kdaRatio, 2)} KDA`,
				)
				: null,
			profile.tft ? ui.averagePlacement(formatNumber(t, profile.tft.averagePlacement, 1), profile.tft.firstPlaces) : null,
		];
		children.push(divider(), text(...statLines)!);

		if (profile.favorite) {
			const label = tft ? ui.favoriteTrait : ui.favoriteChampion;
			const name = assets.favoriteName ?? profile.favorite.name;
			children.push(textWithThumbnail(
				`**${label}**\n${name} · ${t.recap.games(profile.favorite.games)} · ${formatPercent(t, profile.favorite.winrate)}`,
				assets.favoriteIconUrl,
				name,
			));
		}

		children.push(divider(), text(`**${ui.chartTitle}**`)!);
		children.push(assets.chart ? image(attachmentUrl(CHART_FILE_NAME), ui.chartAlt) : text(ui.noChart)!);
	}

	children.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder().setCustomId(backId(profile.queueType, page)).setLabel(`◀ ${ui.back}`).setStyle(ButtonStyle.Secondary),
	));

	return {
		components: [containerOf(QUEUE_COLORS[profile.queueType], children)],
		files: assets.chart && profile.totalGames > 0 ? [pngAttachment(assets.chart, CHART_FILE_NAME)] : [],
	};
};
