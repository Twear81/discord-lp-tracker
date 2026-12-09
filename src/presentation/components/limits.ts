// Components V2 limits (https://discord.com/developers/docs/components/reference)
// and the measure of a built component, so messages can be split before
// Discord rejects them.
export const V2_LIMITS = {
	// Every component counts, nested ones included.
	components: 40,
	// Cumulated length of every text display of a message.
	textChars: 4000,
	attachments: 10,
	buttonLabel: 80,
	selectOptions: 25,
	selectOptionText: 100,
	selectPlaceholder: 150,
	thumbnailDescription: 1024,
	customId: 100,
	linkUrl: 512,
} as const;

export interface Measure {
	components: number;
	chars: number;
}

const TEXT_DISPLAY_TYPE = 10;

// Counts the components and the text of an API payload (builder.toJSON()).
export const measure = (node: unknown): Measure => {
	if (Array.isArray(node)) {
		return node.reduce<Measure>((total, child) => add(total, measure(child)), { components: 0, chars: 0 });
	}
	if (node === null || typeof node !== 'object') return { components: 0, chars: 0 };
	const { type, content, components, accessory } = node as { type?: number; content?: string; components?: unknown; accessory?: unknown };
	const own: Measure = typeof type === 'number'
		? { components: 1, chars: type === TEXT_DISPLAY_TYPE ? (content?.length ?? 0) : 0 }
		: { components: 0, chars: 0 };
	return add(add(own, measure(components)), measure(accessory));
};

export const add = (a: Measure, b: Measure): Measure => ({ components: a.components + b.components, chars: a.chars + b.chars });

// Truncates a label to Discord's limit (select options, buttons…). Only for
// interface chrome — never for statistics.
export const clampText = (value: string, max: number): string =>
	value.length <= max ? value : `${value.slice(0, max - 1)}…`;
