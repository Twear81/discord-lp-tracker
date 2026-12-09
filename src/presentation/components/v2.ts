// Small helpers over the discord.js Components V2 builders, so the message
// builders read as layouts instead of builder chains.
import {
	ActionRowBuilder,
	AttachmentBuilder,
	ButtonBuilder,
	ButtonStyle,
	ContainerBuilder,
	type ContainerComponentBuilder,
	MediaGalleryBuilder,
	MediaGalleryItemBuilder,
	MessageFlags,
	SectionBuilder,
	SeparatorBuilder,
	SeparatorSpacingSize,
	TextDisplayBuilder,
	ThumbnailBuilder,
} from 'discord.js';
import { clampText, V2_LIMITS } from './limits';
import { splitLongText } from './split';

export type Child = ContainerComponentBuilder;

// What goes into a channel.send / interaction reply of a V2 message.
export interface MessageView {
	components: Array<ContainerBuilder | ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<never>>;
	files: AttachmentBuilder[];
}

type Line = string | null | undefined | false;

const joinLines = (lines: Line[]): string => lines.filter((line): line is string => typeof line === 'string' && line !== '').join('\n');

// A text display of the given lines (empty ones are skipped). Null when
// nothing is left: Discord rejects an empty text display.
export const text = (...lines: Line[]): TextDisplayBuilder | null => {
	const content = joinLines(lines);
	return content === '' ? null : new TextDisplayBuilder().setContent(content);
};

// Like `text`, for content that can grow with the data (a list of players…):
// a text display holds 4000 characters at most, so a long one becomes several.
export const textParts = (...lines: Line[]): TextDisplayBuilder[] => {
	const content = joinLines(lines);
	return content === '' ? [] : splitLongText(content).map(part => new TextDisplayBuilder().setContent(part));
};

export const divider = (): SeparatorBuilder => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

// Invisible vertical space.
export const spacer = (): SeparatorBuilder => new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small);

// Text with a small image on its right; plain text when there is no image
// (a missing asset must never cost the message).
export const textWithThumbnail = (content: string, thumbnailUrl: string | null | undefined, description?: string): Child => {
	if (!thumbnailUrl) return new TextDisplayBuilder().setContent(content);
	const thumbnail = new ThumbnailBuilder().setURL(thumbnailUrl);
	if (description) thumbnail.setDescription(clampText(description, V2_LIMITS.thumbnailDescription));
	return new SectionBuilder()
		.addTextDisplayComponents(new TextDisplayBuilder().setContent(content))
		.setThumbnailAccessory(thumbnail);
};

// A full-width image (an attachment://name.png or an URL).
export const image = (url: string, description?: string): MediaGalleryBuilder => {
	const item = new MediaGalleryItemBuilder().setURL(url);
	if (description) item.setDescription(clampText(description, V2_LIMITS.thumbnailDescription));
	return new MediaGalleryBuilder().addItems(item);
};

export interface LinkSpec {
	label: string;
	url: string;
}

// A row of Link buttons (no custom id, no interaction to handle).
export const linkRow = (...links: Array<LinkSpec | null | undefined>): ActionRowBuilder<ButtonBuilder> | null => {
	const buttons = links
		.filter((link): link is LinkSpec => !!link && link.url.length <= V2_LIMITS.linkUrl)
		.slice(0, 5)
		.map(({ label, url }) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(clampText(label, V2_LIMITS.buttonLabel)).setURL(url));
	return buttons.length > 0 ? new ActionRowBuilder<ButtonBuilder>().addComponents(buttons) : null;
};

export const pngAttachment = (data: Buffer, name: string): AttachmentBuilder => new AttachmentBuilder(data, { name });

export const attachmentUrl = (name: string): string => `attachment://${name}`;

export const V2_FLAGS = MessageFlags.IsComponentsV2;

// Drops the nulls of an optional-children list.
export const compact = <T>(items: Array<T | null | undefined | false>): T[] => items.filter((item): item is T => !!item);

// A container holding `children` (nulls skipped).
export const containerOf = (accent: number, children: Array<Child | null | undefined | false>): ContainerBuilder => {
	const container = new ContainerBuilder().setAccentColor(accent);
	container.spliceComponents(0, 0, ...compact(children));
	return container;
};
