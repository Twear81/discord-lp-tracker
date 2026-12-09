import { describe, expect, it } from 'vitest';
import { CHART_HEIGHT, CHART_WIDTH, gridLabel, gridStep, renderLpChart } from './lpChart';

const names = (tier: string) => ({ GOLD: 'Or', PLATINUM: 'Platine', MASTER: 'Maître' })[tier] ?? tier;
const DAY = 24 * 60 * 60 * 1000;

describe('gridLabel / gridStep', () => {
	it('names the division a grid line stands for', () => {
		expect(gridLabel(4 * 400, names)).toBe('Platine IV');
		expect(gridLabel(3 * 400 + 200, names)).toBe('Or II');
		expect(gridLabel(4 * 400 + 300, names)).toBe('Platine I');
		expect(gridLabel(2900, names)).toBe('Maître+ 100 LP');
	});

	it('keeps a readable number of lines', () => {
		expect(gridStep(250)).toBe(100);
		expect(gridStep(1000)).toBe(200);
		expect(gridStep(3000)).toBe(800);
	});
});

describe('renderLpChart', () => {
	const input = (segments: Array<Array<{ at: number; value: number }>>) => ({ segments, from: 0, to: 30 * DAY, accent: 0x0078d4, tierName: names, locale: 'fr-FR' });

	it('draws a PNG of the expected size', async () => {
		const png = await renderLpChart(input([[{ at: DAY, value: 1700 }, { at: 3 * DAY, value: 1730 }], [{ at: 10 * DAY, value: 1500 }, { at: 12 * DAY, value: 1560 }]]));
		expect(png).not.toBeNull();
		expect(png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
		expect(png!.readUInt32BE(16)).toBe(CHART_WIDTH);
		expect(png!.readUInt32BE(20)).toBe(CHART_HEIGHT);
	});

	it('draws nothing without at least two points', async () => {
		expect(await renderLpChart(input([]))).toBeNull();
		expect(await renderLpChart(input([[{ at: DAY, value: 1700 }]]))).toBeNull();
	});
});
