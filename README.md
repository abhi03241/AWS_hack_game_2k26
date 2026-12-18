# Colour Strike

Multiplayer AR Laser Tag game using colour detection via mobile camera. Players wear coloured shirts (Red, Green, Navy Blue, White) and shoot by pointing their phone camera at opponents.

## Features

- **Real-time multiplayer** via Socket.IO
- **Colour-based hit detection** using Canvas getImageData + HSV analysis
- **Calibration system** - point at a shirt, tap Calibrate to learn that player's colour
- **PUBG-style HUD** with crosshair, health, ammo, kill feed, power-ups
- **Power-ups**: Double Damage (⚡) and Shield (🛡) spawn every 30s
- **Test Mode**: Simulate Hit button for demos without camera
- **Debug overlay** with sampled region preview, match percentages, tolerance/threshold sliders
- **WebAudio sound effects** - no external files needed
- **Mobile-first** - works in portrait/landscape, no scrolling, big touch targets
- **HTTPS required** for camera access (getUserMedia)

## Quick Start

### Local Development

```bash
# Install dependencies
npm install

# Start server
npm start

# Open http://localhost:3000 on your phone (same network)
```

### Expose via HTTPS (required for camera)

#### Option 1: ngrok (easiest)
```bash
# Install ngrok: https://ngrok.com/download
ngrok http 3000

# Use the https://xxxxx.ngrok-free.app URL on your phone
```

#### Option 2: Local HTTPS with mkcert
```bash
# Install mkcert
# Windows: choco install mkcert
# Mac: brew install mkcert
mkcert -install
mkcert localhost 127.0.0.1 ::1

# Update server.js to use the certs (see HTTPS section below)
npm start
```

### Deploy to Render

1. Push to GitHub
2. Create new **Web Service** on Render
3. Connect your repo
4. Settings:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Environment**: Node
5. Render provides HTTPS automatically - use the `https://your-app.onrender.com` URL

## How to Play

1. **Lobby**: Enter name, pick shirt colour (Red/Green/Blue/White - colours already taken are disabled)
2. **Calibrate**: Point crosshair at YOUR shirt, tap CALIBRATE. Confirm when match % is high (green bar)
3. **Game**: Fullscreen camera with crosshair
   - Tap **FIRE** (big red button) to shoot
   - Hold FIRE 0.5s to **reload** (30 bullets, 2s reload)
   - **Power-up**: When announced, tap CLAIM to get Double Damage or Shield for 15s
   - **Debug** (⚙): Shows sampled region, match %, adjust tolerance/threshold
   - **Simulate Hit** (🎯): Test mode - hits random enemy
4. **Eliminated**: 5s respawn timer
5. **Victory**: First to 10 kills wins. Play Again restarts match.

## Colour Detection Details

- Samples center **60×60 px** region around crosshair
- Converts to HSV, checks % pixels matching each player's calibrated colour
- **Red**: hue 0-15° (wraps 345-360°)
- **Green**: hue 90-150°
- **Blue**: hue 200-260°
- **White**: saturation < 0.15, value > 0.7
- Default threshold: **30%** match required
- Default tolerance: **20°** hue range

## Project Structure

```
qr-strike/
├── package.json
├── server.js          # Express + Socket.IO server
├── public/
│   ├── index.html     # All screens (lobby, calibrate, game, eliminated, results)
│   ├── style.css      # Neon sci-fi theme, mobile-first
│   ├── audio.js       # WebAudio sound effects (no files)
│   └── app.js         # Game client: camera, detection, HUD, sockets
├── .gitignore
└── README.md
```

## Server Events

| Event | Direction | Payload |
|-------|-----------|---------|
| `joinLobby` | Client→Server | `{ name, colour }` |
| `calibrate` | Client→Server | `{ playerId, hsv, colour }` |
| `fire` | Client→Server | `{ targetPlayerId }` |
| `reload` | Client→Server | - |
| `claimPowerUp` | Client→Server | `{ powerUpId, type }` |
| `simulateHit` | Client→Server | - |
| `playAgain` | Client→Server | - |
| `joinedLobby` | Server→Client | `{ playerId, colour, config }` |
| `gameState` | Server→Client | Full state sync |
| `hitResult` | Server→Client | `{ success, targetId, damage, killed, blocked }` |
| `playerHit` | Server→Client | `{ damage, health, from }` |
| `playerDeath` | Server→Client | `{ killedBy, respawnTime }` |
| `playerRespawned` | Server→Client | `{ health, ammo }` |
| `killFeed` | Server→Client | `{ killer, victim, weapon }` |
| `ammoUpdate` | Server→Client | `{ ammo }` |
| `powerUpSpawned` | Server→Client | `{ type, powerUpId, expiresAt }` |
| `powerUpClaimed` | Server→Client | `{ playerId, type }` |
| `powerUpActivated` | Server→Client | `{ type, duration }` |
| `gameEnded` | Server→Client | `{ winningTeam, scores }` |
| `gameReset` | Server→Client | `{ health, ammo }` |

## Configuration

Edit `CONFIG` in `server.js` and `app.js`:

```js
const CONFIG = {
  MAX_HEALTH: 100,
  DAMAGE_PER_HIT: 20,
  AMMO_CAPACITY: 30,
  RELOAD_TIME: 2000,
  FIRE_RATE_LIMIT: 300,
  RESPAWN_TIME: 5000,
  WIN_SCORE: 10,
  POWERUP_SPAWN_INTERVAL: 30000,
  POWERUP_DURATION: 15000,
  SAMPLE_SIZE: 60,
  DEFAULT_TOLERANCE: 20,
  DEFAULT_THRESHOLD: 30,
};
```

## Troubleshooting

| Issue | Fix |
|-------|-----|
| Camera not working | Must use HTTPS (ngrok/Render). Allow camera permission. |
| "Camera access denied" | Browser blocked camera. Click 🔒 in address bar → Allow. |
| Colours not detecting | Recalibrate in better lighting. Adjust tolerance/threshold in debug panel. |
| High latency | Use 5GHz WiFi. Deploy server closer to players. |
| Audio not playing | Tap screen once to unlock WebAudio (browser policy). |

## Tech Stack

- **Server**: Node.js, Express, Socket.IO, uuid
- **Client**: Vanilla HTML/CSS/JS (no build step)
- **Computer Vision**: Canvas getImageData + HSV conversion
- **Audio**: WebAudio API (programmatic synthesis)
- **Deployment**: Render, ngrok, or any Node host

## License

MIT - Hackathon project# AWS_hack_game_2k26
