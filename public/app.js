/**
 * Colour Strike - Main Game Client
 * Handles camera, colour detection, HUD, and socket communication
 */

// ============================================
// CONFIGURATION & STATE
// ============================================
const CONFIG = {
  SAMPLE_SIZE: 60,           // pixels (center region)
  DEFAULT_TOLERANCE: 20,     // hue tolerance
  DEFAULT_THRESHOLD: 30,     // match percentage threshold
  FIRE_RATE: 300,            // ms
  RELOAD_TIME: 2000,         // ms
  MAX_AMMO: 30,
  MAX_HEALTH: 100,
  DAMAGE: 20,
  RESPAWN_TIME: 5000,
  WIN_SCORE: 10,
  POWERUP_DURATION: 15000,
};

const COLOUR_PROFILES = {
  red: { name: 'Red', h: [0, 15], s: 0.4, v: 0.3, css: '#ff3366' },
  green: { name: 'Green', h: [90, 150], s: 0.4, v: 0.3, css: '#00ff88' },
  blue: { name: 'Navy Blue', h: [200, 260], s: 0.4, v: 0.2, css: '#4488ff' },
  white: { name: 'White', h: null, s: 0.15, v: 0.7, css: '#ffffff' },
};

// Game state
let socket = null;
let myPlayerId = null;
let myColour = null;
let myCalibratedHSV = null;
let players = {};           // playerId -> { id, name, colour, hsv, health, alive, kills, deaths, score, powerUp }
let myState = {
  health: 100,
  ammo: 30,
  alive: true,
  powerUp: null,
  lastShot: 0,
  reloading: false,
};
let gameState = {
  status: 'waiting',
  myTurn: false,
  winner: null,
};
let video = null;
let canvas = null;
let ctx = null;
let overlayCanvas = null;
let overlayCtx = null;
let debugCanvas = null;
let debugCtx = null;
let animationFrame = null;
let tolerance = CONFIG.DEFAULT_TOLERANCE;
let threshold = CONFIG.DEFAULT_THRESHOLD;
let debugMode = false;
let calibrating = false;
let calibrationTarget = null; // 'my' or 'opponent'
let powerUpClaimed = false;

// DOM Elements
const screens = {
  lobby: document.getElementById('screen-lobby'),
  calibrate: document.getElementById('screen-calibrate'),
  game: document.getElementById('screen-game'),
  eliminated: document.getElementById('screen-eliminated'),
  results: document.getElementById('screen-results'),
};
const els = {
  // Lobby
  lobbyForm: document.getElementById('lobby-form'),
  playerName: document.getElementById('player-name'),
  colourOptions: document.getElementById('colour-options'),
  selectedColour: document.getElementById('selected-colour'),
  joinBtn: document.getElementById('join-btn'),
  lobbyStatus: document.getElementById('lobby-status'),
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
  // Game
  gameVideo: document.getElementById('game-video'),
  gameOverlay: document.getElementById('game-overlay'),
  healthBar: document.getElementById('health-bar'),
  healthValue: document.getElementById('health-value'),
  ammoCount: document.getElementById('ammo-count'),
  ammoBar: document.getElementById('ammo-bar'),
  fireBtn: document.getElementById('fire-btn'),
  scorePanel: document.getElementById('score-panel'),
  killFeed: document.getElementById('kill-feed'),
  powerupSlot: document.getElementById('powerup-slot'),
  claimPowerupBtn: document.getElementById('claim-powerup-btn'),
  damageFlash: document.getElementById('damage-flash'),
  muzzleFlash: document.getElementById('muzzle-flash'),
  debugOverlay: document.getElementById('debug-overlay'),
  debugClose: document.getElementById('debug-close'),
  debugSample: document.getElementById('debug-sample'),
  debugMatches: document.getElementById('debug-matches'),
  debugDetected: document.getElementById('debug-detected'),
  debugTolerance: document.getElementById('debug-tolerance'),
  debugToleranceVal: document.getElementById('debug-tolerance-val'),
  debugThreshold: document.getElementById('debug-threshold'),
  debugThresholdVal: document.getElementById('debug-threshold-val'),
  debugToggle: document.getElementById('debug-toggle'),
  simulateHitBtn: document.getElementById('simulate-hit-btn'),
  // Eliminated
  eliminatedBy: document.getElementById('eliminated-by'),
  respawnTimer: document.getElementById('respawn-timer'),
  // Results
  winnerBanner: document.getElementById('winner-banner'),
  winnerText: document.getElementById('winner-text'),
  leaderboard: document.querySelector('#leaderboard tbody'),
  playAgainBtn: document.getElementById('play-again-btn'),
  audioUnlock: document.getElementById('audio-unlock'),
};

