# Colour Strike — Player & Host Guide

Welcome to **Colour Strike**! This guide helps you and your friends or cousins set up a match in under a minute and get the best camera lock accuracy indoors or outdoors.

---

## 1. Before You Start (30-Second Prep)

1. **Pick Distinct Solid T-Shirts**:
   - Every player in the same room needs a **different shirt colour** from the 10 supported colours:
     `Red`, `Orange`, `Yellow`, `Green`, `Cyan`, `Blue`, `Purple`, `Pink`, `White`, `Black`.
   - Solid-colour T-shirts lock onto the crosshair much faster than striped, patterned, or multi-colour shirts.
2. **Use HTTPS on Phones**:
   - Open the deployed `https://...` URL (or your `ngrok` HTTPS link). Phone browsers block the rear camera on plain `http://` IP addresses.
3. **Allow Camera & Audio**:
   - When the match starts, allow **Camera** permission.
   - If you don't hear laser SFX on mobile, tap the **`🔊 Tap to enable audio`** pill at the top of the screen.

---

## 2. Hosting a Private Game with Friends / Cousins

1. Open the app and switch to the **CUSTOM ROOM** tab.
2. Keep **CREATE ROOM** selected, enter your **Callsign**, pick your **Shirt Colour**, and tap **CREATE ROOM & PLAY**.
3. You will enter the **Squad Waiting Lobby**:
   - Tap the **Room Badge (`ROOM: XXXXXX • COPY INVITE`)** at the top-left to copy the direct `?room=XXXXXX` invite link and send it in WhatsApp/Discord.
4. **Customize Match Rules** (Host only):
   - Choose **Match Duration**: `2 MIN`, `3 MIN`, `5 MIN`, `10 MIN`, or type a custom number (`1–30` minutes) and tap **SET**.
   - Choose **Kill Limit**: `5`, `10`, `15`, `20`, or `TIME ONLY` (highest kills when the clock hits `00:00` wins).
5. Wait for everyone to appear in the **Squad Roster** and tap **READY UP**.
6. Tap **START MATCH** — a `3s` countdown runs and everyone's camera launches together!

---

## 3. Joining a Friend's Room or the Common Server

- **Joining by Invite Link**: Simply open the `?room=XXXXXX` link your friend shared—it automatically opens **Join by Code** and checks which colours are still free.
- **Joining by Code Manually**:
  1. Tap **CUSTOM ROOM** → **JOIN BY CODE**.
  2. Type the 6-character Room Code and tap **CHECK**.
  3. Pick any available colour (taken colours are greyed out as `TAKEN`) and tap **JOIN CUSTOM ROOM**.
- **Playing in the Common Server**:
  1. Stay on the **COMMON SERVER** tab (shows live `● X/10` player count).
  2. Enter your name, pick an available colour, and tap **JOIN COMMON SERVER**.
  3. If you are the 1st player, you wait in the lobby; as soon as a 2nd player joins, a `15s` countdown starts automatically.

---

## 4. In-Game Controls & HUD (Landscape Mode)

Hold your phone **horizontally (landscape)** during active gameplay—if held vertically, a rotation prompt appears to keep the arena visible.

- **Aim & Lock**: Point the center reticle at an opponent's T-shirt. When matched, the crosshair turns red and displays `LOCKED • PLAYERNAME`.
- **FIRE** (Big red button): Tap to shoot (`20` damage, `30` rounds per magazine).
- **Reload**: Tap the small **`↻`** button on the Ammo card, or **hold FIRE for 0.5s** (`2s` reload time).
- **Power-Ups**: When a power-up appears in the Power-Up slot, tap **CLAIM**:
  - `⚡ DOUBLE DMG`: `40` damage per hit + `+50` bonus score per kill (`15s`).
  - `🛡 SHIELD`: Blocks incoming hits (`15s`).
  - `✚ MEDKIT`: Instant `+40 HP` heal.
  - `» RAPID FIRE`: Boosted fire rate (`15s`).
- **Top HUD Buttons**:
  - **`ROOM / COMMON` pill**: Tap to copy invite link.
  - **`EXIT`**: Leave the current room and return to the main lobby.
  - **`👥`**: Open/close the live Squad HP & player list.
  - **`◎` (Sensitivity)**: Cycle colour-lock hue tolerance (`12` strict → `20` balanced → `28` wide).
  - **`🎯` (Test Mode)**: Simulates a hit on a random alive opponent (great for testing without pointing at a shirt).
  - **`⚙` (Vision Debug)**: Shows the `60×60` pixel sample preview, live match `%` for all 10 colours, and Tolerance/Threshold sliders.

---

## 5. Tips for Best Colour Detection

| Situation | What to Do |
|-----------|------------|
| **Low indoor lighting** | Dark shirts (`blue`, `purple`, `red`) may read as `black`. Play in a well-lit room or pick bright colours (`yellow`, `orange`, `cyan`, `white`, `green`). |
| **Strong outdoor sunlight / glare** | Shiny/bright surfaces can look `white`. Tap `◎` or open `⚙` Debug and lower **Match Threshold** from `30%` to `20–25%`. |
| **False locks on walls/posters** | Increase **Match Threshold** to `35–45%` or cycle `◎` tolerance down to `12`. Avoid playing in front of walls matching a player's shirt colour. |
| **Camera didn't open** | Confirm you are on `https://` (not `http://192.168...`), grant browser camera permission, and refresh. |
| **UI looks outdated after update** | Restart the server (`Ctrl+C`, then `npm start`) and hard-refresh the browser (`Ctrl+Shift+R`). |
