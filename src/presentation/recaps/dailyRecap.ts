// The daily recap as Components V2: one container per queue — header,
// collective summary, awards, then one block per player.
import type { SendableChannels } from 'discord.js';
import { GameQueueType, isUnrankedQueue } from '../../tracking/GameQueueType';
import {
	currentRankOf,
	summarizeDaily,
	type DailyPlayerRecap,
	type DailyQueueRecap,
	dayStartRankOf,
	isTFTQueue,
} from '../../tracking/dailyData';
import type { RecapLeagueGame, RecapTFTGame } from '../../tracking/recapStats';
import { type GameTranslations, getTranslations } from '../../translation/translation';
import { QUEUE_COLORS } from '../colors';
import {
	formatCounted,
	formatNumber,
	formatPercent,
	formatPlayTime,
	formatRankProgression,
	formatSignedLP,
	getDivisionMove,
	lastSquares,
	leagueSquare,
	medalOf,
	tftSquare,
} from '../formatting';
import { packPlans, type ContainerPlan, type Unit } from '../components/pack';
import { sendViews } from '../components/send';
import { text, textParts, type MessageView } from '../components/v2';
import { safeRiotId } from '../notifications/shared';
import { loadNames, RAW_NAMES, type RecapNames } from './names';

// Squares shown per player: a long day keeps its latest results and a counter.
export const MAX_SQUARES = 20;

const capitalize = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