// ============================================
// UTILITY FUNCTIONS
// ============================================
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0, s = max === 0 ? 0 : d / max, v = max;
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

function hsvMatches(pixelHsv, targetHsv, tolerance) {
  // White: low saturation, high value
  if (targetHsv.isWhite) {
    return pixelHsv.s <= targetHsv.s + 0.1 && pixelHsv.v >= targetHsv.v - 0.15;
  }
  // Check hue with wrap-around for red
  let hueDiff = Math.abs(pixelHsv.h - targetHsv.h);
  if (hueDiff > 180) hueDiff = 360 - hueDiff;
  const hueMatch = hueDiff <= tolerance;
  const satMatch = pixelHsv.s >= targetHsv.s - 0.15;
  const valMatch = pixelHsv.v >= targetHsv.v - 0.2;
  return hueMatch && satMatch && valMatch;
}

function averageHSV(imageData, sampleSize) {
  const { data, width } = imageData;
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor((data.length / 4 / width) / 2);
  const half = Math.floor(sampleSize / 2);
  let hSum = 0, sSum = 0, vSum = 0, count = 0;
  for (let y = -half; y < half; y++) {
    for (let x = -half; x < half; x++) {
      const px = centerX + x;
      const py = centerY + y;
      if (px < 0 || py < 0 || px >= width || py >= data.length / 4 / width) continue;
      const i = (py * width + px) * 4;
      const hsv = rgbToHsv(data[i], data[i+1], data[i+2]);
      hSum += hsv.h;
      sSum += hsv.s;
      vSum += hsv.v;
      count++;
    }
  }
  if (count === 0) return null;
  return { h: Math.round(hSum / count), s: +(sSum / count).toFixed(3), v: +(vSum / count).toFixed(3) };
}

function getMatchPercentage(imageData, targetHsv, sampleSize, tolerance) {
  const { data, width } = imageData;
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor((data.length / 4 / width) / 2);
  const half = Math.floor(sampleSize / 2);
  let matches = 0, total = 0;
  for (let y = -half; y < half; y++) {
    for (let x = -half; x < half; x++) {
      const px = centerX + x;
      const py = centerY + y;
      if (px < 0 || py < 0 || px >= width || py >= data.length / 4 / width) continue;
      const i = (py * width + px) * 4;
      const hsv = rgbToHsv(data[i], data[i+1], data[i+2]);
      if (hsvMatches(hsv, targetHsv, tolerance)) matches++;
      total++;
    }
  }
  return total > 0 ? Math.round((matches / total) * 100) : 0;
}

function detectColour(imageData, sampleSize, tolerance) {
  const { data, width } = imageData;
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor((data.length / 4 / width) / 2);
  const half = Math.floor(sampleSize / 2);
  const counts = { red: 0, green: 0, blue: 0, white: 0, total: 0 };
  for (let y = -half; y < half; y++) {
    for (let x = -half; x < half; x++) {
      const px = centerX + x;
      const py = centerY + y;
      if (px < 0 || py < 0 || px >= width || py >= data.length / 4 / width) continue;
      const i = (py * width + px) * 4;
      const hsv = rgbToHsv(data[i], data[i+1], data[i+2]);
      counts.total++;
      // Red (wraps)
      let hueDiff = Math.abs(hsv.h - 0);
      if (hueDiff > 180) hueDiff = 360 - hueDiff;
      if (hueDiff <= tolerance && hsv.s >= 0.4 && hsv.v >= 0.3) counts.red++;
      else if (hsv.h >= 90 && hsv.h <= 150 && hsv.s >= 0.4 && hsv.v >= 0.3) counts.green++;
      else if (hsv.h >= 200 && hsv.h <= 260 && hsv.s >= 0.4 && hsv.v >= 0.2) counts.blue++;
      else if (hsv.s <= 0.15 && hsv.v >= 0.7) counts.white++;
    }
  }
  if (counts.total === 0) return { colour: null, percentages: {} };
  const percentages = {};
  Object.keys(counts).forEach(k => { if (k !== 'total') percentages[k] = Math.round((counts[k] / counts.total) * 100); });
  let best = null, bestPct = 0;
  Object.entries(percentages).forEach(([col, pct]) => { if (pct > bestPct) { bestPct = pct; best = col; } });
  return { colour: bestPct >= threshold ? best : null, percentages, bestPct };
}

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

