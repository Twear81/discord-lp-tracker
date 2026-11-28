import { ColorResolvable, EmbedBuilder, TextChannel } from 'discord.js';
import { PlayerLeagueGameInfo, PlayerTFTGameInfo } from '../riot';
import { GameQueueType } from './GameQueueType';
import { PlayerForQueueInfo, PlayerInfo, PlayerRecapInfo } from '../database/databaseHelper';
import { calculateLPDifference, getDisplayRank, getDurationString } from './util';
import logger from '../logger/logger';
import { GameTranslations, getTranslations } from '../translation/translation';
import type { PlayerRecapStats } from './periodRecap';
import { CommonRecapStats, CountedEntry, LeagueRecapStats, RecapPeriod, TFTRecapStats } from './recapStats';
import { getLatestDDragonVersion } from '../riot/ddragon';
import { EmbedField, paginateFields } from './embedPages';

// One accent color per queue type, shared by the daily/monthly recaps and /leaderboard.
export const QUEUE_COLORS: Record<GameQueueType, ColorResolvable> = {
	[GameQueueType.RANKED_SOLO_5x5]: "#0078D4",
	[GameQueueType.RANKED_FLEX_SR]: "#7247A4",
	[GameQueueType.RANKED_CLASH]: "#E74C3C",
	[GameQueueType.RANKED_5v5]: "#2ECC71",
	[GameQueueType.RANKED_TFT]: "#1DB954",
	[GameQueueType.RANKED_TFT_DOUBLE_UP]: "#FFC72C",
};


const embedHeaderLength = (embed: EmbedBuilder): number =>
	(embed.data.title?.length ?? 0) +
	(embed.data.description?.length ?? 0) +
	(embed.data.footer?.text.length ?? 0) +
	(embed.data.author?.name.length ?? 0);

// Sends one player per field under copies of the header built by
// `makeHeader`, one message per page so each stays within Discord's
// 25-field / 6000-character limits however many players there are.
const sendPagedFieldEmbeds = async (channel: TextChannel, makeHeader: () => EmbedBuilder, fields: EmbedField[]): Promise<void> => {
	const pages = paginateFields(fields, embedHeaderLength(makeHeader()));
	for (const page of pages) {
		await channel.send({ embeds: [makeHeader().addFields(page).setTimestamp()] });
	}
};

/**
 * Template unique pour les messages de fin de partie League of Legends.
 * Utilisé pour toutes les queues LoL classées : SoloQ, Flex, Clash, Ranked 5v5.
 */
