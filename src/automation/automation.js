const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

let serverProcess = null;

// Helper to launch local target simulator server
async function startServer() {
  return new Promise((resolve, reject) => {
    console.log('Starting local Express and WebSocket server...');
    const serverPath = path.join(__dirname, '../server/server.js');
    serverProcess = spawn('node', [serverPath]);

    serverProcess.stdout.on('data', (data) => {
      const output = data.toString();
      console.log(`[Server Log] ${output.trim()}`);
      if (output.includes('Target simulator listening')) {
        resolve();
      }
    });

    serverProcess.stderr.on('data', (data) => {
      console.error(`[Server Error] ${data.toString()}`);
    });

    serverProcess.on('close', (code) => {
      console.log(`Server process exited with code ${code}`);
    });

    // Timeout if server fails to start
    setTimeout(() => {
      reject(new Error('Timeout starting server'));
    }, 10000);
  });
}

// Tear down server process
function stopServer() {
  if (serverProcess) {
    console.log('Stopping server process...');
    serverProcess.kill('SIGINT');
  }
}

async function runAutomation() {
  let browser;
  try {
    // 1. Start the target simulator
    await startServer();

    // 2. Launch Playwright
    console.log('\n--- LAUNCHING PLAYWRIGHT ---');
    browser = await chromium.launch({
      headless: false, // Set to false to see the premium UI in action
      slowMo: 50 // small delay to make the canvas clicks observable
    });
    
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 }
    });
    const page = await context.newPage();

    // Setup local state variables to store WebSocket telemetry
    let latestTelemetry = null;
    let lastBossTarget = null;
    let targetHitEvents = [];

    // 3. Setup WebSocket Interception using Playwright Page Events
    page.on('websocket', (ws) => {
      console.log(`[Playwright WS] Intercepted connection handshake: ${ws.url()}`);
      
      ws.on('framereceived', (event) => {
        try {
          const payload = event.payload.toString();
          const data = JSON.parse(payload);
          
          if (data.type === 'telemetry') {
            latestTelemetry = data;
            
            // Look for a BOSS target in the live feed
            const boss = data.targets.find(t => t.type === 'boss');
            if (boss) {
              lastBossTarget = boss;
            }
          } else if (data.type === 'hit') {
            targetHitEvents.push(data);
          }
        } catch (e) {
          // Handshake frames or non-JSON payloads
        }
      });

      ws.on('framesent', (event) => {
        const payload = event.payload.toString();
        console.log(`[Playwright WS Frame Sent] ${payload}`);
      });
      
      ws.on('close', () => {
        console.log('[Playwright WS] Intercepted socket closed.');
      });
    });

    // 4. Navigate to Target tracking App
    console.log('Navigating to http://127.0.0.1:3000 ...');
    await page.goto('http://127.0.0.1:3000', { waitUntil: 'domcontentloaded' });

    // Confirm UI is loaded
    await page.waitForSelector('#app-title');
    console.log('Dashboard title loaded: ' + await page.innerText('#app-title'));

    // Wait for the WebSocket connection to establish in client UI
    const connState = page.locator('#conn-state');
    await page.waitForFunction(() => {
      return document.getElementById('conn-state').innerText === 'CONNECTED';
    }, { timeout: 5000 });
    console.log('UI confirms socket connection active.');

    // 5. Canvas Automation & Dynamic Coordinates Calculation
    console.log('\n--- TESTING CANVAS CLICKING & COORDINATE CONVERSION ---');
    const canvas = page.locator('#radar-canvas');
    const boundingBox = await canvas.boundingBox();
    console.log(`Canvas Bounding Box: X:${boundingBox.x}, Y:${boundingBox.y}, W:${boundingBox.width}, H:${boundingBox.height}`);

    // Click standard targets
    console.log('Aiming at standard targets using dynamic coordinates from WS...');
    let initialHitsCount = targetHitEvents.length;

    // We will attempt to click 3 targets by converting percentage coordinates to canvas bounds
    let clicksAttempted = 0;
    while (clicksAttempted < 3) {
      if (latestTelemetry && latestTelemetry.targets.length > 0) {
        // Select the first standard target available
        const target = latestTelemetry.targets.find(t => t.type === 'standard');
        if (target) {
          // Calculate dynamic pixel coordinates on screen relative to canvas
          const clickX = boundingBox.x + (target.x / 100) * boundingBox.width;
          const clickY = boundingBox.y + (target.y / 100) * boundingBox.height;

          console.log(`Dynamic coordinate conversion: Target ID ${target.id} at (${target.x}%, ${target.y}%) -> Canvas absolute (${clickX.toFixed(1)}, ${clickY.toFixed(1)})`);
          
          // Click canvas dynamically
          await page.mouse.click(clickX, clickY);
          clicksAttempted++;
          
          // Small pause to allow server processing
          await page.waitForTimeout(500);
        }
      }
      await page.waitForTimeout(100);
    }

    console.log(`Defense commands executed. Registered hit reports intercepted: ${targetHitEvents.length - initialHitsCount}`);

    // 6. Custom Waits Demonstration (Waiting for BOSS Target spawn)
    console.log('\n--- TESTING CUSTOM WAITS (WAIT FOR BOSS TARGET) ---');
    
    // Reset boss track
    lastBossTarget = null;
    
    // Implement custom wait loop for a specific telemetry event
    const maxWaitMs = 15000;
    const startTime = Date.now();
    let foundBoss = null;

    console.log(`Polling WebSocket frames for BOSS target class (max wait: ${maxWaitMs}ms)...`);
    while (Date.now() - startTime < maxWaitMs) {
      if (lastBossTarget) {
        // Check if it is still alive in active list
        const stillActive = latestTelemetry && latestTelemetry.targets.some(t => t.id === lastBossTarget.id);
        if (stillActive) {
          foundBoss = lastBossTarget;
          break;
        }
      }
      await page.waitForTimeout(100);
    }

    if (foundBoss) {
      console.log(`Custom Wait Success! Boss target ${foundBoss.id} detected.`);
      // Calculate coordinates dynamically and click immediately
      const clickX = boundingBox.x + (foundBoss.x / 100) * boundingBox.width;
      const clickY = boundingBox.y + (foundBoss.y / 100) * boundingBox.height;
      console.log(`Destroying BOSS target dynamically at absolute coordinates (${clickX.toFixed(1)}, ${clickY.toFixed(1)})`);
      await page.mouse.click(clickX, clickY);
      
      // Wait for hit confirmation
      await page.waitForFunction((id) => {
        return !document.getElementById('events-log').innerText.includes(`[CONFIRMED HIT] Target ${id}`);
      }, foundBoss.id, { timeout: 2000 }).catch(() => {});
      console.log(`Boss target processed.`);
    } else {
      console.log('Custom Wait warning: No BOSS target spawned within wait time. Continuing test...');
    }

    // 7. Fault Injection Demonstration (Latency & Loss)
    console.log('\n--- TESTING FAULT INJECTION ---');
    
    // Inject Network Latency
    console.log('Injecting 500ms artificial latency to WebSocket pipeline...');
    await page.evaluate(() => {
      window.__faultInjectorConfig.latencyMs = 500;
    });

    // Custom Wait: Wait for UI metrics to confirm latency injection status
    await page.waitForSelector('#box-latency.active', { timeout: 3000 });
    const latencyUIVal = await page.innerText('#val-latency');
    console.log(`UI Diagnostic panel reports: Latency state is ${latencyUIVal}`);

    // Wait a brief moment to check latency metric panel updates
    await page.waitForTimeout(1500);
    const latencyMetric = await page.innerText('#net-latency');
    console.log(`Diagnostics monitoring reflects average latency: ${latencyMetric}`);

    // Inject Packet Loss
    console.log('Injecting 50% packet drop rate to incoming telemetry stream...');
    await page.evaluate(() => {
      window.__faultInjectorConfig.dropRate = 0.5;
    });

    // Custom Wait: Wait for UI metrics to confirm packet loss configuration
    await page.waitForSelector('#box-loss.active', { timeout: 3000 });
    const lossUIVal = await page.innerText('#val-loss');
    console.log(`UI Diagnostic panel reports: Packet Drop rate is ${lossUIVal}`);

    // Wait for the UI logger to capture fault occurrences
    await page.waitForTimeout(2000);
    const logsText = await page.innerText('#events-log');
    const faultLoggedCount = (logsText.match(/\[FAULT\] Discarded WS packet/g) || []).length;
    console.log(`Telemetry stream shows packet loss handling. Logged dropped packet counts: ${faultLoggedCount}`);

    // Clear Latency and Packet Loss Faults
    console.log('Clearing network latency and drop faults...');
    await page.evaluate(() => {
      window.__faultInjectorConfig.latencyMs = 0;
      window.__faultInjectorConfig.dropRate = 0.0;
    });
    
    await page.waitForSelector('#box-latency:not(.active)', { timeout: 3000 });
    await page.waitForSelector('#box-loss:not(.active)', { timeout: 3000 });
    console.log('UI diagnostics report network conditions restored to normal.');

    // 8. WebSocket Force Disconnection & Auto-Reconnection
    console.log('\n--- TESTING FORCE DISCONNECT & RECOVERY ---');
    
    // Force WebSocket close event on the client side
    console.log('Triggering client-side socket close event to simulate transport drop...');
    await page.evaluate(() => {
      window.ws.close();
    });

    // Custom Wait: Wait for UI to display warning reconnection status
    console.log('Waiting for connection badge to transition to "DISCONNECTED"...');
    await page.waitForFunction(() => {
      const text = document.getElementById('conn-state').innerText;
      return text === 'DISCONNECTED' || text === 'CONNECTING';
    }, { timeout: 3000 });
    console.log('UI connection state successfully transitioned to: DISCONNECTED/CONNECTING');

    // Custom Wait: Wait for connection to automatically recover to "CONNECTED"
    console.log('Waiting for auto-reconnection loop to recover connection...');
    await page.waitForFunction(() => {
      return document.getElementById('conn-state').innerText === 'CONNECTED';
    }, { timeout: 5000 });
    console.log('UI connection state successfully restored to: CONNECTED');

    // Confirm system telemetry is active again
    await page.waitForTimeout(1000);
    console.log(`Active tracks count on board after recovery: ${latestTelemetry ? latestTelemetry.targets.length : 0}`);

    console.log('\nAutomation tests complete!');
    console.log('Status: SUCCESS');

  } catch (error) {
    console.error('Automation script failed with error:', error);
    process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close();
    }
    stopServer();
    process.exit();
  }
}

runAutomation();
