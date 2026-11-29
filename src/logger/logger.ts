import { createLogger, format, transports } from 'winston';
import 'winston-daily-rotate-file'; // Required for the daily rotate transport
import { inspect } from 'util';

// --- File Transport Configuration ---
const fileRotateTransport = new transports.DailyRotateFile({
	filename: 'logs/%DATE%.log', // File name format: logs/YYYY-MM-DD.log
	datePattern: 'YYYY-MM-DD',
	maxFiles: '14d', // Keep log files for 14 days
	maxSize: '20m', // Maximum size of each log file (e.g., 20 megabytes)
	level: 'info', // Minimum level to log to the file (info, warn, error)
	format: format.combine(
		format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
		format.errors({ stack: true }), // Include full stack trace for errors
		format.json() // Use JSON format for easy parsing and analysis
	),
});

// --- Logger Instance Creation ---
const logger = createLogger({
	// Default level for all transports unless overridden
	level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
	// Keep the test output readable (and out of logs/).
	silent: process.env.VITEST === 'true',

	format: format.combine(
		format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
		format.errors({ stack: true }), // Apply globally for all transports
	),

	transports: [
		// 1. Console Transport (for real-time viewing)
		new transports.Console({
			format: format.combine(
				format.colorize(), // Add colors for better visibility in the console
				// Also print the stack and any extra metadata (e.g. the
				// `{ error, origin }` objects passed alongside a message), which
				// would otherwise only reach the log file.
				format.printf(({ timestamp, level, message, stack, ...meta }) => {
					let line = `${timestamp} [${level}]: ${message}`;
					if (stack) line += `\n${stack}`;
					// Object.entries skips winston's internal Symbol keys.
					const extra = Object.fromEntries(Object.entries(meta));
					if (Object.keys(extra).length > 0) line += ` ${inspect(extra, { depth: 4, breakLength: Infinity })}`;
					return line;
				})
			),
		}),

		// 2. Daily Rotating File Transport (for persistent history)
		fileRotateTransport,
	],
});

export default logger;