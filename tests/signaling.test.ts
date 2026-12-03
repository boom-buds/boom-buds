// The LAN relay (server/signaling.ts) and the LAN server (server/lan-server.ts): nothing a machine of the network
// sends may stop them, pages of other sites may not use the relay, and one machine cannot speak for another.
import { describe, it, expect, afterEach } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { connect, type Socket } from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { attachSignaling, originAllowed, requestPath, MAX_FRAME, MAX_TOPICS } from '../server/signaling.ts';

const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

/** A room message in clear (byte 0, then the JSON envelope), base64 as the page's LocalRelay sends it. */
function clearMsg(from: number, t: string): string {
  const body = Buffer.from(JSON.stringify({ v: 1, mid: Math.random().toString(36).slice(2), from, t }), 'utf8');
  return Buffer.concat([Buffer.from([0]), body]).toString('base64');
}

let servers: Server[] = [];
let sockets: WebSocket[] = [];
/** the servers' side of every connection (upgraded ones too: `closeAllConnections` leaves those) */
const conns = new Set<Socket>();

afterEach(async () => {
  for (const ws of sockets) ws.terminate();
  sockets = [];
  for (const c of conns) c.destroy();
  conns.clear();
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  servers = [];
});

async function relayServer(ownsUpgrades = false): Promise<number> {
  const server = createServer((_req, res) => res.end('ok'));
  server.on('connection', (c) => conns.add(c));
  attachSignaling(server, '/signal', ownsUpgrades);
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return (server.address() as { port: number }).port;
}

