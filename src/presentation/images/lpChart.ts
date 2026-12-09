// The LP curve of a player's profile: dark theme, drawn locally from the saved games.
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import logger from '../../logger/logger';
import type { ChartPoint } from '../../tracking/leaderboardData';
import { TIER_ORDER } from '../../tracking/util';
import { ensureFonts, fontStack, TEXT_FONT } from './fonts';

export const CHART_WIDTH = 960;
export const CHART_HEIGHT = 420;

const BACKGROUND = '#0f1722';
const GRID = 'rgba(255, 255, 255, 0.08)';
const LABEL = '#8b98a9';
const MARGIN = { left: 96, right: 28, top: 28, bottom: 44 };
const DIVISIONS = ['IV', 'III', 'II', 'I'];

const hex = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;

export interface LpChartInput {
	segments: ChartPoint[][];
	// The window shown on the x axis (the whole period, even where nothing was played).
	from: number;
	to: number;
	accent: number;
	tierName: (tier: string) => string;
	locale: string;
}

// "Or II" for the start of a division, "Maître+ 100 LP" above 2800.
export const gridLabel = (value: number, tierName: (tier: string) => string): string => {
	if (value >= 2800) return `${tierName('MASTER')}+ ${value - 2800} LP`;
	const tier = TIER_ORDER[Math.floor(value / 400)];
	return `${tierName(tier)} ${DIVISIONS[Math.floor((value % 400) / 100)]}`;
};

// A step (100, 200, 400…) that keeps the number of grid lines readable.
export const gridStep = (range: number, maxLines = 6): number => {
	let step = 100;
	while (range / step > maxLines) step *= 2;
	return step;
};

const roundedPath = (ctx: SKRSContext2D, points: Array<{ x: number; y: number }>): void => {
	ctx.beginPath();
	points.forEach(({ x, y }, index) => index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
};

/** The PNG of the chart, or null when there is nothing to draw or drawing failed. */
export const renderLpChart = async ({ segments, from, to, accent, tierName, locale }: LpChartInput): Promise<Buffer | null> => {
	const all = segments.flat();
	if (all.length < 2 || to <= from) return null;
	try {
		ensureFonts();
		const canvas = createCanvas(CHART_WIDTH, CHART_HEIGHT);
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = BACKGROUND;
		ctx.fillRect(0, 0, CHART_WIDTH, CHART_HEIGHT);

		const plot = { x: MARGIN.left, y: MARGIN.top, width: CHART_WIDTH - MARGIN.left - MARGIN.right, height: CHART_HEIGHT - MARGIN.top - MARGIN.bottom };
		const values = all.map(point => point.value);
		const step = gridStep(Math.max(...values) - Math.min(...values) + 100);
		// Padded to the grid, never flat.
		const min = Math.floor((Math.min(...values) - 30) / step) * step;
		const max = Math.max(Math.ceil((Math.max(...values) + 30) / step) * step, min + step);
		const xOf = (at: number): number => plot.x + (Math.min(Math.max(at, from), to) - from) / (to - from) * plot.width;
		const yOf = (value: number): number => plot.y + plot.height - (value - min) / (max - min) * plot.height;

		// Horizontal grid, labelled with the divisions.
		ctx.font = `400 15px ${fontStack(TEXT_FONT)}`;
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'right';
		for (let value = min; value <= max; value += step) {
			const y = yOf(value);
			ctx.strokeStyle = GRID;
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(plot.x, y);
			ctx.lineTo(plot.x + plot.width, y);
			ctx.stroke();
			ctx.fillStyle = LABEL;
			ctx.fillText(gridLabel(value, tierName), plot.x - 12, y);
		}

		// Vertical ticks: the dates.
		const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		for (let tick = 0; tick <= 5; tick++) {
			const at = from + (to - from) * tick / 5;
			const x = xOf(at);
			ctx.strokeStyle = GRID;
			ctx.beginPath();
			ctx.moveTo(x, plot.y);
			ctx.lineTo(x, plot.y + plot.height);
			ctx.stroke();
			ctx.fillStyle = LABEL;
			ctx.textAlign = tick === 0 ? 'left' : tick === 5 ? 'right' : 'center';
			ctx.fillText(dayFormat.format(at), x, plot.y + plot.height + 14);
		}

		const color = hex(accent);
		for (const segment of segments) {
			const pixels = segment.map(point => ({ x: xOf(point.at), y: yOf(point.value) }));
			if (pixels.length === 0) continue;
			if (pixels.length > 1) {
				// Soft fill under the curve.
				const fill = ctx.createLinearGradient(0, plot.y, 0, plot.y + plot.height);
				fill.addColorStop(0, `${color}55`);
				fill.addColorStop(1, `${color}00`);
				roundedPath(ctx, pixels);
				ctx.lineTo(pixels[pixels.length - 1].x, plot.y + plot.height);
				ctx.lineTo(pixels[0].x, plot.y + plot.height);
				ctx.closePath();
				ctx.fillStyle = fill;
				ctx.fill();

				roundedPath(ctx, pixels);
				ctx.strokeStyle = color;
				ctx.lineWidth = 3;
				ctx.lineJoin = 'round';
				ctx.lineCap = 'round';
				ctx.stroke();
			}
			// A dot per game; the last point is the most recent rank.
			ctx.fillStyle = color;
			for (const { x, y } of pixels) {
				ctx.beginPath();
				ctx.arc(x, y, 3.5, 0, Math.PI * 2);
				ctx.fill();
			}
		}
		return await canvas.encode('png');
	} catch (error) {
		logger.warn('⚠️ Could not draw the LP chart, showing the profile without it.', error);
		return null;
	}
};
