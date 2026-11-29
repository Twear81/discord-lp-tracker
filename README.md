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

## 🚀 Features
- ✅ Real-time match tracking (SoloQ, Flex, Clash, Ranked 5v5, TFT)
- ✅ Daily performance recap for tracked players
- ✅ Monthly recap (automatic on the 1st of each month or manual)
- ✅ Yearly recap with peak rank, best win streak, best month and favorite champions / traits (automatic on January 1st or manual)
- ✅ Leaderboard support
- ✅ Toggle tracking per game mode (Flex / TFT)
- ✅ Multilingual: English & French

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
- `/leaderboard` : Shows the general ranking of players.

### 🔹 Monthly Recap
- `/monthlyrecap month:<month> year:<year>` : Manually generates a monthly recap for players.
- 📢 On the 1st of each month, the bot automatically sends a recap of the previous month for all players.

### 🔹 Yearly Recap
- `/yearlyrecap year:<year>` : Manually generates a yearly recap (the current year gives the year to date).
- 📢 On January 1st, the bot automatically sends the recap of the past year.

### 🔹 Daily Recap
📢 Every morning, the bot sends a performance summary:
- Wins / Losses 🎉💀
- LP gained / lost 📈📉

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
# RIOT_MIN_TIME_MS=50
```
Then build and run the bot (Node.js 24 or later is required):
```bash
npm run build
npm start
```

On startup the database (`database.sqlite`) is created or migrated automatically; before any migration the previous file is copied to `database.backup-v<N>-<date>.sqlite`. A Riot account followed by several Discord servers is tracked once and announced on each of them.

## 🤝 Contributing
Pull requests are welcome! Feel free to fork the repository and submit your improvements.