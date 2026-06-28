// Client-side Application Logic
const canvas = document.getElementById('radar-canvas');
const ctx = canvas.getContext('2d');

// UI Elements
const scoreVal = document.getElementById('metric-score');
const accuracyVal = document.getElementById('metric-accuracy');
const hitsShotsVal = document.getElementById('metric-hits-shots');
const targetsCountVal = document.getElementById('metric-targets-count');
const connStateBadge = document.getElementById('conn-state');
const netLatencyVal = document.getElementById('net-latency');
const netLossVal = document.getElementById('net-loss');
const reconnectVal = document.getElementById('reconnect-count');
const systemTimeVal = document.getElementById('system-time');

// Fault UI Boxes
const boxLatency = document.getElementById('box-latency');
const boxLoss = document.getElementById('box-loss');
const boxCorrupt = document.getElementById('box-corrupt');
const valLatency = document.getElementById('val-latency');
const valLoss = document.getElementById('val-loss');
const valCorrupt = document.getElementById('val-corrupt');
const eventsLog = document.getElementById('events-log');

// Local application states
let ws = null;
let reconnectAttempts = 0;
let targets = [];
let localScore = 0;
let localHits = 0;
let localShots = 0;
let activeAnimations = [];

// Global Fault Injector Configuration hook for automation
window.__faultInjectorConfig = {
  latencyMs: 0,      // adds delay before processing ws messages
  dropRate: 0.0,     // fraction of telemetry packages to drop (0 to 1)
  corruptChance: 0.0 // chance to corrupt coordinates
};

// System clock
setInterval(() => {
  const now = new Date();
  systemTimeVal.textContent = `SYS_TIME: ${now.toLocaleTimeString()}`;
}, 1000);

// Logging helper
function logEvent(text, type = 'info') {
  const row = document.createElement('div');
  row.className = `log-row ${type}`;
  const timestamp = new Date().toLocaleTimeString();
  row.textContent = `[${timestamp}] ${text}`;
  eventsLog.appendChild(row);
  eventsLog.scrollTop = eventsLog.scrollHeight;
}