function triggerDamageFlash() {
  els.damageFlash.classList.add('active');
  setTimeout(() => els.damageFlash.classList.remove('active'), 300);
}

function triggerMuzzleFlash() {
  els.muzzleFlash.classList.add('active');
  els.fireBtn.classList.add('firing');
  setTimeout(() => {
    els.muzzleFlash.classList.remove('active');
    els.fireBtn.classList.remove('firing');
  }, 100);
}

function triggerScreenShake() {
  document.body.classList.add('screen-shake');
  setTimeout(() => document.body.classList.remove('screen-shake'), 400);
}

// ============================================
// CAMERA HANDLING
// ============================================
async function startCamera(videoEl, facingMode = 'environment') {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    videoEl.srcObject = stream;
    await videoEl.play();
    return stream;
  } catch (err) {
    console.error('Camera error:', err);
    els.lobbyStatus.textContent = 'Camera access denied. Please allow camera permission.';
    els.lobbyStatus.className = 'status error';
    throw err;
  }
}

function setupCanvases(videoEl, overlayEl, debugEl) {
  const resize = () => {
    const w = videoEl.videoWidth || window.innerWidth;
    const h = videoEl.videoHeight || window.innerHeight;
    overlayEl.width = w; overlayEl.height = h;
    if (debugEl) { debugEl.width = 120; debugEl.height = 120; }
  };
  videoEl.addEventListener('loadedmetadata', resize);
  videoEl.addEventListener('resize', resize);
  return { overlay: overlayEl.getContext('2d'), debug: debugEl?.getContext('2d') };
}

// ============================================
// LOBBY
// ============================================
function initLobby() {
  // Create colour buttons
  const takenColours = new Set();
  Object.entries(COLOUR_PROFILES).forEach(([key, profile]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'colour-btn';
    btn.dataset.colour = key;
    btn.style.setProperty('--c', profile.css);
    btn.innerHTML = '<span class="check">✓</span>';
    btn.addEventListener('click', () => selectColour(key));
    els.colourOptions.appendChild(btn);
  });
  els.lobbyForm.addEventListener('submit', handleJoin);
  els.calBackBtn.addEventListener('click', () => showScreen('lobby'));
  els.recalibrateBtn.addEventListener('click', startCalibration);
  els.calibrateConfirmBtn.addEventListener('click', confirmCalibration);
}

function selectColour(colour) {
  document.querySelectorAll('.colour-btn').forEach(b => b.classList.remove('selected'));
  const btn = document.querySelector(`.colour-btn[data-colour="${colour}"]`);
  if (btn && !btn.classList.contains('disabled')) {
    btn.classList.add('selected');
    els.selectedColour.value = colour;
    myColour = colour;
  }
}

async function handleJoin(e) {
  e.preventDefault();
  const name = els.playerName.value.trim() || 'Player';
  const colour = els.selectedColour.value;
  if (!colour) {
    els.lobbyStatus.textContent = 'Select your shirt colour';
    els.lobbyStatus.className = 'status error';
    return;
  }
  els.joinBtn.disabled = true;
  els.lobbyStatus.textContent = 'Connecting...';
  els.lobbyStatus.className = 'status';

  // Connect to server
  socket = io({ transports: ['websocket', 'polling'] });
  setupSocketEvents();

  socket.emit('joinLobby', { name, colour });
}

