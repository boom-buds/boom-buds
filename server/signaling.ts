// Local message relay for the room signaling (src/net/relay.ts, LocalRelay): a tiny publish/subscribe
// service on the WebSocket path /signal of the Vite dev server and of the LAN server. It stands in for the
// public MQTT brokers in tests and at LAN parties without internet (open the game with ?relay=local).
// Messages: client -> {type:'sub'|'unsub', topic} | {type:'pub', topic, data}; server -> {type:'msg', topic, data}.
//
// Anything on the home network can reach it, so nothing a client sends may stop it: a frame larger than
// MAX_FRAME is refused before it is read (that socket closes), a malformed frame closes only its own socket, a
// socket follows at most MAX_TOPICS topics, and pages of other sites may not connect (Origin, `originAllowed`).
// Room messages through this relay are sent in clear (src/net/room.ts: `local` relays) and carry their sender's
// machine id: the first socket that uses an id owns it, and messages with that id from any other socket (a
// forged `bye` of the host, say) are dropped. What remains: the relay is plain WebSocket on the home network,
// as the pages are plain http, so anybody on that network can read the room handshake. The game's own traffic
// goes over WebRTC, which is always encrypted.

import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';

/** largest relay frame (bytes): the room handshake's messages are a few kB */
export const MAX_FRAME = 64 * 1024;
/** topics one socket may follow at once (a page follows a handful: its room, the LAN discovery topics) */
export const MAX_TOPICS = 32;

const topics = new Map<string, Set<WebSocket>>();
const followed = new Map<WebSocket, Set<string>>();
/** room machine id -> the socket that first sent a clear room message with it */
const idOwner = new Map<number, WebSocket>();

/**
 * The path of a request's address (`/a/b.js`, decoded), or null when the address is not one (`//`, `/%`, a NUL):
 * every request anything on the network sends must be answered, never crash the server.
 */
export function requestPath(raw: string | undefined): string | null {
  try {
    const url = new URL(raw ?? '/', 'http://x');
    const path = decodeURIComponent(url.pathname);
    return path.startsWith('/') && !path.includes('\0') ? path : null;
  } catch {
    return null;
  }
}

/**
 * May a page from `origin` use the relay of a server reached as `host` (the request's Host header)? Its own pages
 * (the same host and port: the LAN server's, or the development server's), and clients that send no Origin (not
 * a browser page: tests, tools). Otherwise a page of any site could use the relay of a machine of the home
 * network.
 */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  try {
    return !!host && new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function unsubscribeAll(ws: WebSocket): void {
  for (const t of followed.get(ws) ?? []) {
    const set = topics.get(t);
    set?.delete(ws);
    if (set && !set.size) topics.delete(t);
  }
  followed.delete(ws);
  for (const [id, owner] of idOwner) if (owner === ws) idOwner.delete(id);
}

/** The sender id of a room message sent in clear (byte 0, then JSON), or 0 (encrypted, or not a room message). */
function clearSender(data: string): number {
  try {
    const bin = Buffer.from(data, 'base64');
    if (bin[0] !== 0) return 0;
    const from = Number((JSON.parse(bin.subarray(1).toString('utf8')) as { from?: unknown }).from);
    return Number.isSafeInteger(from) && from > 0 ? from : 0;
  } catch {
    return 0;
  }
}

function onMessage(ws: WebSocket, raw: string): void {
  let m: { type?: string; topic?: unknown; data?: unknown };
  try {
    m = JSON.parse(raw);
  } catch {
    return;
  }
  if (!m || typeof m !== 'object') return;
  const topic = typeof m.topic === 'string' ? m.topic.slice(0, 200) : '';
  if (!topic) return;
  if (m.type === 'sub') {
    let mine = followed.get(ws);
    if (!mine) followed.set(ws, (mine = new Set()));
    if (!mine.has(topic) && mine.size >= MAX_TOPICS) return;
    mine.add(topic);
    let set = topics.get(topic);
    if (!set) {
      set = new Set();
      topics.set(topic, set);
    }
    set.add(ws);
  } else if (m.type === 'unsub') {
    followed.get(ws)?.delete(topic);
    const set = topics.get(topic);
    set?.delete(ws);
    if (set && !set.size) topics.delete(topic);
  } else if (m.type === 'pub' && typeof m.data === 'string' && m.data.length < MAX_FRAME) {
    const from = clearSender(m.data);
    if (from) {
      const owner = idOwner.get(from);
      if (owner && owner !== ws) return; // another socket speaks for this machine: dropped
      if (!owner) idOwner.set(from, ws);
    }
    const out = JSON.stringify({ type: 'msg', topic, data: m.data });
    for (const peer of topics.get(topic) ?? []) if (peer.readyState === peer.OPEN) peer.send(out);
  }
}

/**
 * Accept relay WebSocket connections on `path` of an existing HTTP server (the LAN server's, or the Vite
 * development / preview server's). Other upgrade requests (e.g. Vite's hot reload socket) are left to their
 * own handlers, unless `ownsUpgrades` (the LAN server, which has no other): then they are refused.
 */
export function attachSignaling(server: Server, path = '/signal', ownsUpgrades = false): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });
  server.on('upgrade', (req, socket, head) => {
    const refuse = (status: string) => {
      socket.on('error', () => socket.destroy());
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    const pathname = requestPath(req.url);
    if (pathname !== path) {
      if (ownsUpgrades) refuse(pathname === null ? '400 Bad Request' : '404 Not Found');
      return;
    }
    if (!originAllowed(req.headers.origin, req.headers.host)) return refuse('403 Forbidden');
    try {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    } catch {
      socket.destroy();
    }
  });
  wss.on('error', () => {});
  wss.on('connection', (ws: WebSocket) => {
    // a malformed or oversized frame is an error of that socket only: ws closes it (1002, 1009), the server goes on
    ws.on('error', () => {});
    ws.on('message', (data) => {
      try {
        onMessage(ws, data.toString());
      } catch {
        /* nothing a client sends may stop the relay */
      }
    });
    ws.on('close', () => unsubscribeAll(ws));
  });
  return wss;
}
