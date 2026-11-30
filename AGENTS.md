# AGENTS.md — discord-lp-tracker

## Vue d'ensemble

Bot Discord qui suit l'historique de parties **League of Legends** et **Teamfight Tactics** pour plusieurs joueurs sur plusieurs serveurs Discord. Il envoie un message à chaque fin de partie, un récap quotidien chaque matin, un récap mensuel automatique et un récap annuel le 1er janvier. Supporte SoloQ, Flex, Clash, Ranked 5v5, TFT, TFT Double et les **Inhouses** (parties personnalisées à code de tournoi, ex. DPM).

## Tech Stack

- **Node.js ≥ 24** (`engines` dans `package.json`) — requis pour `node:sqlite` et `process.loadEnvFile()`
- **TypeScript** strict (`tsconfig.json`: `strict`, `strictNullChecks`, `target: ES2024`, `module: commonjs`)
- **discord.js** v14
- **SQLite** via le module natif **`node:sqlite`** de Node 24 (aucune dépendance, pas de module à compiler) — SQL écrit à la main dans `src/database/*`
- **`twisted`** — client Riot API (remplace l'ancien `@fightmegg/riot-api`, fork local supprimé en `f6af93c`)
- **node-cron** — tâches planifiées
- **winston** + **winston-daily-rotate-file** — logs rotatifs
- **bottleneck** — rate-limit des appels Riot API
- Variables d'environnement : `process.loadEnvFile()` natif (`src/env.ts`), plus de `dotenv`
- Build: **tsup** (`tsup.config.ts`, minify). Dev: **tsx watch**. Lint: **ESLint** flat config + typescript-eslint

> **Note Riot API** : la lib `twisted` remplace l'ancien wrapper `@fightmegg/riot-api`. Deux clés sont toujours nécessaires : `RIOT_API` (LoL + Account-V1) et `RIOT_API_TFT` (TFT + Account-V1) — l'Account-V1 retourne des PUUIDs distincts par clé, et `/addplayer` stocke les deux dans `puuid` et `tftpuuid`.

## Setup & Environment

### Install

```bash
npm install
```

### Variables d'environnement

Fichier `.env` à la racine (cf. `.gitignore`):

```env
DISCORD_TOKEN=...
DISCORD_CLIENTID=...
RIOT_API=...
RIOT_API_TFT=...
```

Le fichier `.env` est optionnel : les variables peuvent venir de l'hôte (AMP, Docker…). `src/env.ts` — **premier import** de `src/index.ts` — charge `.env` s'il existe et arrête le démarrage avec un message clair si une des 4 variables obligatoires manque.

Optionnels :
- `TZ` — fuseau des crons et de la fenêtre du récap quotidien. `src/env.ts` le fixe à `Europe/Paris` s'il n'est pas défini.
- `RIOT_RATE_LIMIT` / `RIOT_RATE_WINDOW_MS` / `RIOT_MIN_TIME_MS` — limites Bottleneck par clé (défaut 100 req / 120 000 ms, 50 ms entre deux requêtes = clé de dev). À relever avec une clé de production.
- `MAX_PLAYERS_PER_SERVER` — plafond de `/addplayer` par serveur (défaut 30), les clés Riot étant partagées par tous les serveurs.

### Scripts npm

| Script          | Commande                          | Usage                              |
|-----------------|-----------------------------------|------------------------------------|
| `npm run dev`   | `tsx watch src/index.ts`          | Dev avec hot-reload                |
| `npm run build` | `tsc --noEmit && tsup`            | Type-check + build production → `dist/` |
| `npm start`     | `node dist/index.js`              | Run du build                       |

## Repo Layout

```
src/
├── index.ts              # Entry point: ouverture/migration DB, login, handlers Discord, crons, arrêt propre (SIGINT/SIGTERM)
├── env.ts                # Chargement de .env + vérif des variables obligatoires (premier import de index.ts)
├── client.ts             # Instance Client discord.js partagée (importée par le tracking, jamais index.ts)
├── paths.ts              # TACTICIAN_FILE_PATH (chemin de tft-tactician.json)
├── deploy-commands.ts    # Déploiement global des slash commands via REST
├── commands/             # Slash commands (un fichier par commande + index.ts qui les agrège)
│   ├── init.ts           # /init — setup serveur (channel, toggles, langue)
│   ├── addPlayer.ts      # /addplayer
│   ├── deletePlayer.ts   # /deleteplayer
│   ├── list.ts           # /list
│   ├── leaderboard.ts    # /leaderboard
│   ├── monthlyRecap.ts   # /monthlyrecap
│   ├── yearlyRecap.ts    # /yearlyrecap
│   ├── flexToggle.ts     # /flextoggle
│   ├── tftToggle.ts      # /tfttoggle
│   ├── inhouseToggle.ts  # /inhousetoggle
│   ├── language.ts       # /language
│   ├── help.ts           # /help
│   └── index.ts          # Agrégat exporté sous le nom `commands`
├── database/
│   ├── db.ts             # Connexion node:sqlite (WAL, foreign_keys), cache de statements, queryAll/queryOne/execute, transaction()
│   ├── schema.ts         # Schéma v1 (servers, accounts, subscriptions, queue_ranks, league_games, tft_games)
│   ├── migrations.ts     # Migrations versionnées (PRAGMA user_version) + sauvegarde automatique avant migration
│   ├── legacyImport.ts   # Import unique de l'ancienne base Sequelize (migration 1)
│   ├── types.ts          # Types des lignes (ServerInfo, Account, QueueRank, LeagueGameRow, TFTGameRow, RankValue)
│   ├── servers.ts        # Serveurs Discord (settings, suppression)
│   ├── accounts.ts       # Comptes Riot + abonnements (subscribe / unsubscribe / suppression des orphelins)
│   ├── ranks.ts          # queue_ranks (rang courant/précédent, compteurs et snapshot du jour)
│   └── games.ts          # Parties sauvegardées (insert idempotent, requêtes des récaps, purge)
├── riot/
│   ├── config.ts         # 4 clients twisted (LolApi / TftApi / 2× RiotApi Account) + Bottleneck limiter + cache local TTL
│   ├── leagueApi.ts      # Wrappers LoL (summoner, league, matchv5)
│   ├── tftApi.ts         # Wrappers TFT
│   ├── matchStats.ts     # Extraction des stats d'une partie
│   ├── score.ts          # Calcul du "score" d'une game
│   ├── tactician.ts      # Mapping des tacticiens TFT + MAJ quotidienne de tft-tactician.json depuis DDragon
│   ├── customMessages.ts # Templates d'embeds custom
│   ├── types.ts          # Types partagés Riot
│   ├── region.ts         # Régions supportées (EUW, EUNE, NA, KR, BR, LAN, LAS, OCE, TR, RU, JP) + REGION_CHOICES + mapping vers la plateforme Riot
│   └── index.ts          # Barrel export
├── tracking/
│   ├── tracking.ts       # Orchestration: trackPlayers(), initLastDayInfo(), generateRecapOfTheDay()
│   ├── gameProcessors.ts # leagueGameProcessor + tftGameProcessor + processGameType (par compte, notif vers chaque serveur abonné)
│   ├── channels.ts       # fetchOutputChannel — salon de sortie d'un serveur (null si supprimé / inaccessible)
│   ├── gameResultMessage.ts # Message de fin de partie (builders purs + envoi)
│   ├── recapMessages.ts  # Récaps quotidien / mensuel / annuel : builders purs (awards, lignes joueur) + envoi groupé
│   ├── messageFormat.ts  # Formats partagés : QUEUE_COLORS, rang traduit, progression de rang (🎉/⬇️), médailles, temps de jeu
│   ├── embedPages.ts     # Limites Discord : paginateFields / paginateLines / packEmbeds
│   ├── periodRecap.ts    # Récaps mensuel + annuel (generateMonthlyRecap / generateYearlyRecap)
│   ├── recapStats.ts     # Stats pures des récaps (moyennes, meilleur rang, série, meilleur mois, top champions/traits, plages de dates)
│   ├── lock.ts           # runExclusive / whenIdle — sérialise tracking, reset quotidien, purge et pre-run
│   ├── purge.ts          # purgeOldGames (cleanup > 24 mois)
│   ├── util.ts           # isTimestampInRecapRange et autres helpers
│   ├── rank.ts           # Tri par rang + parseRankEntries (entrées League-V4 / TFT-League → RankValue)
│   └── GameQueueType.ts  # enum GameQueueType + LEAGUE_QUEUES (classées) / ALL_LEAGUE_QUEUES (+ INHOUSE) / TFT_QUEUES + isUnrankedQueue + isQueueEnabledOnServer (toggles Flex/TFT/Inhouse)
├── translation/
│   └── translation.ts    # getTranslations(lang) → GameTranslations (FR + EN)
├── logger/
│   └── logger.ts         # Instance winston (Console + DailyRotateFile)
├── error/
│   └── error.ts          # AppError + ErrorTypes
└── ...
```

Fichiers à la racine (tous gitignorés, créés au runtime) : `tft-tactician.json` (cache des tacticiens TFT, MAJ quotidienne via DDragon), `database.sqlite` (+ `-wal`/`-shm`), `database.backup-v<N>-<date>.sqlite` (sauvegardes avant migration), `logs/YYYY-MM-DD.log`.

## Database

- **SQLite** via `node:sqlite` (synchrone), fichier `database.sqlite` à la racine. Mode **WAL**, `foreign_keys = ON`, `busy_timeout = 5000` (`db.ts`). `closeDatabase()` fait un checkpoint : à l'arrêt, `database.sqlite` seul est une sauvegarde complète.
- **Modèle** (`schema.ts`) :
  - `servers` — un par serveur Discord (`id` = guild id, `channelId`, `flexToggle`, `tftToggle`, `inhouseToggle` (migration 2, 0 par défaut), `lang`).
  - `accounts` — un par **compte Riot**, quel que soit le nombre de serveurs qui le suivent (`puuid` et `tftPuuid` uniques, `region`, `gameName`, `tagLine`, `lastLeagueMatchId`, `lastTftMatchId`).
  - `subscriptions` — relation N–N serveur ↔ compte. Un compte sans abonnement est supprimé (`deleteOrphanAccounts`) avec ses rangs et ses parties.
  - `queue_ranks` — une ligne par (compte, queue), **créée à la première écriture** (UPSERT) ; lire une queue jamais jouée renvoie une ligne vide (`emptyQueueRank`). `current*` / `old*` = rang après / avant la dernière partie traitée ; `dayWins` / `dayLosses` / `dayStart*` / `dayStartAt` = récap quotidien.
  - `league_games` / `tft_games` — snapshot par partie, **`UNIQUE (accountId, matchId)`** (insert idempotent). `teamRankPosition` (0 = meilleur de l'équipe) est neutre en langue : le libellé est choisi à l'affichage.
  - Toutes les dates sont en **millisecondes Unix**.
- **Relations en `ON DELETE CASCADE`** : supprimer un serveur supprime ses abonnements, supprimer un compte supprime ses rangs et ses parties.
- **Migrations** (`migrations.ts`) : version courante = `PRAGMA user_version`. Au démarrage, `migrateDatabase()` **sauvegarde** la base (`node:sqlite` `backup()`) si elle contient des données, puis applique chaque migration manquante dans sa propre transaction (`foreign_keys` coupé pendant la migration, `foreign_key_check` avant le commit). Une base plus récente que le build fait échouer le démarrage. **Pour changer le schéma : ajouter une migration à `MIGRATIONS`, ne jamais modifier une migration livrée ni `SCHEMA_V1`.**
- **Migration 1** importe l'ancienne base Sequelize si elle est présente (`legacyImport.ts`) : les `Player` dupliqués par serveur sont fusionnés en un compte (le `lastGameID` le plus avancé gagne, la ligne de queue la plus récente gagne, les parties dupliquées sont dédoublonnées, les libellés de rang d'équipe deviennent des positions), puis les anciennes tables sont supprimées.
- **Transactions** : `transaction(fn)` (synchrone, réentrante). `fn` ne peut pas `await` : on récupère tout chez Riot d'abord, puis on écrit d'un bloc. Le traitement d'une partie (compteurs, rang, partie sauvegardée, `last*MatchId`) est atomique.
- **`accounts.last*MatchId`** servent de pointeur "dernière partie connue" pour ne pas retraiter les anciennes games à chaque cycle.

## Riot API

Deux clients distincts dans `src/riot/config.ts`:

- `riotApi` (clé `RIOT_API`) — LoL: `summoner`, `account`, `league`, `matchv5`.
- `riotApiTFT` (clé `RIOT_API_TFT`) — TFT: `tft-summoner-v1`, `tft-match-v1`, `tft-league-v1`, `account`.

**Cache local** activé avec TTL par méthode (en ms). Les clés de cache sont préfixées par la clé API (`lol` / `tft`), et la `Promise` en cours est partagée entre appelants concurrents (les échecs ne sont pas mis en cache):
- `GET_BY_PUUID` (summoner / account): 60 000
- `GET_ENTRIES_BY_PUUID` (league): 30 000
- `GET_MATCH_BY_ID`: 30 000
- `GET_IDS_BY_PUUID` (matchlist): 60 000. La liste demande `MATCH_HISTORY_DEPTH` (10) ids : une seule requête quel que soit `count`, seuls les ids nouveaux déclenchent un appel de détail.

**Rate-limit** via `Bottleneck` (`limitedRequest(key, fn)` wrapper) — **un limiter par clé** (`lol` = RIOT_API, `tft` = RIOT_API_TFT), soit 2 × 100 req / 2 min au total par défaut (surchargeable, cf. variables d'environnement):
- `minTime: 50ms` (max 20 req/s)
- `reservoir: 100` requêtes par limiter
- refresh toutes les **120 000ms** (2 min)

Tous les appels Riot doivent passer par `limitedRequest(() => api.method(...))`.

**`tft-tactician.json`** — cache local des tacticiens TFT (gitignoré), créé au premier démarrage puis MAJ quotidienne depuis DDragon (`https://ddragon.leagueoflegends.com/cdn/<version>/data/en_US/tft-tactician.json`) par `updateTacticianFile()` (`riot/tactician.ts`, timeout 30 s), chemin dans `TACTICIAN_FILE_PATH`.

**Noms de champions et de traits TFT** — `riot/ddragon.ts` charge `champion.json` et `tft-trait.json` de DDragon (fr_FR / en_US, cache par patch) : `getChampionInfo` / `getChampionNameResolver` (« Wukong », pas `MonkeyKing`) et `getTraitNameResolver` (clé complète `DA_18_Executioner`, ou clé sans préfixe `TFT<set>_` → set le plus récent). Purement cosmétique : si DDragon ne répond pas, les messages partent avec les noms bruts.

## Tracking & Cron Jobs

Tous déclarés dans `src/index.ts` (`scheduleJobs`, au `Events.ClientReady`) et enveloppés dans `runJob` (log + jamais de throw) :

| Cron          | Action                                              |
|---------------|-----------------------------------------------------|
| `*/5 * * * *` | `trackPlayers(false)` — vérif des nouvelles games (`noOverlap`: un cycle encore en cours fait sauter le suivant ; dans `runExclusive`) |
| `33 6 * * *`  | `generateRecapOfTheDay()` + `initLastDayInfo(true)` — récap quotidien du matin + reset des compteurs (dans `runExclusive`, attend la fin d'un cycle de tracking en cours) |
| `0 10 * * *`  | `updateTFTTacticianFile()` — MAJ DDragon            |
| `0 8 1 * *`   | `generateMonthlyRecap()` — récap mensuel du mois précédent |
| `0 9 1 1 *`   | `generateYearlyRecap()` — récap annuel de l'année précédente |
| `0 0 1 * *`   | `purgeOldGames(2)` — supprime les games > 24 mois (avant le 1er du mois courant, N-2) (dans `runExclusive`) |

Au démarrage :
1. `openDatabase()` + `migrateDatabase()` — **avant** `client.login()`, la base est prête avant la première interaction
2. `deployCommands()` (au `ClientReady`) — enregistre les slash commands globalement
3. `initLastDayInfo(false)` — snapshot "lastDay" des lignes qui n'en ont pas pour la journée (rang Riot actuel)
4. `trackPlayers(true)` — premier passage, avec flag `firstRun` (rattrape les games jouées pendant l'arrêt, sans notification)

Les étapes 3 et 4 tournent dans `runExclusive`.

**Arrêt** (`SIGINT` / `SIGTERM`, ou erreur fatale au démarrage) : arrêt des crons, attente du job en cours (`whenIdle`, 25 s max), `client.destroy()`, `closeDatabase()`, flush des logs.

**Comptes partagés** : `trackPlayers` traite chaque compte **une fois** par cycle (League et TFT en parallèle, clés Riot distinctes), puis annonce chaque nouvelle partie sur **chaque serveur abonné** où la queue est activée (`isQueueEnabledOnServer`), dans la langue du serveur. L'échec d'un serveur (salon supprimé, permission manquante) n'empêche pas les autres. Le TFT d'un compte n'est suivi que si au moins un serveur abonné a `tftToggle`. Les parties Flex sont **toujours sauvegardées** ; les toggles ne filtrent que l'affichage (notifications, récaps quotidien/mensuel/annuel, leaderboard).

**Traitement des nouvelles games** (`processGameType` → `handleNewMatches`, `tracking/gameProcessors.ts`) : les ids plus récents que `last*MatchId` (`getNewMatchIds`) sont traités du plus ancien au plus récent, le pointeur avançant après chacun. Riot ne donnant que le rang *actuel*, seule la dernière game de chaque queue du lot reçoit la mise à jour du rang, le gain de LP et la notification (`planMatches`) ; les plus anciennes (possible seulement après un arrêt) sont comptées et sauvegardées sans LP (`lpGain` NULL) — le gain de la dernière les couvre, donc les totaux mensuels/annuels restent justes. Une partie terminée depuis plus de `NOTIFICATION_MAX_AGE_MS` (2 h) est sauvegardée mais pas annoncée (ex. TFT réactivé après plusieurs semaines).

**Snapshot quotidien** (`initLastDayInfo`, par compte) : n'écrit que `dayStart*` (jamais `current*` / `old*`, sauf pour initialiser une ligne sans aucun rang). Met aussi à jour les Riot ID renommés. Au reset de 6h33, le snapshot = rang déjà connu du bot, pour qu'une game en attente de mise à jour Riot ne soit pas annoncée à +0 LP.

`GuildDelete` → `deleteServer(serverId)` : supprime le serveur, ses abonnements (cascade) et les comptes que plus aucun serveur ne suit.

## Commands

| Commande        | Description                                                          | Fichier              |
|-----------------|----------------------------------------------------------------------|----------------------|
| `/init`         | Setup serveur: channel + toggles Flex/TFT + langue (refuse un salon où le bot ne peut pas voir/écrire/intégrer des liens) | `commands/init.ts`   |
| `/addplayer`    | Abonne le serveur à un compte (`accountname`, `tag`, `region`), plafonné à `MAX_PLAYERS_PER_SERVER`. Un compte déjà suivi ailleurs est réutilisé tel quel (historique partagé) | `commands/addPlayer.ts` |
| `/deleteplayer` | Désabonne le serveur d'un compte (`player`, autocomplétion — seule commande avec un handler `autocomplete`) ; le compte est supprimé si plus aucun serveur ne le suit | `commands/deletePlayer.ts` |
| `/list`         | Liste les joueurs suivis du serveur                                  | `commands/list.ts`   |
| `/leaderboard`  | Classement général des joueurs                                       | `commands/leaderboard.ts` |
| `/monthlyrecap` | Génère manuellement un récap mensuel (`month`, `year`)               | `commands/monthlyRecap.ts` |
| `/yearlyrecap`  | Génère manuellement un récap annuel (`year`, l'année en cours = depuis le 1er janvier) | `commands/yearlyRecap.ts` |
| `/flextoggle`   | Toggle tracking Flex pour le serveur                                 | `commands/flexToggle.ts` |
| `/tfttoggle`    | Toggle tracking TFT pour le serveur                                  | `commands/tftToggle.ts` |
| `/inhousetoggle` | Toggle tracking Inhouse pour le serveur (désactivé par défaut ; `/init` a aussi une option `inhousetoggle` facultative qui garde la valeur actuelle si omise) | `commands/inhouseToggle.ts` |
| `/language`     | Change la langue du serveur (FR/EN)                                  | `commands/language.ts` |
| `/help`         | Affiche le guide d'utilisation (langue du serveur, `en` avant `/init`) | `commands/help.ts`   |

Toutes les commandes sont déployées **globalement** (`Routes.applicationCommands`), pas par-guild.

Toutes les commandes sont limitées aux serveurs (`setContexts(InteractionContextType.Guild)`, pas de MP). `/init`, `/deleteplayer`, `/flextoggle`, `/tfttoggle`, `/inhousetoggle`, `/language`, `/monthlyrecap` et `/yearlyrecap` exigent par défaut la permission **Gérer le serveur** (`setDefaultMemberPermissions(ManageGuild)`) — les admins peuvent l'ajuster dans Paramètres du serveur → Intégrations. Le client ne demande que l'intent `Guilds` (le bot ne lit aucun message).

## i18n

- Source unique dans `src/translation/translation.ts`.
- `getTranslations(lang: string): GameTranslations` — retourne FR ou EN, fallback EN si langue inconnue.
- `GameTranslations` couvre: titres d'embeds, labels de stats, queues, placements TFT, winrate, etc., ainsi que toutes les réponses des commandes (groupes `leaderboard*`, `list`, `monthlyRecapCommand`, `help`, `commands`). Les commandes résolvent la langue via `getCommandLang(guildId)` (`commands/commandError.ts`, `en` si le serveur n'est pas initialisé) et passent les traductions à `replyCommandError`.
- Pour ajouter une langue: ajouter une entrée dans `allTranslations` avec la même structure que `fr` / `en`, et typer la clé dans les `addChoices` du `language.ts` (et de `init.ts` si pertinent).
- La langue est stockée par serveur dans `servers.lang`. Les données d'une partie sont neutres en langue (elles sont partagées entre serveurs) : la traduction se fait à l'envoi.

## Logging

- `src/logger/logger.ts` exporte l'instance par défaut (`import logger from '.../logger'`).
- Console: colorisé, format `[timestamp] [level]: message`.
- Fichier: `logs/%DATE%.log` (rotation quotidienne), pattern `YYYY-MM-DD`, conservés **14 jours**, taille max **20MB** par fichier, format JSON avec stack trace pour les erreurs.
- Niveau par défaut: `info` en prod, `debug` sinon (`process.env.NODE_ENV`). Muet sous vitest (`VITEST=true`).
- **Toujours** logger via cette instance — pas de `console.log` dans le code applicatif.

## Conventions & Patterns

- **Une commande = un fichier** exportant `data` (`SlashCommandBuilder`) et `execute(interaction)`, puis agrégé dans `commands/index.ts` sous la map `commands`.
- **Accès base** : uniquement via les modules `src/database/*` (pas de SQL ailleurs). Ils sont **synchrones** : pas d'`await` devant.
- **Erreurs typées** via `AppError` + `ErrorTypes` (`src/error/error.ts`). On attrape généralement dans la couche appelante et on log via `logger.error(...)`. Côté slash commands, le `catch` délègue à `replyCommandError(interaction, error, fallback, knownErrors)` (`commands/commandError.ts`) qui mappe les `AppError` connues (dont `SERVER_NOT_INITIALIZE`) et répond quel que soit l'état de l'interaction (fresh / deferred / replied).
- **Messages de fin de partie** : `buildLeagueGameResultMessage` / `buildTFTGameResultMessage` (`tracking/gameResultMessage.ts`) sont purs (testés) et renvoient une ligne `content` (aperçu des notifications) + l'embed ; les `send*GameResultMessage` ne font que récupérer les assets DDragon et envoyer, avec `allowedMentions: { parse: [] }`. `GameResult.rank` / `lpChange` valent `null` quand inconnus (placements) : jamais de « +0 LP » inventé. Les messages custom (`riot/customMessages.ts`) ferment l'embed dans un dernier champ, une citation par ligne ; les règles sont **listées par priorité** et seules les `MAX_CUSTOM_MESSAGES` (3) premières qui matchent sont gardées — placer une nouvelle règle à son rang d'importance.
- **Récaps** (`tracking/recapMessages.ts`) : un embed par queue (paginé au-delà des limites), regroupés en **un minimum de messages** (`packEmbeds` : 10 embeds / 6000 caractères par message). Le quotidien lit les compteurs `queue_ranks` + les parties de la fenêtre (`getEndingRecapRangeStart` : le cron de 6h33 couvre la veille) ; mensuel/annuel ouvrent sur des **awards** (≥ 2 joueurs ; winrate / KDA / placement moyen exigent `minGamesForAward` : 5 parties par mois, 20 par an). Rangs via `formatRankLine` / `formatRankProgression` (`messageFormat.ts`), jamais le tier brut.
- **Réponses éphémères** (`MessageFlags.Ephemeral`) sur les erreurs d'interaction et l'embed `/help`.
- **Channel de sortie** = `servers.channelId`, récupéré via `fetchOutputChannel` — c'est là que partent les embeds de fin de partie, récap quotidien et récaps mensuel/annuel.
- **GuildDelete** → nettoyage complet (players + server). Pas besoin de gérer manuellement.
- **Toggles par serveur**: `servers.flexToggle` contrôle l'affichage Flex, `servers.tftToggle` TFT et TFT Double, `servers.inhouseToggle` les Inhouses (`isQueueEnabledOnServer`). SoloQ, Clash et Ranked 5v5 toujours actifs.
- **Pas de `console.log`** dans le code applicatif — toujours `logger.info/warn/error`.
- **ESLint flat config** présent (`eslint.config.mjs`) avec `typescript-eslint` recommended, `eqeqeq` (null ignoré) et `no-floating-promises` — script `npm run lint` (`eslint src`). Tests unitaires: **vitest** (`npm test`), fichiers `*.test.ts` à côté des modules.

## Verification

Les commandes de vérif:

```bash
npm run lint     # ESLint (flat config, typescript-eslint)
npm test         # vitest — logique pure, couche base (SQLite :memory:, migration legacy) et flux de tracking (Riot/Discord mockés)
npm run build    # tsc --noEmit (type-check strict) + tsup (bundle)
```

Cette commande lance d'abord `tsc --noEmit` (**TypeScript strict mode**, `tsconfig.json`) qui remonte toute erreur de type, puis `tsup` qui bundle vers `dist/`. À lancer après toute modification pour valider la compilation. (Note: `tsup`/esbuild ne type-check pas — c'est le `tsc --noEmit` qui joue ce rôle.)

Pour vérifier le runtime manuellement: `npm run dev` (hot-reload) ou `npm start` après `npm run build`.

## Déploiement (AMP)

Conteneur Node qui lance `npm install`, `npm run build` puis `npm start` dans le dossier du repo. Il **faut Node 24** dans l'instance AMP. Les fichiers runtime (`database.sqlite*`, sauvegardes, `logs/`, `tft-tactician.json`) vivent dans ce dossier. Plus aucune dépendance native : rien à compiler à l'installation.

## Gotchas

- **Inhouses** (`GameQueueType.INHOUSE`, `queueId 3130`) : parties personnalisées créées avec un **code de tournoi** (DPM…), renvoyées par match-v5 comme les autres. Les parties personnalisées sans code ne le sont pas (invisibles). **Aucun rang** (`isUnrankedQueue`) : pas d'appel League-V4, `lpGain` NULL, pas de ligne LP/rang dans les messages, tri des récaps par victoires, absentes de `/leaderboard`. Toujours sauvegardées (comme la Flex), affichées seulement là où `inhouseToggle` est actif. Impossible de distinguer DPM d'un autre organisateur à code de tournoi, et le classement inhouse de DPM n'est pas accessible (site fermé aux accès automatisés, pas d'API).

- **SoloQ, Clash et Ranked 5v5 toujours actifs**, indépendamment des toggles serveur. Flex est contrôlé par `servers.flexToggle`, TFT et TFT Double par `servers.tftToggle` (affichage uniquement — les parties sont toujours sauvegardées, sauf TFT quand aucun serveur abonné ne l'affiche).
- **`removeNodeProtocol: false`** dans `tsup.config.ts` : par défaut tsup retire le préfixe `node:` et le bundle ferait `require("sqlite")`, qui n'existe pas (`node:sqlite` n'existe que préfixé). Ne pas retirer.
- **Schéma volontairement non `STRICT`** : un champ Riot d'un type inattendu (la durée TFT est un flottant) ne doit pas empêcher de sauvegarder une partie, ce qui bloquerait le compte sur ce match indéfiniment.
- **Déploiement global des commands** (`Routes.applicationCommands` dans `deploy-commands.ts`) — la propagation aux serveurs peut prendre jusqu'à 1h après changement de définition.
- **Imports** : le tracking importe `client` depuis `src/client.ts`, jamais depuis `src/index.ts` (qui se connecte et déclare les crons à l'import). `src/env.ts` doit rester le premier import de `index.ts`.
- **Sauvegardes de migration** : `database.backup-v<N>-<date>.sqlite` s'accumulent à chaque migration ; pour annuler une migration, arrêter le bot et remettre la sauvegarde à la place de `database.sqlite` (en supprimant `-wal`/`-shm`).
- **LP Master+** : Master, Grandmaster et Challenger partagent une seule échelle de LP continue — `getAbsoluteLP` renvoie `2800 + lp` pour les trois (un GM à 520 LP n'est pas « +1000 »).
- **Rangs des récaps** (meilleur rang, rang début → fin de période) : calculés depuis `tierBefore/…` et `tierAfter/…`, absents des anciennes games (importées) et des games de rattrapage — la ligne est omise quand aucun rang n'est connu.
- **Rang Riot en retard sur match-v5** : quand une nouvelle game apparaît mais que league-v4 / tft-league renvoie encore exactement le rang stocké, `handleLatestGame` (`tracking/gameProcessors.ts`) n'écrit rien (ni `last*MatchId`, ni compteurs) et la game est retraitée au cycle suivant. Au-delà de `RANK_UPDATE_GRACE_MS` (20 min après la fin de la game) elle est traitée telle quelle — voir `isRankUpdatePending` (`tracking/util.ts`). Pas d'attente au `firstRun`.
- **TypeScript épinglé en `~6.0`** : typescript-eslint 8 exige `typescript < 6.1`. Passer à TS 6.1+/7 attendra une version de typescript-eslint qui le supporte.
- **Override `minimatch` `^11.0.4`** (`package.json`) : ESLint 10 et typescript-estree tirent `minimatch` 10.x, vulnérable (GHSA-g3hv-75wg-m249, dev uniquement). À retirer quand ils dépendront d'une version corrigée.
