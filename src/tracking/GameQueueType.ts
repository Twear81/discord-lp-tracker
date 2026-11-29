export enum GameQueueType {
	RANKED_FLEX_SR = "RANKED_FLEX_SR", // id 440
	RANKED_SOLO_5x5 = "RANKED_SOLO_5x5", // id 420
	RANKED_CLASH = "RANKED_CLASH", // id 700
	RANKED_5v5 = "RANKED_5v5", // id 710
	RANKED_TFT = "RANKED_TFT", // id 1100
	RANKED_TFT_DOUBLE_UP = "RANKED_TFT_DOUBLE_UP", // id 1160
}

export const LEAGUE_QUEUES: readonly GameQueueType[] = [GameQueueType.RANKED_SOLO_5x5, GameQueueType.RANKED_FLEX_SR, GameQueueType.RANKED_CLASH, GameQueueType.RANKED_5v5];
export const TFT_QUEUES: readonly GameQueueType[] = [GameQueueType.RANKED_TFT, GameQueueType.RANKED_TFT_DOUBLE_UP];

export const isGameQueueType = (value: string): value is GameQueueType =>
	Object.values<string>(GameQueueType).includes(value);

export const isTftQueue = (queueType: GameQueueType): boolean => TFT_QUEUES.includes(queueType);

// Whether `server` wants this queue: SoloQ, Clash and Ranked 5v5 always; Flex
// and TFT (both TFT queues) follow the server toggles.
export const isQueueEnabledOnServer = (server: { flexToggle: boolean; tftToggle: boolean }, queueType: GameQueueType): boolean => {
	if (queueType === GameQueueType.RANKED_FLEX_SR) return server.flexToggle;
	if (isTftQueue(queueType)) return server.tftToggle;
	return true;
};