export const sendLeagueGameResultMessage = async (channel: TextChannel, gameName: string, tagline: string, gameInfo: PlayerLeagueGameInfo, rank: string, tier: string, lpChange: number, updatedLP: number, region: string, gameIdWithRegion: string, customMessage: string | undefined, lang: string): Promise<void> => {
	const t = getTranslations(lang);

	const leagueQueueLabels: Record<GameQueueType, string> = {
		[GameQueueType.RANKED_SOLO_5x5]: t.queueTypeSolo,
		[GameQueueType.RANKED_FLEX_SR]: t.queueTypeFlex,
		[GameQueueType.RANKED_CLASH]: t.queueTypeClash,
		[GameQueueType.RANKED_5v5]: t.queueType5v5,
		[GameQueueType.RANKED_TFT]: t.queueTypeTFT,
		[GameQueueType.RANKED_TFT_DOUBLE_UP]: t.queueTypeTFTDouble,
	};

	const durationMinutes = gameInfo.gameDurationSeconds / 60;
	const csPerMin = gameInfo.totalCS / durationMinutes;
	const dmgPerMin = gameInfo.damage / durationMinutes;
	const visionPerMin = gameInfo.visionScore / durationMinutes;

	const displayRank = getDisplayRank(tier, rank);

	const currentGameId = gameIdWithRegion.split("_")[1];
	const matchUrl = `https://www.leagueofgraphs.com/match/${region.toLowerCase()}/${currentGameId}#participant${gameInfo.participantNumber}`;
	const dpmUrl = `https://dpm.lol/${encodeURI(gameName)}-${tagline}`;

	// The thumbnail is cosmetic: send the result even if DDragon is down.
	const latestVersion = await getLatestDDragonVersion().catch((error: unknown) => {
		logger.warn('⚠️ No DDragon version available, sending the result without a thumbnail.', error);
		return null;
	});

	const embed = new EmbedBuilder()
		.setColor(gameInfo.win ? '#00FF00' : '#FF0000')
		.setTitle(t.title)
		.setURL(matchUrl)
		.setAuthor({ name: `${gameName}#${tagline}`, url: dpmUrl })
		.setThumbnail(latestVersion ? `https://ddragon.leagueoflegends.com/cdn/${latestVersion}/img/champion/${gameInfo.championName}.png` : null)
		.setDescription(`**${t.lpChange(lpChange)} ${Math.abs(lpChange)} LP | Rank : ${tier}${displayRank} (${updatedLP} LP)**`)
		.addFields(
			{ name: t.kda, value: `${gameInfo.kills}/${gameInfo.deaths}/${gameInfo.assists}`, inline: true },
			{ name: t.time, value: getDurationString(gameInfo.gameDurationSeconds), inline: true },
			{ name: t.score, value: `${gameInfo.scoreRating.toFixed(2)}`, inline: true },
			{ name: t.csPerMin, value: csPerMin.toFixed(1), inline: true },
			{ name: t.pings, value: `${gameInfo.pings}`, inline: true },
			{ name: t.damage, value: `${(gameInfo.damage / 1000).toFixed(1)}K (${Math.round(dmgPerMin)}/min)`, inline: true },
			{ name: t.visionPerMin, value: visionPerMin.toFixed(2), inline: true },
			{ name: t.teamRank, value: gameInfo.teamRank, inline: true },
			{ name: t.queue, value: leagueQueueLabels[gameInfo.queueType] ?? t.queueTypeSolo, inline: true },
		)
		.setTimestamp();

	if (customMessage) {
		embed.addFields({ name: '\u200b', value: `*${customMessage}*` });
	}

	await channel.send({ embeds: [embed] });
}

export const sendTFTGameResultMessage = async (channel: TextChannel, gameName: string, tagline: string, tftGameInfo: PlayerTFTGameInfo, rank: string, tier: string, lpChange: number, updatedLP: number, region: string, gameIdWithRegion: string, customMessage: string | undefined, lang: string): Promise<void> => {
	const t = getTranslations(lang);

	const formattedDuration = getDurationString(tftGameInfo.gameDurationSeconds);
	const displayRank = getDisplayRank(tier, rank);

	const currentGameId = gameIdWithRegion.split("_")[1];
	const matchUrl = `https://www.leagueofgraphs.com/tft/match/${region.toLowerCase()}/${currentGameId}`;
	const lolChessUrl = `https://lolchess.gg/profile/${region.toLowerCase()}/${encodeURI(gameName)}-${tagline}`;

	const tftColor = tftGameInfo.placement === 1 ? '#FFD700' :
		tftGameInfo.placement <= 4 ? '#1DB954' : // Top 4
			'#FF0000'; // Bottom 4

	const embed = new EmbedBuilder()
		.setColor(tftColor)
		.setTitle(t.title)
		.setURL(matchUrl)
		.setAuthor({ name: `${gameName}#${tagline}`, url: lolChessUrl })
		.setThumbnail(tftGameInfo.littleLegendIconUrl || null)
		.setDescription(`**${t.lpChange(lpChange)} ${Math.abs(lpChange)} LP | Rank : ${tier}${displayRank} (${updatedLP} LP)**`)
		.addFields(
			{ name: t.placement, value: `${getPlacementBadge(tftGameInfo.placement)} ${tftGameInfo.placement}${getOrdinalSuffix(tftGameInfo.placement, lang)}`, inline: true },
			{ name: t.level, value: `${tftGameInfo.level}`, inline: true },
			{ name: t.round, value: `${tftGameInfo.roundEliminated}`, inline: true },
			{ name: t.time, value: formattedDuration, inline: true },
			{ name: t.eliminated, value: `${tftGameInfo.playersEliminated}`, inline: true },
			{ name: t.goldLeft, value: `${tftGameInfo.goldLeft} 🪙`, inline: true },
		);

	if (tftGameInfo.mainTraits && tftGameInfo.mainTraits.length > 0) {
		embed.addFields({
			name: t.mainTraits,
			value: `**${tftGameInfo.mainTraits.join(', ')}**`,
			inline: true
		});
	}

	embed.addFields(
		{ name: t.damage, value: `${tftGameInfo.totalDamageToPlayers}`, inline: true },
		{ name: t.queue, value: tftGameInfo.queueType === GameQueueType.RANKED_TFT_DOUBLE_UP ? t.queueTypeTFTDouble : t.queueTypeTFT, inline: true }
	);

	embed.setTimestamp();

	if (customMessage) {
		embed.addFields({ name: '\u200b', value: `*${customMessage}*` });
	}

	await channel.send({ embeds: [embed] });
}

