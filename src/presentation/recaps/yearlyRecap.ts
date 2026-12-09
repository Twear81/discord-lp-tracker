// The yearly recap as Components V2: a banner drawn locally, then per queue
// the summary, the awards and each player's complete stats, and a closing
// remark. Split over as many messages as needed, never dropping a stat.
import type { SendableChannels } from 'discord.js';
import { GameQueueType, isUnrankedQueue } from '../../tracking/GameQueueType';
import { computeAwards, type PeriodQueueRecap, summarizePeriod } from '../../tracking/periodData';
import { type GameTranslations, getTranslations } from '../../translation/translation';
import { HEXTECH, QUEUE_COLORS } from '../colors';
import { type ContainerPlan, packPlans, type Unit } from '../components/pack';
import { sendViews } from '../components/send';
import { attachmentUrl, image, type MessageView, pngAttachment, text, textParts, textWithThumbnail } from '../components/v2';
import { formatSignedLP } from '../formatting';
import { renderYearBanner } from '../images/yearBanner';
import { championsOf } from './monthlyRecap';
import { loadRecapAssets, RAW_ASSETS, type RecapAssets } from './names';
import { awardChildren, emblemUrlOf, favoritesChild, playerLines, summaryFacts, summaryHeadline } from './periodCommon';

type YearlyPeriod = { kind: 'year'; year: number };

// Banner PNGs by queue; a queue without one is shown without a banner.
export type YearBanners = Map<GameQueueType, Buffer>;

const bannerName = (queueType: GameQueueType, year: number): string => `yearly-${queueType}-${year}.png`;

// The closing remarks: hours played (every queue), and the LP balance of the
// queue with the most games — LP are never added up across queues.
export const conclusionLines = (t: GameTranslations, recaps: PeriodQueueRecap[]): string[] => {
	const summaries = recaps.map(recap => ({ recap, summary: summarizePeriod(recap) }));
	const lines: string[] = [];
	const seconds = summaries.reduce((total, { summary }) => total + summary.timePlayedSeconds, 0);
	const hours = Math.round(seconds / 3600);
	if (hours > 0) lines.push(t.ui.period.conclusion.hours(hours, Math.max(1, Math.round(hours / 24))));

	const main = summaries
		.filter(({ summary }) => summary.totalLp !== null)
		.sort((a, b) => b.summary.participations - a.summary.participations)[0];
	if (main) {
		const lp = main.summary.totalLp!;
		const label = t.queueNames[main.recap.queueType];
		const remark = lp > 0 ? t.ui.period.conclusion.positive(formatSignedLP(t, lp))
			: lp < 0 ? t.ui.period.conclusion.negative(formatSignedLP(t, lp))
				: t.ui.period.conclusion.neutral;
		lines.push(summaries.length > 1 ? `**${label}** — ${remark}` : remark);
	}
	lines.push(`*${t.ui.period.conclusion.closing}*`);
	return lines;
};

export const buildYearlyRecapViews = (
	recaps: PeriodQueueRecap[],
	period: YearlyPeriod,
	lang: string,
	assets: RecapAssets = RAW_ASSETS,
	banners: YearBanners = new Map(),
): MessageView[] => {
	const t = getTranslations(lang);
	const played = recaps.filter(recap => recap.entries.length > 0);

	const plans: ContainerPlan[] = played.map(recap => {
		const summary = summarizePeriod(recap);
		const tag = `${t.ui.period.yearlyTitle} · ${t.ui.queueTag[recap.queueType]}`;
		const banner = banners.get(recap.queueType);
		const name = bannerName(recap.queueType, period.year);
		const awards = awardChildren(t, recap, computeAwards(recap, period), period, assets);

		const units: Unit[] = recap.entries.map((entry, index) => {
			const favorites = favoritesChild(t, recap, index, assets);
			return {
				children: [
					textWithThumbnail(
						playerLines(t, recap, index, period, assets, false).join('\n'),
						isUnrankedQueue(recap.queueType) ? null : emblemUrlOf(entry.stats),
					),
					...(favorites ? [favorites] : []),
				],
			};
		});

		return {
			accent: QUEUE_COLORS[recap.queueType],
			header: {
				children: [
					...(banner ? [image(attachmentUrl(name), `${t.ui.period.yearlyTitle} ${period.year}`)] : []),
					text(
						`**${tag}**`,
						banner ? null : `## ${period.year}`,
						`# ${summaryHeadline(t, recap, summary)}`,
						`-# ${summaryFacts(t, recap, summary).join(' · ')}`,
					)!,
				],
				files: banner ? [pngAttachment(banner, name)] : undefined,
			},
			units: [...(awards.length > 0 ? [{ children: awards }] : []), ...units],
			continuation: { children: textParts(`-# ${tag} · ${period.year} (${t.ui.recap.continued})`) },
		};
	});

	if (played.length > 0) {
		plans.push({ accent: HEXTECH.gold, units: [{ children: [text(`**${t.ui.period.yearlyTitle} · ${period.year}**`, ...conclusionLines(t, played))!] }] });
	}
	return packPlans(plans);
};

export const sendYearlyRecap = async (channel: SendableChannels, recaps: PeriodQueueRecap[], period: YearlyPeriod, lang: string): Promise<void> => {
	const t = getTranslations(lang);
	const played = recaps.filter(recap => recap.entries.length > 0);
	const [assets, banners] = await Promise.all([
		loadRecapAssets(lang, championsOf(played)),
		Promise.all(played.map(async recap => [recap.queueType, await renderYearBanner({
			year: period.year,
			queueLabel: t.queueNames[recap.queueType],
			subtitle: t.ui.period.yearBanner.subtitle,
		})] as const)),
	]);
	const bannerMap: YearBanners = new Map(banners.filter((entry): entry is readonly [GameQueueType, Buffer] => entry[1] !== null));
	await sendViews(channel, buildYearlyRecapViews(recaps, period, lang, assets, bannerMap));
};

