// End-of-game notification of a TFT game (Ranked and Double Up), single player.
import type { Account } from '../../database/types';
import type { PlayerTFTGameInfo } from '../../riot';
import type { NameResolver } from '../../riot/ddragon';
import type { GameResult } from '../../tracking/gameResult';
import type { GameInsights } from '../../tracking/insights';
import { type GameTranslations, getTranslations } from '../../translation/translation';
import { RESULT_COLORS } from '../colors';
import { type Child, containerOf, divider, linkRow, type MessageView, text, textWithThumbnail } from '../components/v2';
import { formatGameDuration, formatNumber } from '../formatting';
import { lolchessProfileUrl, tftMatchUrl } from '../links';
import { insightLines, lpHeading, quoteLines, rankSubtext, safeRiotId } from './shared';

// Gold for a first place, green for the Top 4, red below.
export const tftAccent = (placement: number): number =>
	placement === 1 ? RESULT_COLORS.tftFirst : placement <= 4 ? RESULT_COLORS.tftTop4 : RESULT_COLORS.loss;

export const tftStatsLines = (t: GameTranslations, game: PlayerTFTGameInfo): string[] => [
	t.ui.tft.levelEliminated(game.level, game.playersEliminated),
	t.ui.tft.damageGold(formatNumber(t, game.totalDamageToPlayers), game.goldLeft),
	t.ui.tft.timeRound(formatGameDuration(game.gameDurationSeconds), game.roundEliminated),
];

// "Arcaniste · Bastion"
export const traitsLine = (game: PlayerTFTGameInfo, traitName: NameResolver): string | null =>
	game.mainTraits.length > 0 ? game.mainTraits.map(traitName).join(' · ') : null;

export interface TFTMatchInput {
	account: Account;
	game: PlayerTFTGameInfo;
	result: GameResult;
	matchId: string;
	lang: string;
	traitName?: NameResolver;
	insights?: GameInsights;
}

export const buildTFTMatchView = ({ account, game, result, matchId, lang, traitName = raw => raw, insights }: TFTMatchInput): MessageView => {
	const t = getTranslations(lang);

	const headline: Child = textWithThumbnail([
		`**${t.ui.queueTag[game.queueType]} · ${account.region}**`,
		`## ${safeRiotId(account)}`,
		`**${t.ui.tft.top(game.placement)}**`,
		lpHeading(t, result),
		rankSubtext(t, result),
	].filter(line => line !== null).join('\n'), game.littleLegendIconUrl || null);

	const traits = traitsLine(game, traitName);
	const remarks = text(...insightLines(t, result, insights, true), ...quoteLines(game.customMessage));

	const container = containerOf(tftAccent(game.placement), [
		headline,
		divider(),
		text(...tftStatsLines(t, game)),
		traits || remarks ? divider() : null,
		traits ? text(`**${t.ui.tft.mainTraits}**`, traits) : null,
		remarks,
		linkRow(
			{ label: t.ui.buttons.lolchessProfile, url: lolchessProfileUrl(account) },
			{ label: t.ui.buttons.viewMatch, url: tftMatchUrl(account, matchId) },
		),
	]);
	return { components: [container], files: [] };
};