function setupSocketEvents() {
  socket.on('connect', () => {
    console.log('Connected:', socket.id);
  });

  socket.on('joinedLobby', (data) => {
    myPlayerId = data.playerId;
    myColour = data.colour;
    els.lobbyStatus.textContent = 'Joined! Calibrating...';
    els.lobbyStatus.className = 'status success';
    showScreen('calibrate');
    els.calTeamBadge.textContent = myColour.toUpperCase();
    els.calTeamBadge.style.borderColor = COLOUR_PROFILES[myColour].css;
    startCalibrationCamera();
  });

  socket.on('joinError', (data) => {
    els.lobbyStatus.textContent = data.message;
    els.lobbyStatus.className = 'status error';
    els.joinBtn.disabled = false;
  });

  socket.on('gameState', (state) => {
    updateGameState(state);
  });

  socket.on('playerHit', (data) => {
    handlePlayerHit(data);
  });

  socket.on('hitResult', (data) => {
    handleHitResult(data);
  });

  socket.on('playerDeath', (data) => {
    handlePlayerDeath(data);
  });

  socket.on('playerRespawned', (data) => {
    handleRespawn(data);
  });

  socket.on('killFeed', (data) => {
    addKillFeed(data);
  });

  socket.on('ammoUpdate', (data) => {
    updateAmmo(data.ammo);
  });

  socket.on('reloading', (data) => {
    myState.reloading = true;
    setTimeout(() => { myState.reloading = false; }, data.reloadTime);
  });

  socket.on('emptyMagazine', () => {
    AudioEngine.playEmptyMag();
    els.ammoCount.classList.add('low');
    setTimeout(() => els.ammoCount.classList.remove('low'), 500);
  });

  socket.on('powerUpSpawned', (data) => {
    showPowerUpAvailable(data);
  });

  socket.on('powerUpClaimed', (data) => {
    handlePowerUpClaimed(data);
  });

  socket.on('powerUpActivated', (data) => {
    activatePowerUp(data.type, data.duration);
  });

  socket.on('powerUpExpired', (data) => {
    deactivatePowerUp(data.type);
  });

  socket.on('shieldBlocked', (data) => {
    AudioEngine.playShieldBlock();
    // Visual feedback handled in hitResult
  });

  socket.on('gameEnded', (data) => {
    showResults(data);
  });

  socket.on('gameReset', (data) => {
    handleGameReset(data);
  });

  socket.on('gameStarted', () => {
    gameState.status = 'playing';
  });

  socket.on('disconnect', () => {
    console.log('Disconnected from server');
    els.lobbyStatus.textContent = 'Disconnected. Reconnecting...';
    els.lobbyStatus.className = 'status error';
  });

  socket.on('reconnect', () => {
    console.log('Reconnected');
    if (myPlayerId) {
      socket.emit('joinLobby', { name: els.playerName.value.trim() || 'Player', colour: myColour });
    }
  });
}

// ============================================
// CALIBRATION
// ============================================
let calStream = null;
let calAnimationFrame = null;

async function startCalibrationCamera() {
  try {
    calStream = await startCamera(els.calVideo);
    const { overlay } = setupCanvases(els.calVideo, els.calOverlay);
    calAnimationFrame = requestAnimationFrame(function calLoop() {
      if (els.calVideo.readyState >= 2) {
        overlay.drawImage(els.calVideo, 0, 0, els.calOverlay.width, els.calOverlay.height);
        // Draw crosshair on overlay
        drawCrosshair(overlay, els.calOverlay.width, els.calOverlay.height);
        // Sample and show match
        const imageData = overlay.getImageData(0, 0, els.calOverlay.width, els.calOverlay.height);
        const avgHsv = averageHSV(imageData, CONFIG.SAMPLE_SIZE);
        if (avgHsv) {
          updateCalibrationSwatch(avgHsv);
          // Check match against my colour profile
          const targetProfile = getTargetProfile(myColour);
          if (targetProfile) {
            const pct = getMatchPercentage(imageData, targetProfile, CONFIG.SAMPLE_SIZE, tolerance);
            updateCalibrationMatch(pct);
          }
        }
      }
      calAnimationFrame = requestAnimationFrame(calLoop);
    });
  } catch (err) {
    console.error('Calibration camera failed:', err);
  }
}

function getTargetProfile(colour) {
  if (colour === 'white') return { ...COLOUR_PROFILES.white, isWhite: true };
  const p = COLOUR_PROFILES[colour];
  return { h: Math.round((p.h[0] + p.h[1]) / 2), s: p.s, v: p.v, isWhite: false };
}

function updateCalibrationSwatch(hsv) {
  // Create a color from HSV for display
  const rgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
  els.calSwatch.style.background = `rgb(${rgb.r},${rgb.g},${rgb.b})`;
}

function updateCalibrationMatch(pct) {
  els.calMatchFill.style.width = `${Math.min(100, pct)}%`;
  els.calMatchText.textContent = `${pct}%`;
  if (pct >= threshold) {
    els.calMatchFill.style.background = 'linear-gradient(90deg, var(--green), var(--accent))';
    els.calibrateConfirmBtn.disabled = false;
  } else {
    els.calMatchFill.style.background = 'linear-gradient(90deg, var(--red), var(--yellow))';
    els.calibrateConfirmBtn.disabled = true;
  }
}

