/**
 * Colour Strike - Main Game Client (Free-for-All + Rooms)
 */

const CONFIG = {
  SAMPLE_SIZE: 60,
  DEFAULT_TOLERANCE: 20,
  DEFAULT_THRESHOLD: 30,
  FIRE_RATE: 300,
  RELOAD_TIME: 2000,
  MAX_AMMO: 30,
  MAX_HEALTH: 100,
  DAMAGE: 20,
  RESPAWN_TIME: 5000,
  WIN_SCORE: 10,
  POWERUP_DURATION: 15000,
  DETECTION_FPS: 10,
  SMOOTH_FRAMES: 3
};

const COLOUR_PROFILES = {
  red: { label: 'Red', css: '#ff3355', textOnSwatch: '#ffffff', hCenter: 0, halfWidth: 16, minS: 0.40, minV: 0.28 },
  orange: { label: 'Orange', css: '#ff7a00', textOnSwatch: '#000000', hCenter: 28, halfWidth: 13, minS: 0.48, minV: 0.38 },
  yellow: { label: 'Yellow', css: '#ffd600', textOnSwatch: '#000000', hCenter: 56, halfWidth: 16, minS: 0.42, minV: 0.45 },
  green: { label: 'Green', css: '#00e676', textOnSwatch: '#000000', hCenter: 120, halfWidth: 36, minS: 0.35, minV: 0.25 },
  cyan: { label: 'Cyan', css: '#00e5ff', textOnSwatch: '#000000', hCenter: 180, halfWidth: 18, minS: 0.40, minV: 0.35 },
  blue: { label: 'Blue', css: '#3b82f6', textOnSwatch: '#ffffff', hCenter: 228, halfWidth: 28, minS: 0.40, minV: 0.22 },
  purple: { label: 'Purple', css: '#a855f7', textOnSwatch: '#ffffff', hCenter: 278, halfWidth: 20, minS: 0.35, minV: 0.24 },
  pink: { label: 'Pink', css: '#ff4db8', textOnSwatch: '#000000', hCenter: 322, halfWidth: 20, minS: 0.32, minV: 0.40 },
  white: { label: 'White', css: '#f8fafc', textOnSwatch: '#000000', isWhite: true, maxS: 0.16, minV: 0.72 },
  black: { label: 'Black', css: '#181b24', textOnSwatch: '#ffffff', isBlack: true, maxV: 0.17 }
};

const DEFAULT_HSV = {
  red: { h: 0, s: 0.78, v: 0.68, isWhite: false },
  orange: { h: 28, s: 0.85, v: 0.80, isWhite: false },
  yellow: { h: 55, s: 0.82, v: 0.85, isWhite: false },
  green: { h: 120, s: 0.72, v: 0.60, isWhite: false },
  cyan: { h: 180, s: 0.75, v: 0.75, isWhite: false },
  blue: { h: 228, s: 0.75, v: 0.60, isWhite: false },
  purple: { h: 278, s: 0.68, v: 0.62, isWhite: false },
  pink: { h: 322, s: 0.65, v: 0.75, isWhite: false },
  white: { h: 0, s: 0.05, v: 0.92, isWhite: true },
  black: { h: 0, s: 0.10, v: 0.10, isBlack: true }
};

const CHROMATIC_COLOURS = Object.entries(COLOUR_PROFILES)
  .filter(([, p]) => !p.isWhite && !p.isBlack);

let socket = null;
let myPlayerId = null;
let myColour = null;
let myCalibratedHSV = null;
let currentRoomCode = null;
let currentRoomIsCommon = true;
let myHostId = null;
let roomSettings = { matchDurationSec: 180, winScore: 10 };
let countdownEndsAt = null;
let matchEndsAt = null;
let serverOffsetMs = 0;
let tickerInterval = null;
let players = {};
let myState = { health: 100, ammo: 30, alive: true, powerUp: null, lastShot: 0, reloading: false };
let gameState = { status: 'waiting', powerUp: null, winner: null };
let ctx = null, debugCtx = null;
let animationFrame = null, detectionFrame = null;
let tolerance = CONFIG.DEFAULT_TOLERANCE, threshold = CONFIG.DEFAULT_THRESHOLD;
let debugMode = false, powerUpClaimed = false, playerListOpen = false;
let detectionHistory = [], currentTarget = null, lastFrameTime = 0;
let respawnInterval = null;
let wasDisconnected = false;

// Lobby mode state
let lobbyMode = 'common'; // 'common' | 'custom'
let customMode = 'create'; // 'create' | 'join'
let lobbySnapshot = {
  common: { code: 'COMMON', playerCount: 0, maxPlayers: 10, takenColours: [], status: 'waiting' },
  room: null
};

const screens = {
  lobby: document.getElementById('screen-lobby'),
  staging: document.getElementById('screen-staging'),
  calibrate: document.getElementById('screen-calibrate'),
  game: document.getElementById('screen-game'),
  eliminated: document.getElementById('screen-eliminated'),
  results: document.getElementById('screen-results')
};

const els = {
  // Lobby
  serverConnPill: document.getElementById('server-conn-pill'),
  lobbyForm: document.getElementById('lobby-form'),
  playerName: document.getElementById('player-name'),
  colourOptions: document.getElementById('colour-options'),
  selectedColour: document.getElementById('selected-colour'),
  colourAvailabilityHint: document.getElementById('colour-availability-hint'),
  joinBtn: document.getElementById('join-btn'),
  lobbyStatus: document.getElementById('lobby-status'),
  tabCommon: document.getElementById('tab-common'),
  tabCustom: document.getElementById('tab-custom'),
  commonLiveBadge: document.getElementById('common-live-badge'),
  customRoomPanel: document.getElementById('custom-room-panel'),
  subtabCreate: document.getElementById('subtab-create'),
  subtabJoin: document.getElementById('subtab-join'),
  createRoomHint: document.getElementById('create-room-hint'),
  joinRoomFields: document.getElementById('join-room-fields'),
  roomCodeInput: document.getElementById('room-code-input'),
  checkRoomBtn: document.getElementById('check-room-btn'),
  roomLookupStatus: document.getElementById('room-lookup-status'),

  // Staging / Waiting Lobby
  stagingRoomPill: document.getElementById('staging-room-pill'),
  stagingRoomBadge: document.getElementById('staging-room-badge'),
  stagingCopyTag: document.getElementById('staging-copy-tag'),
  stagingWsDot: document.getElementById('staging-ws-dot'),
  stagingLeaveBtn: document.getElementById('staging-leave-btn'),
  stagingBanner: document.getElementById('staging-banner'),
  stagingStatusTitle: document.getElementById('staging-status-title'),
  stagingStatusSub: document.getElementById('staging-status-sub'),
  stagingCountdownVal: document.getElementById('staging-countdown-val'),
  stagingPlayerCount: document.getElementById('staging-player-count'),
  stagingPlayerList: document.getElementById('staging-player-list'),
  stagingHostTag: document.getElementById('staging-host-tag'),
  durationPresets: document.getElementById('duration-presets'),
  customTimeRow: document.getElementById('custom-time-row'),
  customDurationInput: document.getElementById('custom-duration-input'),
  setCustomDurationBtn: document.getElementById('set-custom-duration-btn'),
  winscorePresets: document.getElementById('winscore-presets'),
  stagingSettingsSummary: document.getElementById('staging-settings-summary'),
  stagingReadyBtn: document.getElementById('staging-ready-btn'),
  stagingStartBtn: document.getElementById('staging-start-btn'),

  // Calibration
  calVideo: document.getElementById('cal-video'),
  calOverlay: document.getElementById('cal-overlay'),
  calSwatch: document.getElementById('cal-swatch'),
  calMatchFill: document.getElementById('cal-match-fill'),
  calMatchText: document.getElementById('cal-match-text'),
  recalibrateBtn: document.getElementById('recalibrate-btn'),
  calibrateConfirmBtn: document.getElementById('calibrate-confirm-btn'),
  calBackBtn: document.getElementById('cal-back-btn'),
  calTeamBadge: document.getElementById('cal-team-badge'),

  // Game HUD
  gameVideo: document.getElementById('game-video'),
  gameOverlay: document.getElementById('game-overlay'),
  hudRoomPill: document.getElementById('hud-room-pill'),
  hudRoomBadge: document.getElementById('hud-room-badge'),
  hudCopyTag: document.getElementById('hud-copy-tag'),
  hudWsDot: document.getElementById('hud-ws-dot'),
  hudMatchTimer: document.getElementById('hud-match-timer'),
  leaveRoomBtn: document.getElementById('leave-room-btn'),
  playersToggleBtn: document.getElementById('players-toggle-btn'),
  playersCountBadge: document.getElementById('players-count-badge'),
  hudMyColour: document.getElementById('hud-my-colour'),
  hudSeeing: document.getElementById('hud-seeing'),
  targetLabel: document.getElementById('target-label'),
  healthBar: document.getElementById('health-bar'),
  healthValue: document.getElementById('health-value'),
  shieldBadge: document.getElementById('shield-badge'),
  ammoCount: document.getElementById('ammo-count'),
  ammoBar: document.getElementById('ammo-bar'),
  reloadBtn: document.getElementById('reload-btn'),
  fireBtn: document.getElementById('fire-btn'),
  scorePanel: document.getElementById('score-panel'),
  killFeed: document.getElementById('kill-feed'),
  playerList: document.getElementById('player-list'),
  powerupSlot: document.getElementById('powerup-slot'),
  claimPowerupBtn: document.getElementById('claim-powerup-btn'),
  damageFlash: document.getElementById('damage-flash'),
  muzzleFlash: document.getElementById('muzzle-flash'),

  // Debug
  debugOverlay: document.getElementById('debug-overlay'),
  debugClose: document.getElementById('debug-close'),
  debugSample: document.getElementById('debug-sample'),
  debugMatches: document.getElementById('debug-matches'),
  debugDetected: document.getElementById('debug-detected'),
  debugHitResult: document.getElementById('debug-hit-result'),
  debugTolerance: document.getElementById('debug-tolerance'),
  debugToleranceVal: document.getElementById('debug-tolerance-val'),
  debugThreshold: document.getElementById('debug-threshold'),
  debugThresholdVal: document.getElementById('debug-threshold-val'),
  debugToggle: document.getElementById('debug-toggle'),
  sensitivityBtn: document.getElementById('sensitivity-btn'),
  simulateHitBtn: document.getElementById('simulate-hit-btn'),

  // Eliminated & Results
  eliminatedBy: document.getElementById('eliminated-by'),
  respawnTimer: document.getElementById('respawn-timer'),
  resultsRoomInfo: document.getElementById('results-room-info'),
  winnerBanner: document.getElementById('winner-banner'),
  winnerText: document.getElementById('winner-text'),
  winnerSubtext: document.getElementById('winner-subtext'),
  leaderboard: document.querySelector('#leaderboard tbody'),
  playAgainBtn: document.getElementById('play-again-btn'),
  resultsLeaveBtn: document.getElementById('results-leave-btn'),
  audioUnlock: document.getElementById('audio-unlock')
};

