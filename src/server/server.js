const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Serve static app files
app.use(express.static(path.join(__dirname, '../app')));

// Active targets on the board
// Coordinate system is 0 to 100 representing percentage of canvas size.
let targets = [];
let nextTargetId = 1;
let score = 0;
let clicksCount = 0;

// Spawns a new target
function spawnTarget() {
  const isBoss = Math.random() < 0.15; // 15% chance to spawn a boss target
  const target = {
    id: nextTargetId++,
    x: Math.random() * 80 + 10, // keep away from edges initially
    y: Math.random() * 80 + 10,
    vx: (Math.random() - 0.5) * 8, // velocity x
    vy: (Math.random() - 0.5) * 8, // velocity y
    type: isBoss ? 'boss' : 'standard',
    size: isBoss ? 12 : 6, // relative radius percentage/pixels scale
    color: isBoss ? '#ff0055' : '#00ffcc',
    points: isBoss ? 500 : 100
  };
  targets.push(target);
  
  broadcast({
    type: 'spawn',
    target: { id: target.id, type: target.type, x: target.x, y: target.y, size: target.size, color: target.color }
  });
}

// Update target coordinates and broadcast status
function updateTargets() {
  targets.forEach(t => {
    t.x += t.vx;
    t.y += t.vy;

    // Bounce off limits (0 to 100 percentage space)
    if (t.x < 5 || t.x > 95) {
      t.vx *= -1;
      t.x = Math.max(5, Math.min(95, t.x));
    }
    if (t.y < 5 || t.y > 95) {
      t.vy *= -1;
      t.y = Math.max(5, Math.min(95, t.y));
    }
  });

  broadcast({
    type: 'telemetry',
    targets: targets.map(t => ({
      id: t.id,
      x: parseFloat(t.x.toFixed(2)),
      y: parseFloat(t.y.toFixed(2)),
      type: t.type,
      size: t.size,
      color: t.color
    })),
    score,
    clicksCount
  });
}

// Broadcast helper
function broadcast(data) {
  const message = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// Periodic loops
setInterval(() => {
  // Update movements and send coordinates
  updateTargets();
}, 80);

setInterval(() => {
  // Maintain between 3 and 6 targets
  if (targets.length < 4) {
    spawnTarget();
  }
}, 1500);

// Remove stale targets (clean up older targets to keep canvas dynamic)
setInterval(() => {
  if (targets.length > 7) {
    const removed = targets.shift();
    broadcast({ type: 'expired', targetId: removed.id });
  }
}, 5000);

// WebSocket event handlers
wss.on('connection', (ws) => {
  console.log('Client connected to WebSocket feed');
  
  // Send current state immediately
  ws.send(JSON.stringify({
    type: 'init',
    targets: targets.map(t => ({ id: t.id, x: t.x, y: t.y, type: t.type, size: t.size, color: t.color })),
    score,
    clicksCount
  }));

  ws.on('message', (messageStr) => {
    try {
      const msg = JSON.parse(messageStr);
      if (msg.type === 'click') {
        clicksCount++;
        const targetId = parseInt(msg.targetId);
        const index = targets.findIndex(t => t.id === targetId);
        
        if (index !== -1) {
          const target = targets[index];
          // Check target coordinates distance (simple hit validation)
          // The client coordinates sent are standard x/y percentage
          const dx = msg.clickX - target.x;
          const dy = msg.clickY - target.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          
          // Accept the hit if click is within target size + small buffer
          const hitBuffer = 5; 
          if (distance <= (target.size + hitBuffer)) {
            score += target.points;
            targets.splice(index, 1);
            broadcast({
              type: 'hit',
              targetId: targetId,
              score,
              clicksCount,
              points: target.points
            });
            console.log(`Hit verified on target ${targetId} (${target.type}). Distance: ${distance.toFixed(2)}. Score: ${score}`);
          } else {
            console.log(`Miss verified on target ${targetId}. Click was at (${msg.clickX.toFixed(2)}, ${msg.clickY.toFixed(2)}) but target was at (${target.x.toFixed(2)}, ${target.y.toFixed(2)}). Distance: ${distance.toFixed(2)}`);
            ws.send(JSON.stringify({ type: 'miss', targetId, reason: 'Coordinates out of bounds' }));
          }
        } else {
          console.log(`Click rejected: Target ${targetId} not found or already destroyed.`);
        }
      }
    } catch (err) {
      console.error('Error handling WebSocket message:', err);
    }
  });

  ws.on('close', () => {
    console.log('Client disconnected');
  });
});

// Start serving
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Target simulator listening at http://localhost:${PORT}`);
});
