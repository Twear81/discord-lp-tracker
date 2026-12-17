import type { SendableChannels } from 'discord.js';
import { expect, it, vi } from 'vitest';
import { sendViews } from './send';

it('resumes at the first unconfirmed page after a temporary failure', async () => {
	const send = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('temporarily unavailable')).mockResolvedValue({});
	const channel = { send } as unknown as SendableChannels;
	const pages = [{ components: [], files: [] }, { components: [], files: [] }];
	const progress = { sent: 0 };
	await expect(sendViews(channel, pages, progress)).rejects.toThrow('temporarily unavailable');
	expect(progress.sent).toBe(1);
	await sendViews(channel, pages, progress);
	expect(send).toHaveBeenCalledTimes(3);
	expect(progress.sent).toBe(2);
});
