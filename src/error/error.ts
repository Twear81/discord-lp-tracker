export const ErrorTypes = {
	SERVER_NOT_INITIALIZE: 'SERVER_NOT_INITIALIZE',
	DATABASE_ALREADY_INSIDE: 'DATABASE_ALREADY_INSIDE',
	DATABASE_ERROR: 'DATABASE_ERROR',
	PLAYER_NOT_FOUND: 'PLAYER_NOT_FOUND',
	MANAGEDGAMEQUEUE_NOT_FOUND: 'MANAGEDGAMEQUEUE_NOT_FOUND',
	LASTMATCH_NOT_FOUND: 'LASTMATCH_NOT_FOUND',
	PLAYERRANKINFO_NOT_FOUND: 'PLAYERRANKINFO_NOT_FOUND',
	GAMEDETAIL_NOT_FOUND: 'GAMEDETAIL_NOT_FOUND',
	// The match exists but is not in a tracked queue (normals, ARAM, Hyper Roll…).
	UNTRACKED_QUEUE: 'UNTRACKED_QUEUE',
	// The server already tracks MAX_PLAYERS_PER_SERVER players.
	PLAYER_LIMIT_REACHED: 'PLAYER_LIMIT_REACHED',
} as const;

export type ErrorType = keyof typeof ErrorTypes;

export class AppError extends Error {
	public type: ErrorType;
	public timestamp: Date;

	constructor(type: ErrorType, message: string) {
		super(message);
		this.type = type;
		this.timestamp = new Date();
	}
}