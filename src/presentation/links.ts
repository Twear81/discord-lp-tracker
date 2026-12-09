// External links of the notifications (third-party profile and match pages).
import type { Account } from '../database/types';

// Riot ID as used in third-party profile URLs ("Name-Tag").
const profileSlug = (account: Pick<Account, 'gameName' | 'tagLine'>): string =>
	`${encodeURIComponent(account.gameName)}-${encodeURIComponent(account.tagLine)}`;

// "EUW1_1234" -> "1234"
const matchNumber = (matchId: string): string => matchId.slice(matchId.indexOf('_') + 1);

export const dpmProfileUrl = (account: Account): string => `https://dpm.lol/${profileSlug(account)}`;

export const lolchessProfileUrl = (account: Account): string =>
	`https://lolchess.gg/profile/${account.region.toLowerCase()}/${profileSlug(account)}`;

export const leagueMatchUrl = (account: Account, matchId: string, participantNumber?: number): string =>
	`https://www.leagueofgraphs.com/match/${account.region.toLowerCase()}/${matchNumber(matchId)}${participantNumber ? `#participant${participantNumber}` : ''}`;

export const tftMatchUrl = (account: Account, matchId: string): string =>
	`https://www.leagueofgraphs.com/tft/match/${account.region.toLowerCase()}/${matchNumber(matchId)}`;

// Rank emblems (CommunityDragon): wide crests, shown as small thumbnails.
export const rankEmblemUrl = (tier: string): string =>
	`https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem/emblem-${tier.toLowerCase()}.png`;
