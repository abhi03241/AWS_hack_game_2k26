/**
 * Colour Strike - Multiplayer AR Laser Tag Server (Free-for-All + Rooms + Waiting Lobby + Match Timer)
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

app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));

const VALID_COLOURS = [
  'red', 'orange', 'yellow', 'green', 'cyan',
  'blue', 'purple', 'pink', 'white', 'black'
];

const COMMON_ROOM_CODE = 'COMMON';

const CONFIG = {
  MAX_HEALTH: 100,
  DAMAGE_PER_HIT: 20,
  AMMO_CAPACITY: 30,
  RELOAD_TIME: 2000,
  FIRE_RATE_LIMIT: 300,
  RESPAWN_TIME: 5000,
  DEFAULT_WIN_SCORE: 10,
  DEFAULT_MATCH_DURATION_SEC: 180, // 3 minutes
  MIN_MATCH_DURATION_SEC: 60,
  MAX_MATCH_DURATION_SEC: 1800,
  COMMON_COUNTDOWN_SEC: 15,
  CUSTOM_COUNTDOWN_SEC: 3,
  POWERUP_SPAWN_INTERVAL: 30000,
  POWERUP_DURATION: 15000,
  POWERUP_TYPES: ['DOUBLE', 'SHIELD', 'MEDKIT', 'RAPID'],
  RAPID_FIRE_RATE_LIMIT: 150,
  MAX_PLAYERS: VALID_COLOURS.length
};

const rooms = new Map();
const socketToRoom = new Map();

function sanitizeSettings(raw = {}, fallback = {}) {
  const durRaw = Number(raw.matchDurationSec ?? fallback.matchDurationSec ?? CONFIG.DEFAULT_MATCH_DURATION_SEC);
  const matchDurationSec = Number.isFinite(durRaw)
    ? Math.max(CONFIG.MIN_MATCH_DURATION_SEC, Math.min(CONFIG.MAX_MATCH_DURATION_SEC, Math.round(durRaw)))
    : CONFIG.DEFAULT_MATCH_DURATION_SEC;

  const winRaw = Number(raw.winScore ?? fallback.winScore ?? CONFIG.DEFAULT_WIN_SCORE);
  // winScore = 0 means time-only match (no kill limit)
  const winScore = Number.isFinite(winRaw)
    ? (winRaw <= 0 ? 0 : Math.max(1, Math.min(50, Math.round(winRaw))))
    : CONFIG.DEFAULT_WIN_SCORE;

  return { matchDurationSec, winScore };
}

function createRoomObject(code, isCommon = false, hostSocketId = null, initialSettings = {}) {
  return {
    code,
    name: isCommon ? 'Common Arena' : `Room ${code}`,
    isCommon,
    hostSocketId,
    hostId: null,
    createdAt: Date.now(),
    matchSeq: 0,
    settings: sanitizeSettings(initialSettings),
    players: {}, // socketId -> player
    playerIds: {}, // playerId -> socketId
    gameState: {
      status: 'waiting', // 'waiting' | 'countdown' | 'playing' | 'ended'
      countdownEndsAt: null,
      matchEndsAt: null,
      powerUp: null,
      powerUpTimer: null,
      spawnTimer: null,
      countdownTimer: null,
      matchTimer: null,
      winnerId: null,
      winningTeam: null
    }
  };
}

// Always keep the common public arena available
rooms.set(COMMON_ROOM_CODE, createRoomObject(COMMON_ROOM_CODE, true, null));

function getOrCreateCommonRoom() {
  if (!rooms.has(COMMON_ROOM_CODE)) {
    rooms.set(COMMON_ROOM_CODE, createRoomObject(COMMON_ROOM_CODE, true, null));
  }
  return rooms.get(COMMON_ROOM_CODE);
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (code === COMMON_ROOM_CODE || rooms.has(code));
  return code;
}

function generatePlayerId() {
  return 'P' + Math.random().toString(36).substring(2, 8).toUpperCase();
}

function getRoomSummary(room) {
  if (!room) return null;
  const playerList = Object.values(room.players);
  return {
    exists: true,
    code: room.code,
    name: room.name,
    isCommon: room.isCommon,
    status: room.gameState.status,
    playerCount: playerList.length,
    maxPlayers: CONFIG.MAX_PLAYERS,
    takenColours: playerList.map(p => p.colour),
    settings: room.settings
  };
}

function getLobbyPayload(requestedRoomCode) {
  const commonRoom = getOrCreateCommonRoom();
  const payload = {
    common: getRoomSummary(commonRoom),
    validColours: VALID_COLOURS,
    room: null
  };

  if (requestedRoomCode) {
    const cleanCode = String(requestedRoomCode).trim().toUpperCase();
    if (cleanCode && cleanCode !== COMMON_ROOM_CODE) {
      const target = rooms.get(cleanCode);
      payload.room = target
        ? getRoomSummary(target)
        : { exists: false, code: cleanCode };
    }
  }
  return payload;
}

function emitLobbyInfoToWatchers() {
  const commonSummary = getRoomSummary(getOrCreateCommonRoom());
  io.emit('commonRoomInfo', commonSummary);
}

app.get('/health', (req, res) => {
  let totalPlayers = 0;
  rooms.forEach(r => { totalPlayers += Object.keys(r.players).length; });
  res.json({
    status: 'ok',
    players: totalPlayers,
    rooms: rooms.size,
    commonPlayers: Object.keys(getOrCreateCommonRoom().players).length
  });
});

function serializePlayers(room) {
  return Object.values(room.players).map(p => ({
    id: p.id,
    name: p.name,
    colour: p.colour,
    health: p.health,
    alive: p.alive,
    score: p.score,
    kills: p.kills,
    deaths: p.deaths,
    ready: p.ready,
    killStreak: p.killStreak || 0,
    isHost: p.id === room.hostId,
    powerUp: p.powerUp
  }));
}

function broadcastGameState(room) {
  const state = {
    roomCode: room.code,
    isCommon: room.isCommon,
    hostId: room.hostId,
    status: room.gameState.status,
    settings: room.settings,
    countdownEndsAt: room.gameState.countdownEndsAt,
    matchEndsAt: room.gameState.matchEndsAt,
    serverNow: Date.now(),
    winningTeam: room.gameState.winningTeam,
    winnerId: room.gameState.winnerId,
    players: serializePlayers(room)
  };
  io.to(room.code).emit('gameState', state);
}

function broadcastKillFeed(room, killer, victim) {
  io.to(room.code).emit('killFeed', {
    killer: killer.name,
    killerColour: killer.colour,
    victim: victim.name,
    victimColour: victim.colour,
    weapon: 'LASER',
    timestamp: Date.now()
  });
}

function clearRoomTimers(room) {
  if (room.gameState.spawnTimer) {
    clearTimeout(room.gameState.spawnTimer);
    room.gameState.spawnTimer = null;
  }
  if (room.gameState.powerUpTimer) {
    clearTimeout(room.gameState.powerUpTimer);
    room.gameState.powerUpTimer = null;
  }
  if (room.gameState.countdownTimer) {
    clearTimeout(room.gameState.countdownTimer);
    room.gameState.countdownTimer = null;
  }
  if (room.gameState.matchTimer) {
    clearTimeout(room.gameState.matchTimer);
    room.gameState.matchTimer = null;
  }
}

function scheduleNextPowerUp(room, delay) {
  if (room.gameState.spawnTimer) clearTimeout(room.gameState.spawnTimer);
  const seq = room.matchSeq;
  room.gameState.spawnTimer = setTimeout(() => {
    if (room.matchSeq === seq) spawnPowerUp(room);
  }, delay);
}

function spawnPowerUp(room) {
  if (room.gameState.status !== 'playing') return;
  if (Object.keys(room.players).length === 0) return;

  const type = CONFIG.POWERUP_TYPES[Math.floor(Math.random() * CONFIG.POWERUP_TYPES.length)];
  const powerUpId = 'PU' + Math.random().toString(36).substring(2, 8).toUpperCase();
  const seq = room.matchSeq;

  room.gameState.powerUp = {
    id: powerUpId,
    type,
    data: `COLOUR_STRIKE:POWERUP:${type}:${powerUpId}`,
    spawnedAt: Date.now(),
    expiresAt: Date.now() + CONFIG.POWERUP_DURATION,
    claimedBy: null
  };

  io.to(room.code).emit('powerUpSpawned', {
    type: room.gameState.powerUp.type,
    powerUpId: room.gameState.powerUp.id,
    data: room.gameState.powerUp.data,
    expiresAt: room.gameState.powerUp.expiresAt
  });

  room.gameState.powerUpTimer = setTimeout(() => {
    if (room.matchSeq !== seq) return;
    if (room.gameState.powerUp && room.gameState.powerUp.id === powerUpId && !room.gameState.powerUp.claimedBy) {
      const expiredType = room.gameState.powerUp.type;
      room.gameState.powerUp = null;
      io.to(room.code).emit('powerUpDespawned', { type: expiredType });
      if (room.gameState.status === 'playing') {
        scheduleNextPowerUp(room, CONFIG.POWERUP_SPAWN_INTERVAL);
      }
    }
  }, CONFIG.POWERUP_DURATION);
}

function applyPowerUp(room, player, type) {
  const puInstanceId = uuidv4();
  player.powerUp = { id: puInstanceId, type, expiresAt: Date.now() + CONFIG.POWERUP_DURATION };
  io.to(player.socketId).emit('powerUpActivated', { type, duration: CONFIG.POWERUP_DURATION });
  setTimeout(() => {
    const current = room.players[player.socketId];
    if (current && current.powerUp?.id === puInstanceId) {
      current.powerUp = null;
      io.to(player.socketId).emit('powerUpExpired', { type });
      broadcastGameState(room);
    }
  }, CONFIG.POWERUP_DURATION);
}

function resetPlayersForMatch(room) {
  Object.values(room.players).forEach(p => {
    p.health = CONFIG.MAX_HEALTH;
    p.alive = true;
    p.ammo = CONFIG.AMMO_CAPACITY;
    p.reloading = false;
    p.kills = 0;
    p.deaths = 0;
    p.killStreak = 0;
    p.score = 0;
    p.powerUp = null;
    p.lastShot = 0;
  });
}

function startCountdown(room, seconds) {
  if (room.gameState.status === 'playing' || room.gameState.status === 'countdown') return;
  room.matchSeq++;
  const seq = room.matchSeq;
  clearRoomTimers(room);

  const durationMs = Math.max(1, seconds) * 1000;
  room.gameState.status = 'countdown';
  room.gameState.countdownEndsAt = Date.now() + durationMs;
  room.gameState.matchEndsAt = null;

  io.to(room.code).emit('matchCountdownStarted', {
    countdownEndsAt: room.gameState.countdownEndsAt,
    serverNow: Date.now()
  });
  broadcastGameState(room);

  room.gameState.countdownTimer = setTimeout(() => {
    if (room.matchSeq !== seq) return;
    if (Object.keys(room.players).length === 0) {
      resetToWaiting(room);
      return;
    }
    if (room.isCommon && Object.keys(room.players).length < 2) {
      resetToWaiting(room);
      broadcastGameState(room);
      return;
    }
    startMatch(room);
  }, durationMs);

  console.log(`[COUNTDOWN:${room.code}] ${seconds}s`);
}

function startMatch(room) {
  room.matchSeq++;
  const seq = room.matchSeq;
  clearRoomTimers(room);
  resetPlayersForMatch(room);

  const matchDurationMs = room.settings.matchDurationSec * 1000;
  room.gameState.status = 'playing';
  room.gameState.countdownEndsAt = null;
  room.gameState.matchEndsAt = Date.now() + matchDurationMs;
  room.gameState.winningTeam = null;
  room.gameState.winnerId = null;
  room.gameState.powerUp = null;

  scheduleNextPowerUp(room, 10000);

  room.gameState.matchTimer = setTimeout(() => {
    if (room.matchSeq === seq && room.gameState.status === 'playing') {
      endGameByTime(room);
    }
  }, matchDurationMs);

  io.to(room.code).emit('gameStarted', {
    matchEndsAt: room.gameState.matchEndsAt,
    serverNow: Date.now(),
    settings: room.settings
  });
  broadcastGameState(room);
  emitLobbyInfoToWatchers();
  console.log(`[MATCH:${room.code}] started (${room.settings.matchDurationSec}s, winScore=${room.settings.winScore})`);
}

function resetToWaiting(room) {
  room.matchSeq++;
  clearRoomTimers(room);
  resetPlayersForMatch(room);
  Object.values(room.players).forEach(p => { p.ready = false; });
  room.gameState.status = 'waiting';
  room.gameState.countdownEndsAt = null;
  room.gameState.matchEndsAt = null;
  room.gameState.winningTeam = null;
  room.gameState.winnerId = null;
  room.gameState.powerUp = null;
  console.log(`[MATCH:${room.code}] reset to waiting`);
}

function handlePlayerDeath(room, victim, killer) {
  victim.alive = false;
  victim.health = 0;
  victim.deaths++;
  victim.reloading = false;

  if (killer) {
    killer.kills++;
    killer.killStreak = (killer.killStreak || 0) + 1;
    killer.score += 100;
    if (killer.powerUp?.type === 'DOUBLE') killer.score += 50;
    broadcastKillFeed(room, killer, victim);
    const callout = killer.kills === 1 ? 'FIRST BLOOD'
      : killer.killStreak === 2 ? 'DOUBLE KILL'
      : killer.killStreak === 3 ? 'RAMPAGE'
      : killer.killStreak >= 5 && killer.killStreak % 5 === 0 ? 'UNSTOPPABLE' : null;
    if (callout) io.to(killer.socketId).emit('killStreak', { callout, streak: killer.killStreak });
  }
  victim.killStreak = 0;

  io.to(victim.socketId).emit('playerDeath', {
    killedBy: killer ? killer.name : 'Unknown',
    killedByColour: killer ? killer.colour : null,
    respawnTime: CONFIG.RESPAWN_TIME
  });
  if (killer) {
    io.to(killer.socketId).emit('killConfirmed', { victim: victim.name });
  }

  broadcastGameState(room);

  if (room.settings.winScore > 0 && killer && killer.kills >= room.settings.winScore) {
    endGame(room, killer, 'SCORE_LIMIT');
    return;
  }

  const seq = room.matchSeq;
  setTimeout(() => {
    if (room.matchSeq === seq && room.players[victim.socketId] && room.gameState.status === 'playing') {
      respawnPlayer(room, room.players[victim.socketId]);
    }
  }, CONFIG.RESPAWN_TIME);
}

function respawnPlayer(room, player) {
  player.health = CONFIG.MAX_HEALTH;
  player.alive = true;
  player.ammo = CONFIG.AMMO_CAPACITY;
  player.reloading = false;
  player.powerUp = null;
  player.lastShot = 0;
  io.to(player.socketId).emit('playerRespawned', { health: player.health, ammo: player.ammo });
  broadcastGameState(room);
}

function endGameByTime(room) {
  const list = Object.values(room.players);
  if (list.length === 0) {
    resetToWaiting(room);
    return;
  }
  const sorted = [...list].sort((a, b) =>
    (b.kills - a.kills) || (b.score - a.score) || (a.deaths - b.deaths)
  );
  endGame(room, sorted[0], 'TIME_UP');
}

function endGame(room, winner, reason = 'SCORE_LIMIT') {
  if (room.gameState.status !== 'playing') return;
  room.matchSeq++;
  clearRoomTimers(room);

  room.gameState.status = 'ended';
  room.gameState.matchEndsAt = null;
  room.gameState.winnerId = winner ? winner.id : null;
  room.gameState.winningTeam = winner ? winner.colour : null;
  room.gameState.powerUp = null;

  io.to(room.code).emit('gameEnded', {
    roomCode: room.code,
    reason,
    winScore: room.settings.winScore,
    winnerId: winner ? winner.id : null,
    winnerName: winner ? winner.name : 'Draw',
    winningTeam: winner ? winner.colour : null,
    players: Object.values(room.players).map(p => ({
      id: p.id,
      name: p.name,
      colour: p.colour,
      kills: p.kills,
      deaths: p.deaths,
      score: p.score
    }))
  });

  broadcastGameState(room);
  emitLobbyInfoToWatchers();
  console.log(`[MATCH:${room.code}] ended (${reason}), winner=${winner?.name || 'None'}`);

  // Auto-recycle Common Server back to staging after 10s so new players never get stuck on 'ended'
  if (room.isCommon) {
    const seq = room.matchSeq;
    setTimeout(() => {
      if (room.matchSeq === seq && room.gameState.status === 'ended') {
        resetGameToStaging(room);
      }
    }, 10000);
  }
}

function resetGameToStaging(room) {
  resetToWaiting(room);
  io.to(room.code).emit('returnedToStaging', {
    settings: room.settings,
    hostId: room.hostId
  });
  if (room.isCommon && Object.keys(room.players).length >= 2) {
    startCountdown(room, CONFIG.COMMON_COUNTDOWN_SEC);
  } else {
    broadcastGameState(room);
  }
  emitLobbyInfoToWatchers();
}

function removePlayerFromCurrentRoom(socket, reason = 'left') {
  const roomCode = socketToRoom.get(socket.id);
  if (!roomCode) return;

  const room = rooms.get(roomCode);
  socketToRoom.delete(socket.id);
  socket.leave(roomCode);

  if (!room) return;
  const player = room.players[socket.id];
  if (!player) return;

  console.log(`[${reason.toUpperCase()}:${room.code}] ${player.name} (${player.id})`);
  delete room.playerIds[player.id];
  delete room.players[socket.id];

  const remaining = Object.values(room.players);
  const remainingCount = remaining.length;

  io.to(room.code).emit('playerLeft', {
    id: player.id,
    name: player.name,
    colour: player.colour,
    playerCount: remainingCount
  });

  if (remainingCount === 0) {
    clearRoomTimers(room);
    if (room.isCommon) {
      resetToWaiting(room);
    } else {
      rooms.delete(room.code);
      console.log(`[ROOM_DELETED] ${room.code}`);
    }
  } else {
    // Reassign host if custom room host left
    if (!room.isCommon && room.hostSocketId === socket.id) {
      const nextHost = remaining[0];
      room.hostSocketId = nextHost.socketId;
      room.hostId = nextHost.id;
      io.to(room.code).emit('hostChanged', { hostId: nextHost.id, hostName: nextHost.name });
    }

    // Cancel Common Server countdown if player count drops below 2
    if (room.isCommon && room.gameState.status === 'countdown' && remainingCount < 2) {
      resetToWaiting(room);
    }

    broadcastGameState(room);
  }

  emitLobbyInfoToWatchers();
}

function addPlayerToRoom(socket, room, cleanName, colour) {
  // If room was left in 'ended' state from a previous match, reset it to waiting before adding new player
  if (room.gameState.status === 'ended') {
    resetToWaiting(room);
    io.to(room.code).emit('returnedToStaging', {
      settings: room.settings,
      hostId: room.hostId
    });
  }

  const playerId = generatePlayerId();
  const isFirstPlayer = Object.keys(room.players).length === 0;

  if (!room.isCommon && (isFirstPlayer || !room.hostSocketId || !room.players[room.hostSocketId])) {
    room.hostSocketId = socket.id;
    room.hostId = playerId;
  }

  const player = {
    socketId: socket.id,
    id: playerId,
    name: cleanName,
    colour,
    health: CONFIG.MAX_HEALTH,
    maxHealth: CONFIG.MAX_HEALTH,
    alive: true,
    ammo: CONFIG.AMMO_CAPACITY,
    maxAmmo: CONFIG.AMMO_CAPACITY,
    reloading: false,
    kills: 0,
    deaths: 0,
    score: 0,
    killStreak: 0,
    ready: false,
    powerUp: null,
    lastShot: 0,
    joinedAt: Date.now()
  };

  room.players[socket.id] = player;
  room.playerIds[playerId] = socket.id;
  socketToRoom.set(socket.id, room.code);
  socket.join(room.code);

  socket.emit('joinedLobby', {
    playerId,
    name: player.name,
    colour: player.colour,
    roomCode: room.code,
    roomName: room.name,
    isCommon: room.isCommon,
    isHost: room.hostId === playerId,
    hostId: room.hostId,
    status: room.gameState.status,
    settings: room.settings,
    countdownEndsAt: room.gameState.countdownEndsAt,
    matchEndsAt: room.gameState.matchEndsAt,
    serverNow: Date.now(),
    config: {
      maxHealth: CONFIG.MAX_HEALTH,
      damagePerHit: CONFIG.DAMAGE_PER_HIT,
      ammoCapacity: CONFIG.AMMO_CAPACITY,
      reloadTime: CONFIG.RELOAD_TIME,
      fireRateLimit: CONFIG.FIRE_RATE_LIMIT,
      respawnTime: CONFIG.RESPAWN_TIME,
      winScore: room.settings.winScore
    }
  });

  io.to(room.code).emit('playerJoined', {
    id: player.id,
    name: player.name,
    colour: player.colour,
    playerCount: Object.keys(room.players).length
  });

  // Common Server auto-starts a waiting countdown once 2+ players are present
  if (room.isCommon && room.gameState.status === 'waiting' && Object.keys(room.players).length >= 2) {
    startCountdown(room, CONFIG.COMMON_COUNTDOWN_SEC);
  } else {
    broadcastGameState(room);
  }

  if (room.gameState.status === 'playing' && room.gameState.powerUp && !room.gameState.powerUp.claimedBy) {
    socket.emit('powerUpSpawned', {
      type: room.gameState.powerUp.type,
      powerUpId: room.gameState.powerUp.id,
      data: room.gameState.powerUp.data,
      expiresAt: room.gameState.powerUp.expiresAt
    });
  }

  emitLobbyInfoToWatchers();
  console.log(`[JOINED:${room.code}] ${player.name} (${player.id}) colour=${player.colour} status=${room.gameState.status} total=${Object.keys(room.players).length}`);
}

io.on('connection', (socket) => {
  console.log(`[CONNECT] ${socket.id}`);

  socket.emit('lobbyInfo', getLobbyPayload());

  socket.on('getLobbyInfo', (data = {}) => {
    socket.emit('lobbyInfo', getLobbyPayload(data?.roomCode));
  });

  socket.on('createRoom', ({ name, colour, settings } = {}) => {
    console.log(`[CREATE_ROOM] name=${name} colour=${colour} socket=${socket.id}`);
    if (socketToRoom.has(socket.id)) {
      removePlayerFromCurrentRoom(socket, 'switch');
    }

    if (!VALID_COLOURS.includes(colour)) {
      socket.emit('joinError', { message: 'Invalid colour selected.' });
      return;
    }

    const cleanName = String(name || '').trim().substring(0, 16) || 'Player';
    const roomCode = generateRoomCode();
    const room = createRoomObject(roomCode, false, socket.id, settings);
    rooms.set(roomCode, room);

    addPlayerToRoom(socket, room, cleanName, colour);
  });

  socket.on('joinLobby', ({ name, colour, roomCode } = {}) => {
    const targetCode = String(roomCode || COMMON_ROOM_CODE).trim().toUpperCase() || COMMON_ROOM_CODE;
    console.log(`[JOIN_LOBBY] room=${targetCode} name=${name} colour=${colour} socket=${socket.id}`);

    if (socketToRoom.has(socket.id)) {
      removePlayerFromCurrentRoom(socket, 'switch');
    }

    const room = targetCode === COMMON_ROOM_CODE
      ? getOrCreateCommonRoom()
      : rooms.get(targetCode);

    if (!room) {
      socket.emit('joinError', { message: `Room "${targetCode}" not found. Check the code or create one.` });
      return;
    }

    if (Object.keys(room.players).length >= CONFIG.MAX_PLAYERS) {
      socket.emit('joinError', { message: `${room.name} is full (max ${CONFIG.MAX_PLAYERS} players).` });
      return;
    }

    if (!VALID_COLOURS.includes(colour)) {
      socket.emit('joinError', { message: 'Invalid colour selected.' });
      return;
    }

    const colourTaken = Object.values(room.players).some(p => p.colour === colour);
    if (colourTaken) {
      socket.emit('joinError', { message: `${colour.toUpperCase()} is already taken in ${room.name}. Pick another colour.` });
      return;
    }

    const cleanName = String(name || '').trim().substring(0, 16) || 'Player';
    addPlayerToRoom(socket, room, cleanName, colour);
  });

  socket.on('updateRoomSettings', (rawSettings = {}) => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room || room.isCommon) return;
    if (room.hostSocketId !== socket.id) return;
    if (room.gameState.status !== 'waiting') return;

    room.settings = sanitizeSettings(rawSettings, room.settings);
    broadcastGameState(room);
    emitLobbyInfoToWatchers();
  });

  socket.on('toggleReady', () => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return;
    if (room.gameState.status !== 'waiting' && room.gameState.status !== 'countdown') return;

    const player = room.players[socket.id];
    if (!player) return;
    player.ready = !player.ready;

    // If all players (2+) in Common Server are ready during countdown, speed up start to 3s
    const list = Object.values(room.players);
    if (room.isCommon && list.length >= 2 && list.every(p => p.ready)) {
      if (room.gameState.status === 'waiting' || (room.gameState.status === 'countdown' && room.gameState.countdownEndsAt - Date.now() > 3500)) {
        room.gameState.status = 'waiting';
        startCountdown(room, CONFIG.CUSTOM_COUNTDOWN_SEC);
        return;
      }
    }

    broadcastGameState(room);
  });

  socket.on('startMatchNow', () => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return;
    if (room.gameState.status !== 'waiting') return;

    if (room.isCommon) {
      // In Common Server, if at least 2 players are present and countdown hasn't started yet
      if (Object.keys(room.players).length >= 2) {
        startCountdown(room, CONFIG.COMMON_COUNTDOWN_SEC);
      }
      return;
    }

    if (room.hostSocketId !== socket.id) return;
    startCountdown(room, CONFIG.CUSTOM_COUNTDOWN_SEC);
  });

  socket.on('leaveRoom', () => {
    removePlayerFromCurrentRoom(socket, 'leave');
    socket.emit('leftRoom', getLobbyPayload());
  });

  socket.on('fire', ({ targetPlayerId } = {}) => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return;

    const shooter = room.players[socket.id];
    if (!shooter) return;

    if (room.gameState.status !== 'playing') return;
    if (!shooter.alive) return;

    const now = Date.now();
    const shotLimit = shooter.powerUp?.type === 'RAPID' ? CONFIG.RAPID_FIRE_RATE_LIMIT : CONFIG.FIRE_RATE_LIMIT;
    if (now - shooter.lastShot < shotLimit) return;
    shooter.lastShot = now;

    if (shooter.ammo <= 0) {
      socket.emit('emptyMagazine');
      return;
    }
    shooter.ammo--;

    const targetSocketId = room.playerIds[targetPlayerId];
    if (!targetSocketId) {
      socket.emit('hitResult', { success: false, reason: 'No target locked' });
      socket.emit('ammoUpdate', { ammo: shooter.ammo });
      return;
    }

    const target = room.players[targetSocketId];
    if (!target || !target.alive) {
      socket.emit('hitResult', { success: false, reason: 'Target already eliminated' });
      socket.emit('ammoUpdate', { ammo: shooter.ammo });
      return;
    }
    if (target.socketId === shooter.socketId) {
      socket.emit('hitResult', { success: false, reason: 'Cannot shoot yourself' });
      socket.emit('ammoUpdate', { ammo: shooter.ammo });
      return;
    }

    let damage = CONFIG.DAMAGE_PER_HIT;
    if (shooter.powerUp?.type === 'DOUBLE') damage *= 2;

    if (target.powerUp?.type === 'SHIELD') {
      socket.emit('hitResult', { success: true, blocked: true, targetId: target.id });
      io.to(target.socketId).emit('shieldBlocked', { from: shooter.name });
      socket.emit('ammoUpdate', { ammo: shooter.ammo });
      return;
    }

    target.health = Math.max(0, target.health - damage);

    socket.emit('hitResult', {
      success: true,
      targetId: target.id,
      targetName: target.name,
      damage,
      targetHealth: target.health,
      killed: target.health <= 0
    });
    io.to(target.socketId).emit('playerHit', {
      damage,
      health: target.health,
      from: shooter.name,
      fromColour: shooter.colour
    });

    if (target.health <= 0) {
      handlePlayerDeath(room, target, shooter);
    } else {
      broadcastGameState(room);
    }

    socket.emit('ammoUpdate', { ammo: shooter.ammo });
  });

  socket.on('reload', () => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return;

    const player = room.players[socket.id];
    if (!player || !player.alive || player.ammo >= player.maxAmmo || player.reloading) return;

    player.reloading = true;
    const seq = room.matchSeq;
    socket.emit('reloading', { reloadTime: CONFIG.RELOAD_TIME });
    setTimeout(() => {
      const current = room.players[socket.id];
      if (room.matchSeq === seq && current && current.alive && current.reloading) {
        current.reloading = false;
        current.ammo = current.maxAmmo;
        socket.emit('ammoUpdate', { ammo: current.ammo });
      }
    }, CONFIG.RELOAD_TIME);
  });

  socket.on('claimPowerUp', ({ powerUpId, type } = {}) => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return;

    const player = room.players[socket.id];
    if (!player || !player.alive || room.gameState.status !== 'playing') return;

    const pu = room.gameState.powerUp;
    if (!pu || pu.claimedBy) {
      socket.emit('powerUpClaimResult', { success: false, reason: 'Power-up no longer available' });
      return;
    }
    if (pu.id !== powerUpId || pu.type !== type) {
      socket.emit('powerUpClaimResult', { success: false, reason: 'Invalid power-up' });
      return;
    }
    if (Date.now() > pu.expiresAt) {
      socket.emit('powerUpClaimResult', { success: false, reason: 'Power-up expired' });
      return;
    }

    pu.claimedBy = player.id;
    if (type === 'MEDKIT') {
      const previousHealth = player.health;
      player.health = Math.min(CONFIG.MAX_HEALTH, player.health + 40);
      io.to(player.socketId).emit('medkitApplied', { health: player.health, amount: player.health - previousHealth });
    } else {
      applyPowerUp(room, player, type);
    }
    io.to(room.code).emit('powerUpClaimed', {
      playerId: player.id,
      playerName: player.name,
      colour: player.colour,
      type
    });

    room.gameState.powerUp = null;
    if (room.gameState.powerUpTimer) {
      clearTimeout(room.gameState.powerUpTimer);
      room.gameState.powerUpTimer = null;
    }
    scheduleNextPowerUp(room, CONFIG.POWERUP_SPAWN_INTERVAL);
    broadcastGameState(room);
    socket.emit('powerUpClaimResult', { success: true, type });
  });

  socket.on('simulateHit', () => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return;

    const shooter = room.players[socket.id];
    if (!shooter || !shooter.alive || room.gameState.status !== 'playing') return;

    const enemies = Object.values(room.players).filter(p => p.alive && p.socketId !== shooter.socketId);
    if (enemies.length === 0) {
      socket.emit('hitResult', { success: false, reason: 'No valid targets' });
      return;
    }
    const target = enemies[Math.floor(Math.random() * enemies.length)];
    let damage = CONFIG.DAMAGE_PER_HIT;
    if (shooter.powerUp?.type === 'DOUBLE') damage *= 2;
    if (target.powerUp?.type === 'SHIELD') {
      socket.emit('hitResult', { success: true, blocked: true, targetId: target.id, simulated: true });
      io.to(target.socketId).emit('shieldBlocked', { from: shooter.name });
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
      fromColour: shooter.colour,
      simulated: true
    });
    if (target.health <= 0) {
      handlePlayerDeath(room, target, shooter);
    } else {
      broadcastGameState(room);
    }
  });

  socket.on('playAgain', () => {
    const roomCode = socketToRoom.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room || room.gameState.status !== 'ended') return;
    if (!room.isCommon && room.hostSocketId !== socket.id) return;
    resetGameToStaging(room);
  });

  socket.on('disconnect', () => {
    removePlayerFromCurrentRoom(socket, 'disconnect');
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Colour Strike server running on port ${PORT}`);
});

process.on('SIGTERM', () => {
    server.close(() => process.exit(0));
});