function drawCrosshair(ctx, w, h) {
  const cx = w / 2, cy = h / 2, size = 40;
  ctx.strokeStyle = '#00ffff';
  ctx.lineWidth = 3;
  ctx.shadowColor = '#00ffff';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, size, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 15, cy); ctx.lineTo(cx - 5, cy);
  ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + 15, cy);
  ctx.moveTo(cx, cy - 15); ctx.lineTo(cx, cy - 5);
  ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + 15);
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function startCalibration() {
  // Already running, just reset UI
  els.calibrateConfirmBtn.disabled = true;
  updateCalibrationMatch(0);
}

function confirmCalibration() {
  // Send calibrated HSV to server
  const imageData = els.calOverlay.getContext('2d').getImageData(0, 0, els.calOverlay.width, els.calOverlay.height);
  const avgHsv = averageHSV(imageData, CONFIG.SAMPLE_SIZE);
  if (avgHsv) {
    myCalibratedHSV = avgHsv;
    socket.emit('calibrate', { playerId: myPlayerId, hsv: avgHsv, colour: myColour });
    // Stop calibration camera, start game camera
    if (calAnimationFrame) cancelAnimationFrame(calAnimationFrame);
    if (calStream) calStream.getTracks().forEach(t => t.stop());
    startGame();
  }
}

// ============================================
// GAME LOOP
// ============================================
let gameStream = null;
let gameAnimationFrame = null;

async function startGame() {
  showScreen('game');
  try {
    gameStream = await startCamera(els.gameVideo);
    const { overlay, debug } = setupCanvases(els.gameVideo, els.gameOverlay, els.debugSample);
    ctx = overlay;
    debugCtx = debug;
    gameAnimationFrame = requestAnimationFrame(gameLoop);
    // Setup UI events
    setupGameEvents();
    AudioEngine.playGameStart();
  } catch (err) {
    console.error('Game camera failed:', err);
  }
}

function setupGameEvents() {
  // Fire button
  els.fireBtn.addEventListener('pointerdown', onFire);
  els.fireBtn.addEventListener('click', (e) => e.preventDefault());

  // Reload - double tap fire or long press
  let firePressTimer = null;
  els.fireBtn.addEventListener('pointerdown', () => {
    firePressTimer = setTimeout(() => {
      if (myState.ammo < myState.maxAmmo && !myState.reloading) {
        socket.emit('reload');
        AudioEngine.playReloadStart();
      }
    }, 500);
  });
  els.fireBtn.addEventListener('pointerup', () => clearTimeout(firePressTimer));
  els.fireBtn.addEventListener('pointerleave', () => clearTimeout(firePressTimer));

  // Claim power-up
  els.claimPowerupBtn.addEventListener('click', () => {
    if (gameState.powerUp && !powerUpClaimed) {
      socket.emit('claimPowerUp', { powerUpId: gameState.powerUp.id, type: gameState.powerUp.type });
      powerUpClaimed = true;
      els.claimPowerupBtn.style.display = 'none';
    }
  });

  // Debug toggle
  els.debugToggle.addEventListener('click', toggleDebug);
  els.debugClose.addEventListener('click', toggleDebug);
  els.debugTolerance.addEventListener('input', (e) => {
    tolerance = parseInt(e.target.value);
    els.debugToleranceVal.textContent = tolerance;
  });
  els.debugThreshold.addEventListener('input', (e) => {
    threshold = parseInt(e.target.value);
    els.debugThresholdVal.textContent = threshold;
  });

  // Simulate hit (test mode)
  els.simulateHitBtn.addEventListener('click', () => {
    socket.emit('simulateHit');
  });

  // Play again
  els.playAgainBtn.addEventListener('click', () => {
    socket.emit('playAgain');
  });

  // Audio unlock
  els.audioUnlock.addEventListener('click', () => {
    AudioEngine.unlock();
    els.audioUnlock.style.display = 'none';
  });
}

function gameLoop() {
  if (els.gameVideo.readyState >= 2) {
    // Draw video frame to overlay canvas (for debug sampling)
    ctx.drawImage(els.gameVideo, 0, 0, els.gameOverlay.width, els.gameOverlay.height);

    // Sample center region for colour detection
    const imageData = ctx.getImageData(0, 0, els.gameOverlay.width, els.gameOverlay.height);

    // Debug: draw sampled region
    if (debugMode) {
      updateDebugOverlay(imageData);
    }

    // Detect colour in center region
    const detection = detectColour(imageData, CONFIG.SAMPLE_SIZE, tolerance);
    if (detection.colour) {
      // Check if this colour belongs to an alive enemy player
      const target = findPlayerByColour(detection.colour);
      if (target && target.alive && target.id !== myPlayerId) {
        // Store potential target for fire
        window._lastDetectedTarget = target;
      }
    }
  }
  gameAnimationFrame = requestAnimationFrame(gameLoop);
}

