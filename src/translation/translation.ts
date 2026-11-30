import { GameQueueType } from "../tracking/GameQueueType";

// Emoji par tier, partagé par les implémentations fr/en de leaderboard.playerLine.
export const rankEmojis: Record<string, string> = {
    "IRON": "⬛",
    "BRONZE": "🟫",
    "SILVER": "⬜",
    "GOLD": "🟨",
    "PLATINUM": "🟩",
    "EMERALD": "💚",
    "DIAMOND": "🔷",
    "MASTER": "🟣",
    "GRANDMASTER": "🔴",
    "CHALLENGER": "👑"
};

const ordinalSuffixEn = (n: number): string => {
    const j = n % 10, k = n % 100;
    if (j === 1 && k !== 11) return "st";
    if (j === 2 && k !== 12) return "nd";
    if (j === 3 && k !== 13) return "rd";
    return "th";
};

export interface LeaderboardTranslations {
    description: string;
    playerLine: (index: number, name: string, tag: string, region: string, rank: string, tier: string, lp: number) => string;
    total: (count: number) => string;
    noPlayers: string;
}

export interface ListTranslations {
    title: string;
    description: string;
    playerLine: (index: number, name: string, region: string) => string;
    total: (count: number) => string;
    noPlayers: string;
}

export interface MonthlyRecapCommandTranslations {
    futureError: string;
    success: (month: number, year: number) => string;
    failure: string;
}

export interface YearlyRecapCommandTranslations {
    futureError: string;
    success: (year: number) => string;
    failure: string;
}

export interface CommandTranslations {
    initRequired: string;
    unexpectedError: string;
    init: (channelName: string, flexTracked: boolean, tftTracked: boolean, inhouseTracked: boolean) => string;
    initMissingPermissions: (channelName: string, permissions: string) => string;
    addPlayer: {
        added: (riotId: string, region: string) => string;
        alreadyAdded: string;
        notFound: string;
        limitReached: (max: number) => string;
    };
    deletePlayer: {
        deleted: (label: string) => string;
        notFound: string;
    };
    flexToggle: (enabled: boolean) => string;
    tftToggle: (enabled: boolean) => string;
    inhouseToggle: (enabled: boolean) => string;
    languageChanged: string;
}

export interface HelpTranslations {
    title: string;
    description: string;
}

export interface RecapTranslations {
    // Locale Intl des dates ("dimanche 29 novembre").
    locale: string;
    winsLosses: (wins: number, losses: number) => string;
    games: (count: number) => string;
    // Gain de LP inconnu (placements terminés pendant la période).
    placements: string;
    peak: string;
    streak: (count: number) => string;
    avgPlacement: string;
    level: string;
    bestMonth: string;
    awards: {
        playerOfTheDay: string;
        toughDay: string;
        biggestGain: string;
        bestWinrate: string;
        grinder: string;
        bestKda: string;
        longestStreak: string;
        serverChampion: string;
        bestPlacement: string;
        mostFirsts: string;
        serverTrait: string;
    };
}

export interface GameTranslations {
    // Commun
    tierNames: Record<string, string>;
    queueNames: Record<GameQueueType, string>;
    // Ligne texte au-dessus de l'embed de fin de partie (aperçu des notifications).
    gameSummary: (riotId: string, outcome: string, queue: string, lp: string | null) => string;
    recapTitles: Record<GameQueueType, string>;
    monthlyRecapTitles: Record<GameQueueType, string>;
    yearlyRecapTitles: Record<GameQueueType, string>;
    league: string;
    unranked: string;
    win: string;
    loss: string;

    // League of Legends
    kda: string;
    time: string;
    score: string;
    csPerMin: string;
    damage: string;
    visionPerMin: string;

    // Teamfight Tactics (TFT)
    placementLabel: (placement: number) => string;
    level: string;
    round: string;
    eliminated: string;
    mainTraits: string;
    goldLeft: string;

    // Commandes (/leaderboard, /list, /monthlyrecap)
    leaderboardTitles: Record<GameQueueType, string>;
    leaderboard: LeaderboardTranslations;
    list: ListTranslations;
    monthlyRecapCommand: MonthlyRecapCommandTranslations;
    yearlyRecapCommand: YearlyRecapCommandTranslations;
    help: HelpTranslations;
    commands: CommandTranslations;

    // Récaps quotidien / mensuel / annuel
    monthNames: readonly string[];
    recap: RecapTranslations;
}

