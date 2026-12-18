/**
 * Colour Strike - Multiplayer AR Laser Tag Server (Free-for-All)
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', players: Object.keys(players).length });
});

const players = {};
const playerIds = {};
const gameState = {
  status: 'waiting',
  powerUp: null,
  powerUpTimer: null,
  spawnTimer: null,
  winnerId: null,
  winningTeam: null
};

const CONFIG = {
  MAX_HEALTH: 100,
  DAMAGE_PER_HIT: 20,
  AMMO_CAPACITY: 30,
  RELOAD_TIME: 2000,
  FIRE_RATE_LIMIT: 300,
  RESPAWN_TIME: 5000,
  WIN_SCORE: 10, // kills needed to win
  POWERUP_SPAWN_INTERVAL: 30000,
  POWERUP_DURATION: 15000,
  POWERUP_TYPES: ['DOUBLE', 'SHIELD'],
  MAX_PLAYERS: 20
};

function generatePlayerId() {
  return 'P' + Math.random().toString(36).substr(2, 6).toUpperCase();
}

function broadcastGameState() {
  const state = {
    status: gameState.status,
    winningTeam: gameState.winningTeam,
    winnerId: gameState.winnerId,
    players: Object.values(players).map(p => ({
      id: p.id,
      name: p.name,
      colour: p.colour,
      health: p.health,
      alive: p.alive,
      score: p.score,
      kills: p.kills,
      powerUp: p.powerUp
    }))
  };
  io.emit('gameState', state);
}

function broadcastKillFeed(killer, victim) {
  io.emit('killFeed', {
    killer: killer.name,
    victim: victim.name,
    weapon: 'LASER',
    timestamp: Date.now()
  });
}

function scheduleNextPowerUp(delay) {
  if (gameState.spawnTimer) clearTimeout(gameState.spawnTimer);
  gameState.spawnTimer = setTimeout(spawnPowerUp, delay);
}

function spawnPowerUp() {
  if (gameState.status !== 'playing') return;
  const type = CONFIG.POWERUP_TYPES[Math.floor(Math.random() * CONFIG.POWERUP_TYPES.length)];
  const powerUpId = 'PU' + Math.random().toString(36).substr(2, 6).toUpperCase();

  gameState.powerUp = {
    id: powerUpId, type,
    data: `COLOUR_STRIKE:POWERUP:${type}:${powerUpId}`,
    spawnedAt: Date.now(),
    expiresAt: Date.now() + CONFIG.POWERUP_DURATION,
    claimedBy: null
  };

  io.emit('powerUpSpawned', {
    type: gameState.powerUp.type,
    powerUpId: gameState.powerUp.id,
    data: gameState.powerUp.data,
    expiresAt: gameState.powerUp.expiresAt
  });

  gameState.powerUpTimer = setTimeout(() => {
    if (gameState.powerUp && !gameState.powerUp.claimedBy) {
      const expiredType = gameState.powerUp.type;
      gameState.powerUp = null;
      io.emit('powerUpDespawned', { type: expiredType });
      if (gameState.status === 'playing') {
        scheduleNextPowerUp(CONFIG.POWERUP_SPAWN_INTERVAL);
      }
    }
  }, CONFIG.POWERUP_DURATION);
}

function applyPowerUp(player, type) {
  player.powerUp = { type, expiresAt: Date.now() + CONFIG.POWERUP_DURATION };
  io.to(player.socketId).emit('powerUpActivated', { type, duration: CONFIG.POWERUP_DURATION });
  setTimeout(() => {
    if (players[player.socketId] && players[player.socketId].powerUp?.type === type) {
      players[player.socketId].powerUp = null;
      io.to(player.socketId).emit('powerUpExpired', { type });
    }
  }, CONFIG.POWERUP_DURATION);
}

function startMatch() {
  gameState.status = 'playing';
  gameState.winningTeam = null;
  gameState.winnerId = null;
  gameState.powerUp = null;
  if (gameState.powerUpTimer) { clearTimeout(gameState.powerUpTimer); gameState.powerUpTimer = null; }
  scheduleNextPowerUp(10000);
  io.emit('gameStarted');
  console.log('[MATCH] started');
}

function resetToWaiting() {
  gameState.status = 'waiting';
  gameState.winningTeam = null;
  gameState.winnerId = null;
  gameState.powerUp = null;
  if (gameState.spawnTimer) { clearTimeout(gameState.spawnTimer); gameState.spawnTimer = null; }
  if (gameState.powerUpTimer) { clearTimeout(gameState.powerUpTimer); gameState.powerUpTimer = null; }
  console.log('[MATCH] reset to waiting');
}

function handlePlayerDeath(victim, killer) {
  victim.alive = false;
  victim.health = 0;
  victim.deaths++;

  if (killer) {
    killer.kills++;
    killer.score += 100;
    if (killer.powerUp?.type === 'DOUBLE') killer.score += 50;
    broadcastKillFeed(killer, victim);
  }

  io.to(victim.socketId).emit('playerDeath', { killedBy: killer ? killer.name : 'Unknown', respawnTime: CONFIG.RESPAWN_TIME });
  if (killer) io.to(killer.socketId).emit('killConfirmed', { victim: victim.name });

  broadcastGameState();

  if (killer && killer.kills >= CONFIG.WIN_SCORE) {
    endGame(killer);
    return;
  }

  setTimeout(() => {
    if (players[victim.socketId] && gameState.status === 'playing') respawnPlayer(victim);
  }, CONFIG.RESPAWN_TIME);
}

function respawnPlayer(player) {
  player.health = CONFIG.MAX_HEALTH;
  player.alive = true;
  player.ammo = CONFIG.AMMO_CAPACITY;
  player.powerUp = null;
  player.lastShot = 0;
  io.to(player.socketId).emit('playerRespawned', { health: player.health, ammo: player.ammo });
  broadcastGameState();
}

function endGame(winner) {
  if (gameState.status !== 'playing') return;
  gameState.status = 'ended';
  gameState.winnerId = winner.id;
  gameState.winningTeam = winner.colour;

  if (gameState.spawnTimer) { clearTimeout(gameState.spawnTimer); gameState.spawnTimer = null; }
  if (gameState.powerUpTimer) { clearTimeout(gameState.powerUpTimer); gameState.powerUpTimer = null; }
  gameState.powerUp = null;

  io.emit('gameEnded', {
    winnerId: winner.id,
    winnerName: winner.name,
    winningTeam: winner.colour,
    players: Object.values(players).map(p => ({ id: p.id, name: p.name, colour: p.colour, kills: p.kills, deaths: p.deaths, score: p.score }))
  });

  broadcastGameState();
  console.log(`[MATCH] ended, winner=${winner.name} (${winner.id})`);
}

function resetGame() {
  Object.values(players).forEach(p => {
    p.health = CONFIG.MAX_HEALTH; p.alive = true; p.ammo = CONFIG.AMMO_CAPACITY;
    p.kills = 0; p.deaths = 0; p.score = 0; p.powerUp = null; p.lastShot = 0;
    io.to(p.socketId).emit('gameReset', { health: p.health, ammo: p.ammo });
  });

  startMatch();
  broadcastGameState();
}

io.on('connection', (socket) => {
  console.log(`[CONNECT] ${socket.id}`);

  socket.emit('gameState', {
    status: gameState.status, winningTeam: gameState.winningTeam, winnerId: gameState.winnerId,
    players: Object.values(players).map(p => ({ id: p.id, name: p.name, colour: p.colour, health: p.health, alive: p.alive, score: p.score, kills: p.kills, powerUp: p.powerUp }))
  });

  if (gameState.powerUp && !gameState.powerUp.claimedBy) {
    socket.emit('powerUpSpawned', { type: gameState.powerUp.type, powerUpId: gameState.powerUp.id, data: gameState.powerUp.data, expiresAt: gameState.powerUp.expiresAt });
  }

  socket.on('joinLobby', ({ name, colour }) => {
    console.log(`[JOIN_LOBBY] name=${name} colour=${colour} socket=${socket.id}`);

    if (players[socket.id]) {
      console.log('[JOIN_REJECT] already joined');
      return;
    }

    if (Object.keys(players).length >= CONFIG.MAX_PLAYERS) {
      socket.emit('joinError', { message: 'Server full! Max 20 players.' });
      return;
    }

    const validColours = ['red', 'green', 'blue', 'white'];
    if (!validColours.includes(colour)) {
      console.log('[JOIN_REJECT] invalid colour');
      socket.emit('joinError', { message: 'Invalid colour' });
      return;
    }

    const colourTaken = Object.values(players).some(p => p.colour === colour);
    if (colourTaken) {
      console.log(`[JOIN_REJECT] colour taken: ${colour}`);
      socket.emit('joinError', { message: `${colour} already taken, pick another` });
      return;
    }

    const cleanName = String(name || '').trim().substring(0, 16) || 'Player';
    const playerId = generatePlayerId();

    const player = {
      socketId: socket.id, id: playerId, name: cleanName,
      colour: colour, health: CONFIG.MAX_HEALTH, maxHealth: CONFIG.MAX_HEALTH,
      alive: true, ammo: CONFIG.AMMO_CAPACITY, maxAmmo: CONFIG.AMMO_CAPACITY,
      kills: 0, deaths: 0, score: 0, powerUp: null, lastShot: 0, joinedAt: Date.now()
    };

    players[socket.id] = player;
    playerIds[playerId] = socket.id;

    socket.emit('joinedLobby', { playerId, name: player.name, colour: player.colour, config: { maxHealth: CONFIG.MAX_HEALTH, damagePerHit: CONFIG.DAMAGE_PER_HIT, ammoCapacity: CONFIG.AMMO_CAPACITY, reloadTime: CONFIG.RELOAD_TIME, fireRateLimit: CONFIG.FIRE_RATE_LIMIT, respawnTime: CONFIG.RESPAWN_TIME, winScore: CONFIG.WIN_SCORE } });

    io.emit('playerJoined', { id: player.id, name: player.name, colour: player.colour, playerCount: Object.keys(players).length });

    if (gameState.status === 'waiting') {
      startMatch();
    }

    broadcastGameState();
    console.log(`[JOINED] ${player.name} (${player.id}) colour=${player.colour} total=${Object.keys(players).length}`);
  });

  socket.on('fire', ({ targetPlayerId }) => {
    const shooter = players[socket.id];
    if (!shooter) return;
    console.log(`[FIRE] shooter=${shooter.id} target=${targetPlayerId} status=${gameState.status} alive=${shooter.alive} ammo=${shooter.ammo} lastShot=${Date.now()-shooter.lastShot}ms`);

    if (gameState.status !== 'playing') { console.log('[FIRE_REJECT] match not started'); return; }
    if (!shooter.alive) { console.log('[FIRE_REJECT] shooter dead'); return; }

    const now = Date.now();
    if (now - shooter.lastShot < CONFIG.FIRE_RATE_LIMIT) { console.log('[FIRE_REJECT] cooldown'); return; }
    shooter.lastShot = now;

    if (shooter.ammo <= 0) { socket.emit('emptyMagazine'); return; }
    shooter.ammo--;

    const targetSocketId = playerIds[targetPlayerId];
    if (!targetSocketId) { console.log('[FIRE_REJECT] target not found'); socket.emit('hitResult', { success: false, reason: 'Invalid target' }); return; }

    const target = players[targetSocketId];
    if (!target || !target.alive) { console.log('[FIRE_REJECT] target dead'); socket.emit('hitResult', { success: false, reason: 'Target already eliminated' }); return; }
    if (target.socketId === shooter.socketId) { console.log('[FIRE_REJECT] self'); socket.emit('hitResult', { success: false, reason: 'Cannot shoot yourself' }); return; }

    let damage = CONFIG.DAMAGE_PER_HIT;
    if (shooter.powerUp?.type === 'DOUBLE') damage *= 2;

    if (target.powerUp?.type === 'SHIELD') {
      console.log('[FIRE_RESULT] blocked by shield');
      socket.emit('hitResult', { success: true, blocked: true, targetId: target.id });
      io.to(target.socketId).emit('shieldBlocked', { from: shooter.name });
      return;
    }

    target.health = Math.max(0, target.health - damage);
    console.log(`[FIRE_APPLIED] target=${target.id} damage=${damage} health=${target.health}`);

    socket.emit('hitResult', { success: true, targetId: target.id, targetName: target.name, damage, targetHealth: target.health, killed: target.health <= 0 });
    io.to(target.socketId).emit('playerHit', { damage, health: target.health, from: shooter.name, fromColour: shooter.colour });

    if (target.health <= 0) handlePlayerDeath(target, shooter);
    else broadcastGameState();

    socket.emit('ammoUpdate', { ammo: shooter.ammo });
  });

  socket.on('reload', () => {
    const player = players[socket.id];
    if (!player || !player.alive || player.ammo >= player.maxAmmo) return;
    socket.emit('reloading', { reloadTime: CONFIG.RELOAD_TIME });
    setTimeout(() => { if (players[socket.id] && players[socket.id].alive) { players[socket.id].ammo = players[socket.id].maxAmmo; socket.emit('ammoUpdate', { ammo: players[socket.id].ammo }); } }, CONFIG.RELOAD_TIME);
  });

  socket.on('claimPowerUp', ({ powerUpId, type }) => {
    const player = players[socket.id];
    if (!player || !player.alive) return;
    if (!gameState.powerUp || gameState.powerUp.claimedBy) { socket.emit('powerUpClaimResult', { success: false, reason: 'Power-up no longer available' }); return; }
    if (gameState.powerUp.id !== powerUpId || gameState.powerUp.type !== type) { socket.emit('powerUpClaimResult', { success: false, reason: 'Invalid power-up' }); return; }
    if (Date.now() > gameState.powerUp.expiresAt) { socket.emit('powerUpClaimResult', { success: false, reason: 'Power-up expired' }); return; }

    gameState.powerUp.claimedBy = player.id;
    applyPowerUp(player, type);
    io.emit('powerUpClaimed', { playerId: player.id, playerName: player.name, colour: player.colour, type });
    gameState.powerUp = null; if (gameState.powerUpTimer) { clearTimeout(gameState.powerUpTimer); gameState.powerUpTimer = null; }
    socket.emit('powerUpClaimResult', { success: true, type });
  });

  socket.on('simulateHit', () => {
    const shooter = players[socket.id];
    if (!shooter || !shooter.alive || gameState.status !== 'playing') return;
    const enemies = Object.values(players).filter(p => p.alive && p.socketId !== shooter.socketId);
    if (enemies.length === 0) { socket.emit('hitResult', { success: false, reason: 'No valid targets' }); return; }
    const target = enemies[Math.floor(Math.random() * enemies.length)];
    let damage = CONFIG.DAMAGE_PER_HIT;
    if (shooter.powerUp?.type === 'DOUBLE') damage *= 2;
    if (target.powerUp?.type === 'SHIELD') { socket.emit('hitResult', { success: true, blocked: true, targetId: target.id, simulated: true }); return; }
    target.health = Math.max(0, target.health - damage);
    socket.emit('hitResult', { success: true, targetId: target.id, targetName: target.name, damage, targetHealth: target.health, killed: target.health <= 0, simulated: true });
    io.to(target.socketId).emit('playerHit', { damage, health: target.health, from: shooter.name, fromColour: shooter.colour, simulated: true });
    if (target.health <= 0) handlePlayerDeath(target, shooter); else broadcastGameState();
  });

  socket.on('playAgain', () => { if (gameState.status === 'ended') resetGame(); });

  socket.on('disconnect', () => {
    const player = players[socket.id];
    if (player) {
      console.log(`[DISCONNECT] ${player.name} (${player.id})`);
      delete playerIds[player.id];
      delete players[socket.id];
      io.emit('playerLeft', { id: player.id, name: player.name, colour: player.colour, playerCount: Object.keys(players).length });
      broadcastGameState();
      if (Object.keys(players).length === 0) {
        resetToWaiting();
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Colour Strike server on port ${PORT}`));
process.on('SIGTERM', () => { server.close(() => process.exit(0)); });