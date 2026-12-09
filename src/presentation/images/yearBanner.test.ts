import { describe, expect, it } from 'vitest';
import { BANNER_HEIGHT, BANNER_WIDTH, renderYearBanner } from './yearBanner';

describe('renderYearBanner', () => {
	it('draws a PNG of the expected size', async () => {
		const png = await renderYearBanner({ year: 2026, queueLabel: 'Ranked Solo/Duo', subtitle: 'Récap annuel' });
		expect(png).not.toBeNull();
		// PNG signature, then the IHDR width / height.
		expect(png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
		expect(png!.readUInt32BE(16)).toBe(BANNER_WIDTH);
		expect(png!.readUInt32BE(20)).toBe(BANNER_HEIGHT);
	});
});