function findPlayerByColour(colour) {
  return Object.values(players).find(p => p.colour === colour && p.alive && p.id !== myPlayerId);
}

function onFire() {
  const now = Date.now();
  if (now - myState.lastShot < CONFIG.FIRE_RATE) return;
  if (myState.ammo <= 0 || myState.reloading || !myState.alive) return;
  if (gameState.status !== 'playing') return;

  myState.lastShot = now;
  myState.ammo--;

  // Visual/audio feedback
  triggerMuzzleFlash();
  AudioEngine.playShoot();
  updateAmmo(myState.ammo);

  // Check for target
  const target = window._lastDetectedTarget;
  if (target) {
    socket.emit('fire', { targetPlayerId: target.id });
  } else {
    // Still send fire for ammo tracking, server will handle miss
    socket.emit('fire', { targetPlayerId: null });
  }
}

// ============================================
// GAME STATE UPDATES
// ============================================
function updateGameState(state) {
  gameState.status = state.status;
  gameState.winner = state.winningTeam;

  // Update players
  state.players.forEach(p => {
    if (!players[p.id]) players[p.id] = {};
    Object.assign(players[p.id], p);
    if (p.id === myPlayerId) {
      myState.health = p.health;
      myState.alive = p.alive;
      myState.powerUp = p.powerUp;
      updateHealth(p.health);
      updatePowerUpUI(p.powerUp);
    }
  });

  // Update score panel
  renderScorePanel(state);

  if (state.status === 'playing' && screens.game.classList.contains('active')) {
    // Already in game
  } else if (state.status === 'playing' && !screens.game.classList.contains('active')) {
    // Game started while we were in lobby/calibration
    startGame();
  }
}

function renderScorePanel(state) {
  // Group by colour for display
  const colourOrder = ['red', 'green', 'blue', 'white'];
  els.scorePanel.innerHTML = '';
  colourOrder.forEach(col => {
    const teamPlayers = state.players.filter(p => p.colour === col);
    if (teamPlayers.length === 0) return;
    const totalScore = teamPlayers.reduce((sum, p) => sum + p.score, 0);
    const div = document.createElement('div');
    div.className = `team-score ${col}`;
    div.innerHTML = `<span class="team-dot"></span><span>${totalScore}</span>`;
    els.scorePanel.appendChild(div);
  });
}

function updateHealth(health) {
  myState.health = health;
  const pct = Math.max(0, (health / CONFIG.MAX_HEALTH) * 100);
  els.healthBar.style.width = `${pct}%`;
  els.healthValue.textContent = health;
  if (health <= 30) els.healthBar.classList.add('low');
  else els.healthBar.classList.remove('low');
}

function updateAmmo(ammo) {
  myState.ammo = ammo;
  const pct = (ammo / CONFIG.MAX_AMMO) * 100;
  els.ammoBar.style.width = `${pct}%`;
  els.ammoCount.textContent = ammo;
  if (ammo <= 5) els.ammoCount.classList.add('low');
  else els.ammoCount.classList.remove('low');
}

function addKillFeed(data) {
  const entry = document.createElement('div');
  entry.className = 'kill-entry';
  entry.innerHTML = `
    <span class="killer">${data.killer}</span>
    <span class="weapon">${data.weapon}</span>
    <span class="victim">${data.victim}</span>
  `;
  els.killFeed.insertBefore(entry, els.killFeed.firstChild);
  // Limit entries
  while (els.killFeed.children.length > 5) {
    els.killFeed.removeChild(els.killFeed.lastChild);
  }
}

function handleHitResult(data) {
  if (data.success) {
    if (data.blocked) {
      AudioEngine.playShieldBlock();
      // Show blocked indicator
      showHitMarker('BLOCKED', '#00ffff');
    } else {
      AudioEngine.playHit();
      showHitMarker(`HIT ${data.damage}`, '#00ff88');
      if (data.killed) {
        AudioEngine.playDeath();
      }
    }
  } else {
    // Miss
    showHitMarker('MISS', '#ff3366');
  }
}