// Connect WebSocket
function connectWebSocket() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}`;
  
  logEvent('Connecting to radar WebSocket stream...');
  ws = new WebSocket(wsUrl);
  window.ws = ws; // Expose globally for automation close simulation
  
  connStateBadge.className = 'status-badge state-warning';
  connStateBadge.textContent = 'CONNECTING';

  ws.onopen = () => {
    logEvent('Radar channel connected and secure.', 'success');
    connStateBadge.className = 'status-badge state-active';
    connStateBadge.textContent = 'CONNECTED';
    reconnectAttempts = 0;
    reconnectVal.textContent = '0';
  };

  ws.onmessage = (event) => {
    // Intercept message and check for fault injection rules
    const config = window.__faultInjectorConfig;
    
    // 1. Packet Loss simulation
    if (config.dropRate > 0 && Math.random() < config.dropRate) {
      logEvent(`[FAULT] Discarded WS packet (Simulated Drop Rate: ${(config.dropRate * 100).toFixed(0)}%)`, 'error');
      // Render simulated drop badge in UI
      updateFaultUI();
      return;
    }
    
    // Process message handler
    const process = () => {
      const startTime = performance.now();
      try {
        const data = JSON.parse(event.data);
        
        // 2. Data Corruption Simulation
        if (config.corruptChance > 0 && Math.random() < config.corruptChance) {
          logEvent(`[FAULT] Tampering with incoming payload coordinates!`, 'error');
          if (data.targets && data.targets.length > 0) {
            data.targets.forEach(t => {
              // Corrupt position by offset of 20-40% of canvas scale
              t.x += (Math.random() - 0.5) * 40;
              t.y += (Math.random() - 0.5) * 40;
            });
          }
        }
        
        handleServerMessage(data);
        
        // Update latency metrics on UI
        const duration = Math.round(performance.now() - startTime + (config.latencyMs || 0));
        netLatencyVal.textContent = `${duration} ms`;
      } catch (err) {
        console.error('Error handling WebSocket message', err);
      }
      updateFaultUI();
    };

    // 3. Latency simulation
    if (config.latencyMs > 0) {
      setTimeout(process, config.latencyMs);
    } else {
      process();
    }
  };

  ws.onclose = () => {
    logEvent('Radar feed disconnected.', 'warn');
    connStateBadge.className = 'status-badge state-danger';
    connStateBadge.textContent = 'DISCONNECTED';
    
    // Auto-reconnect limit
    reconnectAttempts++;
    reconnectVal.textContent = reconnectAttempts;
    logEvent(`Reconnecting attempt ${reconnectAttempts} in 2 seconds...`, 'warn');
    
    setTimeout(connectWebSocket, 2000);
  };

  ws.onerror = (err) => {
    console.error('WebSocket encountered an error', err);
  };
}

// Handle socket messages
function handleServerMessage(data) {
  switch (data.type) {
    case 'init':
      targets = data.targets;
      localScore = data.score;
      updateUI();
      logEvent(`Radar initialized with ${targets.length} active tracks.`);
      break;
    case 'telemetry':
      // Sync targets with server.
      // To show client-side interpolation, we update the targets list.
      // We perform linear interpolation or match by ID.
      targets = data.targets;
      localScore = data.score;
      updateUI();
      break;
    case 'spawn':
      logEvent(`[NEW TARGET] Class: ${data.target.type.toUpperCase()} | ID: ${data.target.id} detected!`, data.target.type === 'boss' ? 'warn' : 'info');
      targets.push(data.target);
      break;
    case 'expired':
      logEvent(`Target ${data.targetId} went out of bounds.`);
      targets = targets.filter(t => t.id !== data.targetId);
      break;
    case 'hit':
      localScore = data.score;
      logEvent(`[CONFIRMED HIT] Target ${data.targetId} destroyed (+${data.points} pts)`, 'success');
      // Trigger local blast animation
      const hitTarget = targets.find(t => t.id === data.targetId);
      if (hitTarget) {
        triggerExplosion(hitTarget.x, hitTarget.y, hitTarget.color);
      }
      targets = targets.filter(t => t.id !== data.targetId);
      updateUI();
      break;
    case 'miss':
      logEvent(`[MISS REPORT] Click rejected: ${data.reason}`, 'error');
      break;
  }
}

// Update local metrics and panels
function updateUI() {
  scoreVal.textContent = String(localScore).padStart(6, '0');
  targetsCountVal.textContent = targets.length;
  
  const accuracy = localShots === 0 ? 0 : (localHits / localShots) * 100;
  accuracyVal.textContent = `${accuracy.toFixed(1)}%`;
  hitsShotsVal.textContent = `${localHits} / ${localShots}`;
}

// Visual fault status UI updates
function updateFaultUI() {
  const config = window.__faultInjectorConfig;
  
  if (config.latencyMs > 0) {
    boxLatency.classList.add('active');
    valLatency.textContent = `${config.latencyMs}ms`;
  } else {
    boxLatency.classList.remove('active');
    valLatency.textContent = 'OFF';
  }
  
  if (config.dropRate > 0) {
    boxLoss.classList.add('active');
    valLoss.textContent = `${(config.dropRate * 100).toFixed(0)}%`;
    netLossVal.textContent = `${(config.dropRate * 100).toFixed(0)}%`;
  } else {
    boxLoss.classList.remove('active');
    valLoss.textContent = 'OFF';
    netLossVal.textContent = '0%';
  }
  
  if (config.corruptChance > 0) {
    boxCorrupt.classList.add('active');
    valCorrupt.textContent = `${(config.corruptChance * 100).toFixed(0)}%`;
  } else {
    boxCorrupt.classList.remove('active');
    valCorrupt.textContent = 'OFF';
  }
}

// Canvas rendering loop
function drawRadar() {
  // Clear canvas
  ctx.fillStyle = '#060913';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Draw grid lines for tactical look
  ctx.strokeStyle = 'rgba(0, 255, 204, 0.04)';
  ctx.lineWidth = 1;
  const gridSize = 40;
  for (let x = 0; x < canvas.width; x += gridSize) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y < canvas.height; y += gridSize) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Draw sonar sweeps (concentric circles)
  ctx.strokeStyle = 'rgba(0, 255, 204, 0.02)';
  ctx.beginPath();
  ctx.arc(canvas.width / 2, canvas.height / 2, 100, 0, Math.PI * 2);
  ctx.arc(canvas.width / 2, canvas.height / 2, 200, 0, Math.PI * 2);
  ctx.stroke();

  // Draw custom animations (e.g. target explosions)
  drawExplosions();

  // Draw target indicators on Canvas
  targets.forEach(t => {
    // Translate relative server coordinate percentage to canvas pixels
    const canvasX = (t.x / 100) * canvas.width;
    const canvasY = (t.y / 100) * canvas.height;
    // Map radius size relative to canvas width
    const radius = t.size * 2.5;

    // Draw selection outer bracket
    ctx.strokeStyle = t.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(canvasX, canvasY, radius + 4, 0, Math.PI * 2);
    ctx.stroke();

    // Draw filled inner radar dot
    ctx.fillStyle = hexToRgbA(t.color, 0.2);
    ctx.beginPath();
    ctx.arc(canvasX, canvasY, radius, 0, Math.PI * 2);
    ctx.fill();

    // Draw reticle crosshair inside target
    ctx.strokeStyle = hexToRgbA(t.color, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(canvasX - radius, canvasY);
    ctx.lineTo(canvasX + radius, canvasY);
    ctx.moveTo(canvasX, canvasY - radius);
    ctx.lineTo(canvasX, canvasY + radius);
    ctx.stroke();

    // Text details (Telemetry tags)
    ctx.font = '9px Share Tech Mono';
    ctx.fillStyle = '#94a3b8';
    
    // Label type and ID
    const label = `${t.type === 'boss' ? 'BOSS' : 'TGT'}-${t.id}`;
    ctx.fillText(label, canvasX + radius + 6, canvasY - 2);
    
    // Label coordinates
    const coords = `X:${t.x.toFixed(0)} Y:${t.y.toFixed(0)}`;
    ctx.fillText(coords, canvasX + radius + 6, canvasY + 8);
  });

  requestAnimationFrame(drawRadar);
}

// Explosion particle helper
function triggerExplosion(x, y, color) {
  const particles = [];
  for (let i = 0; i < 15; i++) {
    particles.push({
      x: (x / 100) * canvas.width,
      y: (y / 100) * canvas.height,
      vx: (Math.random() - 0.5) * 6,
      vy: (Math.random() - 0.5) * 6,
      alpha: 1,
      color: color
    });
  }
  activeAnimations.push({
    type: 'explosion',
    particles,
    life: 30 // frames
  });
}

function drawExplosions() {
  activeAnimations.forEach((anim, aIndex) => {
    if (anim.type === 'explosion') {
      anim.particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.alpha -= 0.03;

        ctx.fillStyle = hexToRgbA(p.color, p.alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      });

      anim.life--;
    }
  });

  // Filter dead animations
  activeAnimations = activeAnimations.filter(anim => anim.life > 0);
}

// Hex transparency converter
function hexToRgbA(hex, alpha = 1) {
  let c;
  if (/^#([A-Fa-f0-9]{3}){1,2}$/.test(hex)) {
    c = hex.substring(1).split('');
    if (c.length === 3) {
      c = [c[0], c[0], c[1], c[1], c[2], c[2]];
    }
    c = '0x' + c.join('');
    return 'rgba(' + [(c >> 16) & 255, (c >> 8) & 255, c & 255].join(',') + `,${alpha})`;
  }
  return 'rgba(0, 255, 204, 1)';
}

// Handle clicks directly on Canvas
canvas.addEventListener('mousedown', (event) => {
  localShots++;
  
  // Calculate relative click coordinates (0 to 100 percentage)
  const rect = canvas.getBoundingClientRect();
  const clickX = ((event.clientX - rect.left) / rect.width) * 100;
  const clickY = ((event.clientY - rect.top) / rect.height) * 100;

  // Find target hit within radius (in percentage spaces)
  let hitFound = false;
  let clickedTarget = null;
  
  // Search from top of stack downwards (z-index simulation)
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    const dx = clickX - t.x;
    const dy = clickY - t.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    // Buffer allowance
    const clickAllowance = t.size + 5; 
    if (distance <= clickAllowance) {
      hitFound = true;
      clickedTarget = t;
      break;
    }
  }

  if (hitFound && clickedTarget) {
    localHits++;
    logEvent(`[SYS] Triggering defense command at target ${clickedTarget.id}...`);
    // Send hit request via socket
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'click',
        targetId: clickedTarget.id,
        clickX: clickX,
        clickY: clickY
      }));
    }
  } else {
    logEvent(`[SYS] Shot missed radar targets at coordinates X:${clickX.toFixed(0)} Y:${clickY.toFixed(0)}`, 'warn');
  }
  
  updateUI();
});

// Boot application
connectWebSocket();
drawRadar();
