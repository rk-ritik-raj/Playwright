# Playwright Automation Showcase

This project demonstrates advanced testing patterns using Playwright for a canvas-based application communicating via real-time WebSockets. It is designed to illustrate several complex test automation requirements:

1. **Canvas Automation**: Precise mouse clicks dispatched at dynamic screen coordinates.
2. **WebSocket Interception**: Real-time decoding and tracking of WebSocket frames to build an in-memory telemetry database within the automation test script.
3. **Custom Waits**: Custom polling logic to wait for specific real-time server events (spawning of a "BOSS" target) and waiting for specific UI status indicator transitions.
4. **Dynamic Coordinates**: Converting percentage-based normalized server coordinates dynamically into absolute canvas pixel positions based on bounding viewport boundaries.
5. **Fault Injection**: Injecting network latency, packet loss (drop rate), and coordinates corruption to test frontend resilience, dead reckoning coordinates recovery, and automatic reconnection cycles.

---

## Technical Architecture

- **Server (`src/server/server.js`)**: An Express & WebSocket server that manages target telemetry (coordinates, velocities, target types) and validates defense commands (clicks).
- **Client App (`src/app/`)**: A dark-themed cyberpunk dashboard interface rendering radar scans using HTML5 Canvas. Includes real-time metric counters and connection diagnostics. Supports client-side fault injection triggers.
- **Automation Test (`src/automation/automation.js`)**: The Playwright script which automates starting the local server, navigating the page, intercepting telemetry frames, executing target elimination, simulating network degradation, and asserting graceful recovery.

---

## Setup & Running instructions

### Prerequisites
- Node.js (v16+)
- NPM

### Installation
1. Install project dependencies:
   ```bash
   npm install
   ```

2. Download Playwright browser binaries:
   ```bash
   npx playwright install chromium
   ```

### Running the Automation
To run the automated suite (which spawns the local server, opens the browser, runs all tests, and tears down the server automatically):
```bash
npm test
```

### Running the App Manually
To start only the server and interact with the radar board yourself:
```bash
npm start
```
Then open [http://localhost:3000](http://localhost:3000) in your web browser. Click the floating neon targets to shoot them and watch score and accuracy calculations.
