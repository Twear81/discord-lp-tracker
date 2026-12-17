# Discord LP-Tracker

## 📌 Description
Discord LP-Tracker is a Discord bot that tracks the match history of you and your friends in League of Legends. The bot sends a message every time a tracked player finishes a game. Every morning, it provides a recap of wins, losses, and LP gains for each tracked player. It supports SoloQ, Flex, Clash, and Ranked 5v5 queues.

### 🔍 APIs Used
The bot uses Riot APIs:
- `matchv5`
- `summoner`
- `account`
- `league`
- `tft-summoner-v1`
- `tft-match-v1`
- `tft-league-v1`

### 🛠️ Technologies
The bot is built using:
- **Node.js 24+**
- **TypeScript** (strict mode)
- **discord.js**
- **SQLite** via Node's built-in `node:sqlite` (no native dependency)
- **[twisted](https://github.com/twirkabir/twisted)** — Riot API client
- **node-cron** — scheduled jobs
- **bottleneck** — per-key rate-limiting on Riot API calls
- **winston** + **winston-daily-rotate-file** — rotating logs
- **[@napi-rs/canvas](https://github.com/Brooooooklyn/canvas)** — yearly banner and LP chart drawn locally (prebuilt binaries, nothing to compile); the fonts (Inter, Cinzel, SIL OFL) ship in `assets/fonts/`

## 🚀 Features
All messages use **Discord Components V2** (cards with a coloured accent, thumbnails, link buttons).

- ✅ Real-time match tracking (SoloQ, Flex, Clash, Ranked 5v5, TFT, TFT Double Up, Inhouse)
- ✅ End-of-game cards: result and LP up front, rank progression, stats, promotion / demotion, records and streaks "since tracking began", custom remarks
- ✅ **Grouped cards**: friends of the same game on a server share one message (team victory / defeat, opposing teams, TFT by placement)
- ✅ Daily recap per queue: collective summary, awards, 🟩🟥 squares of the day, per-player rank progression
- ✅ Monthly recap: summary, awards and one block per player (rank emblem, winrate, KDA, favorites)
- ✅ Yearly recap: locally drawn banner, awards with funny names, complete player summaries, a closing line (split over as many messages as needed)
- ✅ Interactive leaderboard (ephemeral): queue select, pagination, top 3 highlighted, 30-day progression; pick a player to open their **profile** with a dark LP chart drawn from the saved games
- ✅ Toggle tracking per game mode (Flex / TFT / Inhouse)
- ✅ Multilingual: English & French

Sample payloads (JSON and images) are in [`docs/examples`](docs/examples); regenerate them with `EXPORT_EXAMPLES=1 npx vitest run`. Paste a JSON file in a Components V2 previewer to see it.

## 📌 Bot Usage Guide
Welcome! Here are the commands to use the bot properly:

### 🔹 Initialization
- `/init` : Initializes the bot for your server.
- `/flextoggle` : Toggle Flex queue Tracking for your server.
- `/tfttoggle` : Toggle TFT queue Tracking for your server.

### 🔹 Adding Players
- `/addplayer accountname:<name> tag:<tag> region:<region>` : Adds a player to the tracking list.

### 🔹 Player Management
- `/deleteplayer player:<name#tag>` : Removes a player from the list (with autocompletion).
- `/list` : Displays the list of tracked players.
- `/leaderboard` : Interactive ranking of the players (queue select, pages, player profile with an LP chart).

### 🔹 Monthly Recap
- `/monthlyrecap month:<month> year:<year>` : Manually generates a monthly recap for players.
- 📢 On the 1st of each month, the bot automatically sends a recap of the previous month for all players.

### 🔹 Yearly Recap
- `/yearlyrecap year:<year>` : Manually generates a yearly recap (the current year gives the year to date).
- 📢 On January 1st, the bot automatically sends the recap of the past year.

### 🔹 Daily Recap
📢 Every morning, the bot sends one card per queue:
- LP of the day, games, wins / losses, active players
- 🏆 Player of the day / 🥶 Tough day
- Per player: rank progression, promotion / demotion, 🟩🟥 squares

### 🔹 Language Selection
- `/language` : Switch the bot's language between English and French. 🌍

*Need help? Feel free to ask!*

## 📦 Installation
```bash
git clone https://github.com/Twear81/discord-lp-tracker.git
cd discord-lp-tracker
npm install
```

## ⚙️ Configuration
Set up the required environment variables:
```bash
export DISCORD_TOKEN=your_discord_bot_token
export DISCORD_CLIENTID=your_discord_clientid
export RIOT_API=your_riot_api_key
export RIOT_API_TFT=your_riot_api_tft_key
```
Alternatively, you can use a `.env` file:
```env
DISCORD_TOKEN=your_discord_bot_token
DISCORD_CLIENTID=your_discord_clientid
RIOT_API=your_riot_api_key
RIOT_API_TFT=your_riot_api_tft_key

# Optional
# TZ=Europe/Paris                 # timezone of the crons and of the daily recap window
# MAX_PLAYERS_PER_SERVER=30       # /addplayer cap per Discord server
# RIOT_RATE_LIMIT=100             # Riot requests per window and per key (raise it with a production key)
# RIOT_RATE_WINDOW_MS=120000
# RIOT_MIN_TIME_MS=70
# BACKUP_DIR=backups             # dedicated folder for daily copies
# DAILY_BACKUPS_KEPT=14          # 0 disables the daily job
```
Then build and run the bot (Node.js 24 or later is required):
```bash
npm run build
npm start
```

On startup the database (`database.sqlite`) is created or migrated automatically; before any migration the previous file is copied to `database.backup-v<N>-<date>.sqlite`. A Riot account followed by several Discord servers is tracked once and announced on each of them.

Daily SQLite backups run at 04:15 in the configured timezone. The job rotates only `lp-daily-YYYY-MM-DD.sqlite` in the backup directory. Migration backups remain separate. Allow space for the retained files and one temporary copy. Keep a separate off-host backup.

The daily recap uses saved games from 06:33 to the next 06:33, excluding the end time. If a Riot match detail is missing, the account retries the batch before assigning LP. Temporary Discord failures get up to two more attempts in memory on subsequent cycles.

## 🤝 Contributing
Pull requests are welcome! Feel free to fork the repository and submit your improvements.