const allTranslations = {
    fr: {
        // Commun
        tierNames: {
            IRON: "Fer", BRONZE: "Bronze", SILVER: "Argent", GOLD: "Or", PLATINUM: "Platine",
            EMERALD: "Émeraude", DIAMOND: "Diamant", MASTER: "Maître", GRANDMASTER: "Grand Maître", CHALLENGER: "Challenger",
        },
        queueNames: {
            [GameQueueType.RANKED_SOLO_5x5]: "Solo/Duo",
            [GameQueueType.RANKED_FLEX_SR]: "Flex",
            [GameQueueType.RANKED_CLASH]: "Clash",
            [GameQueueType.RANKED_5v5]: "Classé 5v5",
            [GameQueueType.RANKED_TFT]: "TFT Classé",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "TFT Double Classé",
            [GameQueueType.INHOUSE]: "Inhouse",
        },
        gameSummary: (riotId: string, outcome: string, queue: string, lp: string | null) =>
            `**${riotId}** — ${outcome} en ${queue}${lp ? ` (${lp})` : ""}`,
        recapTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "📈 Récap quotidien SoloQ",
            [GameQueueType.RANKED_FLEX_SR]: "📈 Récap quotidien Flex",
            [GameQueueType.RANKED_CLASH]: "📈 Récap quotidien Clash",
            [GameQueueType.RANKED_5v5]: "📈 Récap quotidien 5v5",
            [GameQueueType.RANKED_TFT]: "📈 Récap quotidien TFT",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "📈 Récap quotidien TFT Double",
            [GameQueueType.INHOUSE]: "🏠 Récap quotidien Inhouse",
        },
        monthlyRecapTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "📅 Récap mensuel SoloQ",
            [GameQueueType.RANKED_FLEX_SR]: "📅 Récap mensuel Flex",
            [GameQueueType.RANKED_CLASH]: "📅 Récap mensuel Clash",
            [GameQueueType.RANKED_5v5]: "📅 Récap mensuel 5v5",
            [GameQueueType.RANKED_TFT]: "📅 Récap mensuel TFT",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "📅 Récap mensuel TFT Double",
            [GameQueueType.INHOUSE]: "🏠 Récap mensuel Inhouse",
        },
        yearlyRecapTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "🎆 Récap annuel SoloQ",
            [GameQueueType.RANKED_FLEX_SR]: "🎆 Récap annuel Flex",
            [GameQueueType.RANKED_CLASH]: "🎆 Récap annuel Clash",
            [GameQueueType.RANKED_5v5]: "🎆 Récap annuel 5v5",
            [GameQueueType.RANKED_TFT]: "🎆 Récap annuel TFT",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "🎆 Récap annuel TFT Double",
            [GameQueueType.INHOUSE]: "🏠 Récap annuel Inhouse",
        },
        league: "LP",
        unranked: "Non classé",
        win: "Victoire",
        loss: "Défaite",

        // LoL (avec les emojis)
        kda: "⚔️ KDA",
        time: "⏱️ Durée",
        score: "⭐ Score",
        csPerMin: "🌾 CS/m",
        damage: "💥 Dégâts",
        visionPerMin: "👁️ Vision/m",

        // TFT (avec les emojis)
        placementLabel: (placement: number) => `${placement}${placement === 1 ? "re" : "e"} place`,
        level: "🌟 Niveau",
        round: "⏳ Round",
        eliminated: "💀 Joueurs Éliminés",
        mainTraits: "✨ Traits Principaux",
        goldLeft: "💰 Or Restant",

        // Commandes
        leaderboardTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "🏆 Classement SoloQ",
            [GameQueueType.RANKED_FLEX_SR]: "🏆 Classement FlexQ",
            [GameQueueType.RANKED_CLASH]: "🏆 Classement Clash",
            [GameQueueType.RANKED_5v5]: "🏆 Classement 5v5",
            [GameQueueType.RANKED_TFT]: "🏆 Classement TFT",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "🏆 Classement TFT Double",
            [GameQueueType.INHOUSE]: "🏆 Classement Inhouse",
        },
        leaderboard: {
            description: "Voici les joueurs classés du plus fort au plus faible :",
            playerLine: (index: number, name: string, tag: string, region: string, rank: string, tier: string, lp: number) =>
                `**#${index}** **${name}#${tag}**\n🌍 **Région:** ${region} |  **Rang:** ${rankEmojis[tier] || "🏅"} ${tier} ${rank} | 🔥 **LP:** ${lp}`,
            total: (count: number) => `Total: ${count} joueur(s) classés`,
            noPlayers: "📭 Aucun joueur classé pour le moment !",
        },
        list: {
            title: "📋 Liste des joueurs suivis",
            description: "Voici la liste des joueurs actuellement suivis :",
            playerLine: (index: number, name: string, region: string) => `**${index}.** 🎮 **${name}**\n🌍 Région: **${region}**`,
            total: (count: number) => `Total: ${count} joueur(s)`,
            noPlayers: "📭 Aucun joueur n'est suivi pour le moment !",
        },
        monthlyRecapCommand: {
            futureError: "❌ Vous ne pouvez pas générer un récapitulatif pour le futur !",
            success: (month: number, year: number) => `✅ Récapitulatif mensuel pour ${month}/${year} généré avec succès !`,
            failure: "❌ Échec de la génération du récapitulatif mensuel. Contactez le développeur.",
        },
        yearlyRecapCommand: {
            futureError: "❌ Vous ne pouvez pas générer un récapitulatif pour le futur !",
            success: (year: number) => `✅ Récapitulatif annuel ${year} généré avec succès !`,
            failure: "❌ Échec de la génération du récapitulatif annuel. Contactez le développeur.",
        },
        help: {
            title: "📌 Guide d'utilisation du Bot",
            description: [
                "Bienvenue ! Voici les commandes pour bien utiliser le bot :",
                "",
                "🔹 **Initialisation**",
                "➜ `/init` : Initialise le bot pour votre serveur (salon, suivi Flex/TFT/Inhouse, langue).",
                "",
                "🔹 **Ajout de joueurs**",
                "➜ `/addplayer accountname:<nom> tag:<tag> region:<région>` : Ajoute un joueur à la liste de suivi.",
                "",
                "🔹 **Gestion des joueurs**",
                "➜ `/deleteplayer player:<joueur>` : Supprime un joueur de la liste (choisissez-le dans les suggestions).",
                "➜ `/list` : Affiche la liste des joueurs suivis.",
                "➜ `/leaderboard` : Affiche le classement général des joueurs.",
                "",
                "🔹 **Configuration**",
                "➜ `/flextoggle` : Active ou désactive le suivi des parties Flex.",
                "➜ `/tfttoggle` : Active ou désactive le suivi des parties TFT (solo et double).",
                "➜ `/inhousetoggle` : Active ou désactive le suivi des inhouses (parties personnalisées à code de tournoi, ex. DPM).",
                "➜ `/language` : Change la langue du bot (fr/en).",
                "",
                "🔹 **Récapitulatif mensuel manuel**",
                "➜ `/monthlyrecap month:<mois> year:<année>` : Génère manuellement un récapitulatif mensuel des joueurs.",
                "➜ `/yearlyrecap year:<année>` : Génère manuellement le récapitulatif annuel (meilleur rang, champions favoris, meilleure série…).",
                "",
                "🔹 **Récapitulatif quotidien**",
                "📢 Tous les matins, le bot envoie un résumé des performances :",
                "- Victoires / Défaites 🎉💀",
                "- LP gagnés / perdus 📈📉",
                "",
                "🔹 **Récapitulatif mensuel automatique**",
                "📢 Le 1er de chaque mois, le bot envoie automatiquement le récapitulatif du mois précédent pour tous les joueurs.",
                "📢 Le 1er janvier, il envoie aussi le récapitulatif de l'année écoulée.",
                "",
                "*Besoin d'aide ? N'hésitez pas à demander !*",
            ].join("\n"),
        },
        commands: {
            initRequired: "⚠️ Le bot n'est pas encore configuré sur ce serveur : lancez d'abord `/init`.",
            unexpectedError: "❌ Une erreur inattendue est survenue, contactez le développeur.",
            init: (channelName: string, flexTracked: boolean, tftTracked: boolean, inhouseTracked: boolean) =>
                `✅ Bot configuré dans #${channelName}. Flex : ${flexTracked ? "suivie" : "non suivie"} · TFT : ${tftTracked ? "suivi" : "non suivi"} · Inhouse : ${inhouseTracked ? "suivies" : "non suivies"} · Langue : français.`,
            initMissingPermissions: (channelName: string, permissions: string) =>
                `❌ Le bot ne peut pas publier dans #${channelName}. Permissions manquantes : ${permissions}.`,
            addPlayer: {
                added: (riotId: string, region: string) => `✅ ${riotId} (${region}) est maintenant suivi.`,
                alreadyAdded: "ℹ️ Ce joueur est déjà suivi sur ce serveur.",
                notFound: "❌ Joueur introuvable. Vérifiez le nom, le tag et la région.",
                limitReached: (max: number) => `❌ Limite atteinte : ce serveur suit déjà ${max} joueurs. Supprimez-en un avec \`/deleteplayer\`.`,
            },
            deletePlayer: {
                deleted: (label: string) => `🗑️ ${label} n'est plus suivi.`,
                notFound: "❌ Aucun joueur suivi ne correspond. Choisissez-le dans les suggestions.",
            },
            flexToggle: (enabled: boolean) => enabled ? "✅ Les parties Flex sont maintenant suivies." : "⏸️ Les parties Flex ne sont plus suivies.",
            tftToggle: (enabled: boolean) => enabled ? "✅ Les parties TFT (solo et double) sont maintenant suivies." : "⏸️ Les parties TFT (solo et double) ne sont plus suivies.",
            inhouseToggle: (enabled: boolean) => enabled ? "✅ Les inhouses (parties personnalisées à code de tournoi, ex. DPM) sont maintenant suivies." : "⏸️ Les inhouses ne sont plus suivies.",
            languageChanged: "✅ Le bot parle maintenant français.",
        },
        monthNames: ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'],
        recap: {
            locale: "fr-FR",
            winsLosses: (wins: number, losses: number) => `${wins}V – ${losses}D`,
            games: (count: number) => `${count} partie${count > 1 ? "s" : ""}`,
            placements: "🆕 Placements",
            peak: "🔝 Pic",
            streak: (count: number) => `🔥 Série de ${count}`,
            avgPlacement: "🎯 Placement moyen",
            level: "🌟 Niveau",
            bestMonth: "📅 Meilleur mois",
            awards: {
                playerOfTheDay: "🏆 Joueur du jour",
                toughDay: "🥶 Journée difficile",
                biggestGain: "🏆 Plus gros gain",
                bestWinrate: "🎯 Meilleur winrate",
                grinder: "⏱️ Plus gros grinder",
                bestKda: "⚔️ Meilleur KDA",
                longestStreak: "🔥 Plus longue série",
                serverChampion: "🧙 Champion du serveur",
                bestPlacement: "🎯 Meilleur placement moyen",
                mostFirsts: "🥇 Plus de top 1",
                serverTrait: "✨ Trait du serveur",
            },
        },
    },

    en: {
        // Common
        tierNames: {
            IRON: "Iron", BRONZE: "Bronze", SILVER: "Silver", GOLD: "Gold", PLATINUM: "Platinum",
            EMERALD: "Emerald", DIAMOND: "Diamond", MASTER: "Master", GRANDMASTER: "Grandmaster", CHALLENGER: "Challenger",
        },
        queueNames: {
            [GameQueueType.RANKED_SOLO_5x5]: "Solo/Duo",
            [GameQueueType.RANKED_FLEX_SR]: "Flex",
            [GameQueueType.RANKED_CLASH]: "Clash",
            [GameQueueType.RANKED_5v5]: "Ranked 5v5",
            [GameQueueType.RANKED_TFT]: "Ranked TFT",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "Ranked TFT Double Up",
            [GameQueueType.INHOUSE]: "Inhouse",
        },
        gameSummary: (riotId: string, outcome: string, queue: string, lp: string | null) =>
            `**${riotId}** — ${outcome} in ${queue}${lp ? ` (${lp})` : ""}`,
        recapTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "📈 SoloQ daily recap",
            [GameQueueType.RANKED_FLEX_SR]: "📈 Flex daily recap",
            [GameQueueType.RANKED_CLASH]: "📈 Clash daily recap",
            [GameQueueType.RANKED_5v5]: "📈 5v5 daily recap",
            [GameQueueType.RANKED_TFT]: "📈 TFT daily recap",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "📈 TFT Double daily recap",
            [GameQueueType.INHOUSE]: "🏠 Inhouse daily recap",
        },
        monthlyRecapTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "📅 SoloQ monthly recap",
            [GameQueueType.RANKED_FLEX_SR]: "📅 Flex monthly recap",
            [GameQueueType.RANKED_CLASH]: "📅 Clash monthly recap",
            [GameQueueType.RANKED_5v5]: "📅 5v5 monthly recap",
            [GameQueueType.RANKED_TFT]: "📅 TFT monthly recap",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "📅 TFT Double monthly recap",
            [GameQueueType.INHOUSE]: "🏠 Inhouse monthly recap",
        },
        yearlyRecapTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "🎆 SoloQ yearly recap",
            [GameQueueType.RANKED_FLEX_SR]: "🎆 Flex yearly recap",
            [GameQueueType.RANKED_CLASH]: "🎆 Clash yearly recap",
            [GameQueueType.RANKED_5v5]: "🎆 5v5 yearly recap",
            [GameQueueType.RANKED_TFT]: "🎆 TFT yearly recap",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "🎆 TFT Double yearly recap",
            [GameQueueType.INHOUSE]: "🏠 Inhouse yearly recap",
        },
        league: "LP",
        unranked: "Unranked",
        win: "Victory",
        loss: "Defeat",

        // LoL (with emojis)
        kda: "⚔️ KDA",
        time: "⏱️ Duration",
        score: "⭐ Score",
        csPerMin: "🌾 CS/m",
        damage: "💥 Damage",
        visionPerMin: "👁️ Vision/m",

        // TFT (with emojis)
        placementLabel: (placement: number) => `${placement}${ordinalSuffixEn(placement)} place`,
        level: "🌟 Level",
        round: "⏳ Round",
        eliminated: "💀 Players Eliminated",
        mainTraits: "✨ Main Traits",
        goldLeft: "💰 Gold Left",

        // Commands
        leaderboardTitles: {
            [GameQueueType.RANKED_SOLO_5x5]: "🏆 SoloQ Leaderboard",
            [GameQueueType.RANKED_FLEX_SR]: "🏆 FlexQ Leaderboard",
            [GameQueueType.RANKED_CLASH]: "🏆 Clash Leaderboard",
            [GameQueueType.RANKED_5v5]: "🏆 5v5 Leaderboard",
            [GameQueueType.RANKED_TFT]: "🏆 TFT Leaderboard",
            [GameQueueType.RANKED_TFT_DOUBLE_UP]: "🏆 TFT Double Leaderboard",
            [GameQueueType.INHOUSE]: "🏆 Inhouse Leaderboard",
        },
        leaderboard: {
            description: "Here are the players ranked from strongest to weakest:",
            playerLine: (index: number, name: string, tag: string, region: string, rank: string, tier: string, lp: number) =>
                `**#${index}** **${name}#${tag}**\n🌍 **Region:** ${region} | **Rank:** ${rankEmojis[tier] || "🏅"} ${tier} ${rank} | 🔥 **LP:** ${lp}`,
            total: (count: number) => `Total: ${count} ranked players`,
            noPlayers: "📭 No ranked players at the moment!",
        },
        list: {
            title: "📋 List of Tracked Players",
            description: "Here is the list of currently tracked players:",
            playerLine: (index: number, name: string, region: string) => `**${index}.** 🎮 **${name}**\n🌍 Region: **${region}**`,
            total: (count: number) => `Total: ${count} player(s)`,
            noPlayers: "📭 No players are being tracked at the moment!",
        },
        monthlyRecapCommand: {
            futureError: "❌ You cannot generate a recap for the future!",
            success: (month: number, year: number) => `✅ Monthly recap for ${month}/${year} generated successfully!`,
            failure: "❌ Failed to generate monthly recap. Contact the developer.",
        },
        yearlyRecapCommand: {
            futureError: "❌ You cannot generate a recap for the future!",
            success: (year: number) => `✅ Yearly recap for ${year} generated successfully!`,
            failure: "❌ Failed to generate yearly recap. Contact the developer.",
        },
        help: {
            title: "📌 Bot Usage Guide",
            description: [
                "Welcome! Here are the commands to use the bot properly:",
                "",
                "🔹 **Initialization**",
                "➜ `/init` : Initializes the bot for your server (channel, Flex/TFT/Inhouse tracking, language).",
                "",
                "🔹 **Adding Players**",
                "➜ `/addplayer accountname:<name> tag:<tag> region:<region>` : Adds a player to the tracking list.",
                "",
                "🔹 **Player Management**",
                "➜ `/deleteplayer player:<player>` : Removes a player from the list (pick it from the suggestions).",
                "➜ `/list` : Displays the list of tracked players.",
                "➜ `/leaderboard` : Shows the general ranking of players.",
                "",
                "🔹 **Settings**",
                "➜ `/flextoggle` : Enables or disables Flex game tracking.",
                "➜ `/tfttoggle` : Enables or disables TFT game tracking (solo and double up).",
                "➜ `/inhousetoggle` : Enables or disables inhouse tracking (tournament-code custom games, e.g. DPM).",
                "➜ `/language` : Changes the bot language (fr/en).",
                "",
                "🔹 **Manual Monthly Recap**",
                "➜ `/monthlyrecap month:<month> year:<year>` : Manually generates a monthly recap for players.",
                "➜ `/yearlyrecap year:<year>` : Manually generates the yearly recap (peak rank, favorite champions, best streak…).",
                "",
                "🔹 **Daily Recap**",
                "📢 Every morning, the bot sends a performance summary:",
                "- Wins / Losses 🎉💀",
                "- LP gained / lost 📈📉",
                "",
                "🔹 **Automatic Monthly Recap**",
                "📢 On the 1st of each month, the bot automatically sends a recap of the previous month for all players.",
                "📢 On January 1st, it also sends the recap of the past year.",
                "",
                "*Need help? Feel free to ask!*",
            ].join("\n"),
        },
        commands: {
            initRequired: "⚠️ The bot is not set up on this server yet: run `/init` first.",
            unexpectedError: "❌ An unexpected error occurred, contact the developer.",
            init: (channelName: string, flexTracked: boolean, tftTracked: boolean, inhouseTracked: boolean) =>
                `✅ Bot set up in #${channelName}. Flex: ${flexTracked ? "tracked" : "not tracked"} · TFT: ${tftTracked ? "tracked" : "not tracked"} · Inhouse: ${inhouseTracked ? "tracked" : "not tracked"} · Language: English.`,
            initMissingPermissions: (channelName: string, permissions: string) =>
                `❌ The bot can't post in #${channelName}. Missing permissions: ${permissions}.`,
            addPlayer: {
                added: (riotId: string, region: string) => `✅ ${riotId} (${region}) is now tracked.`,
                alreadyAdded: "ℹ️ This player is already tracked on this server.",
                notFound: "❌ Player not found. Please check the name, tag and region.",
                limitReached: (max: number) => `❌ Limit reached: this server already tracks ${max} players. Remove one with \`/deleteplayer\`.`,
            },
            deletePlayer: {
                deleted: (label: string) => `🗑️ ${label} is no longer tracked.`,
                notFound: "❌ No tracked player matches. Pick one from the suggestions.",
            },
            flexToggle: (enabled: boolean) => enabled ? "✅ Flex games are now tracked." : "⏸️ Flex games are no longer tracked.",
            tftToggle: (enabled: boolean) => enabled ? "✅ TFT games (solo and double up) are now tracked." : "⏸️ TFT games (solo and double up) are no longer tracked.",
            inhouseToggle: (enabled: boolean) => enabled ? "✅ Inhouse games (tournament-code custom games, e.g. DPM) are now tracked." : "⏸️ Inhouse games are no longer tracked.",
            languageChanged: "✅ The bot now speaks English.",
        },
        monthNames: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
        recap: {
            locale: "en-US",
            winsLosses: (wins: number, losses: number) => `${wins}W – ${losses}L`,
            games: (count: number) => `${count} game${count > 1 ? "s" : ""}`,
            placements: "🆕 Placements",
            peak: "🔝 Peak",
            streak: (count: number) => `🔥 ${count}-win streak`,
            avgPlacement: "🎯 Avg placement",
            level: "🌟 Level",
            bestMonth: "📅 Best month",
            awards: {
                playerOfTheDay: "🏆 Player of the day",
                toughDay: "🥶 Tough day",
                biggestGain: "🏆 Biggest gain",
                bestWinrate: "🎯 Best winrate",
                grinder: "⏱️ Biggest grinder",
                bestKda: "⚔️ Best KDA",
                longestStreak: "🔥 Longest streak",
                serverChampion: "🧙 Server's champion",
                bestPlacement: "🎯 Best avg placement",
                mostFirsts: "🥇 Most first places",
                serverTrait: "✨ Server's trait",
            },
        },
    },
} as const; // Utilisation de 'as const' pour TypeScript pour des types stricts

// --- Fonction d'Accès aux Traductions ---
export const getTranslations = (lang: string): GameTranslations => {
    // Vérifie si la langue existe, sinon utilise 'en' par défaut.
    const key = lang as keyof typeof allTranslations;
    return allTranslations[key] || allTranslations.en;
};