export const sendRecapMessage = async (channel: TextChannel, playerRecapInfos: PlayerRecapInfo[], queueType: GameQueueType, lang: string): Promise<void> => {
	if (playerRecapInfos.length === 0) {
		logger.info("No player did a game during this last 24 hours.");
		return;
	}

	const t = getTranslations(lang);

	const queueTitle = t.recapTitles[queueType];
	const recapColor = QUEUE_COLORS[queueType];

	const makeHeader = () => new EmbedBuilder()
		.setTitle(queueTitle)
		.setColor(recapColor);

	const fields: EmbedField[] = playerRecapInfos.map(currentPlayerRecap => {
		const { currentTier, currentRank, lastDayTier, lastDayRank, lastDayWin, lastDayLose, lastDayLP, currentLP } = currentPlayerRecap.playerQueue;
		const { gameName, tagLine } = currentPlayerRecap.player;

		const lpChange = currentPlayerRecap.lpChange;

		const lpEmoji = lpChange > 0 ? '📈' : lpChange < 0 ? '📉' : '➡️';
		const lpChangeText = `${lpChange > 0 ? '+' : ''}${lpChange} ${t.league}`;

		const displayCurrentRank = getDisplayRank(currentTier!, currentRank!);

		const winsLossesLine = `🏆 ${t.wins}: **${lastDayWin}** | ❌ ${t.losses}: **${lastDayLose}**`;
		const startOfDay = lastDayTier !== null && lastDayRank !== null && lastDayLP !== null
			? `${lastDayTier}${getDisplayRank(lastDayTier, lastDayRank)} ${lastDayLP} ${t.league}`
			: t.unranked;
		const rankProgressionLine = `**${startOfDay}** ➡️ **${currentTier}${displayCurrentRank} ${currentLP} ${t.league}**`;

		return {
			name: `${gameName}#${tagLine} - ${lpEmoji} ${lpChangeText}`,
			value: `${winsLossesLine}\n${rankProgressionLine}`,
			inline: false,
		};
	});

	await sendPagedFieldEmbeds(channel, makeHeader, fields);
}