/* ============================================
   HSV & COLOUR DETECTION
   ============================================ */
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;
  if (d !== 0) {
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h *= 60;
  }
  return { h: Math.round(h), s: +s.toFixed(3), v: +v.toFixed(3) };
}

function hueDistance(h1, h2) {
  let d = Math.abs(h1 - h2);
  if (d > 180) d = 360 - d;
  return d;
}

function hsvMatches(p, t, tol) {
  if (t.isBlack) return p.v <= 0.17;
  if (t.isWhite) return p.s <= t.s + 0.12 && p.v >= t.v - 0.18;
  return hueDistance(p.h, t.h) <= tol && p.s >= t.s - 0.18 && p.v >= t.v - 0.22;
}

function averageHSV(img, sz) {
  const { data, width } = img;
  const height = data.length / 4 / width;
  const cx = width >> 1, cy = height >> 1, hs = sz >> 1;
  let h = 0, s = 0, v = 0, c = 0;
  for (let y = -hs; y < hs; y++) {
    for (let x = -hs; x < hs; x++) {
      const px = cx + x, py = cy + y;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = (py * width + px) * 4;
      const hsv = rgbToHsv(data[i], data[i + 1], data[i + 2]);
      h += hsv.h; s += hsv.s; v += hsv.v; c++;
    }
  }
  return c ? { h: Math.round(h / c), s: +(s / c).toFixed(3), v: +(v / c).toFixed(3) } : null;
}

function getMatch(img, tgt, sz, tol) {
  const { data, width } = img;
  const height = data.length / 4 / width;
  const cx = width >> 1, cy = height >> 1, hs = sz >> 1;
  let m = 0, t = 0;
  for (let y = -hs; y < hs; y++) {
    for (let x = -hs; x < hs; x++) {
      const px = cx + x, py = cy + y;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = (py * width + px) * 4;
      if (hsvMatches(rgbToHsv(data[i], data[i + 1], data[i + 2]), tgt, tol)) m++;
      t++;
    }
  }
  return t ? Math.round((m / t) * 100) : 0;
}

function detectColour(img, sz, tol) {
  const { data, width } = img;
  const height = data.length / 4 / width;
  const cx = width >> 1, cy = height >> 1, hs = sz >> 1;
  const cnt = { total: 0 };
  Object.keys(COLOUR_PROFILES).forEach(k => { cnt[k] = 0; });

  const tolDelta = (tol - CONFIG.DEFAULT_TOLERANCE) * 0.5;

  for (let y = -hs; y < hs; y++) {
    for (let x = -hs; x < hs; x++) {
      const px = cx + x, py = cy + y;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = (py * width + px) * 4;
      const hsv = rgbToHsv(data[i], data[i + 1], data[i + 2]);
      cnt.total++;

      if (hsv.v <= COLOUR_PROFILES.black.maxV) {
        cnt.black++;
      } else if (hsv.s <= COLOUR_PROFILES.white.maxS && hsv.v >= COLOUR_PROFILES.white.minV) {
        cnt.white++;
      } else {
        let bestMatch = null;
        let bestDist = Infinity;
        for (let idx = 0; idx < CHROMATIC_COLOURS.length; idx++) {
          const [key, prof] = CHROMATIC_COLOURS[idx];
          if (hsv.s < prof.minS || hsv.v < prof.minV) continue;
          const allowed = Math.max(5, prof.halfWidth + tolDelta);
          const dist = hueDistance(hsv.h, prof.hCenter);
          if (dist <= allowed && dist < bestDist) {
            bestDist = dist;
            bestMatch = key;
          }
        }
        if (bestMatch) cnt[bestMatch]++;
      }
    }
  }

  if (!cnt.total) return { colour: null, percentages: {}, bestPct: 0 };

  const pct = {};
  Object.keys(COLOUR_PROFILES).forEach(k => {
    pct[k] = Math.round((cnt[k] / cnt.total) * 100);
  });

  let best = null, bp = 0;
  Object.entries(pct).forEach(([c, p]) => {
    if (p > bp) { bp = p; best = c; }
  });

  return { colour: bp >= threshold ? best : null, percentages: pct, bestPct: bp };
}

/* ============================================
   UI HELPERS
   ============================================ */
function showScreen(n) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[n].classList.add('active');
  updateAudioBtn();
}

function updateAudioBtn() {
  if (!els.audioUnlock) return;
  els.audioUnlock.style.display = (screens.game.classList.contains('active') && !AudioEngine.unlocked) ? 'block' : 'none';
}

function vibrate(p) {
  if (navigator.vibrate) navigator.vibrate(p);
}

function flashDamage() {
  els.damageFlash.classList.add('active');
  setTimeout(() => els.damageFlash.classList.remove('active'), 300);
}

function flashMuzzle() {
  els.muzzleFlash.classList.add('active');
  els.fireBtn.classList.add('firing');
  setTimeout(() => {
    els.muzzleFlash.classList.remove('active');
    els.fireBtn.classList.remove('firing');
  }, 100);
}

function shakeScreen() {
  document.body.classList.add('screen-shake');
  setTimeout(() => document.body.classList.remove('screen-shake'), 350);
}

function toast(msg) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'position:fixed;top:76px;left:50%;transform:translateX(-50%);background:rgba(10,12,24,0.96);border:1.5px solid #00e5ff;color:#eef2ff;padding:9px 18px;border-radius:999px;font-family:Orbitron,sans-serif;font-size:0.75rem;font-weight:700;z-index:250;box-shadow:0 0 20px rgba(0,229,255,0.35);white-space:nowrap;animation:toastIn 0.25s,toastOut 0.3s 2.5s forwards';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2900);
}
const toastStyle = document.createElement('style');
toastStyle.textContent = '@keyframes toastIn{from{opacity:0;transform:translateX(-50%) translateY(-16px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}@keyframes toastOut{to{opacity:0;transform:translateX(-50%) translateY(-16px)}}';
document.head.appendChild(toastStyle);

