// Discord's 4000 characters of text are per message, and a single text
// display holds 4000 at most: longer content is cut at line boundaries (a
// single over-long line is cut hard) and never truncated.
export const MAX_TEXT_DISPLAY_CHARS = 3000;

export const splitLongText = (content: string, max = MAX_TEXT_DISPLAY_CHARS): string[] => {
	const pieces = content.split('\n').flatMap(line => line.length <= max ? [line] : (line.match(new RegExp(`[^]{1,${max}}`, 'g')) ?? []));
	const parts: string[] = [];
	let current = '';
	for (const piece of pieces) {
		const candidate = current === '' ? piece : `${current}\n${piece}`;
		if (current !== '' && candidate.length > max) {
			parts.push(current);
			current = piece;
		} else {
			current = candidate;
		}
	}
	if (current !== '') parts.push(current);
	return parts;
};
