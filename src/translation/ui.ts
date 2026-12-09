// Strings of the Components V2 messages (notifications, recaps, leaderboard,
// profile). Kept apart from translation.ts, which is already large; merged
// into GameTranslations.ui.
import { GameQueueType } from '../tracking/GameQueueType';

export interface UiTranslations {
    // Header tag of a message: "RANKED SOLO/DUO".
    queueTag: Record<GameQueueType, string>;
    buttons: {
        dpmProfile: string;
        lolchessProfile: string;
        viewMatch: string;
    };
    league: {
        resultOn: (win: boolean, champion: string) => string;
        kda: (kda: string, ratio: string) => string;
        score: (score: string, teamRank: string | null) => string;
        farm: (cs: string, vision: string) => string;
        damage: (total: string, perMin: string) => string;
    };
    tft: {
        top: (placement: number) => string;
        levelEliminated: (level: number, eliminated: number) => string;
        damageGold: (damage: string, gold: number) => string;
        timeRound: (duration: string, round: string) => string;
        mainTraits: string;
    };
    // One message for several tracked players of the same game.
    grouped: {
        teamVictory: string;
        teamDefeat: string;
        opposingTeams: string;
        // TFT has no collective result.
        tftTitle: string;
        players: (count: number) => string;
    };
    // Pieces shared by the daily, monthly and yearly recaps.
    recap: {
        // Unique matches and participations (two tracked players in one match count twice).
        games: (unique: number, participations: number) => string;
        activePlayers: (count: number) => string;
        unknownLp: (count: number) => string;
        avgPlacement: (value: string) => string;
        firsts: (count: number) => string;
        continued: string;
        promotion: string;
        demotion: string;
        peak: string;
        bestMonth: (month: string, lp: string) => string;
        worstMonth: (month: string, lp: string) => string;
        leagueLine: (kda: string, ratio: string, score: string, teamRank: string | null, cs: string) => string;
        tftLine: (placement: string, level: string, firsts: number) => string;
        streak: (count: number) => string;
        favoriteChampions: string;
        favoriteTraits: string;
    };
    daily: {
        title: string;
    };
    period: {
        monthlyTitle: string;
        yearlyTitle: string;
        // Yearly awards have their own, funnier names.
        yearlyAwards: Record<'biggestGain' | 'bestWinrate' | 'bestKda' | 'grinder' | 'longestStreak' | 'bestPlacement' | 'mostFirsts' | 'worstMonth' | 'serverChampion' | 'serverTrait', string>;
        awardsTitle: string;
        playersTitle: string;
        summaryTitle: string;
        // The closing remarks of the yearly recap.
        conclusion: {
            hours: (hours: number, days: number) => string;
            positive: (lp: string) => string;
            negative: (lp: string) => string;
            neutral: string;
            closing: string;
        };
        yearBanner: { subtitle: string };
    };
    leaderboard: {
        title: string;
        heading: string;
        // "+120 LP over 30 days"
        progress: (lp: string) => string;
        total: (count: number) => string;
        queuePlaceholder: string;
        playerPlaceholder: string;
        page: (page: number, pages: number) => string;
        previous: string;
        next: string;
    };
    profile: {
        title: string;
        back: string;
        progress: (lp: string) => string;
        bestRank: string;
        favoriteChampion: string;
        favoriteTrait: string;
        averageKda: (kda: string, ratio: string) => string;
        averagePlacement: (placement: string, firsts: number) => string;
        noGames: string;
        chartTitle: string;
        noChart: string;
        chartAlt: string;
        gamesLine: (games: string, balance: string, winrate: string, time: string) => string;
    };
    // Lines added to a notification when the game was remarkable.
    insights: {
        promotion: (rank: string) => string;
        demotion: (rank: string) => string;
        recordSuffix: string;
        newRecord: string;
        winStreak: (count: number, tft: boolean) => string;
        lossStreak: (count: number, tft: boolean) => string;
        lossStreakEnded: (count: number, tft: boolean) => string;
    };
}

const queueTagCommon = {
    [GameQueueType.RANKED_SOLO_5x5]: "RANKED SOLO/DUO",
    [GameQueueType.RANKED_FLEX_SR]: "RANKED FLEX",
    [GameQueueType.RANKED_CLASH]: "CLASH",
    [GameQueueType.RANKED_5v5]: "RANKED 5V5",
    [GameQueueType.RANKED_TFT]: "RANKED TFT",
    [GameQueueType.RANKED_TFT_DOUBLE_UP]: "TFT DOUBLE UP",
    [GameQueueType.INHOUSE]: "INHOUSE",
};