function clearRespawnTimer() {
  if (respawnInterval) {
    clearInterval(respawnInterval);
    respawnInterval = null;
  }
}

async function copyInviteLink() {
  const url = currentRoomIsCommon
    ? `${location.origin}${location.pathname}`
    : `${location.origin}${location.pathname}?room=${currentRoomCode}`;
  try {
    await navigator.clipboard.writeText(url);
    toast(currentRoomIsCommon ? 'Server link copied!' : `Invite copied (${currentRoomCode})!`);
  } catch {
    toast(currentRoomIsCommon ? 'Share this page URL' : `Room Code: ${currentRoomCode}`);
  }
}

/* ============================================
   LOBBY & ROOM MANAGEMENT
   ============================================ */
function getBackendUrl() {
  const host = location.hostname || '';
  const isLocalOrRender = ['localhost', '127.0.0.1'].includes(host) || host.endsWith('.onrender.com');
  return isLocalOrRender ? '' : 'https://aws-hack-game-2k26.onrender.com';
}

function setServerPill(state, text) {
  if (!els.serverConnPill) return;
  els.serverConnPill.className = `server-conn-pill ${state}`;
  els.serverConnPill.textContent = text;
}

function ensureSocket() {
  if (!socket) {
    if (typeof io !== 'function') {
      setServerPill('error', '● Socket.IO script failed to load');
      els.lobbyStatus.textContent = 'Socket.IO failed to load. Refresh the page.';
      els.lobbyStatus.className = 'status error';
      return null;
    }
    const backendUrl = getBackendUrl();
    setServerPill('waking', backendUrl ? '● Waking up Render server...' : '● Connecting to server...');
    if (backendUrl && typeof fetch === 'function') {
      fetch(`${backendUrl}/health`, { mode: 'cors' }).catch(() => {});
    }
    socket = backendUrl
      ? io(backendUrl, { transports: ['polling', 'websocket'], reconnectionAttempts: Infinity, timeout: 45000 })
      : io();
    setupSockets();
  }
  return socket;
}

function initLobby() {
  // Build 10 colour swatch buttons
  els.colourOptions.innerHTML = '';
  Object.entries(COLOUR_PROFILES).forEach(([key, prof]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'colour-btn';
    b.dataset.colour = key;
    b.style.setProperty('--c', prof.css);
    b.innerHTML = `
      <span class="check" style="color:${prof.textOnSwatch}">✓</span>
      <span class="colour-label">${prof.label}</span>
      <span class="taken-tag">TAKEN</span>
    `;
    b.addEventListener('click', () => selectColour(key));
    els.colourOptions.appendChild(b);
  });

  // Restore saved callsign if any
  const savedName = localStorage.getItem('cs_name');
  if (savedName) els.playerName.value = savedName;

  // Mode tabs
  els.tabCommon.addEventListener('click', () => setLobbyMode('common'));
  els.tabCustom.addEventListener('click', () => setLobbyMode('custom'));
  els.subtabCreate.addEventListener('click', () => setCustomMode('create'));
  els.subtabJoin.addEventListener('click', () => setCustomMode('join'));

  // Room code input & check
  els.roomCodeInput.addEventListener('input', () => {
    els.roomCodeInput.value = els.roomCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (els.roomCodeInput.value.length === 6) {
      lookupCustomRoom();
    } else {
      lobbySnapshot.room = null;
      els.roomLookupStatus.textContent = 'Enter a 6-character room code from your friend.';
      els.roomLookupStatus.className = 'room-lookup-status';
      refreshColourAvailability();
    }
  });
  els.checkRoomBtn.addEventListener('click', lookupCustomRoom);

  els.lobbyForm.addEventListener('submit', join);
  initStagingEvents();
  els.calBackBtn.addEventListener('click', () => showScreen('lobby'));
  els.recalibrateBtn.addEventListener('click', () => { els.calibrateConfirmBtn.disabled = true; });
  els.calibrateConfirmBtn.addEventListener('click', confirmCal);
  els.audioUnlock.addEventListener('click', () => { AudioEngine.unlock().then(updateAudioBtn); });
  setInterval(updateAudioBtn, 1000);

  // Connect socket immediately so lobby sees live room counts & taken colours
  ensureSocket();

  // Support invite links (?room=XXXXXX)
  const params = new URLSearchParams(location.search);
  const urlRoom = (params.get('room') || '').trim().toUpperCase();
  if (urlRoom && urlRoom !== 'COMMON') {
    setLobbyMode('custom');
    setCustomMode('join');
    els.roomCodeInput.value = urlRoom.slice(0, 6);
    lookupCustomRoom();
  } else {
    setLobbyMode('common');
  }

  showScreen('lobby');
}

function setLobbyMode(mode) {
  lobbyMode = mode;
  els.tabCommon.classList.toggle('active', mode === 'common');
  els.tabCommon.setAttribute('aria-selected', mode === 'common');
  els.tabCustom.classList.toggle('active', mode === 'custom');
  els.tabCustom.setAttribute('aria-selected', mode === 'custom');
  els.customRoomPanel.style.display = mode === 'custom' ? 'block' : 'none';
  els.lobbyStatus.textContent = '';
  els.lobbyStatus.className = 'status';

  if (mode === 'common' && socket?.connected) {
    socket.emit('getLobbyInfo');
  }
  updateJoinButtonText();
  refreshColourAvailability();
}

function setCustomMode(submode) {
  customMode = submode;
  els.subtabCreate.classList.toggle('active', submode === 'create');
  els.subtabJoin.classList.toggle('active', submode === 'join');
  els.createRoomHint.style.display = submode === 'create' ? 'flex' : 'none';
  els.joinRoomFields.style.display = submode === 'join' ? 'block' : 'none';
  els.lobbyStatus.textContent = '';
  els.lobbyStatus.className = 'status';

  if (submode === 'join' && els.roomCodeInput.value.trim().length >= 4) {
    lookupCustomRoom();
  }
  updateJoinButtonText();
  refreshColourAvailability();
}

function updateJoinButtonText() {
  if (lobbyMode === 'common') {
    els.joinBtn.textContent = 'JOIN COMMON SERVER';
  } else if (customMode === 'create') {
    els.joinBtn.textContent = 'CREATE ROOM & PLAY';
  } else {
    els.joinBtn.textContent = 'JOIN CUSTOM ROOM';
  }
}

function lookupCustomRoom() {
  const code = els.roomCodeInput.value.trim().toUpperCase();
  if (code.length < 4) {
    els.roomLookupStatus.textContent = 'Enter a 6-character room code.';
    els.roomLookupStatus.className = 'room-lookup-status missing';
    return;
  }
  els.roomLookupStatus.textContent = `Checking room ${code}...`;
  els.roomLookupStatus.className = 'room-lookup-status';
  ensureSocket().emit('getLobbyInfo', { roomCode: code });
}

function refreshColourAvailability() {
  let taken = [];
  if (lobbyMode === 'common') {
    taken = lobbySnapshot.common?.takenColours || [];
  } else if (customMode === 'join' && lobbySnapshot.room?.exists) {
    taken = lobbySnapshot.room.takenColours || [];
  }

  let availableCount = 0;
  document.querySelectorAll('.colour-btn').forEach(btn => {
    const c = btn.dataset.colour;
    const isTaken = taken.includes(c);
    btn.classList.toggle('disabled', isTaken);
    if (!isTaken) availableCount++;
    if (isTaken && btn.classList.contains('selected')) {
      btn.classList.remove('selected');
      els.selectedColour.value = '';
      myColour = null;
    }
  });

  if (els.colourAvailabilityHint) {
    const total = Object.keys(COLOUR_PROFILES).length;
    els.colourAvailabilityHint.textContent = myColour
      ? `Selected: ${myColour.toUpperCase()} • ${availableCount}/${total} free`
      : `${availableCount}/${total} available`;
  }
}

function selectColour(c) {
  document.querySelectorAll('.colour-btn').forEach(b => b.classList.remove('selected'));
  const b = document.querySelector(`.colour-btn[data-colour="${c}"]`);
  if (b && !b.classList.contains('disabled')) {
    b.classList.add('selected');
    els.selectedColour.value = c;
    myColour = c;
    refreshColourAvailability();
  }
}

