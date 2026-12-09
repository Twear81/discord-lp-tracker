// The banner of the yearly recap: navy and gold, drawn locally.
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import logger from '../../logger/logger';
import { HEXTECH } from '../colors';
import { ensureFonts, fontStack, TEXT_FONT, TITLE_FONT } from './fonts';

export const BANNER_WIDTH = 1200;
export const BANNER_HEIGHT = 360;

const hex = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;

// Text with extra space between letters (the canvas has no reliable letter-spacing).
const spacedText = (ctx: SKRSContext2D, value: string, centerX: number, y: number, spacing: number): void => {
	const letters = [...value];
	const widths = letters.map(letter => ctx.measureText(letter).width);
	const total = widths.reduce((sum, width) => sum + width, 0) + spacing * (letters.length - 1);
	let x = centerX - total / 2;
	const align = ctx.textAlign;
	ctx.textAlign = 'left';
	letters.forEach((letter, index) => {
		ctx.fillText(letter, x, y);
		x += widths[index] + spacing;
	});
	ctx.textAlign = align;
};

// A diamond ornament, centered on (x, y).
const diamond = (ctx: SKRSContext2D, x: number, y: number, size: number): void => {
	ctx.beginPath();
	ctx.moveTo(x, y - size);
	ctx.lineTo(x + size, y);
	ctx.lineTo(x, y + size);
	ctx.lineTo(x - size, y);
	ctx.closePath();
	ctx.fill();
};

export interface YearBannerInput {
	year: number;
	// "SOLO/DUO"
	queueLabel: string;
	// "RÉCAP ANNUEL"
	subtitle: string;
}

/**
 * The PNG of the banner, or null if it could not be drawn (the recap then
 * goes out without it).
 */
export const renderYearBanner = async ({ year, queueLabel, subtitle }: YearBannerInput): Promise<Buffer | null> => {
	try {
		ensureFonts();
		const canvas = createCanvas(BANNER_WIDTH, BANNER_HEIGHT);
		const ctx = canvas.getContext('2d');
		const cx = BANNER_WIDTH / 2;

		// Navy background with a soft glow behind the year.
		const background = ctx.createLinearGradient(0, 0, 0, BANNER_HEIGHT);
		background.addColorStop(0, hex(HEXTECH.navyLight));
		background.addColorStop(1, hex(HEXTECH.navy));
		ctx.fillStyle = background;
		ctx.fillRect(0, 0, BANNER_WIDTH, BANNER_HEIGHT);
		const glow = ctx.createRadialGradient(cx, BANNER_HEIGHT / 2, 20, cx, BANNER_HEIGHT / 2, 480);
		glow.addColorStop(0, 'rgba(10, 200, 185, 0.22)');
		glow.addColorStop(1, 'rgba(10, 200, 185, 0)');
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, BANNER_WIDTH, BANNER_HEIGHT);

		// Fine diagonal lines.
		ctx.strokeStyle = 'rgba(200, 170, 110, 0.07)';
		ctx.lineWidth = 1;
		for (let x = -BANNER_HEIGHT; x < BANNER_WIDTH; x += 36) {
			ctx.beginPath();
			ctx.moveTo(x, BANNER_HEIGHT);
			ctx.lineTo(x + BANNER_HEIGHT, 0);
			ctx.stroke();
		}

		// Double gold frame.
		ctx.strokeStyle = hex(HEXTECH.gold);
		ctx.lineWidth = 3;
		ctx.strokeRect(14, 14, BANNER_WIDTH - 28, BANNER_HEIGHT - 28);
		ctx.strokeStyle = hex(HEXTECH.goldDark);
		ctx.lineWidth = 1.5;
		ctx.strokeRect(24, 24, BANNER_WIDTH - 48, BANNER_HEIGHT - 48);
		ctx.fillStyle = hex(HEXTECH.gold);
		for (const [x, y] of [[14, 14], [BANNER_WIDTH - 14, 14], [14, BANNER_HEIGHT - 14], [BANNER_WIDTH - 14, BANNER_HEIGHT - 14]]) diamond(ctx, x, y, 9);

		ctx.textAlign = 'center';
		ctx.textBaseline = 'alphabetic';

		// Subtitle.
		ctx.fillStyle = hex(HEXTECH.blue);
		ctx.font = `600 26px ${fontStack(TEXT_FONT)}`;
		spacedText(ctx, subtitle.toUpperCase(), cx, 90, 10);

		// The year, in a gold gradient.
		const gold = ctx.createLinearGradient(0, 120, 0, 250);
		gold.addColorStop(0, hex(HEXTECH.goldLight));
		gold.addColorStop(0.5, hex(HEXTECH.gold));
		gold.addColorStop(1, hex(HEXTECH.goldDark));
		ctx.fillStyle = gold;
		ctx.font = `700 150px ${fontStack(TITLE_FONT)}`;
		ctx.fillText(String(year), cx, 235);

		// Ornament and queue.
		ctx.fillStyle = hex(HEXTECH.gold);
		diamond(ctx, cx, 262, 6);
		ctx.fillRect(cx - 220, 261, 190, 2);
		ctx.fillRect(cx + 30, 261, 190, 2);
		ctx.fillStyle = hex(HEXTECH.goldLight);
		ctx.font = `600 30px ${fontStack(TEXT_FONT)}`;
		spacedText(ctx, queueLabel.toUpperCase(), cx, 315, 8);

		return await canvas.encode('png');
	} catch (error) {
		logger.warn('⚠️ Could not draw the yearly banner, sending the recap without it.', error);
		return null;
	}
};