function showHitMarker(text, color) {
  const marker = document.createElement('div');
  marker.className = 'hit-marker';
  marker.textContent = text;
  marker.style.cssText = `
    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
    font-family: 'Orbitron'; font-weight: 700; font-size: 1.5rem;
    color: ${color}; text-shadow: 0 0 10px ${color};
    pointer-events: none; z-index: 50;
    animation: hitMarkerAnim 0.8s ease-out forwards;
  `;
  document.body.appendChild(marker);
  setTimeout(() => marker.remove(), 800);
}

// Add hit marker animation
const style = document.createElement('style');
style.textContent = `
  @keyframes hitMarkerAnim {
    0% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
    50% { opacity: 1; transform: translate(-50%, -50%) scale(1.3); }
    100% { opacity: 0; transform: translate(-50%, -100%) scale(1); }
  }
`;
document.head.appendChild(style);

function handlePlayerHit(data) {
  // We got hit!
  triggerDamageFlash();
  triggerScreenShake();
  vibrate([50, 30, 50]);
  updateHealth(data.health);
  AudioEngine.playHit(); // or a specific "got hit" sound
}

function handlePlayerDeath(data) {
  myState.alive = false;
  els.eliminatedBy.innerHTML = `Killed by <strong>${data.killedBy}</strong>`;
  showScreen('eliminated');
  let timeLeft = CONFIG.RESPAWN_TIME / 1000;
  els.respawnTimer.textContent = `Respawning in ${timeLeft}s...`;
  const timer = setInterval(() => {
    timeLeft--;
    if (timeLeft > 0) {
      els.respawnTimer.textContent = `Respawning in ${timeLeft}s...`;
    } else {
      clearInterval(timer);
    }
  }, 1000);
}

function handleRespawn(data) {
  myState.alive = true;
  myState.health = data.health;
  myState.ammo = data.ammo;
  myState.powerUp = null;
  updateHealth(data.health);
  updateAmmo(data.ammo);
  updatePowerUpUI(null);
  showScreen('game');
}

function showPowerUpAvailable(data) {
  gameState.powerUp = data;
  powerUpClaimed = false;
  els.powerupSlot.innerHTML = `
    <div class="powerup-active">
      <span class="powerup-icon">${data.type === 'DOUBLE' ? '⚡' : '🛡'}</span>
      <span class="powerup-name">${data.type === 'DOUBLE' ? 'DOUBLE DMG' : 'SHIELD'}</span>
      <span class="powerup-timer" id="powerup-timer">${Math.ceil((data.expiresAt - Date.now()) / 1000)}s</span>
    </div>
  `;
  els.claimPowerupBtn.style.display = 'block';
  // Update timer
  const timerEl = document.getElementById('powerup-timer');
  const timerInterval = setInterval(() => {
    const remaining = Math.ceil((data.expiresAt - Date.now()) / 1000);
    if (timerEl && remaining > 0) timerEl.textContent = `${remaining}s`;
    else clearInterval(timerInterval);
  }, 1000);
}

function handlePowerUpClaimed(data) {
  if (data.playerId === myPlayerId) {
    // We claimed it - handled by powerUpActivated
  } else {
    // Someone else claimed it
    els.powerupSlot.innerHTML = `<span class="powerup-empty">CLAIMED</span>`;
    els.claimPowerupBtn.style.display = 'none';
  }
}

function activatePowerUp(type, duration) {
  myState.powerUp = { type, expiresAt: Date.now() + duration };
  updatePowerUpUI(myState.powerUp);
  AudioEngine.playPowerUp(type);
}

function deactivatePowerUp(type) {
  if (myState.powerUp?.type === type) {
    myState.powerUp = null;
    updatePowerUpUI(null);
    AudioEngine.playPowerUpExpired();
  }
}

function updatePowerUpUI(powerUp) {
  if (!powerUp) {
    els.powerupSlot.innerHTML = `<span class="powerup-empty">NONE</span>`;
    return;
  }
  const remaining = Math.ceil((powerUp.expiresAt - Date.now()) / 1000);
  els.powerupSlot.innerHTML = `
    <div class="powerup-active">
      <span class="powerup-icon">${powerUp.type === 'DOUBLE' ? '⚡' : '🛡'}</span>
      <span class="powerup-name">${powerUp.type === 'DOUBLE' ? 'DOUBLE DMG' : 'SHIELD'}</span>
      <span class="powerup-timer">${remaining}s</span>
    </div>
  `;
}

