// Accent colors of the Components V2 containers (the bar on their left).
import { GameQueueType } from '../tracking/GameQueueType';

// Result colors, shared by the League and TFT notifications.
export const RESULT_COLORS = {
	win: 0x2ecc71,
	loss: 0xe74c3c,
	tftFirst: 0xffd700,
	tftTop4: 0x1db954,
} as const;

// Hextech palette: the yearly banner and recap.
export const HEXTECH = {
	navy: 0x0a1428,
	navyLight: 0x0f2a4a,
	gold: 0xc8aa6e,
	goldLight: 0xf0e6d2,
	goldDark: 0x785a28,
	blue: 0x0ac8b9,
} as const;

// One accent color per queue type.
export const QUEUE_COLORS: Record<GameQueueType, number> = {
	[GameQueueType.RANKED_SOLO_5x5]: 0x0078d4,
	[GameQueueType.RANKED_FLEX_SR]: 0x7247a4,
	[GameQueueType.RANKED_CLASH]: 0xe74c3c,
	[GameQueueType.RANKED_5v5]: 0x2ecc71,
	[GameQueueType.RANKED_TFT]: 0x1db954,
	[GameQueueType.RANKED_TFT_DOUBLE_UP]: 0xffc72c,
	[GameQueueType.INHOUSE]: 0xe67e22,
};

// Neutral accent for messages that belong to no queue (errors, empty states).
export const NEUTRAL_COLOR = 0x5865f2;