function applyLobbyInfo(data) {
  if (!data) return;
  if (data.common) {
    lobbySnapshot.common = data.common;
    els.commonLiveBadge.textContent = `● ${data.common.playerCount}/${data.common.maxPlayers}`;
  }
  if (data.room) {
    lobbySnapshot.room = data.room;
    const inputCode = els.roomCodeInput.value.trim().toUpperCase();
    if (data.room.code === inputCode) {
      if (data.room.exists) {
        els.roomLookupStatus.textContent = `Room ${data.room.code} ready • ${data.room.playerCount}/${data.room.maxPlayers} players`;
        els.roomLookupStatus.className = 'room-lookup-status found';
      } else {
        els.roomLookupStatus.textContent = `Room "${data.room.code}" not found.`;
        els.roomLookupStatus.className = 'room-lookup-status missing';
      }
    }
  }
  refreshColourAvailability();
}

let joinTimeout = null;
let pendingJoin = null;
function clearJoinTimeout() {
  if (joinTimeout) {
    clearTimeout(joinTimeout);
    joinTimeout = null;
  }
}

function join(e) {
  e.preventDefault();
  const name = els.playerName.value.trim() || 'Player';
  const colour = els.selectedColour.value;
  if (!colour) {
    els.lobbyStatus.textContent = 'Please pick your shirt colour.';
    els.lobbyStatus.className = 'status error';
    return;
  }

  const s = ensureSocket();
  if (!s) return;

  localStorage.setItem('cs_name', name);

  let eventName = 'joinLobby';
  let payload = { name, colour, roomCode: 'COMMON' };
  let waitingLabel = 'Joining Common Server...';

  if (lobbyMode === 'custom' && customMode === 'join') {
    const code = els.roomCodeInput.value.trim().toUpperCase();
    if (code.length < 4) {
      els.lobbyStatus.textContent = 'Enter a valid room code from your friend.';
      els.lobbyStatus.className = 'status error';
      return;
    }
    eventName = 'joinLobby';
    payload = { name, colour, roomCode: code };
    waitingLabel = `Joining room ${code}...`;
  } else if (lobbyMode === 'custom' && customMode === 'create') {
    eventName = 'createRoom';
    payload = { name, colour };
    waitingLabel = 'Creating custom room...';
  }

  const timeoutMs = s.connected ? 12000 : 40000;
  els.joinBtn.disabled = true;
  els.lobbyStatus.textContent = s.connected
    ? waitingLabel
    : 'Waking up game server (first load can take ~30s)...';
  els.lobbyStatus.className = 'status';

  clearJoinTimeout();
  joinTimeout = setTimeout(() => {
    if (els.joinBtn.disabled) {
      pendingJoin = null;
      els.joinBtn.disabled = false;
      els.lobbyStatus.textContent = 'Server took too long to respond. Please check Render status and try again.';
      els.lobbyStatus.className = 'status error';
    }
  }, timeoutMs);

  if (s.connected) {
    pendingJoin = null;
    s.emit(eventName, payload);
  } else {
    pendingJoin = { eventName, payload, waitingLabel };
  }
}

/* ============================================
   SOCKET EVENTS
   ============================================ */