function handleGameReset(data) {
  myState.health = data.health;
  myState.ammo = data.ammo;
  myState.alive = true;
  myState.powerUp = null;
  myState.lastShot = 0;
  myState.reloading = false;
  updateHealth(data.health);
  updateAmmo(data.ammo);
  updatePowerUpUI(null);
  els.killFeed.innerHTML = '';
  gameState.powerUp = null;
  powerUpClaimed = false;
  els.powerupSlot.innerHTML = `<span class="powerup-empty">NONE</span>`;
  els.claimPowerupBtn.style.display = 'none';
  showScreen('game');
}

function showResults(data) {
  if (gameAnimationFrame) cancelAnimationFrame(gameAnimationFrame);
  if (gameStream) gameStream.getTracks().forEach(t => t.stop());

  const isWinner = data.winningTeam === myColour;
  els.winnerText.textContent = isWinner ? 'VICTORY' : 'DEFEAT';
  els.winnerBanner.className = 'winner-banner ' + (isWinner ? 'win' : 'lose');
  if (isWinner) AudioEngine.playVictory(); else AudioEngine.playDefeat();

  // Sort players by score
  const sorted = [...data.players].sort((a, b) => b.score - a.score);
  els.leaderboard.innerHTML = '';
  sorted.forEach((p, i) => {
    const tr = document.createElement('tr');
    if (p.colour === data.winningTeam) tr.classList.add('winner');
    tr.innerHTML = `
      <td class="rank">${i + 1}</td>
      <td class="player-name">${p.name}</td>
      <td>${p.kills}</td>
      <td>${p.deaths}</td>
      <td>${p.score}</td>
    `;
    els.leaderboard.appendChild(tr);
  });

  showScreen('results');
}

// ============================================
// DEBUG OVERLAY
// ============================================
function toggleDebug() {
  debugMode = !debugMode;
  els.debugOverlay.style.display = debugMode ? 'flex' : 'none';
  els.debugToggle.textContent = debugMode ? '✕' : '⚙';
}

function updateDebugOverlay(imageData) {
  // Draw sampled region to debug canvas
  const w = els.gameOverlay.width, h = els.gameOverlay.height;
  const sampleSize = CONFIG.SAMPLE_SIZE;
  const centerX = Math.floor(w / 2), centerY = Math.floor(h / 2);
  const half = Math.floor(sampleSize / 2);

  // Create a magnified view
  debugCtx.drawImage(els.gameOverlay, centerX - half, centerY - half, sampleSize, sampleSize, 0, 0, 120, 120);
  // Draw crosshair on debug
  debugCtx.strokeStyle = '#00ffff';
  debugCtx.lineWidth = 2;
  debugCtx.strokeRect(59, 59, 2, 2);

  // Update match percentages
  const detection = detectColour(imageData, sampleSize, tolerance);
  els.debugDetected.textContent = detection.colour ? detection.colour.toUpperCase() : 'NONE';
  els.debugDetected.style.color = detection.colour ? COLOUR_PROFILES[detection.colour]?.css : 'var(--muted)';

  els.debugMatches.innerHTML = '';
  Object.entries(detection.percentages).forEach(([col, pct]) => {
    const isBest = col === detection.colour && pct >= threshold;
    const div = document.createElement('div');
    div.className = `debug-match${isBest ? ' best' : ''}`;
    div.innerHTML = `
      <span class="colour-name" style="color: ${COLOUR_PROFILES[col]?.css}">${col}</span>
      <span class="match-pct">${pct}%</span>
    `;
    els.debugMatches.appendChild(div);
  });
}

// ============================================
// HSV HELPERS
// ============================================
function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255)
  };
}

// ============================================
// INIT
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  initLobby();

  // Wake lock to keep screen on
  let wakeLock = null;
  async function requestWakeLock() {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (err) { console.log('Wake lock failed:', err); }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !wakeLock) requestWakeLock();
  });
  requestWakeLock();

  // Show audio unlock prompt after a delay
  setTimeout(() => {
    if (!AudioEngine.unlocked) els.audioUnlock.style.display = 'block';
  }, 3000);
});

// Handle page unload
window.addEventListener('beforeunload', () => {
  if (gameStream) gameStream.getTracks().forEach(t => t.stop());
  if (calStream) calStream.getTracks().forEach(t => t.stop());
  if (socket) socket.disconnect();
});