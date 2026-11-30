// Daily, monthly and yearly recaps: pure builders (tested) + senders. Every
// queue gets its own embed(s), and a recap goes out in as few messages as
// Discord allows (packEmbeds) instead of one message per queue.
import { EmbedBuilder, type SendableChannels } from 'discord.js';
import type { Account, QueueRank, RankValue } from '../database/types';
import { getChampionNameResolver, getTraitNameResolver, type NameResolver } from '../riot/ddragon';
import { type GameTranslations, getTranslations } from '../translation/translation';
import { packEmbeds, paginateFields, embedLength, type EmbedField } from './embedPages';
import { GameQueueType, isUnrankedQueue, TFT_QUEUES } from './GameQueueType';
import { clampFieldValue, formatPlayTime, formatRankLine, formatRankProgression, formatSignedLP, lpTrendEmoji, medalOf, QUEUE_COLORS, riotIdOf } from './messageFormat';
import type { CountedEntry, LeagueRecapStats, RecapGame, RecapLeagueGame, RecapPeriod, RecapTFTGame, TFTRecapStats } from './recapStats';
import { calculateLPDifference, getAbsoluteLP } from './util';

export interface RecapNames {
	champion: NameResolver;
	trait: NameResolver;
}

const RAW_NAMES: RecapNames = { champion: raw => raw, trait: raw => raw };

export const isTFTQueue = (queueType: GameQueueType): boolean => TFT_QUEUES.includes(queueType);

const percent = (value: number): string => `${value.toFixed(0)}%`;

// One embed per page of fields; only the first page gets the description.
const pagedEmbeds = (title: string, queueType: GameQueueType, description: string | null, fields: EmbedField[]): EmbedBuilder[] => {
	const header = (first: boolean) => {
		const embed = new EmbedBuilder().setTitle(title).setColor(QUEUE_COLORS[queueType]);
		return first && description ? embed.setDescription(description) : embed;
	};
	return paginateFields(fields, embedLength(header(true))).map((page, index) => header(index === 0).addFields(page));
};

const sendEmbeds = async (channel: SendableChannels, embeds: EmbedBuilder[]): Promise<void> => {
	for (const message of packEmbeds(embeds)) {
		await channel.send({ embeds: message, allowedMentions: { parse: [] } });
	}
};

const loadNames = async (lang: string): Promise<RecapNames> => {
	const [champion, trait] = await Promise.all([getChampionNameResolver(lang), getTraitNameResolver(lang)]);
	return { champion, trait };
};

// "Ahri ×2 · Wukong", most played first.
const countNames = (names: string[], limit: number): string => {
	const counts = new Map<string, number>();
	for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
	return [...counts]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, limit)
		.map(([name, count]) => count > 1 ? `${name} ×${count}` : name)
		.join(' · ');
};

// ---------- Daily ----------

export interface DailyPlayerRecap {
	account: Account;
	queue: QueueRank;
	// Null when the start-of-day rank is unknown (placements finished today).
	lpChange: number | null;
	// The player's games of the queue since the last reset.
	games: RecapGame[];
}

export interface DailyQueueRecap {
	queueType: GameQueueType;
	players: DailyPlayerRecap[];
}

const currentRankOf = (queue: QueueRank): RankValue | null =>
	queue.currentTier !== null && queue.currentRank !== null && queue.currentLP !== null
		? { tier: queue.currentTier, rank: queue.currentRank, leaguePoints: queue.currentLP } : null;

const dayStartRankOf = (queue: QueueRank): RankValue | null =>
	queue.dayStartTier !== null && queue.dayStartRank !== null && queue.dayStartLP !== null
		? { tier: queue.dayStartTier, rank: queue.dayStartRank, leaguePoints: queue.dayStartLP } : null;