// "Dimanche 29 novembre"
export const formatRecapDay = (t: GameTranslations, day: Date): string =>
	capitalize(new Intl.DateTimeFormat(t.recap.locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(day));

// "🏆 Joueur du jour — **X** (+64 LP)" and its opposite, when there is
// someone to compare with.
const dailyAwards = (t: GameTranslations, players: DailyPlayerRecap[]): string[] => {
	if (players.length < 2) return [];
	const known = players.filter(player => player.lpChange !== null);
	const best = known[0];
	const worst = known.at(-1);
	const lines: string[] = [];
	if (best && best.lpChange! > 0) {
		lines.push(`${t.recap.awards.playerOfTheDay} — **${safeRiotId(best.account)}** (${formatSignedLP(t, best.lpChange!)})`);
	}
	if (worst && worst !== best && worst.lpChange! < 0) {
		lines.push(`${t.recap.awards.toughDay} — **${safeRiotId(worst.account)}** (${formatSignedLP(t, worst.lpChange!)})`);
	}
	return lines;
};

const headerUnit = (t: GameTranslations, queueType: GameQueueType, players: DailyPlayerRecap[], day: Date): Unit => {
	const summary = summarizeDaily(queueType, players);
	const tft = isTFTQueue(queueType);
	const ui = t.ui.recap;

	const gamesLabel = ui.games(summary.uniqueGames, summary.participations);
	const total = summary.wins + summary.losses;
	const balance = t.recap.winsLosses(summary.wins, summary.losses);
	const winrate = formatPercent(t, total > 0 ? summary.wins / total * 100 : 0);

	// The headline: the day's LP; without any (inhouse, placements only), the
	// balance of the day (League) or its number of games (TFT).
	const headline = summary.totalLp !== null ? formatSignedLP(t, summary.totalLp) : tft ? gamesLabel : balance;

	const facts: string[] = [];
	if (summary.totalLp !== null || !tft) facts.push(summary.totalLp !== null ? gamesLabel : `${gamesLabel} · ${winrate}`);
	if (!tft && summary.totalLp !== null) facts.push(`${balance} · ${winrate}`);
	if (tft && summary.averagePlacement !== null) {
		facts.push(ui.avgPlacement(formatNumber(t, summary.averagePlacement, 1)));
		if (summary.firstPlaces > 0) facts.push(ui.firsts(summary.firstPlaces));
	}
	facts.push(ui.activePlayers(summary.activePlayers));
	if (summary.timePlayedSeconds > 0) facts.push(formatPlayTime(summary.timePlayedSeconds));
	if (summary.unknownLpPlayers > 0 && summary.totalLp !== null) facts.push(ui.unknownLp(summary.unknownLpPlayers));

	const awards = dailyAwards(t, players);
	return {
		children: [
			text(`**${t.ui.daily.title} · ${t.ui.queueTag[queueType]}**`, `## ${formatRecapDay(t, day)}`, `# ${headline}`, `-# ${facts.join(' · ')}`)!,
			...(awards.length > 0 ? [text(...awards)!] : []),
		],
	};
};

const squaresOf = (queueType: GameQueueType, player: DailyPlayerRecap): string[] =>
	[...player.games]
		.sort((a, b) => a.gameEndTimestamp - b.gameEndTimestamp)
		.map(game => isTFTQueue(queueType) ? tftSquare((game as RecapTFTGame).placement) : leagueSquare(game.win));

const playerUnit = (t: GameTranslations, queueType: GameQueueType, player: DailyPlayerRecap, index: number, names: RecapNames): Unit => {
	const { dayWins, dayLosses } = player.queue;
	const unranked = isUnrankedQueue(queueType);
	const tft = isTFTQueue(queueType);
	const lp = unranked ? null : player.lpChange === null ? t.recap.placements : formatSignedLP(t, player.lpChange);
	const timePlayed = player.games.reduce((total, game) => total + game.gameDurationSeconds, 0);

	const before = dayStartRankOf(player.queue);
	const after = currentRankOf(player.queue);
	const progression = unranked ? null : formatRankProgression(t, before, after);
	const move = before && after ? getDivisionMove(before, after) : null;
	const moveLabel = move === 'up' ? t.ui.recap.promotion : move === 'down' ? t.ui.recap.demotion : null;

	const balance = [
		t.recap.winsLosses(dayWins, dayLosses),
		formatPercent(t, dayWins / (dayWins + dayLosses) * 100),
		timePlayed > 0 ? formatPlayTime(timePlayed) : null,
	].filter(part => part !== null).join(' · ');

	const { shown, hidden } = lastSquares(squaresOf(queueType, player), MAX_SQUARES);
	const squares = shown.length > 0 ? `${shown.join('')}${hidden > 0 ? ` +${hidden}` : ''}` : null;

	let detail: string | null = null;
	if (player.games.length > 0) {
		if (tft) {
			const games = player.games as RecapTFTGame[];
			const average = games.reduce((total, game) => total + game.placement, 0) / games.length;
			const firsts = games.filter(game => game.placement === 1).length;
			detail = `${t.recap.avgPlacement} ${formatNumber(t, average, 1)}${firsts > 0 ? ` · ${t.ui.recap.firsts(firsts)}` : ''}`;
		} else {
			detail = formatCounted((player.games as RecapLeagueGame[]).map(game => names.champion(game.championName)), 4);
		}
	}

	return {
		children: [text(
			`${medalOf(index)} **${safeRiotId(player.account)}**${lp ? ` · ${lp}` : ''}`,
			progression && `-# ${progression}${moveLabel ? ` · ${moveLabel}` : ''}`,
			balance,
			squares,
			detail,
		)!],
	};
};

export const buildDailyRecapViews = (recaps: DailyQueueRecap[], day: Date, lang: string, names: RecapNames = RAW_NAMES): MessageView[] => {
	const t = getTranslations(lang);
	const plans: ContainerPlan[] = recaps
		.filter(recap => recap.players.length > 0)
		.map(({ queueType, players }) => ({
			accent: QUEUE_COLORS[queueType],
			header: headerUnit(t, queueType, players, day),
			units: players.map((player, index) => playerUnit(t, queueType, player, index, names)),
			continuation: { children: textParts(`-# ${t.ui.daily.title} · ${t.ui.queueTag[queueType]} · ${formatRecapDay(t, day)} (${t.ui.recap.continued})`) },
		}));
	return packPlans(plans);
};

export const sendDailyRecap = async (channel: SendableChannels, recaps: DailyQueueRecap[], day: Date, lang: string): Promise<void> => {
	await sendViews(channel, buildDailyRecapViews(recaps, day, lang, await loadNames(lang)));
};