function setupSockets() {
  socket.on('connect', () => {
    console.log('[WS] connected', socket.id);
    setServerPill('online', '● Server Online');
    if (els.hudWsDot) els.hudWsDot.classList.remove('offline');
    if (els.stagingWsDot) els.stagingWsDot.classList.remove('offline');

    if (pendingJoin) {
      const action = pendingJoin;
      pendingJoin = null;
      els.lobbyStatus.textContent = action.waitingLabel;
      socket.emit(action.eventName, action.payload);
      return;
    }

    if (wasDisconnected && myPlayerId && currentRoomCode) {
      wasDisconnected = false;
      socket.emit('joinLobby', {
        name: els.playerName.value.trim() || 'Player',
        colour: myColour,
        roomCode: currentRoomCode
      });
    } else {
      socket.emit('getLobbyInfo', {
        roomCode: lobbyMode === 'custom' && customMode === 'join' ? els.roomCodeInput.value.trim() : undefined
      });
    }
  });

  socket.on('connect_error', err => {
    console.warn('[WS] connect_error', err?.message || err);
    setServerPill('waking', '● Waking up server... (~30s on first visit)');
  });

  socket.on('lobbyInfo', applyLobbyInfo);

  socket.on('commonRoomInfo', common => {
    lobbySnapshot.common = common;
    els.commonLiveBadge.textContent = `● ${common.playerCount}/${common.maxPlayers}`;
    if (lobbyMode === 'common') refreshColourAvailability();
  });

  socket.on('joinedLobby', d => {
    clearJoinTimeout();
    pendingJoin = null;
    myPlayerId = d.playerId;
    myColour = d.colour;
    currentRoomCode = d.roomCode;
    currentRoomIsCommon = !!d.isCommon;
    myHostId = d.hostId || null;
    roomSettings = d.settings || { matchDurationSec: 180, winScore: 10 };
    CONFIG.WIN_SCORE = roomSettings.winScore;
    serverOffsetMs = d.serverNow ? d.serverNow - Date.now() : 0;
    countdownEndsAt = d.countdownEndsAt || null;
    matchEndsAt = d.matchEndsAt || null;
    myState = { health: CONFIG.MAX_HEALTH, ammo: CONFIG.MAX_AMMO, alive: true, powerUp: null, lastShot: 0, reloading: false };

    els.joinBtn.disabled = false;
    els.lobbyStatus.textContent = 'Joined room!';
    els.lobbyStatus.className = 'status success';

    const roomLabel = d.isCommon ? 'COMMON SERVER' : `ROOM: ${d.roomCode}`;
    els.hudRoomBadge.textContent = roomLabel;
    els.hudCopyTag.style.display = d.isCommon ? 'none' : 'inline-block';
    els.stagingRoomBadge.textContent = roomLabel;
    els.stagingCopyTag.textContent = d.isCommon ? 'COPY LINK' : 'COPY INVITE';
    els.resultsRoomInfo.textContent = d.isCommon ? 'COMMON SERVER' : `CUSTOM ROOM • ${d.roomCode}`;
    els.hudMyColour.textContent = `${d.colour.toUpperCase()}`;
    els.hudMyColour.style.color = COLOUR_PROFILES[d.colour]?.css || '#fff';

    updateHealth(CONFIG.MAX_HEALTH);
    updateAmmo(CONFIG.MAX_AMMO);
    updatePowerUI(null);
    els.killFeed.innerHTML = '';

    startTicker();

    if (d.status === 'playing') {
      startGame();
    } else {
      showScreen('staging');
      if (!d.isCommon) {
        setTimeout(() => toast(`Room ${d.roomCode} ready — share code with friends!`), 300);
      }
    }
  });

  socket.on('matchCountdownStarted', d => {
    countdownEndsAt = d.countdownEndsAt;
    if (d.serverNow) serverOffsetMs = d.serverNow - Date.now();
    gameState.status = 'countdown';
    updateTimersUI();
    AudioEngine.playClick();
  });

  socket.on('gameStarted', d => {
    if (d?.settings) {
      roomSettings = d.settings;
      CONFIG.WIN_SCORE = roomSettings.winScore;
    }
    if (d?.serverNow) serverOffsetMs = d.serverNow - Date.now();
    matchEndsAt = d?.matchEndsAt || null;
    countdownEndsAt = null;
    gameState.status = 'playing';
    myState.health = CONFIG.MAX_HEALTH;
    myState.ammo = CONFIG.MAX_AMMO;
    myState.alive = true;
    myState.powerUp = null;
    myState.reloading = false;
    updateHealth(CONFIG.MAX_HEALTH);
    updateAmmo(CONFIG.MAX_AMMO);
    updatePowerUI(null);
    els.killFeed.innerHTML = '';
    updateTimersUI();
    startGame();
  });

  socket.on('returnedToStaging', d => {
    clearRespawnTimer();
    stopGameCameraOnly();
    if (d?.settings) {
      roomSettings = d.settings;
      CONFIG.WIN_SCORE = roomSettings.winScore;
    }
    if (d?.hostId !== undefined) myHostId = d.hostId;
    matchEndsAt = null;
    countdownEndsAt = null;
    gameState.status = 'waiting';
    showScreen('staging');
  });

  socket.on('hostChanged', d => {
    myHostId = d.hostId;
    toast(d.hostId === myPlayerId ? 'You are now the Room Host!' : `New host: ${d.hostName}`);
  });

  socket.on('joinError', d => {
    clearJoinTimeout();
    pendingJoin = null;
    els.lobbyStatus.textContent = d.message;
    els.lobbyStatus.className = 'status error';
    els.joinBtn.disabled = false;
    if (lobbyMode === 'custom' && customMode === 'join') lookupCustomRoom();
    else socket.emit('getLobbyInfo');
  });

  socket.on('leftRoom', data => {
    applyLobbyInfo(data);
    cleanupActiveGameUI();
    showScreen('lobby');
  });

  socket.on('gameState', updateState);

  socket.on('playerHit', d => {
    flashDamage();
    shakeScreen();
    vibrate([50, 30, 50]);
    updateHealth(d.health);
    AudioEngine.playHit();
  });

  socket.on('hitResult', handleHit);

  socket.on('playerDeath', d => {
    myState.alive = false;
    myState.reloading = false;
    clearRespawnTimer();
    els.eliminatedBy.innerHTML = `Killed by <strong>${escapeHtml(d.killedBy)}</strong>`;
    showScreen('eliminated');
    let t = Math.ceil(d.respawnTime / 1000);
    els.respawnTimer.textContent = `Respawning in ${t}s...`;
    respawnInterval = setInterval(() => {
      t--;
      if (t > 0) els.respawnTimer.textContent = `Respawning in ${t}s...`;
      else clearRespawnTimer();
    }, 1000);
  });

  socket.on('playerRespawned', d => {
    clearRespawnTimer();
    myState.alive = true;
    myState.health = d.health;
    myState.ammo = d.ammo;
    myState.powerUp = null;
    myState.reloading = false;
    updateHealth(d.health);
    updateAmmo(d.ammo);
    updatePowerUI(null);
    showScreen('game');
  });

  socket.on('killFeed', addKill);
  socket.on('ammoUpdate', d => {
    myState.reloading = false;
    updateAmmo(d.ammo);
  });
  socket.on('reloading', d => {
    myState.reloading = true;
    toast('Reloading...');
    setTimeout(() => { myState.reloading = false; }, d.reloadTime);
  });
  socket.on('emptyMagazine', () => {
    AudioEngine.playEmptyMag();
    els.ammoCount.classList.add('low');
    setTimeout(() => els.ammoCount.classList.remove('low'), 500);
  });

  socket.on('powerUpSpawned', showPU);
  socket.on('powerUpDespawned', () => {
    gameState.powerUp = null;
    powerUpClaimed = false;
    els.claimPowerupBtn.style.display = 'none';
    if (!myState.powerUp) els.powerupSlot.innerHTML = '<span class="powerup-empty">NONE</span>';
  });
  socket.on('powerUpClaimed', d => {
    if (d.playerId !== myPlayerId) {
      els.powerupSlot.innerHTML = '<span class="powerup-empty">CLAIMED</span>';
      els.claimPowerupBtn.style.display = 'none';
    }
  });
  socket.on('powerUpActivated', d => activatePU(d.type, d.duration));
  socket.on('powerUpExpired', d => {
    if (myState.powerUp?.type === d.type) {
      myState.powerUp = null;
      updatePowerUI(null);
      AudioEngine.playPowerUpExpired();
    }
  });
  socket.on('shieldBlocked', () => AudioEngine.playShieldBlock());
  socket.on('medkitApplied', d => {
    updateHealth(d.health);
    AudioEngine.playPowerUp('MEDKIT');
    toast(`MEDKIT +${d.amount} HP`);
  });
  socket.on('killStreak', d => {
    const banner = document.getElementById('streak-banner');
    if (!banner) return;
    banner.textContent = d.callout;
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
    AudioEngine.playKillStreak();
    setTimeout(() => banner.classList.remove('show'), 1900);
  });
  socket.on('gameEnded', d => {
    clearRespawnTimer();
    showResults(d);
  });

  socket.on('gameReset', d => {
    clearRespawnTimer();
    myState.health = d.health;
    myState.ammo = d.ammo;
    myState.alive = true;
    myState.powerUp = null;
    myState.lastShot = 0;
    myState.reloading = false;
    updateHealth(d.health);
    updateAmmo(d.ammo);
    updatePowerUI(null);
    els.killFeed.innerHTML = '';
    gameState.powerUp = null;
    powerUpClaimed = false;
    els.powerupSlot.innerHTML = '<span class="powerup-empty">NONE</span>';
    els.claimPowerupBtn.style.display = 'none';
    showScreen('game');
  });

  socket.on('playerJoined', d => toast(`${d.name} joined (${d.colour})`));
  socket.on('playerLeft', d => toast(`${d.name} left (${d.colour})`));

  socket.on('disconnect', () => {
    console.log('[WS] disconnect');
    wasDisconnected = true;
    setServerPill('error', '● Reconnecting to server...');
    if (els.hudWsDot) els.hudWsDot.classList.add('offline');
    if (els.stagingWsDot) els.stagingWsDot.classList.add('offline');
    els.lobbyStatus.textContent = 'Connection lost — reconnecting...';
    els.lobbyStatus.className = 'status error';
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ============================================
   CAMERA & CALIBRATION
   ============================================ */
async function startCam(el, mode = 'environment') {
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    el.srcObject = s;
    await el.play();
    return s;
  } catch (e) {
    console.error(e);
    els.lobbyStatus.textContent = 'Camera permission required to play.';
    els.lobbyStatus.className = 'status error';
    throw e;
  }
}

function setupC(v, o, d) {
  const r = () => {
    const w = v.videoWidth || innerWidth;
    const h = v.videoHeight || innerHeight;
    o.width = w;
    o.height = h;
    if (d) { d.width = 120; d.height = 120; }
  };
  r();
  v.addEventListener('loadedmetadata', r);
  v.addEventListener('resize', r);
  return { o: o.getContext('2d', { willReadFrequently: true }), d: d?.getContext('2d') };
}

let calStream = null, calAF = null;
function confirmCal() {
  const img = els.calOverlay.getContext('2d').getImageData(0, 0, els.calOverlay.width, els.calOverlay.height);
  const avg = averageHSV(img, CONFIG.SAMPLE_SIZE);
  if (avg) {
    myCalibratedHSV = avg;
    socket.emit('calibrate', { playerId: myPlayerId, hsv: avg, colour: myColour });
    if (calAF) cancelAnimationFrame(calAF);
    if (calStream) calStream.getTracks().forEach(t => t.stop());
    startGame();
  }
}

/* ============================================
   GAME LOOP & EVENTS
   ============================================ */
let gameStream = null, gameRunning = false, gameEventsBound = false;

async function startGame() {
  if (gameRunning) return;
  gameRunning = true;
  showScreen('game');
  requestLandscape();
  if (!gameEventsBound) {
    gameEventsBound = true;
    setupGameEvents();
  }
  try {
    gameStream = await startCam(els.gameVideo);
    const { o, d } = setupC(els.gameVideo, els.gameOverlay, els.debugSample);
    ctx = o;
    debugCtx = d;
    lastFrameTime = 0;
    detectionFrame = requestAnimationFrame(detectLoop);
    animationFrame = requestAnimationFrame(renderLoop);
    AudioEngine.playGameStart();
  } catch (e) {
    console.error(e);
    toast('Camera unavailable — Test Mode (🎯) still works!');
  }
}

function requestLandscape() {
  const refresh = () => {
    const active = screens.game?.classList.contains('active');
    const portrait = window.matchMedia('(orientation: portrait)').matches;
    document.getElementById('landscape-overlay')?.classList.toggle('visible', !!active && portrait);
  };
  refresh();
  if (!window.__colourStrikeOrientationBound) {
    window.__colourStrikeOrientationBound = true;
    window.addEventListener('orientationchange', refresh);
    window.addEventListener('resize', refresh);
  }
  if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
    document.documentElement.requestFullscreen().then(() => {
      if (screen.orientation?.lock) screen.orientation.lock('landscape').catch(() => { });
      refresh();
    }).catch(() => { });
  } else if (screen.orientation?.lock) screen.orientation.lock('landscape').catch(() => { });
}

function stopGameCameraOnly() {
  gameRunning = false;
  if (animationFrame) { cancelAnimationFrame(animationFrame); animationFrame = null; }
  if (detectionFrame) { cancelAnimationFrame(detectionFrame); detectionFrame = null; }
  if (gameStream) {
    gameStream.getTracks().forEach(t => t.stop());
    gameStream = null;
  }
  els.gameVideo.srcObject = null;
  currentTarget = null;
  detectionHistory = [];
  clearCrosshairTarget();
  debugMode = false;
  els.debugOverlay.style.display = 'none';
  els.debugToggle.textContent = '⚙';
  playerListOpen = false;
  els.playerList.style.display = 'none';
}

function cleanupActiveGameUI() {
  clearRespawnTimer();
  stopTicker();
  stopGameCameraOnly();
  myPlayerId = null;
  myHostId = null;
  currentRoomCode = null;
  countdownEndsAt = null;
  matchEndsAt = null;
  players = {};
  els.joinBtn.disabled = false;
  els.lobbyStatus.textContent = '';
}

function leaveCurrentRoom() {
  if (socket && socket.connected) {
    socket.emit('leaveRoom');
  } else {
    cleanupActiveGameUI();
    showScreen('lobby');
  }
}

function triggerReload() {
  if (!myState.alive || myState.ammo >= CONFIG.MAX_AMMO || myState.reloading) return;
  if (socket && socket.connected) {
    socket.emit('reload');
    AudioEngine.playReloadStart();
  }
}

function setupGameEvents() {
  els.fireBtn.addEventListener('pointerdown', fire);
  els.fireBtn.addEventListener('click', e => e.preventDefault());

  let holdTimer = null;
  els.fireBtn.addEventListener('pointerdown', () => {
    holdTimer = setTimeout(triggerReload, 500);
  });
  els.fireBtn.addEventListener('pointerup', () => clearTimeout(holdTimer));
  els.fireBtn.addEventListener('pointerleave', () => clearTimeout(holdTimer));

  els.reloadBtn.addEventListener('click', triggerReload);
  els.hudRoomPill.addEventListener('click', copyInviteLink);
  els.leaveRoomBtn.addEventListener('click', leaveCurrentRoom);
  els.resultsLeaveBtn.addEventListener('click', leaveCurrentRoom);

  els.playersToggleBtn.addEventListener('click', () => {
    playerListOpen = !playerListOpen;
    els.playerList.style.display = playerListOpen ? 'block' : 'none';
  });

  els.claimPowerupBtn.addEventListener('click', () => {
    if (gameState.powerUp && !powerUpClaimed) {
      socket.emit('claimPowerUp', { powerUpId: gameState.powerUp.id, type: gameState.powerUp.type });
      powerUpClaimed = true;
      els.claimPowerupBtn.style.display = 'none';
    }
  });

  els.debugToggle.addEventListener('click', () => {
    debugMode = !debugMode;
    els.debugOverlay.style.display = debugMode ? 'flex' : 'none';
    els.debugToggle.textContent = debugMode ? '✕' : '⚙';
  });
  els.sensitivityBtn.addEventListener('click', () => {
    const options = [12, 20, 28];
    tolerance = options[(options.indexOf(tolerance) + 1) % options.length];
    els.debugTolerance.value = tolerance;
    els.debugToleranceVal.textContent = tolerance;
    toast(`Colour lock sensitivity: ${tolerance}`);
  });
  els.debugClose.addEventListener('click', () => {
    debugMode = false;
    els.debugOverlay.style.display = 'none';
    els.debugToggle.textContent = '⚙';
  });
  els.debugTolerance.addEventListener('input', e => {
    tolerance = +e.target.value;
    els.debugToleranceVal.textContent = tolerance;
  });
  els.debugThreshold.addEventListener('input', e => {
    threshold = +e.target.value;
    els.debugThresholdVal.textContent = threshold;
  });

  els.simulateHitBtn.addEventListener('click', () => socket.emit('simulateHit'));
  els.playAgainBtn.addEventListener('click', () => socket.emit('playAgain'));
}

function renderLoop() {
  if (els.gameVideo.readyState >= 2 && ctx) {
    ctx.drawImage(els.gameVideo, 0, 0, els.gameOverlay.width, els.gameOverlay.height);
  }
  drawCrosshairUI();
  animationFrame = requestAnimationFrame(renderLoop);
}

const detectInterval = 1000 / CONFIG.DETECTION_FPS;

function detectLoop(now) {
  if (now - lastFrameTime >= detectInterval && els.gameVideo.readyState >= 2 && ctx) {
    lastFrameTime = now;
    const S = CONFIG.SAMPLE_SIZE, w = els.gameOverlay.width, h = els.gameOverlay.height;
    if (w >= S && h >= S) {
      const img = ctx.getImageData((w >> 1) - (S >> 1), (h >> 1) - (S >> 1), S, S);
      if (debugMode) updateDebug(img);
      const det = detectColour(img, S, tolerance);

      detectionHistory.push(det.colour);
      if (detectionHistory.length > CONFIG.SMOOTH_FRAMES) detectionHistory.shift();
      const smoothed = detectionHistory.reduce((a, b) => (a === b ? a : null), detectionHistory[0]);

      if (smoothed) {
        const target = Object.values(players).find(p => p.colour === smoothed && p.alive && p.id !== myPlayerId);
        if (target) {
          currentTarget = target;
          updateCrosshairTarget(target);
        } else {
          currentTarget = null;
          clearCrosshairTarget();
        }
      } else {
        currentTarget = null;
        clearCrosshairTarget();
      }

      if (els.hudSeeing) {
        els.hudSeeing.textContent = det.colour
          ? `${det.colour.toUpperCase()} ${det.bestPct}%`
          : `SCAN ${det.bestPct || 0}%`;
      }
    }
  }
  detectionFrame = requestAnimationFrame(detectLoop);
}

function drawCrosshairUI() {
  const x = document.getElementById('game-crosshair');
  if (x) x.classList.toggle('locked', !!currentTarget);
}
function updateCrosshairTarget(t) {
  const x = document.getElementById('game-crosshair');
  if (x) x.classList.add('locked');
  if (els.targetLabel) {
    els.targetLabel.textContent = `LOCKED • ${t.name.toUpperCase()}`;
    els.targetLabel.style.display = 'block';
  }
}
function clearCrosshairTarget() {
  const x = document.getElementById('game-crosshair');
  if (x) x.classList.remove('locked');
  if (els.targetLabel) els.targetLabel.style.display = 'none';
}

function fire() {
  const now = Date.now();
  if (now - myState.lastShot < CONFIG.FIRE_RATE) return;
  if (myState.ammo <= 0 || myState.reloading || !myState.alive) return;
  if (gameState.status !== 'playing') return;

  myState.lastShot = now;
  myState.ammo--;
  socket.emit('fire', { targetPlayerId: currentTarget ? currentTarget.id : null });
  try { flashMuzzle(); } catch (e) { console.error(e); }
  try { AudioEngine.playShoot(); } catch (e) { console.error(e); }
  updateAmmo(myState.ammo);
}

/* ============================================
   HUD & STATE RENDERING
   ============================================ */
function formatMMSS(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function startTicker() {
  stopTicker();
  updateTimersUI();
  tickerInterval = setInterval(updateTimersUI, 250);
}

function stopTicker() {
  if (tickerInterval) {
    clearInterval(tickerInterval);
    tickerInterval = null;
  }
}

function updateTimersUI() {
  const serverNow = Date.now() + serverOffsetMs;

  if (gameState.status === 'countdown' && countdownEndsAt) {
    const remSec = Math.max(0, Math.ceil((countdownEndsAt - serverNow) / 1000));
    els.stagingBanner.classList.add('counting');
    els.stagingStatusTitle.textContent = 'MATCH STARTING SOON';
    els.stagingStatusSub.textContent = 'Get ready — camera will launch automatically!';
    els.stagingCountdownVal.textContent = `${remSec}s`;
  } else if (gameState.status === 'waiting') {
    els.stagingBanner.classList.remove('counting');
    const count = Object.keys(players).length;
    if (currentRoomIsCommon) {
      els.stagingStatusTitle.textContent = 'WAITING FOR PLAYERS';
      els.stagingStatusSub.textContent = count < 2
        ? 'Waiting for 1 more player in Common Server (or use Custom Room to start anytime).'
        : 'Starting countdown...';
      els.stagingCountdownVal.textContent = `${count}/10`;
    } else {
      els.stagingStatusTitle.textContent = 'CUSTOM SQUAD LOBBY';
      els.stagingStatusSub.textContent = myHostId === myPlayerId
        ? 'Adjust match timer & click START MATCH when your friends are in.'
        : 'Waiting for the Room Host to start the match...';
      els.stagingCountdownVal.textContent = `${count}/10`;
    }
  }

  if (els.hudMatchTimer) {
    if (gameState.status === 'playing' && matchEndsAt) {
      const remMs = Math.max(0, matchEndsAt - serverNow);
      els.hudMatchTimer.textContent = `⏱ ${formatMMSS(remMs)}`;
      els.hudMatchTimer.classList.toggle('low', remMs <= 30000);
    } else {
      els.hudMatchTimer.textContent = `⏱ ${formatMMSS(roomSettings.matchDurationSec * 1000)}`;
      els.hudMatchTimer.classList.remove('low');
    }
  }
}

function initStagingEvents() {
  els.stagingRoomPill.addEventListener('click', copyInviteLink);
  els.stagingLeaveBtn.addEventListener('click', leaveCurrentRoom);
  els.stagingReadyBtn.addEventListener('click', () => {
    if (socket && socket.connected) socket.emit('toggleReady');
  });
  els.stagingStartBtn.addEventListener('click', () => {
    if (socket && socket.connected) socket.emit('startMatchNow');
  });

  els.durationPresets.querySelectorAll('.setting-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      if (currentRoomIsCommon || myHostId !== myPlayerId) return;
      socket.emit('updateRoomSettings', { matchDurationSec: Number(btn.dataset.duration) });
    });
  });

  els.setCustomDurationBtn.addEventListener('click', () => {
    if (currentRoomIsCommon || myHostId !== myPlayerId) return;
    const mins = parseInt(els.customDurationInput.value, 10);
    if (!Number.isFinite(mins) || mins < 1 || mins > 30) {
      toast('Enter 1 to 30 minutes');
      return;
    }
    socket.emit('updateRoomSettings', { matchDurationSec: mins * 60 });
    els.customDurationInput.value = '';
  });

  els.winscorePresets.querySelectorAll('.setting-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      if (currentRoomIsCommon || myHostId !== myPlayerId) return;
      socket.emit('updateRoomSettings', { winScore: Number(btn.dataset.win) });
    });
  });
}

