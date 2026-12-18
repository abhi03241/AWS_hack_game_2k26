# Colour Strike — Real-Life AR Laser Tag

**Colour Strike** is a real-time, mobile-first multiplayer **AR Laser Tag** web game built with Node.js, Express, Socket.IO, HTML5 Canvas computer vision, and WebAudio synthesis. Players wear differently coloured T-shirts, open the web app on their phones, and tag opponents in the real world by aiming their camera crosshair at an opponent's shirt colour and tapping **FIRE**.

- **Play Live (Frontend on Vercel)**: https://aws-hack-game-2k26.vercel.app/
- **Game Server (Backend on Render)**: https://aws-hack-game-2k26.onrender.com *(free tier may take ~30s to wake up on first visit)*

> Looking for a quick walkthrough for hosting a match with friends or cousins? See **[GUIDE.md](./GUIDE.md)**.

---

## Why T-Shirt Colour Detection?

Traditional laser tag requires expensive infrared vests, chest sensors, or printed QR markers that wrinkle, tear, or fail to scan when someone runs or turns sideways. **Colour Strike** uses **T-shirt colour detection** so anyone—friends, classmates, or cousins at a family gathering, backyard, park, or hostel—can start playing in under 30 seconds with nothing more than their smartphones and everyday T-shirts:

- **Zero Hardware Cost**: No IR guns, vests, or printed vests/QR codes needed.
- **360° Natural Visibility**: A solid T-shirt colour is visible from the front, side, and back while running, ducking, or peeking around corners.
- **Works at Real-World Distance**: HSV colour percentage sampling across a `60×60` px reticle zone still locks onto a shirt at several meters, whereas small QR codes require close, steady framing.
- **Instant Setup for Groups**: With **10 distinct shirt colours** (`red`, `orange`, `yellow`, `green`, `cyan`, `blue`, `purple`, `pink`, `white`, `black`), up to 10 friends or cousins can jump straight into a private custom room together.

---

## Key Features

- **Common Server & Private Custom Rooms**:
  - **Common Server (`COMMON`)**: Persistent public arena (`Common Arena`) showing live player counts and taken colours before you join.
  - **Custom Rooms**: Generate a unique 6-character room code (excluding ambiguous `0/O/1/I/L`) and share a one-tap `?room=CODE` invite link to play privately with friends.
- **Waiting / Staging Lobby**:
  - Matches do **not** start immediately when the 1st player joins. Players gather in a Squad Lobby showing live roster, shirt colours, `HOST` badge, and `READY / WAITING` states.
  - **Common Server** automatically begins a `15s` countdown once `2+` players are in the lobby.
  - **Custom Room** lets the Host configure match rules and launch with a `3s` countdown via **START MATCH** (automatically promotes a new host if the host disconnects).
- **Customizable Match Timer & Win Target**:
  - Presets for `2m`, `3m`, `5m`, `10m` or custom duration (`1–30` minutes), plus Kill Limit (`5`, `10`, `15`, `20`, or `TIME ONLY`).
  - Server-synced `MM:SS` countdown clock in the top HUD.
- **10-Colour HSV Vision Engine**:
  - Samples the central `60×60` px reticle at `10 FPS` with `3`-frame temporal smoothing (`SMOOTH_FRAMES: 3`).
  - Quick sensitivity toggle (`◎` cycles hue tolerance `12 / 20 / 28`) plus a live **Vision Debug** panel (`⚙`).
- **Combat, Power-Ups & Kill Streaks**:
  - `DOUBLE` (2× damage + +50 kill bonus), `SHIELD` (blocks incoming shots), `MEDKIT` (+40 HP instant heal), and `RAPID` (server accepts `150ms` fire cooldown).
  - Streak callouts (`FIRST BLOOD`, `DOUBLE KILL`, `RAMPAGE`, `UNSTOPPABLE`).
- **Landscape Mobile UX & WebAudio**:
  - Requests fullscreen + `landscape` orientation during active gameplay with a portrait-mode rotation prompt (`#landscape-overlay`).
  - Programmatic WebAudio SFX (`public/audio.js`)—no external MP3/WAV assets required.
  - Built-in **Simulate Hit** (`🎯`) test mode for indoor/desktop testing without a live target.

---

## Game Rules

### 1. Lobby & Room Rules
- Each room supports up to **10 players** (`MAX_PLAYERS = 10`).
- **One Unique Colour Per Player**: Two players in the same room cannot wear/pick the same shirt colour, because colour is used to identify who you hit. Colours already picked in your chosen room are marked `TAKEN`.
- **Starting the Match**:
  - **Common Server**: Waits until at least **2 players** join, then runs a **15-second countdown**. If players leave and count drops below 2 during countdown, it returns to waiting.
  - **Custom Room**: Waits until the **Host** clicks **START MATCH** (runs a **3-second countdown**). Players joining after a match starts enter mid-match.

