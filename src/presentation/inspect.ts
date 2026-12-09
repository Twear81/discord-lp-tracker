// Reads a built message back: used by the tests and by the payload exporter.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MessageFlags } from 'discord.js';
import { measure, type Measure } from './components/limits';
import type { MessageView } from './components/v2';

// The JSON Discord receives (paste it in a Components V2 editor to preview).
export const viewPayload = (view: MessageView) => ({
	flags: MessageFlags.IsComponentsV2,
	components: view.components.map(component => component.toJSON()),
});

// Every text of the message, in reading order.
export const viewTexts = (view: MessageView): string[] => {
	const texts: string[] = [];
	const walk = (node: unknown): void => {
		if (Array.isArray(node)) return node.forEach(walk);
		if (node === null || typeof node !== 'object') return;
		const { type, content, components, accessory } = node as { type?: number; content?: string; components?: unknown; accessory?: unknown };
		if (type === 10 && content !== undefined) texts.push(content);
		walk(components);
		walk(accessory);
	};
	walk(view.components.map(component => component.toJSON()));
	return texts;
};

export const viewText = (view: MessageView): string => viewTexts(view).join('\n---\n');

export const viewMeasure = (view: MessageView): Measure => measure(view.components.map(component => component.toJSON()));

// The (label, url) of every link button.
export const viewLinks = (view: MessageView): Array<{ label: string; url: string }> => {
	const links: Array<{ label: string; url: string }> = [];
	const walk = (node: unknown): void => {
		if (Array.isArray(node)) return node.forEach(walk);
		if (node === null || typeof node !== 'object') return;
		const { type, label, url, components, accessory } = node as { type?: number; label?: string; url?: string; components?: unknown; accessory?: unknown };
		if (type === 2 && url) links.push({ label: label ?? '', url });
		walk(components);
		walk(accessory);
	};
	walk(view.components.map(component => component.toJSON()));
	return links;
};

export const viewAccent = (view: MessageView): number | undefined =>
	(view.components[0]?.toJSON() as { accent_color?: number }).accent_color;

// `EXPORT_EXAMPLES=1 npx vitest run` writes the messages the tests build to
// docs/examples (JSON payloads, PNG images), as samples to preview.
export const EXPORTING_EXAMPLES = process.env.EXPORT_EXAMPLES === '1';
const EXAMPLES_DIR = path.resolve(__dirname, '../../docs/examples');

export const exportExample = (name: string, views: MessageView[]): void => {
	mkdirSync(EXAMPLES_DIR, { recursive: true });
	writeFileSync(path.join(EXAMPLES_DIR, `${name}.json`), `${JSON.stringify(views.map(viewPayload), null, 2)}\n`);
};

export const exportImage = (name: string, png: Buffer | null): void => {
	if (!png) return;
	mkdirSync(EXAMPLES_DIR, { recursive: true });
	writeFileSync(path.join(EXAMPLES_DIR, name), png);
};