export const uiFr: UiTranslations = {
    queueTag: queueTagCommon,
    buttons: { dpmProfile: "Profil DPM", lolchessProfile: "Profil LoLChess", viewMatch: "Voir la partie" },
    league: {
        resultOn: (win, champion) => `${win ? "Victoire" : "Défaite"} sur ${champion}`,
        kda: (kda, ratio) => `**${kda}** · ${ratio} KDA`,
        score: (score, teamRank) => `**Score : ${score}${teamRank ? ` · ${teamRank}` : ""}**`,
        farm: (cs, vision) => `${cs} CS/min · ${vision} vision/min`,
        damage: (total, perMin) => `${total} dégâts · ${perMin} dégâts/min`,
    },
    tft: {
        top: (placement) => `Top ${placement}`,
        levelEliminated: (level, eliminated) => `**Niveau ${level} · ${eliminated} joueur${eliminated > 1 ? "s" : ""} éliminé${eliminated > 1 ? "s" : ""}**`,
        damageGold: (damage, gold) => `${damage} dégâts aux joueurs · ${gold} PO restante${gold > 1 ? "s" : ""}`,
        timeRound: (duration, round) => `${duration} · Round ${round}`,
        mainTraits: "Composition principale",
    },
    grouped: {
        teamVictory: "Victoire d'équipe",
        teamDefeat: "Défaite d'équipe",
        opposingTeams: "Équipes adverses",
        tftTitle: "Même partie",
        players: (count) => `${count} joueurs suivis`,
    },
    recap: {
        games: (unique, participations) => unique === participations
            ? `${unique} partie${unique > 1 ? "s" : ""}`
            : `${unique} partie${unique > 1 ? "s" : ""} (${participations} participations)`,
        activePlayers: (count) => `${count} joueur${count > 1 ? "s" : ""} actif${count > 1 ? "s" : ""}`,
        unknownLp: (count) => `LP inconnus pour ${count} joueur${count > 1 ? "s" : ""}`,
        avgPlacement: (value) => `placement moyen ${value}`,
        firsts: (count) => `${count} Top 1`,
        continued: "suite",
        promotion: "Promotion",
        demotion: "Rétrogradation",
        peak: "Pic",
        bestMonth: (month, lp) => `Meilleur mois : ${month} (${lp})`,
        worstMonth: (month, lp) => `Mois à oublier : ${month} (${lp})`,
        leagueLine: (kda, ratio, score, teamRank, cs) => `${kda} · ${ratio} KDA · Score ${score}${teamRank ? ` (${teamRank})` : ""} · ${cs} CS/min`,
        tftLine: (placement, level, firsts) => `Placement moyen ${placement}${firsts > 0 ? ` · ${firsts} Top 1` : ""} · Niveau ${level}`,
        streak: (count) => `Série de ${count} victoires`,
        favoriteChampions: "Champions favoris",
        favoriteTraits: "Traits favoris",
    },
    daily: { title: "RÉCAP QUOTIDIEN" },
    period: {
        monthlyTitle: "RÉCAP MENSUEL",
        yearlyTitle: "RÉCAP ANNUEL",
        yearlyAwards: {
            biggestGain: "👑 Roi de l'ascension",
            bestWinrate: "🎯 Le plus fiable",
            bestKda: "⚔️ Seigneur du KDA",
            grinder: "🧟 Le plus accro",
            longestStreak: "🔥 L'inarrêtable",
            bestPlacement: "🧠 Cerveau du set",
            mostFirsts: "🥇 Chasseur de Top 1",
            worstMonth: "🫠 Le mois à oublier",
            serverChampion: "🧙 Champion du serveur",
            serverTrait: "✨ Trait du serveur",
        },
        awardsTitle: "Les awards",
        playersTitle: "Les joueurs",
        summaryTitle: "Bilan",
        conclusion: {
            hours: (hours, days) => `${hours} heures de jeu cumulées, soit ${days} jour${days > 1 ? "s" : ""} entier${days > 1 ? "s" : ""} sans dormir.`,
            positive: (lp) => `Le serveur finit l'année à ${lp} : ça monte, on ne se plaint pas.`,
            negative: (lp) => `Le serveur finit l'année à ${lp} : la saison prochaine sera la bonne, forcément.`,
            neutral: "Le serveur finit l'année pile à l'équilibre : parfaitement équilibré, comme toutes choses devraient l'être.",
            closing: "Rendez-vous l'an prochain, avec un peu plus de chance et un peu moins de ragequits.",
        },
        yearBanner: { subtitle: "RÉCAP ANNUEL" },
    },
    leaderboard: {
        title: "CLASSEMENT",
        heading: "Classement",
        progress: (lp) => `${lp} sur 30 jours`,
        total: (count) => `${count} joueur${count > 1 ? "s" : ""} classé${count > 1 ? "s" : ""}`,
        queuePlaceholder: "Changer de file",
        playerPlaceholder: "Voir le profil d'un joueur",
        page: (page, pages) => `Page ${page} / ${pages}`,
        previous: "Précédent",
        next: "Suivant",
    },
    profile: {
        title: "PROFIL",
        back: "Retour au classement",
        progress: (lp) => `${lp} sur 30 jours`,
        bestRank: "Meilleur rang (30 jours)",
        favoriteChampion: "Champion favori",
        favoriteTrait: "Trait favori",
        averageKda: (kda, ratio) => `KDA moyen : ${kda} · ${ratio}`,
        averagePlacement: (placement, firsts) => `Placement moyen : ${placement}${firsts > 0 ? ` · ${firsts} Top 1` : ""}`,
        noGames: "Aucune partie sur les 30 derniers jours.",
        chartTitle: "Évolution des LP · 30 jours",
        noChart: "Pas assez de parties classées sur 30 jours pour tracer une courbe.",
        chartAlt: "Courbe des LP sur 30 jours",
        gamesLine: (games, balance, winrate, time) => `${games} · ${balance} · ${winrate} · ${time}`,
    },
    insights: {
        promotion: (rank) => `Promotion en ${rank} !`,
        demotion: (rank) => `Rétrogradation en ${rank}`,
        recordSuffix: "Nouveau record depuis le début du suivi.",
        newRecord: "Nouveau record de rang depuis le début du suivi !",
        winStreak: (count, tft) => tft ? `${count} Top 4 d'affilée !` : `${count} victoires d'affilée !`,
        lossStreak: (count, tft) => tft ? `${count} Bottom 4 d'affilée…` : `${count} défaites d'affilée…`,
        lossStreakEnded: (count, tft) => tft ? `Fin d'une série de ${count} Bottom 4 !` : `Fin d'une série de ${count} défaites !`,
    },
};

