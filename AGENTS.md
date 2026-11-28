# AGENTS.md — discord-lp-tracker

## Vue d'ensemble

Bot Discord qui suit l'historique de parties **League of Legends** et **Teamfight Tactics** pour plusieurs joueurs sur plusieurs serveurs Discord. Il envoie un message à chaque fin de partie, un récap quotidien chaque matin, un récap mensuel automatique et un récap annuel le 1er janvier. Supporte SoloQ, Flex, Clash, Ranked 5v5, TFT et TFT Double.

## Tech Stack

- **Node.js** 22 (voir `.devcontainer/devcontainer.json`)
- **TypeScript** strict (`tsconfig.json`: `strict`, `strictNullChecks`, `target: ES2022`, `module: commonjs`)
- **discord.js** v14
- **SQLite** via **Sequelize** v6
- **`twisted`** — client Riot API (remplace l'ancien `@fightmegg/riot-api`, fork local supprimé en `f6af93c`)
- **node-cron** — tâches planifiées
- **winston** + **winston-daily-rotate-file** — logs rotatifs
- **bottleneck** — rate-limit des appels Riot API
- **dotenv** — chargement des secrets depuis `.env`
- Build: **tsup** (minify). Dev: **tsx watch**. Lint: **ESLint** flat config + typescript-eslint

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

Optionnels :
- `TZ` — fuseau des crons et de la fenêtre du récap quotidien. `src/index.ts` le fixe à `Europe/Paris` s'il n'est pas défini.
- `RIOT_RATE_LIMIT` / `RIOT_RATE_WINDOW_MS` / `RIOT_MIN_TIME_MS` — limites Bottleneck par clé (défaut 100 req / 120 000 ms, 50 ms entre deux requêtes = clé de dev). À relever avec une clé de production.
- `MAX_PLAYERS_PER_SERVER` — plafond de `/addplayer` par serveur (défaut 30), les clés Riot étant partagées par tous les serveurs.

### Scripts npm

| Script          | Commande                          | Usage                              |
|-----------------|-----------------------------------|------------------------------------|
| `npm run dev`   | `tsx watch src/index.ts`          | Dev avec hot-reload                |
| `npm run build` | `tsup src/index.ts --minify`      | Build production → `dist/`         |
| `npm start`     | `node dist/index.js`              | Run du build                       |

## Repo Layout

```
src/
├── index.ts              # Entry point: login, handlers Discord + déclaration de tous les crons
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
│   ├── language.ts       # /language
│   ├── help.ts           # /help
│   └── index.ts          # Agrégat exporté sous le nom `commands`
├── database/
│   ├── database.ts       # Instance Sequelize (SQLite, fichier database.sqlite)
│   ├── playerModel.ts    # Player + 6 tables de queue (SoloQ/FlexQ/ClashQ/Ranked5v5/SoloTFT/DoubleTFT)
│   ├── serverModel.ts    # Server (serverid, channelid, flextoggle, tfttoggle, lang)
│   ├── gameModel.ts      # LeagueGame + TFTGame (snapshots détaillés par partie)
│   ├── databaseHelper.ts # Toutes les queries (CRUD players/servers, getAllServer, listAllPlayerForSpecificServer, etc.)
│   └── init_database.ts  # sequelize.sync + backfill des tables de queue
├── riot/
│   ├── config.ts         # 4 clients twisted (LolApi / TftApi / 2× RiotApi Account) + Bottleneck limiter + cache local TTL
│   ├── leagueApi.ts      # Wrappers LoL (summoner, league, matchv5)
│   ├── tftApi.ts         # Wrappers TFT
│   ├── matchStats.ts     # Extraction des stats d'une partie
│   ├── score.ts          # Calcul du "score" d'une game
│   ├── tactician.ts      # Mapping des tacticiens TFT (via tft-tactician.json)
│   ├── customMessages.ts # Templates d'embeds custom
│   ├── types.ts          # Types partagés Riot
│   ├── region.ts         # Régions supportées (EUW, EUNE, NA, KR, BR, LAN, LAS, OCE, TR, RU, JP) + REGION_CHOICES + mapping vers la plateforme Riot
│   └── index.ts          # Barrel export
├── tracking/
│   ├── tracking.ts       # Orchestration: trackPlayers(), initLastDayInfo(), generateRecapOfTheDay()
│   ├── gameProcessors.ts # leagueGameProcessor + tftGameProcessor + processGameType
│   ├── sendMessage.ts    # Génération et envoi des embeds (match + recap)
│   ├── periodRecap.ts    # Récaps mensuel + annuel (generateMonthlyRecap / generateYearlyRecap)
│   ├── recapStats.ts     # Stats pures des récaps (moyennes, meilleur rang, série, meilleur mois, top champions/traits, plages de dates)
│   ├── lock.ts           # runExclusive — sérialise tracking, reset quotidien et pre-run
│   ├── purge.ts          # purgeOldGames (cleanup > 24 mois)
│   ├── util.ts           # isTimestampInRecapRange et autres helpers
│   └── GameQueueType.ts  # enum GameQueueType (RANKED_SOLO_5x5, RANKED_FLEX_SR, RANKED_CLASH, RANKED_5v5, RANKED_TFT, RANKED_TFT_DOUBLE_UP) + ManagedGameQueueType
├── translation/
│   └── translation.ts    # getTranslations(lang) → GameTranslations (FR + EN)
├── logger/
│   └── logger.ts         # Instance winston (Console + DailyRotateFile)
├── error/
│   └── error.ts          # AppError + ErrorTypes
└── ...
```

Fichiers à la racine: `tft-tactician.json` (cache local des tacticiens TFT, MAJ quotidienne via DDragon), `database.sqlite` (gitignoré), `logs/YYYY-MM-DD.log` (gitignoré via pattern logs).

## Database

- **SQLite** via Sequelize, fichier `database.sqlite` à la racine (gitignoré).
- Schéma principal:
  - `Server` — un enregistrement par serveur Discord (`serverid` unique, `channelid` unique, toggles, langue).
  - `Player` — un enregistrement par joueur tracké (`puuid`, `tftpuuid`, `serverid`, `gameName`, `tagLine`, `region`, `lastGameID`, `lastTFTGameID`).
  - Tables de queue (`SoloQ`, `FlexQ`, `ClashQ`, `Ranked5v5`, `SoloTFT`, `DoubleTFT`) — `hasOne` depuis Player, stockent `currentRank/Tier/LP`, `oldRank/Tier/LP`, et `lastDay*` pour le récap quotidien.
  - `LeagueGame` / `TFTGame` — `hasMany` depuis Player, snapshot détaillé par partie (KDA, CS, score, queueType, lpGain, rank/tier/lp before/after, etc.).
- Relations en **`CASCADE`** sur la `playerId`: supprimer un Player supprime toutes ses games et entrées de queue.
- SQLite désactive les FK par défaut — `initDB()` exécute `PRAGMA foreign_keys = ON;` avant le `sync()` pour que les `onDelete: 'CASCADE'` soient respectés.
- **Init**: `initDB()` fait `sequelize.sync({ force: false })`, `dropLegacyColumns()` (colonnes retirées des modèles mais encore en base — `sync` ne les supprime jamais), puis `backfillQueueTables()` pour créer les entrées de queue manquantes pour les joueurs existants (utile après ajout d'un nouveau type de queue).
- **`Player.lastGameID` / `lastTFTGameID`** servent de pointeur "dernière partie connue" pour ne pas retraiter les anciennes games à chaque cycle.

## Riot API

Deux clients distincts dans `src/riot/config.ts`:

- `riotApi` (clé `RIOT_API`) — LoL: `summoner`, `account`, `league`, `matchv5`.
- `riotApiTFT` (clé `RIOT_API_TFT`) — TFT: `tft-summoner-v1`, `tft-match-v1`, `tft-league-v1`, `account`.

**Cache local** activé avec TTL par méthode (en ms). Les clés de cache sont préfixées par la clé API (`lol` / `tft`), et la `Promise` en cours est partagée entre appelants concurrents (les échecs ne sont pas mis en cache):
- `GET_BY_PUUID` (summoner / account): 60 000
- `GET_ENTRIES_BY_PUUID` (league): 30 000
- `GET_MATCH_BY_ID`: 30 000
- `GET_IDS_BY_PUUID` (matchlist): 60 000 (partagé par tous les serveurs d'un même cycle). La liste demande `MATCH_HISTORY_DEPTH` (10) ids : une seule requête quel que soit `count`, seuls les ids nouveaux déclenchent un appel de détail.

**Rate-limit** via `Bottleneck` (`limitedRequest(key, fn)` wrapper) — **un limiter par clé** (`lol` = RIOT_API, `tft` = RIOT_API_TFT), soit 2 × 100 req / 2 min au total par défaut (surchargeable, cf. variables d'environnement):
- `minTime: 50ms` (max 20 req/s)
- `reservoir: 100` requêtes par limiter
- refresh toutes les **120 000ms** (2 min)

Tous les appels Riot doivent passer par `limitedRequest(() => api.method(...))`.

**`tft-tactician.json`** — cache local des tacticiens TFT, MAJ quotidienne depuis DDragon (`https://ddragon.leagueoflegends.com/cdn/<version>/data/en_US/tft-tactician.json`), gardé dans `src/index.ts` via `TACTICIAN_FILE_PATH`.

## Tracking & Cron Jobs

Tous déclarés dans `src/index.ts` au `Events.ClientReady`:

| Cron          | Action                                              |
|---------------|-----------------------------------------------------|
| `*/5 * * * *` | `trackPlayers(false)` — vérif des nouvelles games (`noOverlap`: un cycle encore en cours fait sauter le suivant ; dans `runExclusive`) |
| `33 6 * * *`  | `generateRecapOfTheDay()` + `initLastDayInfo(true)` — récap quotidien du matin + reset des compteurs (dans `runExclusive`, attend la fin d'un cycle de tracking en cours) |
| `0 10 * * *`  | `updateTFTTacticianFile()` — MAJ DDragon            |
| `0 8 1 * *`   | `generateMonthlyRecap()` — récap mensuel du mois précédent |
| `0 9 1 1 *`   | `generateYearlyRecap()` — récap annuel de l'année précédente |
| `0 0 1 * *`   | `purgeOldGames(2)` — supprime les games > 24 mois (avant le 1er du mois courant, N-2) |

Au démarrage (pre-run):
1. `deployCommands()` — enregistre les slash commands globalement
2. `initDB()` — sync + backfill
3. `initLastDayInfo(false)` — snapshot "lastDay" des lignes qui n'en ont pas pour la journée (rang Riot actuel)
4. `trackPlayers(true)` — premier passage, avec flag `firstRun` (rattrape les games jouées pendant l'arrêt, sans notification)

Les étapes 3 et 4 tournent dans `runExclusive`.

**Traitement des nouvelles games** (`processGameType` → `handleNewMatches`, `tracking/gameProcessors.ts`) : les ids plus récents que `lastGameID` (`getNewMatchIds`) sont traités du plus ancien au plus récent, `lastGameID` avançant après chacun. Riot ne donnant que le rang *actuel*, seule la dernière game de chaque queue du lot reçoit la mise à jour du rang, le gain de LP et la notification (`planMatches`) ; les plus anciennes (possible seulement après un arrêt) sont comptées et sauvegardées sans LP — le gain de la dernière les couvre, donc les totaux mensuels/annuels restent justes.

**Snapshot quotidien** (`initLastDayInfo`) : n'écrit que `lastDay*` (jamais `current*` / `old*`, sauf pour initialiser une ligne sans aucun rang). Au reset de 6h33, le snapshot = rang déjà connu du bot, pour qu'une game en attente de mise à jour Riot ne soit pas annoncée à +0 LP.

`GuildDelete` → `deleteAllPlayersOfServer(serverId)` + `deleteServer(serverId)` (cleanup automatique quand le bot quitte un serveur).

## Commands

| Commande        | Description                                                          | Fichier              |
|-----------------|----------------------------------------------------------------------|----------------------|
| `/init`         | Setup serveur: channel + toggles Flex/TFT + langue (refuse un salon où le bot ne peut pas voir/écrire/intégrer des liens) | `commands/init.ts`   |
| `/addplayer`    | Ajoute un joueur au suivi (`accountname`, `tag`, `region`), plafonné à `MAX_PLAYERS_PER_SERVER` | `commands/addPlayer.ts` |
| `/deleteplayer` | Supprime un joueur (`player`, autocomplétion sur les joueurs suivis — seule commande avec un handler `autocomplete`) | `commands/deletePlayer.ts` |
| `/list`         | Liste les joueurs suivis du serveur                                  | `commands/list.ts`   |
| `/leaderboard`  | Classement général des joueurs                                       | `commands/leaderboard.ts` |
| `/monthlyrecap` | Génère manuellement un récap mensuel (`month`, `year`)               | `commands/monthlyRecap.ts` |
| `/yearlyrecap`  | Génère manuellement un récap annuel (`year`, l'année en cours = depuis le 1er janvier) | `commands/yearlyRecap.ts` |
| `/flextoggle`   | Toggle tracking Flex pour le serveur                                 | `commands/flexToggle.ts` |
| `/tfttoggle`    | Toggle tracking TFT pour le serveur                                  | `commands/tftToggle.ts` |
| `/language`     | Change la langue du serveur (FR/EN)                                  | `commands/language.ts` |
| `/help`         | Affiche le guide d'utilisation (langue du serveur, `en` avant `/init`) | `commands/help.ts`   |

Toutes les commandes sont déployées **globalement** (`Routes.applicationCommands`), pas par-guild.

Toutes les commandes sont limitées aux serveurs (`setContexts(InteractionContextType.Guild)`, pas de MP). `/init`, `/deleteplayer`, `/flextoggle`, `/tfttoggle`, `/language`, `/monthlyrecap` et `/yearlyrecap` exigent par défaut la permission **Gérer le serveur** (`setDefaultMemberPermissions(ManageGuild)`) — les admins peuvent l'ajuster dans Paramètres du serveur → Intégrations. Le client ne demande que l'intent `Guilds` (le bot ne lit aucun message).

## i18n

- Source unique dans `src/translation/translation.ts`.
- `getTranslations(lang: string): GameTranslations` — retourne FR ou EN, fallback EN si langue inconnue.
- `GameTranslations` couvre: titres d'embeds, labels de stats, queues, placements TFT, winrate, etc., ainsi que toutes les réponses des commandes (groupes `leaderboard*`, `list`, `monthlyRecapCommand`, `help`, `commands`). Les commandes résolvent la langue via `getCommandLang(guildId)` (`commands/commandError.ts`, `en` si le serveur n'est pas initialisé) et passent les traductions à `replyCommandError`.
- Pour ajouter une langue: ajouter une entrée dans `allTranslations` avec la même structure que `fr` / `en`, et typer la clé dans les `addChoices` du `language.ts` (et de `init.ts` si pertinent).
- La langue est stockée par serveur dans `Server.lang`.

## Logging

- `src/logger/logger.ts` exporte l'instance par défaut (`import logger from '.../logger'`).
- Console: colorisé, format `[timestamp] [level]: message`.
- Fichier: `logs/%DATE%.log` (rotation quotidienne), pattern `YYYY-MM-DD`, conservés **2 jours**, taille max **20MB** par fichier, format JSON avec stack trace pour les erreurs.
- Niveau par défaut: `info` en prod, `debug` sinon (`process.env.NODE_ENV`).
- **Toujours** logger via cette instance — pas de `console.log` dans le code applicatif.

## Conventions & Patterns

- **Une commande = un fichier** exportant `data` (`SlashCommandBuilder`) et `execute(interaction)`, puis agrégé dans `commands/index.ts` sous la map `commands`.
- **Erreurs typées** via `AppError` + `ErrorTypes` (`src/error/error.ts`). On attrape généralement dans la couche appelante et on log via `logger.error(...)`. Côté slash commands, le `catch` délègue à `replyCommandError(interaction, error, fallback, knownErrors)` (`commands/commandError.ts`) qui mappe les `AppError` connues (dont `SERVER_NOT_INITIALIZE`) et répond quel que soit l'état de l'interaction (fresh / deferred / replied).
- **Réponses éphémères** (`MessageFlags.Ephemeral`) sur les erreurs d'interaction et l'embed `/help`.
- **Channel de sortie** = `Server.channelid` du serveur — c'est là que partent les embeds de fin de partie, récap quotidien et récap mensuel.
- **GuildDelete** → nettoyage complet (players + server). Pas besoin de gérer manuellement.
- **Toggles par serveur**: `Server.flextoggle` contrôle le tracking Flex, `Server.tfttoggle` contrôle TFT et TFT Double. SoloQ, Clash et Ranked 5v5 toujours actifs.
- **Pas de `console.log`** dans le code applicatif — toujours `logger.info/warn/error`.
- **ESLint flat config** présent (`eslint.config.mjs`) avec `typescript-eslint` recommended, `eqeqeq` (null ignoré) et `no-floating-promises` — script `npm run lint` (`eslint src`). Tests unitaires: **vitest** (`npm test`), fichiers `*.test.ts` à côté des modules.

## Verification

Les commandes de vérif:

```bash
npm run lint     # ESLint (flat config, typescript-eslint)
npm test         # vitest — tests unitaires (logique pure: LP, score, tri, i18n)
npm run build    # tsc --noEmit (type-check strict) + tsup (bundle)
```

Cette commande lance d'abord `tsc --noEmit` (**TypeScript strict mode**, `tsconfig.json`) qui remonte toute erreur de type, puis `tsup` qui bundle vers `dist/`. À lancer après toute modification pour valider la compilation. (Note: `tsup`/esbuild ne type-check pas — c'est le `tsc --noEmit` qui joue ce rôle.)

Pour vérifier le runtime manuellement: `npm run dev` (hot-reload) ou `npm start` après `npm run build`.

## Gotchas

- **SoloQ, Clash et Ranked 5v5 toujours actifs** au récap quotidien, indépendamment du jour de la semaine ou des toggles serveur. Flex est contrôlé par `Server.flextoggle`, TFT et TFT Double par `Server.tfttoggle`. L'ancienne colonne `Server.tftdoubletoggle` (jamais exposée) est supprimée au démarrage par `dropLegacyColumns()` (`init_database.ts`).
- **TFT Double** partage le toggle TFT (`server.tfttoggle`), pas un toggle séparé.
- **Déploiement global des commands** (`Routes.applicationCommands` dans `deploy-commands.ts`) — la propagation aux serveurs peut prendre jusqu'à 1h après changement de définition.
- **Imports** : le tracking importe `client` depuis `src/client.ts`, jamais depuis `src/index.ts` (qui se connecte et déclare les crons à l'import).
- **Logs quotidiens** dans `logs/` — bien que non listés explicitement dans `.gitignore`, ils ne sont **pas** versionnés (`*.log` et `logs/` y figurent).
- **Fichier `database.sqlite`** créé au runtime à la racine — gitignoré, ne pas le commit.
- **LP Master+** : Master, Grandmaster et Challenger partagent une seule échelle de LP continue — `getAbsoluteLP` renvoie `2800 + lp` pour les trois (un GM à 520 LP n'est pas « +1000 »).
- **`LeagueGame.teamRank`** stocke le libellé traduit dans la langue du serveur au moment de la game ; `getTeamRankPositionFromLabel` le relit quelle que soit la langue.
- **Meilleur rang des récaps** : calculé depuis `tierAfter/rankAfter/lpAfter`, absents des games sauvegardées avant la correction des noms de colonnes — la ligne est omise quand aucun rang n'est connu.
- **Rang Riot en retard sur match-v5** : quand une nouvelle game apparaît mais que league-v4 / tft-league renvoie encore exactement le rang stocké, `handleNewGame` (`tracking/gameProcessors.ts`) ne fait rien (ni `lastGameID`, ni compteurs) et la game est retraitée au cycle suivant. Au-delà de `RANK_UPDATE_GRACE_MS` (20 min après la fin de la game) elle est traitée telle quelle — voir `isRankUpdatePending` (`tracking/util.ts`). Pas d'attente au `firstRun`.
- **TypeScript épinglé en `~6.0`** : typescript-eslint 8 exige `typescript < 6.1`. Passer à TS 6.1+/7 attendra une version de typescript-eslint qui le supporte.
- **Override `minimatch` `^11.0.4`** (`package.json`) : ESLint 10 et typescript-estree tirent `minimatch` 10.x, vulnérable (GHSA-g3hv-75wg-m249, dev uniquement). À retirer quand ils dépendront d'une version corrigée.
- **tsup 9** requiert Node `^22.18` (ou 24.11+) pour builder.
