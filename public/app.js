/**
 * Colour Strike - Main Game Client (Free-for-All)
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
  red: { h: [0, 15], s: 0.4, v: 0.3, css: '#ff3366' },
  green: { h: [90, 150], s: 0.4, v: 0.3, css: '#00ff88' },
  blue: { h: [200, 260], s: 0.4, v: 0.2, css: '#4488ff' },
  white: { h: null, s: 0.15, v: 0.7, css: '#ffffff' },
};

const DEFAULT_HSV = {
  red: { h: 0, s: 0.7, v: 0.6, isWhite: false },
  green: { h: 120, s: 0.7, v: 0.6, isWhite: false },
  blue: { h: 230, s: 0.7, v: 0.5, isWhite: false },
  white: { h: 0, s: 0.05, v: 0.9, isWhite: true }
};

let socket = null;
let myPlayerId = null;
let myColour = null;
let myCalibratedHSV = null;
let players = {};
let myState = { health: 100, ammo: 30, alive: true, powerUp: null, lastShot: 0, reloading: false };
let gameState = { status: 'waiting', powerUp: null, winner: null };
let video = null, overlayCanvas = null, ctx = null, debugCanvas = null, debugCtx = null;
let animationFrame = null, detectionFrame = null;
let tolerance = CONFIG.DEFAULT_TOLERANCE, threshold = CONFIG.DEFAULT_THRESHOLD;
let debugMode = false, powerUpClaimed = false;
let detectionHistory = [], currentTarget = null, lastFrameTime = 0;

const screens = {
  lobby: document.getElementById('screen-lobby'),
  calibrate: document.getElementById('screen-calibrate'),
  game: document.getElementById('screen-game'),
  eliminated: document.getElementById('screen-eliminated'),
  results: document.getElementById('screen-results'),
};
const els = {
  lobbyForm: document.getElementById('lobby-form'), playerName: document.getElementById('player-name'),
  colourOptions: document.getElementById('colour-options'), selectedColour: document.getElementById('selected-colour'),
  joinBtn: document.getElementById('join-btn'), lobbyStatus: document.getElementById('lobby-status'),
  calVideo: document.getElementById('cal-video'), calOverlay: document.getElementById('cal-overlay'),
  calSwatch: document.getElementById('cal-swatch'), calMatchFill: document.getElementById('cal-match-fill'),
  calMatchText: document.getElementById('cal-match-text'), recalibrateBtn: document.getElementById('recalibrate-btn'),
  calibrateConfirmBtn: document.getElementById('calibrate-confirm-btn'), calBackBtn: document.getElementById('cal-back-btn'),
  calTeamBadge: document.getElementById('cal-team-badge'),
  gameVideo: document.getElementById('game-video'), gameOverlay: document.getElementById('game-overlay'),
  healthBar: document.getElementById('health-bar'), healthValue: document.getElementById('health-value'),
  ammoCount: document.getElementById('ammo-count'), ammoBar: document.getElementById('ammo-bar'),
  fireBtn: document.getElementById('fire-btn'), scorePanel: document.getElementById('score-panel'),
  killFeed: document.getElementById('kill-feed'), playerList: document.getElementById('player-list'),
  powerupSlot: document.getElementById('powerup-slot'), claimPowerupBtn: document.getElementById('claim-powerup-btn'),
  damageFlash: document.getElementById('damage-flash'), muzzleFlash: document.getElementById('muzzle-flash'),
  debugOverlay: document.getElementById('debug-overlay'), debugClose: document.getElementById('debug-close'),
  debugSample: document.getElementById('debug-sample'), debugMatches: document.getElementById('debug-matches'),
  debugDetected: document.getElementById('debug-detected'), debugTolerance: document.getElementById('debug-tolerance'),
  debugToleranceVal: document.getElementById('debug-tolerance-val'), debugThreshold: document.getElementById('debug-threshold'),
  debugThresholdVal: document.getElementById('debug-threshold-val'), debugToggle: document.getElementById('debug-toggle'),
  simulateHitBtn: document.getElementById('simulate-hit-btn'), debugHitResult: document.getElementById('debug-hit-result'),
  eliminatedBy: document.getElementById('eliminated-by'), respawnTimer: document.getElementById('respawn-timer'),
  winnerBanner: document.getElementById('winner-banner'), winnerText: document.getElementById('winner-text'),
  leaderboard: document.querySelector('#leaderboard tbody'), playAgainBtn: document.getElementById('play-again-btn'),
  audioUnlock: document.getElementById('audio-unlock'),
};

function rgbToHsv(r, g, b) { r/=255; g/=255; b/=255; const max=Math.max(r,g,b), min=Math.min(r,g,b), d=max-min; let h=0, s=max===0?0:d/max, v=max; if(d!==0){ switch(max){case r:h=(g-b)/d+(g<b?6:0);break;case g:h=(b-r)/d+2;break;case b:h=(r-g)/d+4;break;} h*=60; } return {h:Math.round(h),s:+s.toFixed(3),v:+v.toFixed(3)}; }

function hsvMatches(p, t, tol) { if(t.isWhite) return p.s<=t.s+0.1&&p.v>=t.v-0.15; let d=Math.abs(p.h-t.h); if(d>180)d=360-d; return d<=tol&&p.s>=t.s-0.15&&p.v>=t.v-0.2; }

function averageHSV(img, sz) { const {data,width}=img; const cx=width>>1, cy=(data.length/4/width)>>1, hs=sz>>1; let h=0,s=0,v=0,c=0; for(let y=-hs;y<hs;y++)for(let x=-hs;x<hs;x++){ const px=cx+x,py=cy+y; if(px<0||py<0||px>=width||py>=data.length/4/width)continue; const i=(py*width+px)*4; const hsv=rgbToHsv(data[i],data[i+1],data[i+2]); h+=hsv.h; s+=hsv.s; v+=hsv.v; c++; } return c?{h:Math.round(h/c),s:+(s/c).toFixed(3),v:+(v/c).toFixed(3)}:null; }

function getMatch(img, tgt, sz, tol) { const {data,width}=img; const cx=width>>1, cy=(data.length/4/width)>>1, hs=sz>>1; let m=0,t=0; for(let y=-hs;y<hs;y++)for(let x=-hs;x<hs;x++){ const px=cx+x,py=cy+y; if(px<0||py<0||px>=width||py>=data.length/4/width)continue; const i=(py*width+px)*4; if(hsvMatches(rgbToHsv(data[i],data[i+1],data[i+2]),tgt,tol))m++; t++; } return t?Math.round(m/t*100):0; }

function detectColour(img, sz, tol) { const {data,width}=img; const cx=width>>1, cy=(data.length/4/width)>>1, hs=sz>>1; const cnt={red:0,green:0,blue:0,white:0,total:0}; for(let y=-hs;y<hs;y++)for(let x=-hs;x<hs;x++){ const px=cx+x,py=cy+y; if(px<0||py<0||px>=width||py>=data.length/4/width)continue; const i=(py*width+px)*4; const hsv=rgbToHsv(data[i],data[i+1],data[i+2]); cnt.total++; let d=Math.abs(hsv.h-0); if(d>180)d=360-d; if(d<=tol&&hsv.s>=0.4&&hsv.v>=0.3)cnt.red++; else if(hsv.h>=90&&hsv.h<=150&&hsv.s>=0.4&&hsv.v>=0.3)cnt.green++; else if(hsv.h>=200&&hsv.h<=260&&hsv.s>=0.4&&hsv.v>=0.2)cnt.blue++; else if(hsv.s<=0.15&&hsv.v>=0.7)cnt.white++; } if(!cnt.total)return{colour:null,percentages:{}}; const pct={}; Object.keys(cnt).forEach(k=>{if(k!=='total')pct[k]=Math.round(cnt[k]/cnt.total*100);}); let best=null,bp=0; Object.entries(pct).forEach(([c,p])=>{if(p>bp){bp=p;best=c;}}); return{colour:bp>=threshold?best:null,percentages:pct,bestPct:bp}; }

function getTargetHSV(colour, calibrated) { return calibrated || DEFAULT_HSV[colour] || {h:0,s:0,v:0,isWhite:false}; }

function showScreen(n) {
  Object.values(screens).forEach(s=>s.classList.remove('active')); screens[n].classList.add('active');
  const g=n==='game'; els.debugToggle.style.display=g?'':'none'; els.simulateHitBtn.style.display=g?'':'none';
  updateAudioBtn();
}
function updateAudioBtn() { if(!els.audioUnlock)return; els.audioUnlock.style.display=(screens.game.classList.contains('active')&&!AudioEngine.unlocked)?'block':'none'; }
function vibrate(p) { if(navigator.vibrate)navigator.vibrate(p); }
function flashDamage() { els.damageFlash.classList.add('active'); setTimeout(()=>els.damageFlash.classList.remove('active'),300); }
function flashMuzzle() { els.muzzleFlash.classList.add('active'); els.fireBtn.classList.add('firing'); setTimeout(()=>{els.muzzleFlash.classList.remove('active');els.fireBtn.classList.remove('firing');},100); }
function shakeScreen() { document.body.classList.add('screen-shake'); setTimeout(()=>document.body.classList.remove('screen-shake'),400); }
function toast(msg) { const t=document.createElement('div'); t.textContent=msg; t.style.cssText='position:fixed;top:80px;left:50%;transform:translateX(-50%);background:rgba(10,10,18,0.95);border:2px solid #0ff;padding:10px 20px;border-radius:8px;font-family:Orbitron;z-index:200;animation:toastIn 0.3s,toastOut 0.3s 2.7s forwards'; document.body.appendChild(t); setTimeout(()=>t.remove(),3000); }
const toastStyle=document.createElement('style'); toastStyle.textContent='@keyframes toastIn{from{opacity:0;transform:translateX(-50%) translateY(-20px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}@keyframes toastOut{to{opacity:0;transform:translateX(-50%) translateY(-20px)}}'; document.head.appendChild(toastStyle);

async function startCam(el, mode='environment') { try { const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:mode,width:{ideal:1280},height:{ideal:720}},audio:false}); el.srcObject=s; await el.play(); return s; } catch(e){ console.error(e); els.lobbyStatus.textContent='Camera denied'; els.lobbyStatus.className='status error'; throw e; } }
function setupC(v, o, d) {
  const r=()=>{const w=v.videoWidth||innerWidth,h=v.videoHeight||innerHeight;o.width=w;o.height=h;if(d){d.width=120;d.height=120;}};
  r();
  v.addEventListener('loadedmetadata',r); v.addEventListener('resize',r);
  return{o:o.getContext('2d',{willReadFrequently:true}),d:d?.getContext('2d')};
}

function initLobby() { Object.entries(COLOUR_PROFILES).forEach(([k,p])=>{ const b=document.createElement('button'); b.type='button'; b.className='colour-btn'; b.dataset.colour=k; b.style.setProperty('--c',p.css); b.innerHTML='<span class="check">✓</span>'; b.addEventListener('click',()=>selectColour(k)); els.colourOptions.appendChild(b); }); els.lobbyForm.addEventListener('submit',join); els.calBackBtn.addEventListener('click',()=>showScreen('lobby')); els.recalibrateBtn.addEventListener('click',()=>{els.calibrateConfirmBtn.disabled=true;}); els.calibrateConfirmBtn.addEventListener('click',confirmCal);
  els.audioUnlock.addEventListener('click',()=>{AudioEngine.unlock().then(updateAudioBtn);});
  setInterval(updateAudioBtn,1000);
  showScreen('lobby');
}
function selectColour(c) { document.querySelectorAll('.colour-btn').forEach(b=>b.classList.remove('selected')); const b=document.querySelector(`[data-colour="${c}"]`); if(b&&!b.classList.contains('disabled')){b.classList.add('selected');els.selectedColour.value=c;myColour=c;}}
async function join(e) { e.preventDefault(); const n=els.playerName.value.trim()||'Player', c=els.selectedColour.value; if(!c){els.lobbyStatus.textContent='Pick colour';els.lobbyStatus.className='status error';return;} els.joinBtn.disabled=true; els.lobbyStatus.textContent='Connecting...'; els.lobbyStatus.className='status'; if(!socket){ socket=io(); setupSockets(); } socket.emit('joinLobby',{name:n,colour:c}); }
function setupSockets() {
  socket.on('connect',()=>console.log('[WS] connected',socket.id));
  socket.on('joinedLobby',d=>{ myPlayerId=d.playerId; myColour=d.colour; els.lobbyStatus.textContent='Joined! Starting...'; els.lobbyStatus.className='status success'; startGame(); });
  socket.on('joinError',d=>{els.lobbyStatus.textContent=d.message;els.lobbyStatus.className='status error';els.joinBtn.disabled=false;});
  socket.on('gameState',updateState);
  socket.on('playerHit',d=>{flashDamage();shakeScreen();vibrate([50,30,50]);updateHealth(d.health);AudioEngine.playHit();});
  socket.on('hitResult',handleHit);
  socket.on('playerDeath',d=>{myState.alive=false;els.eliminatedBy.innerHTML=`Killed by <strong>${d.killedBy}</strong>`;showScreen('eliminated');let t=d.respawnTime/1000;els.respawnTimer.textContent=`Respawning in ${t}s...`;const iv=setInterval(()=>{t--;if(t>0)els.respawnTimer.textContent=`Respawning in ${t}s...`;else clearInterval(iv);},1000);});
  socket.on('playerRespawned',d=>{myState.alive=true;myState.health=d.health;myState.ammo=d.ammo;myState.powerUp=null;updateHealth(d.health);updateAmmo(d.ammo);updatePowerUI(null);showScreen('game');});
  socket.on('killFeed',addKill);
  socket.on('ammoUpdate',d=>updateAmmo(d.ammo));
  socket.on('reloading',d=>{myState.reloading=true;setTimeout(()=>myState.reloading=false,d.reloadTime);});
  socket.on('emptyMagazine',()=>{AudioEngine.playEmptyMag();els.ammoCount.classList.add('low');setTimeout(()=>els.ammoCount.classList.remove('low'),500);});
  socket.on('powerUpSpawned',showPU);
  socket.on('powerUpClaimed',d=>{if(d.playerId!==myPlayerId){els.powerupSlot.innerHTML='<span class="powerup-empty">CLAIMED</span>';els.claimPowerupBtn.style.display='none';}});
  socket.on('powerUpActivated',d=>activatePU(d.type,d.duration));
  socket.on('powerUpExpired',d=>{if(myState.powerUp?.type===d.type){myState.powerUp=null;updatePowerUI(null);AudioEngine.playPowerUpExpired();}});
  socket.on('shieldBlocked',()=>AudioEngine.playShieldBlock());
  socket.on('gameEnded',showResults);
  socket.on('gameReset',d=>{myState.health=d.health;myState.ammo=d.ammo;myState.alive=true;myState.powerUp=null;myState.lastShot=0;myState.reloading=false;updateHealth(d.health);updateAmmo(d.ammo);updatePowerUI(null);els.killFeed.innerHTML='';gameState.powerUp=null;powerUpClaimed=false;els.powerupSlot.innerHTML='<span class="powerup-empty">NONE</span>';els.claimPowerupBtn.style.display='none';showScreen('game');});
  socket.on('playerJoined',d=>toast(`${d.name} joined (${d.colour}) - ${d.playerCount} players`));
  socket.on('playerLeft',d=>toast(`${d.name} left (${d.colour}) - ${d.playerCount} players`));
  socket.on('disconnect',()=>{console.log('[WS] disconnect');els.lobbyStatus.textContent='Reconnecting...';els.lobbyStatus.className='status error';});
  socket.on('reconnect',()=>{console.log('[WS] reconnect');if(myPlayerId)socket.emit('joinLobby',{name:els.playerName.value.trim()||'Player',colour:myColour});});
}

let calStream=null, calAF=null;
async function startCalCam() { try{ calStream=await startCam(els.calVideo); const {o}=setupC(els.calVideo,els.calOverlay); calAF=requestAnimationFrame(function loop(){ if(els.calVideo.readyState>=2){ o.drawImage(els.calVideo,0,0,els.calOverlay.width,els.calOverlay.height); drawX(o,els.calOverlay.width,els.calOverlay.height); const img=o.getImageData(0,0,els.calOverlay.width,els.calOverlay.height); const avg=averageHSV(img,CONFIG.SAMPLE_SIZE); if(avg){updateCalSwatch(avg);const tp=DEFAULT_HSV[myColour];if(tp){const pct=getMatch(img,tp,CONFIG.SAMPLE_SIZE,tolerance);updateCalMatch(pct);}}} calAF=requestAnimationFrame(loop); }); }catch(e){console.error(e);} }
function drawX(c,w,h){const cx=w/2,cy=h/2,s=40;c.strokeStyle='#0ff';c.lineWidth=3;c.shadowColor='#0ff';c.shadowBlur=10;c.beginPath();c.arc(cx,cy,s,0,Math.PI*2);c.stroke();c.beginPath();c.moveTo(cx-15,cy);c.lineTo(cx-5,cy);c.moveTo(cx+5,cy);c.lineTo(cx+15,cy);c.moveTo(cx,cy-15);c.lineTo(cx,cy-5);c.moveTo(cx,cy+5);c.lineTo(cx,cy+15);c.stroke();c.shadowBlur=0;}
function updateCalSwatch(h){const rgb=hsvToRgb(h.h,h.s,h.v);els.calSwatch.style.background=`rgb(${rgb.r},${rgb.g},${rgb.b})`;}
function updateCalMatch(p){els.calMatchFill.style.width=`${Math.min(100,p)}%`;els.calMatchText.textContent=`${p}%`;els.calMatchFill.style.background=p>=threshold?'linear-gradient(90deg,#0f8,#0ff)':'linear-gradient(90deg,#f36,#fd0)';els.calibrateConfirmBtn.disabled=p<threshold;}
function confirmCal() { const img=els.calOverlay.getContext('2d').getImageData(0,0,els.calOverlay.width,els.calOverlay.height); const avg=averageHSV(img,CONFIG.SAMPLE_SIZE); if(avg){myCalibratedHSV=avg;socket.emit('calibrate',{playerId:myPlayerId,hsv:avg,colour:myColour});if(calAF)cancelAnimationFrame(calAF);if(calStream)calStream.getTracks().forEach(t=>t.stop());startGame();} }

let gameStream=null, gameRunning=false, gameEventsBound=false;
async function startGame() {
  if(gameRunning) return;
  gameRunning=true;
  showScreen('game');
  try {
    gameStream=await startCam(els.gameVideo);
    const {o,d}=setupC(els.gameVideo,els.gameOverlay,els.debugSample);
    ctx=o; debugCtx=d; lastFrameTime=0;
    detectionFrame=requestAnimationFrame(detectLoop);
    animationFrame=requestAnimationFrame(renderLoop);
    if(!gameEventsBound){ gameEventsBound=true; setupGameEvents(); }
    AudioEngine.playGameStart();
  } catch(e) {
    console.error(e);
    gameRunning=false;
    toast('Camera error: '+e.name);
    els.lobbyStatus.textContent='Camera error: '+e.name; els.lobbyStatus.className='status error';
  }
}
function setupGameEvents() {
  els.fireBtn.addEventListener('pointerdown',fire); els.fireBtn.addEventListener('click',e=>e.preventDefault());
  let t=null; els.fireBtn.addEventListener('pointerdown',()=>{t=setTimeout(()=>{if(myState.ammo<CONFIG.MAX_AMMO&&!myState.reloading){socket.emit('reload');AudioEngine.playReloadStart();}},500);}); els.fireBtn.addEventListener('pointerup',()=>clearTimeout(t)); els.fireBtn.addEventListener('pointerleave',()=>clearTimeout(t));
  els.claimPowerupBtn.addEventListener('click',()=>{if(gameState.powerUp&&!powerUpClaimed){socket.emit('claimPowerUp',{powerUpId:gameState.powerUp.id,type:gameState.powerUp.type});powerUpClaimed=true;els.claimPowerupBtn.style.display='none';}});
  els.debugToggle.addEventListener('click',()=>{debugMode=!debugMode;els.debugOverlay.style.display=debugMode?'flex':'none';els.debugToggle.textContent=debugMode?'✕':'⚙';});
  els.debugClose.addEventListener('click',()=>{debugMode=false;els.debugOverlay.style.display='none';els.debugToggle.textContent='⚙';});
  els.debugTolerance.addEventListener('input',e=>{tolerance=+e.target.value;els.debugToleranceVal.textContent=tolerance;});
  els.debugThreshold.addEventListener('input',e=>{threshold=+e.target.value;els.debugThresholdVal.textContent=threshold;});
  els.simulateHitBtn.addEventListener('click',()=>socket.emit('simulateHit'));
  els.playAgainBtn.addEventListener('click',()=>socket.emit('playAgain'));
}

function renderLoop() {
  if(els.gameVideo.readyState>=2) ctx.drawImage(els.gameVideo,0,0,els.gameOverlay.width,els.gameOverlay.height);
  drawCrosshairUI();
  animationFrame=requestAnimationFrame(renderLoop);
}

const detectInterval = 1000/CONFIG.DETECTION_FPS;
const statusStrip=document.createElement('div');
statusStrip.id='status-strip';
statusStrip.style.cssText='position:fixed;left:8px;top:calc(env(safe-area-inset-top) + 4px);z-index:30;font:11px monospace;background:rgba(0,0,0,.6);color:#0ff;padding:3px 6px;pointer-events:none;display:none';
document.body.appendChild(statusStrip);

function detectLoop(now) {
  if(now - lastFrameTime >= detectInterval && els.gameVideo.readyState>=2) {
    lastFrameTime = now;
    const S=CONFIG.SAMPLE_SIZE, w=els.gameOverlay.width, h=els.gameOverlay.height;
    if(w>=S && h>=S) {
      const img = ctx.getImageData((w>>1)-(S>>1),(h>>1)-(S>>1),S,S);
      if(debugMode) updateDebug(img);
      const det = detectColour(img, S, tolerance);
      detectionHistory.push(det.colour); if(detectionHistory.length>CONFIG.SMOOTH_FRAMES)detectionHistory.shift();
      const smoothed = detectionHistory.reduce((a,b)=>a===b?a:null, detectionHistory[0]);
      if(smoothed) {
        const target = Object.values(players).find(p=>p.colour===smoothed&&p.alive&&p.id!==myPlayerId);
        if(target) { currentTarget = target; updateCrosshairTarget(target); }
        else { currentTarget = null; clearCrosshairTarget(); }
      } else { currentTarget = null; clearCrosshairTarget(); }
      statusStrip.style.display = screens.game.classList.contains('active') ? 'block' : 'none';
      statusStrip.textContent = `WS:${socket&&socket.connected?'ok':'DOWN'} | ${myColour} | players:${Object.keys(players).length} | seeing:${det.colour||'-'} ${det.bestPct||0}% | target:${currentTarget?currentTarget.name:'-'}`;
    }
  }
  detectionFrame = requestAnimationFrame(detectLoop);
}

function drawCrosshairUI() { const x=document.getElementById('game-crosshair'); if(x)x.classList.toggle('locked',!!currentTarget); }
function updateCrosshairTarget(t) { const x=document.getElementById('game-crosshair'); if(x)x.classList.add('locked'); showTargetLabel(t.name); }
function clearCrosshairTarget() { const x=document.getElementById('game-crosshair'); if(x)x.classList.remove('locked'); hideTargetLabel(); }
function showTargetLabel(name) { let l=document.getElementById('target-label'); if(!l){l=document.createElement('div');l.id='target-label';l.style.cssText='position:fixed;top:calc(50% + 60px);left:50%;transform:translateX(-50%);background:rgba(255,51,102,0.9);color:#fff;padding:4px 12px;border-radius:6px;font-family:Orbitron;font-size:0.8rem;font-weight:700;z-index:15;pointer-events:none;';document.body.appendChild(l);} l.textContent=`ENEMY: ${name}`; l.style.display='block'; }
function hideTargetLabel() { const l=document.getElementById('target-label'); if(l)l.style.display='none'; }

function fire() {
  const now=Date.now(); if(now-myState.lastShot<CONFIG.FIRE_RATE)return; if(myState.ammo<=0||myState.reloading||!myState.alive)return; if(gameState.status!=='playing')return;
  myState.lastShot=now; myState.ammo--;
  socket.emit('fire',{targetPlayerId:currentTarget?currentTarget.id:null});
  try{ flashMuzzle(); }catch(e){console.error(e);}
  try{ AudioEngine.playShoot(); }catch(e){console.error(e);}
  updateAmmo(myState.ammo);
}

function updateState(s) {
  gameState.status=s.status; gameState.winner=s.winningTeam;
  players={};
  s.players.forEach(p=>{
    players[p.id]=Object.assign({},p);
    if(p.id===myPlayerId){myState.health=p.health;myState.alive=p.alive;myState.powerUp=p.powerUp;updateHealth(p.health);updatePowerUI(p.powerUp);}
  });
  renderScore(s); renderPlayerList(s);
}
function renderScore(s) {
  els.scorePanel.innerHTML='';
  [...s.players].sort((a,b)=>(b.kills||0)-(a.kills||0)).slice(0,4).forEach(p=>{
    const d=document.createElement('div'); d.className='team-score';
    d.innerHTML=`<span class="team-dot" style="background:${COLOUR_PROFILES[p.colour]?.css}"></span><span>${p.kills||0}/${CONFIG.WIN_SCORE}</span>`;
    els.scorePanel.appendChild(d);
  });
}
function renderPlayerList(s) { if(!els.playerList)return; els.playerList.innerHTML=''; s.players.forEach(p=>{ const d=document.createElement('div'); d.style.cssText='display:flex;align-items:center;gap:8px;padding:4px 8px;background:rgba(255,255,255,0.05);border-radius:6px;margin-bottom:4px;font-size:0.8rem;'; d.innerHTML=`<span style="width:10px;height:10px;border-radius:50%;background:${COLOUR_PROFILES[p.colour]?.css}"></span><span>${p.name}</span><span style="margin-left:auto;color:${p.alive?'#0f8':'#f36'}">${p.alive?p.health:'DEAD'}</span>`; els.playerList.appendChild(d); }); }
function updateHealth(h) { myState.health=h; const p=Math.max(0,h/CONFIG.MAX_HEALTH*100); els.healthBar.style.width=`${p}%`; els.healthValue.textContent=h; els.healthBar.classList.toggle('low',h<=30); }
function updateAmmo(a) { myState.ammo=a; els.ammoBar.style.width=`${a/CONFIG.MAX_AMMO*100}%`; els.ammoCount.textContent=a; els.ammoCount.classList.toggle('low',a<=5); }
function addKill(d) { const e=document.createElement('div'); e.className='kill-entry'; e.innerHTML=`<span class="killer">${d.killer}</span><span class="weapon">${d.weapon}</span><span class="victim">${d.victim}</span>`; els.killFeed.prepend(e); while(els.killFeed.children.length>5)els.killFeed.lastChild.remove(); }
function handleHit(d) { if(d.success){ if(d.blocked){AudioEngine.playShieldBlock();showMarker('BLOCKED','#0ff');els.debugHitResult&&(els.debugHitResult.textContent='blocked: shield');} else {AudioEngine.playHit();showMarker(`HIT ${d.damage}`,'#0f8');if(d.killed)AudioEngine.playDeath();els.debugHitResult&&(els.debugHitResult.textContent=`applied: ${d.damage} dmg`);} } else {showMarker('MISS','#f36');els.debugHitResult&&(els.debugHitResult.textContent=`rejected: ${d.reason||'miss'}`);} }
function showMarker(t,c){const m=document.createElement('div');m.textContent=t;m.style.cssText=`position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);font-family:Orbitron;font-weight:700;font-size:1.5rem;color:${c};text-shadow:0 0 10px ${c};z-index:50;animation:hitM 0.8s ease-out forwards`;document.body.appendChild(m);setTimeout(()=>m.remove(),800);}
const hitStyle=document.createElement('style');hitStyle.textContent='@keyframes hitM{0%{opacity:1;transform:translate(-50%,-50%) scale(1)}50%{opacity:1;transform:translate(-50%,-50%) scale(1.3)}100%{opacity:0;transform:translate(-50%,-100%) scale(1)}}';document.head.appendChild(hitStyle);
function showPU(d){gameState.powerUp=d;powerUpClaimed=false;els.powerupSlot.innerHTML=`<div class="powerup-active"><span class="powerup-icon">${d.type==='DOUBLE'?'⚡':'🛡'}</span><span class="powerup-name">${d.type==='DOUBLE'?'DOUBLE DMG':'SHIELD'}</span><span class="powerup-timer" id="pu-timer">${Math.ceil((d.expiresAt-Date.now())/1000)}s</span></div>`;els.claimPowerupBtn.style.display='block';const te=document.getElementById('pu-timer');const ti=setInterval(()=>{const r=Math.ceil((d.expiresAt-Date.now())/1000);if(te&&r>0)te.textContent=`${r}s`;else clearInterval(ti);},1000);}
function activatePU(t,dur){myState.powerUp={type:t,expiresAt:Date.now()+dur};updatePowerUI(myState.powerUp);AudioEngine.playPowerUp(t);}
function updatePowerUI(p){if(!p){els.powerupSlot.innerHTML='<span class="powerup-empty">NONE</span>';return;}const r=Math.ceil((p.expiresAt-Date.now())/1000);els.powerupSlot.innerHTML=`<div class="powerup-active"><span class="powerup-icon">${p.type==='DOUBLE'?'⚡':'🛡'}</span><span class="powerup-name">${p.type==='DOUBLE'?'DOUBLE DMG':'SHIELD'}</span><span class="powerup-timer">${r}s</span></div>`;}
function showResults(d){const w=d.winnerId===myPlayerId;els.winnerText.textContent=w?'VICTORY':'DEFEAT';els.winnerBanner.className='winner-banner '+(w?'win':'lose');w?AudioEngine.playVictory():AudioEngine.playDefeat();els.leaderboard.innerHTML='';[...d.players].sort((a,b)=>b.score-a.score).forEach((p,i)=>{const tr=document.createElement('tr');if(p.id===d.winnerId)tr.classList.add('winner');tr.innerHTML=`<td class="rank">${i+1}</td><td class="player-name">${p.name}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.score}</td>`;els.leaderboard.appendChild(tr);});showScreen('results');}
function updateDebug(img){const w=els.gameOverlay.width,h=els.gameOverlay.height,s=CONFIG.SAMPLE_SIZE,cx=w>>1,cy=h>>1,hs=s>>1;debugCtx.drawImage(els.gameOverlay,cx-hs,cy-hs,s,s,0,0,120,120);debugCtx.strokeStyle='#0ff';debugCtx.lineWidth=2;debugCtx.strokeRect(59,59,2,2);const det=detectColour(img,s,tolerance);els.debugDetected.textContent=det.colour?det.colour.toUpperCase():'NONE';els.debugDetected.style.color=det.colour?COLOUR_PROFILES[det.colour]?.css:'var(--muted)';els.debugMatches.innerHTML='';Object.entries(det.percentages).forEach(([c,p])=>{const b=c===det.colour&&p>=threshold;const d=document.createElement('div');d.className='debug-match'+(b?' best':'');d.innerHTML=`<span class="colour-name" style="color:${COLOUR_PROFILES[c]?.css}">${c}</span><span class="match-pct">${p}%</span>`;els.debugMatches.appendChild(d);});}
function hsvToRgb(h,s,v){const c=v*s,x=c*(1-Math.abs((h/60)%2-1)),m=v-c;let r=0,g=0,b=0;if(h<60){r=c;g=x;}else if(h<120){r=x;g=c;}else if(h<180){g=c;b=x;}else if(h<240){g=x;b=c;}else if(h<300){r=x;b=c;}else{r=c;b=x;}return{r:Math.round((r+m)*255),g:Math.round((g+m)*255),b:Math.round((b+m)*255)};}

document.addEventListener('DOMContentLoaded',()=>{initLobby();let wl=null;async function rwl(){try{wl=await navigator.wakeLock.request('screen');wl.addEventListener('release',()=>wl=null);}catch(e){}}document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!wl)rwl();});rwl();});
window.addEventListener('beforeunload',()=>{if(gameStream)gameStream.getTracks().forEach(t=>t.stop());if(calStream)calStream.getTracks().forEach(t=>t.stop());if(socket)socket.disconnect();});