function renderStaging(s) {
  const isHost = !s.isCommon && s.hostId === myPlayerId;
  const canEdit = isHost && s.status === 'waiting';

  els.stagingPlayerCount.textContent = `${s.players.length}/10`;
  els.stagingHostTag.textContent = s.isCommon ? 'PUBLIC RULES' : (isHost ? 'HOST CONTROLS' : 'HOST ONLY');

  // Roster
  els.stagingPlayerList.innerHTML = '';
  s.players.forEach(p => {
    const row = document.createElement('div');
    row.className = 'staging-player-row' + (p.id === myPlayerId ? ' is-me' : '');
    const colorCss = COLOUR_PROFILES[p.colour]?.css || '#fff';
    row.innerHTML = `
      <span class="player-row-dot" style="background:${colorCss}"></span>
      <div>
        <div class="staging-player-name">${escapeHtml(p.name)}${p.id === myPlayerId ? ' (You)' : ''}</div>
        <div class="staging-player-colour">${p.colour}</div>
      </div>
      <div class="staging-badges">
        ${p.isHost ? '<span class="badge-host">HOST</span>' : ''}
        <span class="badge-ready ${p.ready ? 'ready' : ''}">${p.ready ? 'READY' : 'WAITING'}</span>
      </div>
    `;
    els.stagingPlayerList.appendChild(row);
  });

  // Settings pills
  const dur = s.settings?.matchDurationSec ?? 180;
  const win = s.settings?.winScore ?? 10;

  els.durationPresets.querySelectorAll('.setting-pill').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.duration) === dur);
    btn.disabled = !canEdit;
  });
  els.customDurationInput.disabled = !canEdit;
  els.setCustomDurationBtn.disabled = !canEdit;
  els.customTimeRow.style.display = s.isCommon ? 'none' : 'flex';

  els.winscorePresets.querySelectorAll('.setting-pill').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.win) === win);
    btn.disabled = !canEdit;
  });

  const targetText = win > 0 ? `First to ${win} kills` : 'Time-only mode';
  els.stagingSettingsSummary.textContent = `Duration: ${formatMMSS(dur * 1000)} • ${targetText}`;

  // Ready & Start controls
  const me = s.players.find(p => p.id === myPlayerId);
  const amReady = !!me?.ready;
  els.stagingReadyBtn.textContent = amReady ? '✓ READY' : 'READY UP';
  els.stagingReadyBtn.classList.toggle('is-ready', amReady);

  if (s.isCommon) {
    els.stagingStartBtn.style.display = 'none';
  } else {
    els.stagingStartBtn.style.display = 'inline-flex';
    els.stagingStartBtn.disabled = !isHost || s.status !== 'waiting';
    els.stagingStartBtn.textContent = s.status === 'countdown'
      ? 'STARTING...'
      : (isHost ? 'START MATCH' : 'WAITING FOR HOST...');
  }

  updateTimersUI();
}

