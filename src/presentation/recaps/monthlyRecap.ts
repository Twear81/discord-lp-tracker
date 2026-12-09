// The monthly recap as Components V2, in three parts per queue, all visible
// at once: the collective summary, the awards, then each player's stats.
import type { SendableChannels } from 'discord.js';
import { computeAwards, type PeriodQueueRecap, summarizePeriod } from '../../tracking/periodData';
import type { RecapPeriod } from '../../tracking/recapStats';
import { getTranslations } from '../../translation/translation';
import { QUEUE_COLORS } from '../colors';
import { type ContainerPlan, packPlans, type Unit } from '../components/pack';
import { sendViews } from '../components/send';
import { type MessageView, text, textParts, textWithThumbnail } from '../components/v2';
import { isUnrankedQueue } from '../../tracking/GameQueueType';
import { awardChildren, emblemUrlOf, periodLabel, playerLines, summaryFacts, summaryHeadline } from './periodCommon';
import { loadRecapAssets, RAW_ASSETS, type RecapAssets } from './names';

export const buildMonthlyRecapViews = (
	recaps: PeriodQueueRecap[],
	period: Extract<RecapPeriod, { kind: 'month' }>,
	lang: string,
	assets: RecapAssets = RAW_ASSETS,
): MessageView[] => {
	const t = getTranslations(lang);
	const plans: ContainerPlan[] = recaps
		.filter(recap => recap.entries.length > 0)
		.map(recap => {
			const summary = summarizePeriod(recap);
			const tag = `${t.ui.period.monthlyTitle} · ${t.ui.queueTag[recap.queueType]}`;
			const awards = awardChildren(t, recap, computeAwards(recap, period), period, assets);
			const units: Unit[] = recap.entries.map((_, index) => ({
				children: [textWithThumbnail(
					playerLines(t, recap, index, period, assets).join('\n'),
					isUnrankedQueue(recap.queueType) ? null : emblemUrlOf(recap.entries[index].stats),
				)],
			}));
			return {
				accent: QUEUE_COLORS[recap.queueType],
				header: { children: [text(`**${tag}**`, `## ${periodLabel(t, period)}`, `# ${summaryHeadline(t, recap, summary)}`, `-# ${summaryFacts(t, recap, summary).join(' · ')}`)!] },
				units: [...(awards.length > 0 ? [{ children: awards }] : []), ...units],
				continuation: { children: textParts(`-# ${tag} · ${periodLabel(t, period)} (${t.ui.recap.continued})`) },
			};
		});
	return packPlans(plans);
};

// The portraits the recap shows: the server's favorite and every top champion.
export const championsOf = (recaps: PeriodQueueRecap[]): string[] =>
	recaps.flatMap(recap => [
		...(recap.favorite && recap.kind === 'league' ? [recap.favorite.name] : []),
		...(recap.kind === 'league' ? recap.entries.flatMap(entry => entry.stats.topChampions.map(champion => champion.name)) : []),
	]);

export const sendMonthlyRecap = async (
	channel: SendableChannels,
	recaps: PeriodQueueRecap[],
	period: Extract<RecapPeriod, { kind: 'month' }>,
	lang: string,
): Promise<void> => {
	await sendViews(channel, buildMonthlyRecapViews(recaps, period, lang, await loadRecapAssets(lang, championsOf(recaps))));
};
