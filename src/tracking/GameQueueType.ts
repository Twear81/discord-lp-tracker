export enum GameQueueType {
	RANKED_FLEX_SR = "RANKED_FLEX_SR", // id 440
	RANKED_SOLO_5x5 = "RANKED_SOLO_5x5", // id 420
	RANKED_CLASH = "RANKED_CLASH", // id 700
	RANKED_5v5 = "RANKED_5v5", // id 710
	RANKED_TFT = "RANKED_TFT", // id 1100
	RANKED_TFT_DOUBLE_UP = "RANKED_TFT_DOUBLE_UP", // id 1160
	// Custom games created with a tournament code (id 3130), e.g. DPM
	// inhouses. No rank: only results and stats.
	INHOUSE = "INHOUSE",
}

// Ranked League queues (League-V4 gives a rank for each).
export const LEAGUE_QUEUES: readonly GameQueueType[] = [GameQueueType.RANKED_SOLO_5x5, GameQueueType.RANKED_FLEX_SR, GameQueueType.RANKED_CLASH, GameQueueType.RANKED_5v5];
// Every League queue the bot saves, unranked ones included.
export const ALL_LEAGUE_QUEUES: readonly GameQueueType[] = [...LEAGUE_QUEUES, GameQueueType.INHOUSE];
export const TFT_QUEUES: readonly GameQueueType[] = [GameQueueType.RANKED_TFT, GameQueueType.RANKED_TFT_DOUBLE_UP];

export const isGameQueueType = (value: string): value is GameQueueType =>
	Object.values<string>(GameQueueType).includes(value);

export const isTftQueue = (queueType: GameQueueType): boolean => TFT_QUEUES.includes(queueType);

// Queues without a Riot rank: no LP, no rank line, never in /leaderboard.
export const isUnrankedQueue = (queueType: GameQueueType): boolean => queueType === GameQueueType.INHOUSE;

// Whether `server` wants this queue: SoloQ, Clash and Ranked 5v5 always; Flex,
// TFT (both TFT queues) and Inhouse follow the server toggles.
export const isQueueEnabledOnServer = (server: { flexToggle: boolean; tftToggle: boolean; inhouseToggle: boolean }, queueType: GameQueueType): boolean => {
	if (queueType === GameQueueType.RANKED_FLEX_SR) return server.flexToggle;
	if (isTftQueue(queueType)) return server.tftToggle;
	if (queueType === GameQueueType.INHOUSE) return server.inhouseToggle;
	return true;
};