### 2. Combat & Controls
- **Health**: `100 HP` max; each laser hit deals `20` damage (`40` damage with `DOUBLE` power-up).
- **Magazine & Reload**: `30` rounds per magazine; firing rate limit is `300ms` (`150ms` server-side with `RAPID`). Tap `↻` or hold **FIRE** (`500ms`) to reload (`2000ms` reload time).
- **Targeting**: Keep an opponent's shirt centered inside the reticle until it locks red (`LOCKED • NAME`), then tap **FIRE**. You cannot shoot yourself or already-eliminated players.
- **Elimination & Respawn**: At `0 HP`, you are eliminated for `5 seconds`, then automatically respawn with `100 HP` and `30` ammo.
- **Scoring**: `+100` points per elimination (`+150` while `DOUBLE` is active).

### 3. Power-Ups (Spawn Every 30s, Last 15s)
| Power-Up | Icon | Effect |
|----------|------|--------|
| **Double Damage** | `⚡` | Deals `40` damage per hit and awards `+50` bonus score per kill for `15s`. |
| **Shield** | `🛡` | Blocks incoming laser hits for `15s`. |
| **Medkit** | `✚` | Instantly restores `+40 HP` (capped at `100 HP`). |
| **Rapid Fire** | `»` | Reduces server shot cooldown from `300ms` to `150ms` for `15s`. |

### 4. Kill Streaks
Consecutive eliminations without dying trigger on-screen callouts and audio cues:
- First kill of the player: `FIRST BLOOD`
- 2 streak: `DOUBLE KILL`
- 3 streak: `RAMPAGE`
- Every 5 streak (`5, 10, 15...`): `UNSTOPPABLE`

### 5. Winning the Match
- **Kill Limit Reached**: First player to reach the configured `winScore` (default `10`, range `1–50`) wins immediately (`SCORE_LIMIT`).
- **Time Up**: When the match timer (`1–30` mins, default `3:00`) hits `00:00` (`TIME_UP`), the player with the highest **Kills** wins (tie-breakers: **Score**, then fewest **Deaths**).
- **Time-Only Mode**: Setting Kill Limit to `TIME ONLY` (`winScore = 0`) disables the kill cap so the match runs for the full timer.

---

## Commands & Setup

### Prerequisites
- **Node.js** `>= 18.0.0`
- **HTTPS** in production/LAN mobile play (browsers block `navigator.mediaDevices.getUserMedia` camera access on non-HTTPS origins other than `localhost`).

### Local Installation & Run
```bash
# 1. Install dependencies
npm install

# 2. Start the server (default port 3000)
npm start
# or
npm run dev

# 3. Verify health endpoint
curl http://localhost:3000/health
```

### Syntax & Verification Commands
```bash
# Check server and client JavaScript syntax
node --check server.js
node --check public/app.js
node --check public/audio.js
```

### Expose Over HTTPS for Mobile Phones
Browsers require HTTPS to open phone cameras over Wi-Fi/4G:

#### Option A: ngrok (Fastest for playing with friends/cousins)
```bash
npm start
# In another terminal:
ngrok http 3000
```
Share the generated `https://xxxx.ngrok-free.app` URL with everyone.

#### Option B: Deploy to Render / Railway / Cloud Node Host
- **Build Command**: `npm install`
- **Start Command**: `npm start`
- **Port**: Reads `process.env.PORT || 3000` automatically and provides HTTPS out of the box.

#### Option C: Split Deployment (Vercel Frontend + Render Backend)
- `vercel.json` configures Vercel (`outputDirectory: "public"`, `buildCommand: ""`) to serve the static frontend over HTTPS at `https://aws-hack-game-2k26.vercel.app/`.
- `public/app.js` automatically connects Socket.IO to `https://aws-hack-game-2k26.onrender.com` when hosted off `localhost` / `*.onrender.com`, and wakes up the Render server via `/health` on load.

### Git Workflow Commands
```bash
git status
git add server.js public/index.html public/style.css public/app.js public/audio.js README.md GUIDE.md
git commit -m "docs: update README and add player/host GUIDE"
git push
```

---

## Technical Limitations & Design Reasons

1. **10-Player Room Cap & Unique Colours Only**:
   - *Reason*: Because detection identifies targets solely by shirt colour (no QR tags or Bluetooth beacons), two players in the same room wearing the same colour would be indistinguishable to the camera. Therefore each room enforces 1 unique colour per player across the 10 supported colours.
