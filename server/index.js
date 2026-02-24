import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer } from 'ws';

import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';

const app = express();

// Helpful when running behind a reverse proxy (Render/Fly/Railway/Nginx/etc.)
app.set('trust proxy', 1);

const publicDir = path.join(__dirname, '..', 'public');
const sharedDir = path.join(__dirname, '..', 'shared');

app.use(express.static(publicDir, {
  extensions: ['html'],
  setHeaders(res, p) {
    // Enable module loading without MIME issues
    if (p.endsWith('.js')) res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  }
}));

// Shared, client-safe modules/data (protocol, VS maps, etc.)
app.use('/shared', express.static(sharedDir, {
  setHeaders(res, p) {
    if (p.endsWith('.js')) res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  }
}));

// Basic health check
app.get('/healthz', (req, res) => res.status(200).send('ok'));

const server = http.createServer(app);

const roomManager = new RoomManager();

// Disable per-message deflate to reduce latency + CPU on small, frequent frames.
const wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });

// WebSocket keepalive: detects dead connections (common on mobile / flaky networks).
function heartbeat() {
  this.isAlive = true;
}

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', heartbeat);

  // Reduce latency for small, frequent messages (inputs + state snapshots).
  // This helps responsiveness on high-latency networks.
  try { ws._socket?.setNoDelay(true); } catch (err) {
    console.warn('[ws] setNoDelay failed:', err.message);
  }

  roomManager.attachClient(ws, req);
});

const pingInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch (err) {
        console.warn('[ws] terminate failed:', err.message);
      }
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch (err) {
      console.warn('[ws] ping failed:', err.message);
    }
  }
}, 30000);

server.on('close', () => {
  clearInterval(pingInterval);
});

server.listen(PORT, HOST, () => {
  console.log(`[Tank Game] listening on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
