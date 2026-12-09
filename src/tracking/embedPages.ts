// Discord embed limits, for the few classic embeds left (/list, /help…): the
// notifications, recaps and leaderboard are Components V2 (presentation/components).
export const EMBED_LIMITS = {
	description: 4096,
} as const;

/**
 * Joins `lines` with `separator` into as few strings as possible, each at
 * most `maxChars` long — for embeds that list players in their description.
 */
export const paginateLines = (lines: string[], separator: string, maxChars: number): string[] => {
	const pages: string[] = [];
	let page = '';

	for (const line of lines) {
		const candidate = page === '' ? line : `${page}${separator}${line}`;
		if (page !== '' && candidate.length > maxChars) {
			pages.push(page);
			page = line;
		} else {
			page = candidate;
		}
	}
	if (page !== '') {
		pages.push(page);
	}
	return pages;
};