export const generatePlayerRecapInfo = (players: PlayerInfo[], playersQueue: PlayerForQueueInfo[]): PlayerRecapInfo[] => {
	// Keep the players who played today and have a current rank. The
	// start-of-day rank may be missing (placements finished today): the
	// recap then shows "Unranked -> rank" with no LP change.
	const completePlayers = playersQueue.filter(playerQueue =>
		playerQueue.lastDayWin !== null &&
		playerQueue.lastDayLose !== null &&
		playerQueue.currentRank !== null &&
		playerQueue.currentTier !== null &&
		playerQueue.currentLP !== null
	);

	// Map playerInfo to PlayerRecapInfo, skipping queue rows whose Player no
	// longer exists (the non-null assertion used to crash the recap send).
	const playerRecaps = completePlayers.flatMap<PlayerRecapInfo>(playerQueueToMap => {
		const player = players.find((value: PlayerInfo) => value.id === playerQueueToMap.playerId);
		if (!player) {
			logger.warn(`No Player row for playerId ${playerQueueToMap.playerId}, skipping its recap entry.`);
			return [];
		}
		const { lastDayRank, lastDayTier, lastDayLP } = playerQueueToMap;
		const hasStartOfDayRank = lastDayRank !== null && lastDayTier !== null && lastDayLP !== null;
		return [{
			player,
			playerQueue: playerQueueToMap,
			lpChange: hasStartOfDayRank
				? calculateLPDifference(lastDayRank, playerQueueToMap.currentRank!, lastDayTier, playerQueueToMap.currentTier!, lastDayLP, playerQueueToMap.currentLP!)
				: 0,
		}];
	});

	const sortedPlayerRecaps = playerRecaps.sort((a, b) => b.lpChange - a.lpChange);
	return sortedPlayerRecaps;
}

const getOrdinalSuffix = (placement: number, lang: string): string => {
	if (lang === "fr") {
		return placement === 1 ? "er" : "e";
	} else {
		const j = placement % 10, k = placement % 100;
		if (j === 1 && k !== 11) return "st";
		if (j === 2 && k !== 12) return "nd";
		if (j === 3 && k !== 13) return "rd";
		return "th";
	}
};

const getPlacementBadge = (place: number): string => {
	switch (place) {
		case 1: return "🥇";
		case 2: return "🥈";
		case 3: return "🥉";
		case 4: return "🏅";
		default: return "❌";
	}
};

// Discord rejects a field value longer than 1024 characters.
const MAX_FIELD_VALUE_LENGTH = 1024;
const clampFieldValue = (value: string): string =>
	value.length <= MAX_FIELD_VALUE_LENGTH ? value : `${value.slice(0, MAX_FIELD_VALUE_LENGTH - 1)}…`;

const makePeriodRecapHeader = (t: GameTranslations, period: RecapPeriod, queueType: GameQueueType) => () => new EmbedBuilder()
	.setTitle(period.kind === 'month'
		? `${t.monthlyRecapTitles[queueType]} - ${t.monthNames[period.month - 1]} ${period.year}`
		: `${t.yearlyRecapTitles[queueType]} - ${period.year}`)
	.setColor(QUEUE_COLORS[queueType])
	.setDescription(period.kind === 'month' ? t.monthlyStats : t.yearlyStats);

const formatSignedLP = (t: GameTranslations, lp: number): string => `${lp > 0 ? '+' : ''}${lp} ${t.league}`;

const periodRecapFieldName = (t: GameTranslations, player: PlayerInfo, totalLPGain: number): string => {
	const lpEmoji = totalLPGain > 0 ? '📈' : totalLPGain < 0 ? '📉' : '➡️';
	return `${player.gameName}#${player.tagLine} - ${lpEmoji} ${formatSignedLP(t, totalLPGain)}`;
};

const commonRecapLines = (t: GameTranslations, stats: CommonRecapStats): string[] => {
	const hoursPlayed = Math.floor(stats.totalTimePlayed / 3600);
	const minutesPlayed = Math.floor((stats.totalTimePlayed % 3600) / 60);
	return [
		`🏆 ${t.wins}: **${stats.wins}** | ❌ ${t.losses}: **${stats.losses}**`,
		`🎮 ${t.games}: **${stats.totalGames}** | ${t.time}: **${hoursPlayed}h ${minutesPlayed}min** | 📊 ${t.winrate}: **${stats.winrate.toFixed(1)}%**`,
	];
};