2. **Lighting, Shadows & Colour Overlap Sensitivity**:
   - *Reason*: Real-world phone cameras adjust white balance and exposure dynamically. Dim indoor lighting can make dark colours (`navy`, `purple`, `red`) fall below `maxV: 0.17` and register as `black`, while harsh sunlight glare can wash bright colours toward `white`.
   - *Mitigation*: Players can cycle hue tolerance (`◎`: `12`, `20`, `28`) or fine-tune Tolerance (`5–50`) and Match Threshold (`10–60%`) live in the Vision Debug overlay (`⚙`).
3. **Patterned / Multi-Coloured Shirts**:
   - *Reason*: The detector requires at least `30%` (default `threshold`) of the `60×60` center box to match one colour across `3` consecutive frames. Heavy graphics, stripes, or jackets covering the chest reduce match percentage. Solid-colour T-shirts work best.
4. **HTTPS Requirement for Camera Access**:
   - *Reason*: Modern mobile browsers (iOS Safari, Android Chrome) enforce secure contexts (`https://` or `http://localhost`) for `getUserMedia`. Opening a raw LAN IP like `http://192.168.x.x:3000` on a phone will be blocked by the browser unless tunneled via HTTPS (e.g., ngrok or a deployed HTTPS host).
5. **Client-Side Vision Trust Model**:
   - *Reason*: Video frames stay on the player's phone and never stream over the network (preserving low latency and privacy). However, because hit target IDs are reported by the shooter's client, this is designed for friendly/casual play rather than competitive anti-cheat tournaments.
6. **In-Memory Rooms (No Database)**:
   - *Reason*: Rooms, scores, and player sessions live in server RAM (`rooms` Map) for zero-setup deployment and instant cleanup when custom rooms empty out. Restarting the Node process clears active rooms and scores.
7. **Rapid Fire Client Cooldown Note**:
   - *Current behavior*: `server.js` lowers shot cooldown to `150ms` when `RAPID` is active (`RAPID_FIRE_RATE_LIMIT`), while `public/app.js` currently still enforces `CONFIG.FIRE_RATE` (`300ms`) locally before emitting `fire`.
8. **Calibration Screen**:
   - *Current behavior*: `#screen-calibrate` markup and `confirmCal()` helper exist in `public/index.html` and `public/app.js`, while active matches transition directly from the Waiting Lobby (`#screen-staging`) into `#screen-game`.

---

## Project Structure

```text
GameForAWS/
├── package.json          # Dependencies (express, socket.io, uuid) & npm scripts
├── server.js             # Express static server (/health) + room-scoped Socket.IO game engine
├── vercel.json           # Vercel static output configuration (serves public/)
├── README.md             # Technical overview, rules, commands, and limitations
├── GUIDE.md              # Step-by-step guide for players & room hosts
└── public/
    ├── index.html        # Screens: Lobby, Staging, Calibrate, Game HUD, Eliminated, Results
    ├── style.css         # Tactical neon UI, 10-colour grid, HUD, landscape & streak overlays
    ├── app.js            # Room UI, camera loop, 10-colour HSV detector, HUD & socket client
    └── audio.js          # WebAudio API programmatic sound synthesizer (AudioEngine)
```

---

## Server Configuration & Socket Events

### Key Constants (`server.js` & `public/app.js`)
- `MAX_HEALTH`: `100` | `DAMAGE_PER_HIT`: `20` | `AMMO_CAPACITY`: `30`
- `RELOAD_TIME`: `2000ms` | `FIRE_RATE_LIMIT`: `300ms` (`150ms` server-side on `RAPID`) | `RESPAWN_TIME`: `5000ms`
- `DEFAULT_MATCH_DURATION_SEC`: `180` (range `60–1800`) | `DEFAULT_WIN_SCORE`: `10` (`0` = Time Only)
- `SAMPLE_SIZE`: `60` px | `DETECTION_FPS`: `10` | `SMOOTH_FRAMES`: `3` | `DEFAULT_TOLERANCE`: `20` | `DEFAULT_THRESHOLD`: `30%`

### Socket.IO Events
- **Client → Server**: `getLobbyInfo`, `createRoom`, `joinLobby`, `updateRoomSettings`, `toggleReady`, `startMatchNow`, `leaveRoom`, `fire`, `reload`, `claimPowerUp`, `simulateHit`, `playAgain`
- **Server → Client**: `lobbyInfo`, `commonRoomInfo`, `joinedLobby`, `joinError`, `leftRoom`, `gameState`, `matchCountdownStarted`, `gameStarted`, `returnedToStaging`, `hostChanged`, `gameEnded`, `playerJoined`, `playerLeft`, `hitResult`, `playerHit`, `playerDeath`, `playerRespawned`, `killConfirmed`, `killFeed`, `killStreak`, `ammoUpdate`, `reloading`, `emptyMagazine`, `powerUpSpawned`, `powerUpClaimed`, `powerUpDespawned`, `powerUpActivated`, `powerUpExpired`, `medkitApplied`, `shieldBlocked`
