// Environment bootstrap. Imported first by the entry point so every module
// below (logger, Riot clients, Discord client) sees the variables when it is
// evaluated. Must not import any application module.

// .env is optional: the variables can also come from the host (AMP, Docker…).
try {
	process.loadEnvFile();
} catch (error) {
	if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
		throw error;
	}
}

// Crons and the recap window (isTimestampInRecapRange) use local time. Pin it
// so the 6:33 recap doesn't depend on the host's timezone; set TZ to override.
process.env.TZ ||= 'Europe/Paris';

const REQUIRED_VARIABLES = ['DISCORD_TOKEN', 'DISCORD_CLIENTID', 'RIOT_API', 'RIOT_API_TFT'] as const;

const missing = REQUIRED_VARIABLES.filter(name => !process.env[name]);
if (missing.length > 0) {
	throw new Error(`Missing required environment variable(s): ${missing.join(', ')} (set them in .env or in the host environment).`);
}

export {};