function updateState(s) {
  gameState.status = s.status;
  gameState.winner = s.winningTeam;
  if (s.hostId !== undefined) myHostId = s.hostId;
  if (s.settings) {
    roomSettings = s.settings;
    CONFIG.WIN_SCORE = roomSettings.winScore;
  }
  if (s.serverNow) serverOffsetMs = s.serverNow - Date.now();
  countdownEndsAt = s.countdownEndsAt || null;
  matchEndsAt = s.matchEndsAt || null;

  players = {};
  s.players.forEach(p => {
    players[p.id] = Object.assign({}, p);
    if (p.id === myPlayerId) {
      myState.health = p.health;
      myState.alive = p.alive;
      myState.powerUp = p.powerUp;
      updateHealth(p.health);
      updatePowerUI(p.powerUp);
    }
  });
  els.playersCountBadge.textContent = s.players.length;

  if (s.status === 'waiting' || s.status === 'countdown') {
    if (gameRunning) stopGameCameraOnly();
    renderStaging(s);
    if (!screens.staging.classList.contains('active') && myPlayerId) {
      showScreen('staging');
    }
  } else if (s.status === 'playing') {
    if (!gameRunning && myPlayerId && !screens.eliminated.classList.contains('active')) {
      startGame();
    }
  }

  renderScore(s);
  renderPlayerList(s);
  updateTimersUI();
}

function renderScore(s) {
  els.scorePanel.innerHTML = '';
  const targetSuffix = CONFIG.WIN_SCORE > 0 ? `/${CONFIG.WIN_SCORE}` : ' K';
  [...s.players]
    .sort((a, b) => (b.kills || 0) - (a.kills || 0))
    .slice(0, 4)
    .forEach(p => {
      const d = document.createElement('div');
      d.className = 'team-score' + (p.id === myPlayerId ? ' is-me' : '');
      const colorCss = COLOUR_PROFILES[p.colour]?.css || '#fff';
      d.innerHTML = `
        <span class="team-dot" style="background:${colorCss}"></span>
        <span>${p.kills || 0}${targetSuffix}</span>
      `;
      els.scorePanel.appendChild(d);
    });
}

function renderPlayerList(s) {
  if (!els.playerList) return;
  els.playerList.innerHTML = '';
  [...s.players]
    .sort((a, b) => (b.kills || 0) - (a.kills || 0))
    .forEach(p => {
      const d = document.createElement('div');
      d.className = 'player-row' + (p.id === myPlayerId ? ' is-me' : '');
      const colorCss = COLOUR_PROFILES[p.colour]?.css || '#fff';
      d.innerHTML = `
        <span class="player-row-dot" style="background:${colorCss}"></span>
        <span>${escapeHtml(p.name)}${p.id === myPlayerId ? ' (You)' : ''}</span>
        <span class="player-row-hp" style="color:${p.alive ? 'var(--green)' : 'var(--red)'}">
          ${p.alive ? `${p.health} HP` : 'DEAD'}
        </span>
      `;
      els.playerList.appendChild(d);
    });
}

function updateHealth(h) {
  myState.health = h;
  const p = Math.max(0, (h / CONFIG.MAX_HEALTH) * 100);
  els.healthBar.style.width = `${p}%`;
  els.healthValue.textContent = h;
  els.healthBar.classList.toggle('low', h <= 30);
}

function updateAmmo(a) {
  myState.ammo = a;
  els.ammoBar.style.width = `${(a / CONFIG.MAX_AMMO) * 100}%`;
  els.ammoCount.textContent = a;
  els.ammoCount.classList.toggle('low', a <= 5);
}