// Accounts that played the queue since the last reset and have a current
// rank (unless the queue has none), best LP change first; unknown changes
// (placements) come last. Without LP (inhouses): best win balance first.
export const generateDailyPlayerRecaps = <TGame extends RecapGame & { queueType: string }>(
	accounts: Account[],
	queueRanks: QueueRank[],
	gamesByAccount: Map<number, TGame[]>,
): DailyPlayerRecap[] => {
	const accountsById = new Map(accounts.map(account => [account.id, account]));
	return queueRanks.flatMap<DailyPlayerRecap>(queue => {
		const account = accountsById.get(queue.accountId);
		const current = currentRankOf(queue);
		const unranked = isUnrankedQueue(queue.queueType);
		if (!account || queue.dayWins + queue.dayLosses === 0 || (!current && !unranked)) return [];
		const start = dayStartRankOf(queue);
		return [{
			account,
			queue,
			lpChange: start && current ? calculateLPDifference(start.rank, current.rank, start.tier, current.tier, start.leaguePoints, current.leaguePoints) : null,
			games: (gamesByAccount.get(account.id) ?? []).filter(game => game.queueType === queue.queueType),
		}];
	}).sort((a, b) =>
		(b.lpChange ?? -Infinity) - (a.lpChange ?? -Infinity)
		|| (b.queue.dayWins - b.queue.dayLosses) - (a.queue.dayWins - a.queue.dayLosses)
		|| b.queue.dayWins - a.queue.dayWins);
};

// "🏆 Joueur du jour — **X** (+64 LP)" and its opposite, when there is
// someone to compare with.
const dailyHighlights = (t: GameTranslations, players: DailyPlayerRecap[]): string | null => {
	if (players.length < 2) return null;
	const known = players.filter(player => player.lpChange !== null);
	const best = known[0];
	const worst = known.at(-1);
	const lines: string[] = [];
	if (best && best.lpChange! > 0) {
		lines.push(`${t.recap.awards.playerOfTheDay} — **${riotIdOf(best.account)}** (${formatSignedLP(t, best.lpChange!)})`);
	}
	if (worst && worst !== best && worst.lpChange! < 0) {
		lines.push(`${t.recap.awards.toughDay} — **${riotIdOf(worst.account)}** (${formatSignedLP(t, worst.lpChange!)})`);
	}
	return lines.length > 0 ? lines.join('\n') : null;
};

const dailyPlayerField = (t: GameTranslations, player: DailyPlayerRecap, index: number, tft: boolean, names: RecapNames): EmbedField => {
	const { dayWins, dayLosses } = player.queue;
	const unranked = isUnrankedQueue(player.queue.queueType);
	const lp = unranked ? null : player.lpChange === null ? t.recap.placements : `${lpTrendEmoji(player.lpChange)} ${formatSignedLP(t, player.lpChange)}`;
	const timePlayed = player.games.reduce((total, game) => total + game.gameDurationSeconds, 0);

	const lines = [
		`🏆 ${t.recap.winsLosses(dayWins, dayLosses)} (${percent(dayWins / (dayWins + dayLosses) * 100)})${timePlayed > 0 ? ` · ⏱️ ${formatPlayTime(timePlayed)}` : ''}`,
		formatRankProgression(t, dayStartRankOf(player.queue), currentRankOf(player.queue)),
	];
	if (player.games.length > 0) {
		if (tft) {
			const games = player.games as RecapTFTGame[];
			const average = games.reduce((total, game) => total + game.placement, 0) / games.length;
			const firsts = games.filter(game => game.placement === 1).length;
			lines.push(`${t.recap.avgPlacement} ${average.toFixed(1)}${firsts > 0 ? ` · 🥇 ×${firsts}` : ''}`);
		} else {
			lines.push(`🧙 ${countNames((player.games as RecapLeagueGame[]).map(game => names.champion(game.championName)), 4)}`);
		}
	}
	return {
		name: `${medalOf(index)} ${riotIdOf(player.account)}${lp ? ` · ${lp}` : ''}`,
		value: clampFieldValue(lines.filter(line => line !== null).join('\n')),
		inline: false,
	};
};