async function client(port: number, origin?: string): Promise<WebSocket & { got: string[] }> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/signal`, origin ? { origin } : {}) as WebSocket & { got: string[] };
  sockets.push(ws);
  ws.got = [];
  ws.on('message', (d) => ws.got.push((JSON.parse(String(d)) as { data: string }).data));
  ws.on('error', () => {});
  await new Promise<void>((res, rej) => {
    ws.once('open', () => res());
    ws.once('unexpected-response', (_q, r) => rej(new Error(`HTTP ${r.statusCode}`)));
  });
  return ws;
}

/** A raw HTTP request on a socket (addresses a client library would refuse to send); the server's first line. */
function raw(port: number, text: string): Promise<string> {
  return new Promise((resolve) => {
    const s = connect(port, '127.0.0.1', () => s.write(text));
    let out = '';
    s.on('data', (d) => (out += d.toString()));
    s.on('error', () => resolve(out.split('\r\n')[0]));
    s.on('close', () => resolve(out.split('\r\n')[0]));
    setTimeout(() => s.destroy(), 400);
  });
}

const upgrade = (path: string) => `GET ${path} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`;

describe('LAN relay', () => {
  it('reads request paths without throwing', () => {
    expect(requestPath('/a/b.js')).toBe('/a/b.js');
    expect(requestPath('/a%20b')).toBe('/a b');
    expect(requestPath('/%')).toBeNull();
    expect(requestPath('//')).toBeNull();
    expect(requestPath('/%00')).toBeNull();
    expect(requestPath(undefined)).toBe('/');
  });

  it('lets only its own pages (and clients without an Origin) connect', async () => {
    expect(originAllowed(undefined, 'h:1')).toBe(true);
    expect(originAllowed('http://h:1', 'h:1')).toBe(true);
    expect(originAllowed('http://H:1', 'h:1')).toBe(true);
    expect(originAllowed('http://evil.example', 'h:1')).toBe(false);
    expect(originAllowed('nonsense', 'h:1')).toBe(false);
    const port = await relayServer();
    await expect(client(port, 'http://evil.example')).rejects.toThrow('HTTP 403');
    await client(port, `http://127.0.0.1:${port}`);
  });

  it('survives bad addresses, malformed and oversized frames', async () => {
    const port = await relayServer();
    // (the development server: other upgrades are not its business, but they must not throw)
    await raw(port, upgrade('//'));
    await raw(port, upgrade('/%'));
    const owned = await relayServer(true);
    expect(await raw(owned, upgrade('//'))).toContain('400');
    expect(await raw(owned, upgrade('/other'))).toContain('404');
    // a frame with a reserved opcode: that socket closes, the relay goes on
    const bad = await client(port);
    const closed = new Promise<number>((r) => bad.once('close', (code) => r(code)));
    (bad as unknown as { _socket: { write(b: Buffer): void } })._socket.write(Buffer.from([0x83, 0x80, 1, 2, 3, 4]));
    expect(await closed).toBe(1002);
    // a frame larger than MAX_FRAME is refused before it is read
    const big = await client(port);
    const bigClosed = new Promise<number>((r) => big.once('close', (code) => r(code)));
    big.send('x'.repeat(MAX_FRAME + 10));
    expect(await bigClosed).toBe(1009);
    // still serving
    const a = await client(port);
    const b = await client(port);
    b.send(JSON.stringify({ type: 'sub', topic: 't' }));
    await settle();
    a.send(JSON.stringify({ type: 'pub', topic: 't', data: 'hello' }));
    a.send('not json');
    a.send('null');
    await settle();
    expect(b.got).toEqual(['hello']);
  });

  it('follows a limited number of topics per socket', async () => {
    const port = await relayServer();
    const a = await client(port);
    const b = await client(port);
    for (let i = 0; i < MAX_TOPICS + 5; i++) b.send(JSON.stringify({ type: 'sub', topic: `t${i}` }));
    await settle();
    a.send(JSON.stringify({ type: 'pub', topic: `t${MAX_TOPICS - 1}`, data: 'in' }));
    a.send(JSON.stringify({ type: 'pub', topic: `t${MAX_TOPICS}`, data: 'out' }));
    await settle();
    expect(b.got).toEqual(['in']);
  });

  it('drops room messages that another socket sends with a machine id already in use (a forged bye)', async () => {
    const port = await relayServer();
    const host = await client(port);
    const forger = await client(port);
    const guest = await client(port);
    guest.send(JSON.stringify({ type: 'sub', topic: 'room' }));
    await settle();
    host.send(JSON.stringify({ type: 'pub', topic: 'room', data: clearMsg(7, 'welcome') }));
    await settle();
    forger.send(JSON.stringify({ type: 'pub', topic: 'room', data: clearMsg(7, 'bye') }));
    forger.send(JSON.stringify({ type: 'pub', topic: 'room', data: clearMsg(8, 'join') }));
    await settle();
    const kinds = guest.got.map((d) => (JSON.parse(Buffer.from(d, 'base64').subarray(1).toString()) as { from: number; t: string }));
    expect(kinds.map((k) => `${k.from}:${k.t}`)).toEqual(['7:welcome', '8:join']);
    // the id is free again once its socket closed
    host.close();
    await settle();
    forger.send(JSON.stringify({ type: 'pub', topic: 'room', data: clearMsg(7, 'join') }));
    await settle();
    expect(guest.got.length).toBe(3);
  });
});

describe('LAN server', () => {
  it('answers addresses it cannot read with 400 and keeps running', async () => {
    const port = 18000 + Math.floor(Math.random() * 2000);
    const script = fileURLToPath(new URL('../server/lan-server.ts', import.meta.url));
    const child = spawn(process.execPath, [script], { env: { ...process.env, PORT: String(port), DIST: 'tests/fixtures' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let exited = false;
    child.on('exit', () => (exited = true));
    try {
      await new Promise<void>((res, rej) => {
        child.stdout.on('data', (d) => String(d).includes('is running') && res());
        child.on('exit', (c) => rej(new Error(`exited ${c}`)));
      });
      const status = (path: string) =>
        new Promise<number>((res) => {
          const q = request({ host: '127.0.0.1', port, path }, (r) => {
            r.resume();
            res(r.statusCode ?? 0);
          });
          q.on('error', () => res(-1));
          q.end();
        });
      expect(await status('/%')).toBe(400);
      expect(await status('/%E0%A4%A')).toBe(400);
      expect(await raw(port, 'GET // HTTP/1.1\r\nHost: x\r\n\r\n')).toContain('HTTP/1.1');
      expect(await raw(port, 'NONSENSE\r\n\r\n')).toContain('400');
      expect(await raw(port, upgrade('/%'))).toContain('400');
      expect(await status('/gnw-data.json')).toBe(200);
      expect(exited).toBe(false);
    } finally {
      child.kill();
    }
  });
});
