/**
 * QR Strike - Multiplayer AR Laser Tag Server
 * Handles lobby, game state, hit validation, power-ups, and real-time communication
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Serve static files from /public
app.use(express.static(path.join(__dirname, 'public')));

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', players: Object.keys(players).length });
});

// ============================================
// GAME STATE
// ============================================

const players = {};           // socketId -> player object
const playerIds = {};         // playerId -> socketId (for QR lookups)
const teams = { red: [], blue: [] };
const gameState = {
  status: 'waiting',  // waiting, playing, ended
  redScore: 0,
  blueScore: 0,
  winningTeam: null,
  powerUp: null,      // { type, location, expiresAt }
  powerUpTimer: null
};

const CONFIG = {
  MAX_HEALTH: 100,
  DAMAGE_PER_HIT: 20,
  AMMO_CAPACITY: 30,
  RELOAD_TIME: 2000,        // ms
  FIRE_RATE_LIMIT: 300,     // ms between shots
  RESPAWN_TIME: 5000,       // ms
  WIN_SCORE: 10,
  POWERUP_SPAWN_INTERVAL: 30000,  // ms
  POWERUP_DURATION: 15000,        // ms
  POWERUP_TYPES: ['DOUBLE', 'SHIELD'],
  QR_SCAN_REGION: 0.4,      // center 40% of frame
  MAX_PLAYERS: 20
};

// ============================================
// UTILITY FUNCTIONS
// ============================================

function generatePlayerId() {
  return 'P' + Math.random().toString(36).substr(2, 6).toUpperCase();
}

function generateQRData(playerId) {
  return `QRSTRIKE:${playerId}`;
}

function getOpponentTeam(team) {
  return team === 'red' ? 'blue' : 'red';
}

function broadcastGameState() {
  const state = {
    redScore: gameState.redScore,
    blueScore: gameState.blueScore,
    status: gameState.status,
    winningTeam: gameState.winningTeam,
    players: Object.values(players).map(p => ({
      id: p.id,
      name: p.name,
      team: p.team,
      health: p.health,
      alive: p.alive,
      score: p.score,
      powerUp: p.powerUp
    }))
  };
  io.emit('gameState', state);
}

function broadcastKillFeed(killer, victim, weapon = 'LASER') {
  io.emit('killFeed', {
    killer: killer.name,
    killerTeam: killer.team,
    victim: victim.name,
    victimTeam: victim.team,
    weapon,
    timestamp: Date.now()
  });
}

function spawnPowerUp() {
  if (gameState.status !== 'playing') return;

  const type = CONFIG.POWERUP_TYPES[Math.floor(Math.random() * CONFIG.POWERUP_TYPES.length)];
  const powerUpId = 'PU' + Math.random().toString(36).substr(2, 6).toUpperCase();

  gameState.powerUp = {
    id: powerUpId,
    type,
    data: `QRSTRIKE:POWERUP:${type}:${powerUpId}`,
    spawnedAt: Date.now(),
    expiresAt: Date.now() + CONFIG.POWERUP_DURATION,
    claimedBy: null
  };

  // Notify clients about power-up spawn (they'll generate QR locally)
  io.emit('powerUpSpawned', {
    type: gameState.powerUp.type,
    powerUpId: gameState.powerUp.id,
    data: gameState.powerUp.data,
    expiresAt: gameState.powerUp.expiresAt
  });

  // Auto-expire power-up
  gameState.powerUpTimer = setTimeout(() => {
    if (gameState.powerUp && !gameState.powerUp.claimedBy) {
      gameState.powerUp = null;
      io.emit('powerUpExpired');
    }
  }, CONFIG.POWERUP_DURATION);

  // Schedule next power-up
  setTimeout(spawnPowerUp, CONFIG.POWERUP_SPAWN_INTERVAL);
}

function applyPowerUp(player, type) {
  player.powerUp = {
    type,
    expiresAt: Date.now() + CONFIG.POWERUP_DURATION
  };

  // Notify player
  io.to(player.socketId).emit('powerUpActivated', { type, duration: CONFIG.POWERUP_DURATION });

  // Auto-expire
  setTimeout(() => {
    if (players[player.socketId] && players[player.socketId].powerUp?.type === type) {
      players[player.socketId].powerUp = null;
      io.to(player.socketId).emit('powerUpExpired', { type });
    }
  }, CONFIG.POWERUP_DURATION);
}

function handlePlayerDeath(victim, killer) {
  victim.alive = false;
  victim.health = 0;
  victim.deaths++;

  if (killer) {
    killer.kills++;
    killer.score += 100;
    if (killer.powerUp?.type === 'DOUBLE') {
      killer.score += 50; // Bonus for double damage kill
    }

    // Update team score
    if (killer.team === 'red') gameState.redScore++;
    else gameState.blueScore++;

    broadcastKillFeed(killer, victim);
  }

  // Notify victim
  io.to(victim.socketId).emit('playerDeath', {
    killedBy: killer ? killer.name : 'Unknown',
    respawnTime: CONFIG.RESPAWN_TIME
  });

  // Notify killer
  if (killer) {
    io.to(killer.socketId).emit('killConfirmed', { victim: victim.name });
  }

  broadcastGameState();

  // Check win condition
  if (gameState.redScore >= CONFIG.WIN_SCORE || gameState.blueScore >= CONFIG.WIN_SCORE) {
    endGame();
    return;
  }

  // Respawn after delay
  setTimeout(() => {
    if (players[victim.socketId] && gameState.status === 'playing') {
      respawnPlayer(victim);
    }
  }, CONFIG.RESPAWN_TIME);
}

function respawnPlayer(player) {
  player.health = CONFIG.MAX_HEALTH;
  player.alive = true;
  player.ammo = CONFIG.AMMO_CAPACITY;
  player.powerUp = null;
  player.lastShot = 0;

  io.to(player.socketId).emit('playerRespawned', {
    health: player.health,
    ammo: player.ammo
  });

  broadcastGameState();
}

function endGame() {
  gameState.status = 'ended';
  gameState.winningTeam = gameState.redScore >= CONFIG.WIN_SCORE ? 'red' : 'blue';

  // Clear power-up timer
  if (gameState.powerUpTimer) {
    clearTimeout(gameState.powerUpTimer);
    gameState.powerUpTimer = null;
  }
  gameState.powerUp = null;

  io.emit('gameEnded', {
    winningTeam: gameState.winningTeam,
    redScore: gameState.redScore,
    blueScore: gameState.blueScore,
    players: Object.values(players).map(p => ({
      name: p.name,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      score: p.score
    }))
  });
}

function resetGame() {
  gameState.status = 'playing';
  gameState.redScore = 0;
  gameState.blueScore = 0;
  gameState.winningTeam = null;
  gameState.powerUp = null;

  if (gameState.powerUpTimer) {
    clearTimeout(gameState.powerUpTimer);
  }

  // Reset all players
  Object.values(players).forEach(player => {
    player.health = CONFIG.MAX_HEALTH;
    player.alive = true;
    player.ammo = CONFIG.AMMO_CAPACITY;
    player.kills = 0;
    player.deaths = 0;
    player.score = 0;
    player.powerUp = null;
    player.lastShot = 0;

    io.to(player.socketId).emit('gameReset', {
      health: player.health,
      ammo: player.ammo
    });
  });

  // Start first power-up spawn
  setTimeout(spawnPowerUp, 10000); // First power-up after 10 seconds

  broadcastGameState();
  io.emit('gameStarted');
}

// ============================================
// SOCKET.IO EVENT HANDLERS
// ============================================

io.on('connection', (socket) => {
  console.log(`Player connected: ${socket.id}`);

  // Send current game state to new connection
  socket.emit('gameState', {
    redScore: gameState.redScore,
    blueScore: gameState.blueScore,
    status: gameState.status,
    winningTeam: gameState.winningTeam,
    players: Object.values(players).map(p => ({
      id: p.id,
      name: p.name,
      team: p.team,
      health: p.health,
      alive: p.alive,
      score: p.score,
      powerUp: p.powerUp
    }))
  });

  // If there's an active power-up, send it
  if (gameState.powerUp && !gameState.powerUp.claimedBy) {
    socket.emit('powerUpSpawned', {
      type: gameState.powerUp.type,
      powerUpId: gameState.powerUp.id,
      data: gameState.powerUp.data,
      expiresAt: gameState.powerUp.expiresAt
    });
  }

  // ---- JOIN LOBBY ----
  socket.on('joinLobby', ({ name, team }) => {
    if (Object.keys(players).length >= CONFIG.MAX_PLAYERS) {
      socket.emit('joinError', { message: 'Server full! Max 20 players.' });
      return;
    }

    // Validate team
    const validTeam = ['red', 'blue'].includes(team) ? team : (teams.red.length <= teams.blue.length ? 'red' : 'blue');

    const playerId = generatePlayerId();
    const qrData = generateQRData(playerId);

    const player = {
      socketId: socket.id,
      id: playerId,
      name: name.substring(0, 16) || 'Player',
      team: validTeam,
      health: CONFIG.MAX_HEALTH,
      maxHealth: CONFIG.MAX_HEALTH,
      alive: true,
      ammo: CONFIG.AMMO_CAPACITY,
      maxAmmo: CONFIG.AMMO_CAPACITY,
      kills: 0,
      deaths: 0,
      score: 0,
      powerUp: null,
      lastShot: 0,
      qrData,
      joinedAt: Date.now()
    };

    players[socket.id] = player;
    playerIds[playerId] = socket.id;
    teams[validTeam].push(socket.id);

    socket.emit('joinedLobby', {
      playerId,
      name: player.name,
      team: player.team,
      qrData,
      config: {
        maxHealth: CONFIG.MAX_HEALTH,
        damagePerHit: CONFIG.DAMAGE_PER_HIT,
        ammoCapacity: CONFIG.AMMO_CAPACITY,
        reloadTime: CONFIG.RELOAD_TIME,
        fireRateLimit: CONFIG.FIRE_RATE_LIMIT,
        respawnTime: CONFIG.RESPAWN_TIME,
        winScore: CONFIG.WIN_SCORE
      }
    });

    broadcastGameState();
    console.log(`${player.name} (${player.id}) joined team ${player.team}`);
  });

  // ---- FIRE / HIT DETECTION ----
  socket.on('fire', ({ targetPlayerId }) => {
    const shooter = players[socket.id];
    if (!shooter) return;

    // Check if game is active
    if (gameState.status !== 'playing') return;

    // Check if shooter is alive
    if (!shooter.alive) return;

    // Rate limiting
    const now = Date.now();
    if (now - shooter.lastShot < CONFIG.FIRE_RATE_LIMIT) return;
    shooter.lastShot = now;

    // Check ammo
    if (shooter.ammo <= 0) {
      socket.emit('emptyMagazine');
      return;
    }
    shooter.ammo--;

    // Find target
    const targetSocketId = playerIds[targetPlayerId];
    if (!targetSocketId) {
      socket.emit('hitResult', { success: false, reason: 'Invalid target' });
      return;
    }

    const target = players[targetSocketId];
    if (!target || !target.alive) {
      socket.emit('hitResult', { success: false, reason: 'Target already eliminated' });
      return;
    }

    // No friendly fire
    if (target.team === shooter.team) {
      socket.emit('hitResult', { success: false, reason: 'Friendly fire disabled' });
      return;
    }

    // Can't shoot self
    if (target.socketId === shooter.socketId) {
      socket.emit('hitResult', { success: false, reason: 'Cannot shoot yourself' });
      return;
    }

    // Calculate damage
    let damage = CONFIG.DAMAGE_PER_HIT;
    if (shooter.powerUp?.type === 'DOUBLE') {
      damage *= 2;
    }

    // Check shield
    if (target.powerUp?.type === 'SHIELD') {
      socket.emit('hitResult', { success: true, blocked: true, targetId: target.id });
      io.to(target.socketId).emit('shieldBlocked', { from: shooter.name });
      return;
    }

    // Apply damage
    target.health = Math.max(0, target.health - damage);

    // Notify shooter
    socket.emit('hitResult', {
      success: true,
      targetId: target.id,
      targetName: target.name,
      damage,
      targetHealth: target.health,
      killed: target.health <= 0
    });

    // Notify target
    io.to(target.socketId).emit('playerHit', {
      damage,
      health: target.health,
      from: shooter.name,
      fromTeam: shooter.team
    });

    // Check for kill
    if (target.health <= 0) {
      handlePlayerDeath(target, shooter);
    } else {
      broadcastGameState();
    }

    // Send ammo update
    socket.emit('ammoUpdate', { ammo: shooter.ammo });
  });

  // ---- RELOAD ----
  socket.on('reload', () => {
    const player = players[socket.id];
    if (!player || !player.alive) return;

    if (player.ammo >= player.maxAmmo) return;

    socket.emit('reloading', { reloadTime: CONFIG.RELOAD_TIME });

    setTimeout(() => {
      if (players[socket.id] && players[socket.id].alive) {
        players[socket.id].ammo = players[socket.id].maxAmmo;
        socket.emit('ammoUpdate', { ammo: players[socket.id].ammo });
      }
    }, CONFIG.RELOAD_TIME);
  });

  // ---- POWER-UP CLAIM ----
  socket.on('claimPowerUp', ({ powerUpId, type }) => {
    const player = players[socket.id];
    if (!player || !player.alive) return;

    if (!gameState.powerUp || gameState.powerUp.claimedBy) {
      socket.emit('powerUpClaimResult', { success: false, reason: 'Power-up no longer available' });
      return;
    }

    if (gameState.powerUp.id !== powerUpId || gameState.powerUp.type !== type) {
      socket.emit('powerUpClaimResult', { success: false, reason: 'Invalid power-up' });
      return;
    }

    if (Date.now() > gameState.powerUp.expiresAt) {
      socket.emit('powerUpClaimResult', { success: false, reason: 'Power-up expired' });
      return;
    }

    // Claim it
    gameState.powerUp.claimedBy = player.id;
    applyPowerUp(player, type);

    // Notify everyone
    io.emit('powerUpClaimed', {
      playerId: player.id,
      playerName: player.name,
      team: player.team,
      type
    });

    gameState.powerUp = null;
    if (gameState.powerUpTimer) {
      clearTimeout(gameState.powerUpTimer);
      gameState.powerUpTimer = null;
    }

    socket.emit('powerUpClaimResult', { success: true, type });
  });

  // ---- TEST MODE: SIMULATE HIT ----
  socket.on('simulateHit', () => {
    const shooter = players[socket.id];
    if (!shooter || !shooter.alive || gameState.status !== 'playing') return;

    // Find a random alive enemy
    const enemies = Object.values(players).filter(p =>
      p.alive && p.team !== shooter.team && p.socketId !== shooter.socketId
    );

    if (enemies.length === 0) {
      socket.emit('hitResult', { success: false, reason: 'No valid targets' });
      return;
    }

    const target = enemies[Math.floor(Math.random() * enemies.length)];

    // Simulate the hit
    let damage = CONFIG.DAMAGE_PER_HIT;
    if (shooter.powerUp?.type === 'DOUBLE') damage *= 2;

    if (target.powerUp?.type === 'SHIELD') {
      socket.emit('hitResult', { success: true, blocked: true, targetId: target.id, simulated: true });
      return;
    }

    target.health = Math.max(0, target.health - damage);

    socket.emit('hitResult', {
      success: true,
      targetId: target.id,
      targetName: target.name,
      damage,
      targetHealth: target.health,
      killed: target.health <= 0,
      simulated: true
    });

    io.to(target.socketId).emit('playerHit', {
      damage,
      health: target.health,
      from: shooter.name,
      fromTeam: shooter.team,
      simulated: true
    });

    if (target.health <= 0) {
      handlePlayerDeath(target, shooter);
    } else {
      broadcastGameState();
    }
  });

  // ---- PLAY AGAIN ----
  socket.on('playAgain', () => {
    const player = players[socket.id];
    if (!player) return;

    if (gameState.status === 'ended') {
      resetGame();
    }
  });

  // ---- DISCONNECT ----
  socket.on('disconnect', () => {
    const player = players[socket.id];
    if (player) {
      console.log(`${player.name} (${player.id}) disconnected`);

      // Remove from team
      const teamIndex = teams[player.team].indexOf(socket.id);
      if (teamIndex > -1) teams[player.team].splice(teamIndex, 1);

      // Clean up
      delete playerIds[player.id];
      delete players[socket.id];

      broadcastGameState();

      // Check if game should end (not enough players)
      const alivePlayers = Object.values(players).filter(p => p.alive);
      const redAlive = alivePlayers.filter(p => p.team === 'red').length;
      const blueAlive = alivePlayers.filter(p => p.team === 'blue').length;

      if (gameState.status === 'playing' && (redAlive === 0 || blueAlive === 0)) {
        // Other team wins by default
        endGame();
      }
    }
  });
});

// ============================================
// START SERVER
// ============================================

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════╗
║         QR STRIKE SERVER RUNNING             ║
║                                              ║
║   Port: ${PORT}                                  ║
║   WebSocket: Ready                           ║
║   Max Players: ${CONFIG.MAX_PLAYERS}                          ║
║                                              ║
║   HTTPS required for camera access!          ║
║   Use ngrok or deploy to Render              ║
╚═══════════════════════════════════════════════╝
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    process.exit(0);
  });
});