export const uiEn: UiTranslations = {
    queueTag: queueTagCommon,
    buttons: { dpmProfile: "DPM profile", lolchessProfile: "LoLChess profile", viewMatch: "View match" },
    league: {
        resultOn: (win, champion) => `${win ? "Victory" : "Defeat"} on ${champion}`,
        kda: (kda, ratio) => `**${kda}** · ${ratio} KDA`,
        score: (score, teamRank) => `**Score: ${score}${teamRank ? ` · ${teamRank}` : ""}**`,
        farm: (cs, vision) => `${cs} CS/min · ${vision} vision/min`,
        damage: (total, perMin) => `${total} damage · ${perMin} damage/min`,
    },
    tft: {
        top: (placement) => `Top ${placement}`,
        levelEliminated: (level, eliminated) => `**Level ${level} · ${eliminated} player${eliminated > 1 ? "s" : ""} eliminated**`,
        damageGold: (damage, gold) => `${damage} damage to players · ${gold} gold left`,
        timeRound: (duration, round) => `${duration} · Round ${round}`,
        mainTraits: "Main composition",
    },
    grouped: {
        teamVictory: "Team victory",
        teamDefeat: "Team defeat",
        opposingTeams: "Opposing teams",
        tftTitle: "Same game",
        players: (count) => `${count} tracked players`,
    },
    recap: {
        games: (unique, participations) => unique === participations
            ? `${unique} game${unique > 1 ? "s" : ""}`
            : `${unique} game${unique > 1 ? "s" : ""} (${participations} participations)`,
        activePlayers: (count) => `${count} active player${count > 1 ? "s" : ""}`,
        unknownLp: (count) => `LP unknown for ${count} player${count > 1 ? "s" : ""}`,
        avgPlacement: (value) => `avg placement ${value}`,
        firsts: (count) => `${count} Top 1`,
        continued: "continued",
        promotion: "Promotion",
        demotion: "Demotion",
        peak: "Peak",
        bestMonth: (month, lp) => `Best month: ${month} (${lp})`,
        worstMonth: (month, lp) => `Month to forget: ${month} (${lp})`,
        leagueLine: (kda, ratio, score, teamRank, cs) => `${kda} · ${ratio} KDA · Score ${score}${teamRank ? ` (${teamRank})` : ""} · ${cs} CS/min`,
        tftLine: (placement, level, firsts) => `Avg placement ${placement}${firsts > 0 ? ` · ${firsts} Top 1` : ""} · Level ${level}`,
        streak: (count) => `${count}-win streak`,
        favoriteChampions: "Favorite champions",
        favoriteTraits: "Favorite traits",
    },
    daily: { title: "DAILY RECAP" },
    period: {
        monthlyTitle: "MONTHLY RECAP",
        yearlyTitle: "YEARLY RECAP",
        yearlyAwards: {
            biggestGain: "👑 King of the climb",
            bestWinrate: "🎯 Mr. Reliable",
            bestKda: "⚔️ KDA overlord",
            grinder: "🧟 The addict",
            longestStreak: "🔥 The unstoppable",
            bestPlacement: "🧠 Set mastermind",
            mostFirsts: "🥇 Top 1 hunter",
            worstMonth: "🫠 The month to forget",
            serverChampion: "🧙 Server champion",
            serverTrait: "✨ Server trait",
        },
        awardsTitle: "Awards",
        playersTitle: "Players",
        summaryTitle: "Summary",
        conclusion: {
            hours: (hours, days) => `${hours} hours played in total, that is ${days} full day${days > 1 ? "s" : ""} without sleeping.`,
            positive: (lp) => `The server ends the year at ${lp}: going up, no complaints.`,
            negative: (lp) => `The server ends the year at ${lp}: next season will be the one, surely.`,
            neutral: "The server ends the year perfectly balanced, as all things should be.",
            closing: "See you next year, with a bit more luck and a bit fewer ragequits.",
        },
        yearBanner: { subtitle: "YEARLY RECAP" },
    },
    leaderboard: {
        title: "LEADERBOARD",
        heading: "Leaderboard",
        progress: (lp) => `${lp} over 30 days`,
        total: (count) => `${count} ranked player${count > 1 ? "s" : ""}`,
        queuePlaceholder: "Change queue",
        playerPlaceholder: "View a player's profile",
        page: (page, pages) => `Page ${page} / ${pages}`,
        previous: "Previous",
        next: "Next",
    },
    profile: {
        title: "PROFILE",
        back: "Back to the leaderboard",
        progress: (lp) => `${lp} over 30 days`,
        bestRank: "Best rank (30 days)",
        favoriteChampion: "Favorite champion",
        favoriteTrait: "Favorite trait",
        averageKda: (kda, ratio) => `Average KDA: ${kda} · ${ratio}`,
        averagePlacement: (placement, firsts) => `Average placement: ${placement}${firsts > 0 ? ` · ${firsts} Top 1` : ""}`,
        noGames: "No games in the last 30 days.",
        chartTitle: "LP over time · 30 days",
        noChart: "Not enough ranked games over 30 days to draw a curve.",
        chartAlt: "LP curve over 30 days",
        gamesLine: (games, balance, winrate, time) => `${games} · ${balance} · ${winrate} · ${time}`,
    },
    insights: {
        promotion: (rank) => `Promoted to ${rank}!`,
        demotion: (rank) => `Demoted to ${rank}`,
        recordSuffix: "New record since tracking began.",
        newRecord: "New rank record since tracking began!",
        winStreak: (count, tft) => tft ? `${count} Top 4s in a row!` : `${count} wins in a row!`,
        lossStreak: (count, tft) => tft ? `${count} Bottom 4s in a row…` : `${count} losses in a row…`,
        lossStreakEnded: (count, tft) => tft ? `End of a ${count} Bottom 4 streak!` : `End of a ${count}-game losing streak!`,
    },
};