// Extra lines only shown in the yearly recap.
const yearlyHighlightLines = (t: GameTranslations, stats: CommonRecapStats, favorites: { label: string; entries: CountedEntry[] }): string[] => {
	const lines: string[] = [];
	if (stats.peakRank) {
		const { tier, rank, leaguePoints } = stats.peakRank;
		lines.push(`${t.peakRank}: **${tier}${getDisplayRank(tier, rank)} ${leaguePoints} ${t.league}**`);
	}
	lines.push(`${t.winStreak}: **${stats.longestWinStreak}**`);
	if (stats.bestMonth) {
		lines.push(`${t.bestMonth}: **${t.monthNames[stats.bestMonth.month - 1]}** (${formatSignedLP(t, stats.bestMonth.lpGain)})`);
	}
	if (favorites.entries.length > 0) {
		const list = favorites.entries.map(entry => `${entry.name} (${entry.games}, ${entry.winrate.toFixed(0)}%)`).join(', ');
		lines.push(`${favorites.label}: **${list}**`);
	}
	return lines;
};

export const sendLeagueRecapMessage = async (channel: TextChannel, entries: PlayerRecapStats<LeagueRecapStats>[], period: RecapPeriod, queueType: GameQueueType, lang: string): Promise<void> => {
	const t = getTranslations(lang);

	const fields: EmbedField[] = entries.map(({ player, stats }) => {
		const lines = [
			...commonRecapLines(t, stats),
			`⚔️ KDA: **${stats.averageKDA.kills.toFixed(1)}/${stats.averageKDA.deaths.toFixed(1)}/${stats.averageKDA.assists.toFixed(1)}** | 🎯 Score: **${stats.averageScore.toFixed(1)}**`,
			...(stats.averageTeamRankLabel ? [`${t.avgTeamRank}: **${stats.averageTeamRankLabel} (${stats.averageTeamRank?.toFixed(1)})**`] : []),
			`${t.damage}: **${(stats.averageDamage / 1000).toFixed(1)}K/game**`,
			`${t.totalCs}: **${stats.totalCS.toFixed(0)}** (${stats.averageCSPerMin.toFixed(1)}/min)`,
			`${t.pings}: **${stats.totalPing.toFixed(0)}**`,
			`${t.visionPerMin}: **${stats.averageVisionPerMin.toFixed(2)}**`,
			...(period.kind === 'year' ? yearlyHighlightLines(t, stats, { label: t.topChampions, entries: stats.topChampions }) : []),
		];
		return { name: periodRecapFieldName(t, player, stats.totalLPGain), value: clampFieldValue(lines.join('\n')), inline: false };
	});

	await sendPagedFieldEmbeds(channel, makePeriodRecapHeader(t, period, queueType), fields);
};

export const sendTFTRecapMessage = async (channel: TextChannel, entries: PlayerRecapStats<TFTRecapStats>[], period: RecapPeriod, queueType: GameQueueType, lang: string): Promise<void> => {
	const t = getTranslations(lang);

	const fields: EmbedField[] = entries.map(({ player, stats }) => {
		const lines = [
			...commonRecapLines(t, stats),
			`${t.avgPlacement}: **${stats.averagePlacement.toFixed(1)}**`,
			`${t.level}: **${stats.averageLevel.toFixed(1)}**`,
			...(period.kind === 'year'
				? [`${t.firstPlaces}: **${stats.firstPlaces}**`, ...yearlyHighlightLines(t, stats, { label: t.topTraits, entries: stats.topTraits })]
				: []),
		];
		return { name: periodRecapFieldName(t, player, stats.totalLPGain), value: clampFieldValue(lines.join('\n')), inline: false };
	});

	await sendPagedFieldEmbeds(channel, makePeriodRecapHeader(t, period, queueType), fields);
};