function addKill(d) {
  const e = document.createElement('div');
  e.className = 'kill-entry';
  e.innerHTML = `<span class="killer">${escapeHtml(d.killer)}</span><span class="weapon">⚡</span><span class="victim">${escapeHtml(d.victim)}</span>`;
  els.killFeed.prepend(e);
  while (els.killFeed.children.length > 4) els.killFeed.lastChild.remove();
}

function handleHit(d) {
  if (d.success) {
    if (d.blocked) {
      AudioEngine.playShieldBlock();
      showMarker('BLOCKED', '#00e5ff');
      if (els.debugHitResult) els.debugHitResult.textContent = 'blocked: shield';
    } else {
      AudioEngine.playHit();
      showMarker(`HIT ${d.damage}`, '#00e676');
      if (d.killed) AudioEngine.playDeath();
      if (els.debugHitResult) els.debugHitResult.textContent = `applied: ${d.damage} dmg`;
    }
  } else {
    showMarker('MISS', '#ff3355');
    if (els.debugHitResult) els.debugHitResult.textContent = `rejected: ${d.reason || 'miss'}`;
  }
}

function showMarker(t, c) {
  const m = document.createElement('div');
  m.textContent = t;
  m.style.cssText = `position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);font-family:Orbitron,sans-serif;font-weight:700;font-size:1.4rem;color:${c};text-shadow:0 0 12px ${c};z-index:50;pointer-events:none;animation:hitM 0.8s ease-out forwards`;
  document.body.appendChild(m);
  setTimeout(() => m.remove(), 800);
}
const hitStyle = document.createElement('style');
hitStyle.textContent = '@keyframes hitM{0%{opacity:1;transform:translate(-50%,-50%) scale(1)}50%{opacity:1;transform:translate(-50%,-50%) scale(1.25)}100%{opacity:0;transform:translate(-50%,-100%) scale(1)}}';
document.head.appendChild(hitStyle);

let puTimerInterval = null;
function showPU(d) {
  gameState.powerUp = d;
  powerUpClaimed = false;
  if (puTimerInterval) clearInterval(puTimerInterval);
  els.powerupSlot.innerHTML = `
    <div class="powerup-active">
      <span class="powerup-icon">${({ DOUBLE: '⚡', SHIELD: '🛡', MEDKIT: '✚', RAPID: '»' })[d.type] || '✦'}</span>
      <span class="powerup-name">${({ DOUBLE: 'DOUBLE DMG', SHIELD: 'SHIELD', MEDKIT: 'MEDKIT +40', RAPID: 'RAPID FIRE' })[d.type] || d.type}</span>
      <span class="powerup-timer" id="pu-timer">${Math.max(0, Math.ceil((d.expiresAt - Date.now()) / 1000))}s</span>
    </div>
  `;
  els.claimPowerupBtn.style.display = 'block';
  puTimerInterval = setInterval(() => {
    const te = document.getElementById('pu-timer');
    const r = Math.ceil((d.expiresAt - Date.now()) / 1000);
    if (te && r > 0) te.textContent = `${r}s`;
    else {
      clearInterval(puTimerInterval);
      puTimerInterval = null;
      if (!myState.powerUp) {
        els.claimPowerupBtn.style.display = 'none';
        els.powerupSlot.innerHTML = '<span class="powerup-empty">NONE</span>';
      }
    }
  }, 1000);
}

function activatePU(t, dur) {
  if (t === 'MEDKIT') return;
  myState.powerUp = { type: t, expiresAt: Date.now() + dur };
  updatePowerUI(myState.powerUp);
  AudioEngine.playPowerUp(t);
}

function updatePowerUI(p) {
  if (els.shieldBadge) {
    els.shieldBadge.style.display = p?.type === 'SHIELD' ? 'inline-block' : 'none';
  }
  if (!p) {
    if (!gameState.powerUp || Date.now() > gameState.powerUp.expiresAt || powerUpClaimed) {
      els.powerupSlot.innerHTML = '<span class="powerup-empty">NONE</span>';
    }
    return;
  }
  const r = Math.max(0, Math.ceil((p.expiresAt - Date.now()) / 1000));
  els.powerupSlot.innerHTML = `
    <div class="powerup-active">
      <span class="powerup-icon">${({ DOUBLE: '⚡', SHIELD: '🛡', MEDKIT: '✚', RAPID: '»' })[p.type] || '✦'}</span>
      <span class="powerup-name">${({ DOUBLE: 'DOUBLE DMG', SHIELD: 'SHIELD', MEDKIT: 'MEDKIT +40', RAPID: 'RAPID FIRE' })[p.type] || p.type}</span>
      <span class="powerup-timer">${r}s</span>
    </div>
  `;
}

function showResults(d) {
  stopGameCameraOnly();
  const w = d.winnerId === myPlayerId;
  const reasonLabel = d.reason === 'TIME_UP' ? 'TIME UP' : `${d.winScore || CONFIG.WIN_SCORE} KILLS REACHED`;
  els.winnerText.textContent = w ? 'VICTORY' : 'DEFEAT';
  els.winnerSubtext.textContent = w
    ? `${reasonLabel} • You dominated the arena!`
    : `${reasonLabel} • Winner: ${d.winnerName} (${d.winningTeam || '-'})`;
  els.winnerBanner.className = 'winner-banner ' + (w ? 'win' : 'lose');
  w ? AudioEngine.playVictory() : AudioEngine.playDefeat();

  const isCustomHost = !currentRoomIsCommon && myHostId === myPlayerId;
  if (currentRoomIsCommon) {
    els.playAgainBtn.disabled = false;
    els.playAgainBtn.textContent = 'PLAY AGAIN';
  } else if (isCustomHost) {
    els.playAgainBtn.disabled = false;
    els.playAgainBtn.textContent = 'BACK TO SQUAD LOBBY';
  } else {
    els.playAgainBtn.disabled = true;
    els.playAgainBtn.textContent = 'WAITING FOR HOST...';
  }

  els.leaderboard.innerHTML = '';
  [...d.players]
    .sort((a, b) => b.score - a.score || b.kills - a.kills)
    .forEach((p, i) => {
      const tr = document.createElement('tr');
      if (p.id === d.winnerId) tr.classList.add('winner');
      const colorCss = COLOUR_PROFILES[p.colour]?.css || '#fff';
      tr.innerHTML = `
        <td class="rank">#${i + 1}</td>
        <td>
          <div class="player-cell">
            <span class="player-row-dot" style="background:${colorCss}"></span>
            <span>${escapeHtml(p.name)}</span>
          </div>
        </td>
        <td>${p.kills}</td>
        <td>${p.deaths}</td>
        <td>${p.score}</td>
      `;
      els.leaderboard.appendChild(tr);
    });
  showScreen('results');
}

function updateDebug(img) {
  if (!debugCtx) return;
  const w = els.gameOverlay.width, h = els.gameOverlay.height;
  const s = CONFIG.SAMPLE_SIZE, cx = w >> 1, cy = h >> 1, hs = s >> 1;
  debugCtx.drawImage(els.gameOverlay, cx - hs, cy - hs, s, s, 0, 0, 120, 120);
  debugCtx.strokeStyle = '#00e5ff';
  debugCtx.lineWidth = 2;
  debugCtx.strokeRect(59, 59, 2, 2);

  const det = detectColour(img, s, tolerance);
  els.debugDetected.textContent = det.colour ? det.colour.toUpperCase() : 'NONE';
  els.debugDetected.style.color = det.colour ? COLOUR_PROFILES[det.colour]?.css : 'var(--muted)';

  els.debugMatches.innerHTML = '';
  Object.entries(det.percentages).forEach(([c, p]) => {
    const b = c === det.colour && p >= threshold;
    const d = document.createElement('div');
    d.className = 'debug-match' + (b ? ' best' : '');
    const colorCss = c === 'black' ? '#94a3b8' : (COLOUR_PROFILES[c]?.css || '#fff');
    d.innerHTML = `<span class="colour-name" style="color:${colorCss}">${c}</span><span class="match-pct">${p}%</span>`;
    els.debugMatches.appendChild(d);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initLobby();
  let wl = null;
  async function rwl() {
    try {
      wl = await navigator.wakeLock.request('screen');
      wl.addEventListener('release', () => { wl = null; });
    } catch { }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !wl) rwl();
  });
  rwl();
});

window.addEventListener('beforeunload', () => {
  if (gameStream) gameStream.getTracks().forEach(t => t.stop());
  if (calStream) calStream.getTracks().forEach(t => t.stop());
  if (socket) socket.disconnect();
});