// `day`: the day the recap covers (its games started after that day's reset).
export const buildDailyRecapEmbeds = (recaps: DailyQueueRecap[], day: Date, lang: string, names: RecapNames = RAW_NAMES): EmbedBuilder[] => {
	const t = getTranslations(lang);
	const date = new Intl.DateTimeFormat(t.recap.locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(day);
	return recaps
		.filter(recap => recap.players.length > 0)
		.flatMap(({ queueType, players }) => pagedEmbeds(
			`${t.recapTitles[queueType]} — ${date}`,
			queueType,
			dailyHighlights(t, players),
			players.map((player, index) => dailyPlayerField(t, player, index, isTFTQueue(queueType), names)),
		));
};

export const sendDailyRecap = async (channel: SendableChannels, recaps: DailyQueueRecap[], day: Date, lang: string): Promise<void> => {
	const embeds = buildDailyRecapEmbeds(recaps, day, lang, await loadNames(lang));
	await sendEmbeds(channel, embeds);
};

// ---------- Monthly / yearly ----------

export interface PlayerRecapStats<TStats> {
	player: Account;
	stats: TStats;
}

// Entries are sorted by LP gain, best first (most wins for an unranked queue). `favorite`: the server's most
// played champion / trait of the queue over the period.
export type PeriodQueueRecap =
	| { kind: 'league'; queueType: GameQueueType; entries: PlayerRecapStats<LeagueRecapStats>[]; favorite?: CountedEntry }
	| { kind: 'tft'; queueType: GameQueueType; entries: PlayerRecapStats<TFTRecapStats>[]; favorite?: CountedEntry };

// Below this, a winrate / KDA / average placement doesn't mean much.
export const minGamesForAward = (period: RecapPeriod): number => period.kind === 'month' ? 5 : 20;

// The entry with the highest `value` among the eligible ones (ties: the
// first, i.e. the best LP gain).
const bestBy = <T>(entries: T[], value: (entry: T) => number, eligible: (entry: T) => boolean = () => true): T | undefined =>
	entries.filter(eligible).reduce<T | undefined>((best, entry) => best === undefined || value(entry) > value(best) ? entry : best, undefined);

const awardLine = (label: string, player: Account, detail: string): string => `${label} — **${riotIdOf(player)}** (${detail})`;

const periodAwards = (t: GameTranslations, recap: PeriodQueueRecap, period: RecapPeriod, names: RecapNames): string | null => {
	if (recap.entries.length < 2) return null;
	const a = t.recap.awards;
	const minGames = minGamesForAward(period);
	const lines: string[] = [];
	// Common to League and TFT; `entries` typed loosely for the shared stats.
	const entries = recap.entries as PlayerRecapStats<LeagueRecapStats | TFTRecapStats>[];
	const enoughGames = (entry: PlayerRecapStats<{ totalGames: number }>) => entry.stats.totalGames >= minGames;

	const gain = bestBy(entries, entry => entry.stats.totalLPGain);
	if (gain && gain.stats.totalLPGain > 0) lines.push(awardLine(a.biggestGain, gain.player, formatSignedLP(t, gain.stats.totalLPGain)));

	if (recap.kind === 'league') {
		const winrate = bestBy(entries, entry => entry.stats.winrate, enoughGames);
		if (winrate) lines.push(awardLine(a.bestWinrate, winrate.player, `${percent(winrate.stats.winrate)} · ${t.recap.games(winrate.stats.totalGames)}`));
		const kda = bestBy(recap.entries, entry => entry.stats.kdaRatio, enoughGames);
		if (kda) lines.push(awardLine(a.bestKda, kda.player, kda.stats.kdaRatio.toFixed(2)));
	} else {
		const placement = bestBy(recap.entries, entry => -entry.stats.averagePlacement, enoughGames);
		if (placement) lines.push(awardLine(a.bestPlacement, placement.player, placement.stats.averagePlacement.toFixed(2)));
		const firsts = bestBy(recap.entries, entry => entry.stats.firstPlaces);
		if (firsts && firsts.stats.firstPlaces > 0) lines.push(awardLine(a.mostFirsts, firsts.player, `×${firsts.stats.firstPlaces}`));
	}

	const grinder = bestBy(entries, entry => entry.stats.totalTimePlayed);
	if (grinder) lines.push(awardLine(a.grinder, grinder.player, `${t.recap.games(grinder.stats.totalGames)} · ${formatPlayTime(grinder.stats.totalTimePlayed)}`));

	const streak = bestBy(entries, entry => entry.stats.longestWinStreak);
	if (streak && streak.stats.longestWinStreak >= 3) lines.push(awardLine(a.longestStreak, streak.player, `${streak.stats.longestWinStreak}`));

	if (recap.favorite) {
		const label = recap.kind === 'league' ? a.serverChampion : a.serverTrait;
		const name = recap.kind === 'league' ? names.champion(recap.favorite.name) : names.trait(recap.favorite.name);
		lines.push(`${label} — **${name}** (${t.recap.games(recap.favorite.games)})`);
	}
	return lines.length > 0 ? lines.join('\n') : null;
};

const favoritesLine = (emoji: string, favorites: CountedEntry[], name: NameResolver): string | null =>
	favorites.length > 0 ? `${emoji} ${favorites.map(entry => `${name(entry.name)} (${entry.games} · ${percent(entry.winrate)})`).join(', ')}` : null;

const periodPlayerField = (t: GameTranslations, recap: PeriodQueueRecap, index: number, period: RecapPeriod, names: RecapNames): EmbedField => {
	const { player, stats } = recap.entries[index];
	const { peakRank, endRank } = stats;
	const showPeak = peakRank && (!endRank || getAbsoluteLP(peakRank.tier, peakRank.rank, peakRank.leaguePoints) > getAbsoluteLP(endRank.tier, endRank.rank, endRank.leaguePoints));
	const progression = formatRankProgression(t, stats.startRank, endRank ?? peakRank);

	const lines: (string | null)[] = [
		`🏆 ${t.recap.winsLosses(stats.wins, stats.losses)} (${percent(stats.winrate)}) · 🎮 ${t.recap.games(stats.totalGames)} · ⏱️ ${formatPlayTime(stats.totalTimePlayed)}`,
		progression && showPeak && endRank ? `${progression} · ${t.recap.peak} ${formatRankLine(t, peakRank)}` : progression,
	];

	let favorites: string | null;
	if (recap.kind === 'league') {
		const s = recap.entries[index].stats;
		const teamRank = s.averageTeamRankLabel ? ` (${s.averageTeamRankLabel})` : '';
		lines.push(`⚔️ ${s.averageKDA.kills.toFixed(1)}/${s.averageKDA.deaths.toFixed(1)}/${s.averageKDA.assists.toFixed(1)} (${s.kdaRatio.toFixed(2)}) · ⭐ ${s.averageScore.toFixed(1)}${teamRank} · 🌾 ${s.averageCSPerMin.toFixed(1)} CS/m`);
		favorites = favoritesLine('🧙', s.topChampions, names.champion);
	} else {
		const s = recap.entries[index].stats;
		lines.push(`${t.recap.avgPlacement} ${s.averagePlacement.toFixed(1)}${s.firstPlaces > 0 ? ` · 🥇 ×${s.firstPlaces}` : ''} · ${t.recap.level} ${s.averageLevel.toFixed(1)}`);
		favorites = favoritesLine('✨', s.topTraits, names.trait);
	}

	const streak = stats.longestWinStreak >= 2 ? t.recap.streak(stats.longestWinStreak) : null;
	lines.push([streak, favorites].filter(part => part !== null).join(' · ') || null);
	// A "best month" that lost LP isn't one.
	if (period.kind === 'year' && stats.bestMonth && stats.bestMonth.lpGain > 0) {
		lines.push(`${t.recap.bestMonth} — ${t.monthNames[stats.bestMonth.month - 1]} (${formatSignedLP(t, stats.bestMonth.lpGain)})`);
	}

	return {
		name: isUnrankedQueue(recap.queueType)
			? `${medalOf(index)} ${riotIdOf(player)}`
			: `${medalOf(index)} ${riotIdOf(player)} · ${lpTrendEmoji(stats.totalLPGain)} ${formatSignedLP(t, stats.totalLPGain)}`,
		value: clampFieldValue(lines.filter(line => line !== null).join('\n')),
		inline: false,
	};
};

export const buildPeriodRecapEmbeds = (recaps: PeriodQueueRecap[], period: RecapPeriod, lang: string, names: RecapNames = RAW_NAMES): EmbedBuilder[] => {
	const t = getTranslations(lang);
	return recaps
		.filter(recap => recap.entries.length > 0)
		.flatMap(recap => pagedEmbeds(
			period.kind === 'month'
				? `${t.monthlyRecapTitles[recap.queueType]} — ${t.monthNames[period.month - 1]} ${period.year}`
				: `${t.yearlyRecapTitles[recap.queueType]} — ${period.year}`,
			recap.queueType,
			periodAwards(t, recap, period, names),
			recap.entries.map((_, index) => periodPlayerField(t, recap, index, period, names)),
		));
};

export const sendPeriodRecap = async (channel: SendableChannels, recaps: PeriodQueueRecap[], period: RecapPeriod, lang: string): Promise<void> => {
	const embeds = buildPeriodRecapEmbeds(recaps, period, lang, await loadNames(lang));
	await sendEmbeds(channel, embeds);
};
