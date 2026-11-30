import type { GameQueueType } from '../tracking/GameQueueType';

export interface ServerInfo {
	id: string;
	channelId: string;
	flexToggle: boolean;
	tftToggle: boolean;
	inhouseToggle: boolean;
	lang: string;
}

export interface Account {
	id: number;
	puuid: string;
	tftPuuid: string;
	region: string;
	gameName: string;
	tagLine: string;
	lastLeagueMatchId: string | null;
	lastTftMatchId: string | null;
}

export interface RankValue {
	tier: string;
	rank: string;
	leaguePoints: number;
}

export interface QueueRank {
	accountId: number;
	queueType: GameQueueType;
	currentTier: string | null;
	currentRank: string | null;
	currentLP: number | null;
	oldTier: string | null;
	oldRank: string | null;
	oldLP: number | null;
	dayWins: number;
	dayLosses: number;
	dayStartTier: string | null;
	dayStartRank: string | null;
	dayStartLP: number | null;
	dayStartAt: number | null;
}

// Rank before / after a game, saved with it.
interface GameRankColumns {
	lpGain: number | null;
	tierBefore: string | null;
	rankBefore: string | null;
	lpBefore: number | null;
	tierAfter: string | null;
	rankAfter: string | null;
	lpAfter: number | null;
}

export interface LeagueGameRow extends GameRankColumns {
	id: number;
	accountId: number;
	matchId: string;
	queueType: string;
	gameEndTimestamp: number;
	gameDurationSeconds: number;
	win: boolean;
	kills: number;
	deaths: number;
	assists: number;
	totalCS: number;
	damage: number;
	visionScore: number;
	pings: number;
	scoreRating: number;
	teamRankPosition: number | null;
	championName: string;
	championId: number;
}

export interface TFTGameRow extends GameRankColumns {
	id: number;
	accountId: number;
	matchId: string;
	queueType: string;
	gameEndTimestamp: number;
	gameDurationSeconds: number;
	win: boolean;
	placement: number;
	level: number;
	roundEliminated: string;
	playersEliminated: number;
	totalDamageToPlayers: number;
	goldLeft: number;
	mainTraits: string | null;
}
