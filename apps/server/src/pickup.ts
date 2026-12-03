/**
 * The phone pickup door «לטלפון ב־QR» (was «הורדה לטלפון») (ADR-0035; the contract is pickupContracts.ts, every rule there; pickup-verify.md C1–C12).
 * The phone drop's door (drop.ts) in the other direction: a plain node:http listener that exists only while an owner-issued link
 * is live, bound to the one private address the owner chose, serving exactly GET /, POST /hello and GET|HEAD /f/<ticket>. A link
 * is bound to ONE finished export file and ONE device: the first device that claims the QR's token gets a 256-bit ticket tied to
 * its address, and the token dies for every other device at that moment. No framework, nothing shared with the main app (no
 * route, cookie, token or Auth). Secrets live in this module's memory only, compared as SHA-256 digests with timingSafeEqual,
 * and never reach a log line, an event or an error body.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import os from 'node:os';
import {
  PICKUP_CUTS_IN_FLIGHT, PICKUP_TICKET_PATTERN,
  type PickupCloseReason, type PickupEventView, type PickupHelloResponse, type PickupLinkView, type PickupState,
} from '@pulseframe/core';
import type { Principal } from './auth.ts';
import { candidateAddresses, parseContentLength, plainIPv4, preferredRouteAddress, sameSubnet, TokenBucket } from './dropNet.ts';
import {
  PICKUP_BASE_HEADERS, PICKUP_FETCH_RULES, PICKUP_REFUSED_FETCH_DEST, pickupError, pickupOwner, pickupUrl,
  type PickupDoor, type PickupDoorDeps, type PickupWireErrorCode,
} from './pickupContracts.ts';
import { contentDisposition, createCoverage, dateIn, parseRange, pickupFileName, pickupFileOf, type Coverage, type PickupFile } from './pickupNet.ts';
import { ApiError } from './store.ts';

const digest = (s: string): Buffer => createHash('sha256').update(s, 'utf8').digest();
const same = (a: Buffer, b: Buffer | null): boolean => b !== null && a.length === b.length && timingSafeEqual(a, b);
const rid = (bytes: number) => randomBytes(bytes).toString('base64url');
const iso = (ms: number) => new Date(ms).toISOString();
const later = (fn: () => void, ms: number) => { const t = setTimeout(fn, Math.max(0, Math.min(ms, 2 ** 31 - 1))); t.unref?.(); return t; };
const MAX_BUCKET_PEERS = 4096;
const PROGRESS_EVERY_MS = 500;

type RouteClass = 'page' | 'hello' | 'file';
interface Device { ip: string; claimedAt: number; sentInFullAt: number | null; ticket: Buffer; void: Buffer[]; coverage: Coverage; written: number }
interface Flight { res: ServerResponse; socket: Socket }
interface Link {
  pickupId: string; projectId: string; jobId: string; bytes: number;
  token: string | null; tokenDigest: Buffer;
  state: PickupState; closeReason: PickupCloseReason | null;
  issuedAt: number; closedAt: number | null;
  device: Device | null;
  address: string; port: number;
  timers: NodeJS.Timeout[]; flights: Set<Flight>; lastProgress: number;
}
interface Conn { peer: string; seq: number; lifeTimer: NodeJS.Timeout | null; unread: number; fileActive: boolean }
interface Listener {
  server: http.Server; address: string; netmask: string; port: number; host: string; origin: string; closed: Promise<void>;
  sockets: Map<string, Set<Socket>>; conns: Map<Socket, Conn>;
  peerBad: Map<string, number>; bad: number; buckets: Map<string, Record<RouteClass, TokenBucket>>;
}

export function createPickupDoor(deps: PickupDoorDeps): PickupDoor {
  const events = new EventEmitter();
  const limits = deps.limits;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  const interfaces = deps.interfaces ?? (() => os.networkInterfaces());
  let probed: string | null = null;
  let probing = false;
  const probe = () => {
    if (probing) return;
    probing = true;
    void preferredRouteAddress().then((a) => { probed = a; }, () => {}).finally(() => { probing = false; });
  };
  const preferred = deps.preferredAddress ?? (() => { probe(); return probed; });
  if (!deps.preferredAddress) probe();

  /** Every link this process issued that is live or remembered (C3): live ones first-class, closed ones capped at rememberedLinks. */
  const links: Link[] = [];
  let listener: Listener | null = null;
  const closing = new Set<Promise<void>>();
  let chain: Promise<unknown> = Promise.resolve();
  let page: ReturnType<PickupDoorDeps['page']> | null = null;
  const live = () => links.filter((l) => l.state !== 'closed');

  // ---------- views ----------
  const eventView = (l: Link): PickupEventView => ({
    pickupId: l.pickupId, projectId: l.projectId, jobId: l.jobId, state: l.state, closeReason: l.closeReason,
    issuedAt: iso(l.issuedAt), claimUntil: iso(l.issuedAt + limits.claimMs), closesAt: iso(l.issuedAt + limits.maxLifeMs), closedAt: l.closedAt === null ? null : iso(l.closedAt),
    device: l.device ? { ip: l.device.ip, claimedAt: iso(l.device.claimedAt), sentInFullAt: l.device.sentInFullAt === null ? null : iso(l.device.sentInFullAt), bytesSent: l.device.written } : null,
    fileBytes: l.bytes,
  });
  const linkView = (l: Link): PickupLinkView => ({ ...eventView(l), address: l.address, port: l.port, url: l.state === 'waiting' && l.token ? pickupUrl(l.address, l.port, l.token) : null });
  const emit = (l: Link) => { events.emit('pickup', eventView(l)); };

  // ---------- closing ----------
  const cut = (f: Flight) => { f.res.destroy(); f.socket.destroy(); };
  const shut = (l: Link, reason: PickupCloseReason) => {
    if (l.state === 'closed') return;
    l.state = 'closed';
    l.closeReason = reason;
    l.closedAt = now();
    l.token = null;
    for (const t of l.timers) clearTimeout(t);
    l.timers = [];
    if (PICKUP_CUTS_IN_FLIGHT[reason]) { for (const f of [...l.flights]) cut(f); l.flights.clear(); }
    else if (l.flights.size > 0) l.timers.push(later(() => { for (const f of [...l.flights]) cut(f); l.flights.clear(); }, l.issuedAt + limits.maxLifeMs - now()));
    log(`[pickup] a link closed (${reason})`);
    emit(l);
    // remember at most rememberedLinks closed links (their digests answer 410, never counted)
    const closed = links.filter((x) => x.state === 'closed');
    for (const old of closed.slice(0, Math.max(0, closed.length - limits.rememberedLinks))) links.splice(links.indexOf(old), 1);
    if (live().length === 0) closeListener();
  };
  const closeListener = () => {
    const L = listener;
    if (!L) return;
    listener = null;
    L.server.close();
    for (const [s, c] of [...L.conns]) {
      if (c.fileActive) continue; // only a 'sent' link's own answers are still running: they end by themselves or at closesAt
      forget(L, s);
      // an answer still being written (the 401 that locked the door) is handed to the network first
      const pending = (s as Socket & { _httpMessage?: ServerResponse | null })._httpMessage;
      if (pending && !pending.writableFinished && !pending.destroyed) { pending.once('finish', () => s.destroy()); pending.once('close', () => s.destroy()); later(() => s.destroy(), 2_000); }
      else s.destroy();
    }
    log(`[pickup] the door on port ${L.port} stopped listening`);
  };

  // ---------- connections (drop.ts admit / evictFor / cutOthers, generalised to the devices of all live links) ----------
  const perPeer = Math.max(1, Math.floor(limits.maxConnections / 2));
  let connSeq = 0;
  const devices = (): Set<string> => new Set(live().map((l) => l.device?.ip).filter((x): x is string => typeof x === 'string'));
  const forget = (L: Listener, socket: Socket) => {
    const conn = L.conns.get(socket);
    if (!conn) return;
    if (conn.lifeTimer) clearTimeout(conn.lifeTimer);
    L.conns.delete(socket);
    const set = L.sockets.get(conn.peer);
    if (set) { set.delete(socket); if (set.size === 0) L.sockets.delete(conn.peer); }
  };
  const evictFor = (L: Listener, peer: string, holds: number): boolean => {
    const dev = devices();
    let victim: Socket | null = null, victimCount = 0, victimSeq = Infinity;
    for (const [ip, set] of L.sockets) {
      if (ip === peer || dev.has(ip)) continue;
      for (const s of set) {
        const seq = L.conns.get(s)?.seq ?? 0;
        if (set.size > victimCount || (set.size === victimCount && seq < victimSeq)) { victim = s; victimCount = set.size; victimSeq = seq; }
      }
    }
    if (!victim || victimCount < holds + 1) return false;
    forget(L, victim);
    victim.destroy();
    return true;
  };
  const admit = (L: Listener, socket: Socket) => {
    const peer = plainIPv4(socket.remoteAddress);
    if (!sameSubnet(peer, L.address, L.netmask)) { socket.destroy(); return; }
    const dev = devices();
    const held = L.sockets.get(peer)?.size ?? 0;
    if (held >= perPeer) { socket.destroy(); return; }
    if (dev.size > 0 && !dev.has(peer)) {
      let others = 0;
      for (const [ip, s] of L.sockets) if (!dev.has(ip)) others += s.size;
      if (others >= limits.maxConnections - perPeer) { socket.destroy(); return; }
    }
    if (L.conns.size >= limits.maxConnections && !evictFor(L, peer, held)) { socket.destroy(); return; }
    let set = L.sockets.get(peer);
    if (!set) L.sockets.set(peer, set = new Set());
    set.add(socket);
    const conn: Conn = { peer, seq: ++connSeq, lifeTimer: null, unread: 0, fileActive: false };
    if (!dev.has(peer)) conn.lifeTimer = later(() => { forget(L, socket); socket.destroy(); }, limits.unclaimedConnectionMs);
    L.conns.set(socket, conn);
    socket.once('close', () => forget(L, socket));
  };
  /** At a claim: the device's connections lose the unclaimed clock; every connection of a peer that is no live link's device goes. */
  const cutOthers = (L: Listener) => {
    const dev = devices();
    for (const [ip, set] of [...L.sockets]) {
      if (dev.has(ip)) { for (const s of set) { const c = L.conns.get(s); if (c?.lifeTimer) { clearTimeout(c.lifeTimer); c.lifeTimer = null; } } continue; }
      for (const s of [...set]) { forget(L, s); s.destroy(); }
    }
  };

  // ---------- answering ----------
  const send = (req: IncomingMessage, res: ServerResponse, status: number, code: PickupWireErrorCode | null, extra: Record<string, string> = {}) => {
    if (res.headersSent || res.destroyed) { req.socket.destroy(); return; }
    const text = code === null ? '' : JSON.stringify({ error: { code } });
    const headers: Record<string, string | number> = { ...PICKUP_BASE_HEADERS, 'Content-Length': Buffer.byteLength(text), Connection: 'close', ...extra };
    if (code !== null) headers['Content-Type'] = 'application/json; charset=utf-8';
    res.writeHead(status, headers);
    res.end(text);
    if (!req.complete) { req.resume(); later(() => req.socket.destroy(), 2_000); }
  };
  const json = (res: ServerResponse, body: unknown) => {
    const text = JSON.stringify(body);
    res.writeHead(200, { ...PICKUP_BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text) });
    res.end(text);
  };
  const readSmall = (req: IncomingMessage, max: number): Promise<Buffer | null> => new Promise((resolve) => {
    const declared = req.headers['content-length'];
    if (declared !== undefined && (parseContentLength(declared) ?? Infinity) > max) { resolve(null); return; }
    const parts: Buffer[] = [];
    let size = 0, settled = false;
    const settle = (v: Buffer | null) => { if (settled) return; settled = true; clearTimeout(timer); req.removeListener('data', onData); if (v === null) req.pause(); resolve(v); };
    const onData = (c: Buffer) => { size += c.length; if (size > max) settle(null); else parts.push(c); };
    const timer = later(() => settle(null), limits.requestTimeoutMs);
    req.on('data', onData);
    req.once('end', () => settle(Buffer.concat(parts)));
    req.once('error', () => settle(null));
  });

  // ---------- counting (only an unknown token or an unknown ticket) ----------
  const countWrong = (L: Listener, peer: string): boolean => {
    L.peerBad.set(peer, (L.peerBad.get(peer) ?? 0) + 1);
    L.bad += 1;
    log(`[pickup] a wrong code or link was sent (${L.bad} of ${limits.maxBad})`);
    return L.bad >= limits.maxBad;
  };
  const lockAll = () => { for (const l of live()) shut(l, 'locked'); };

  /** The file of a link right now, or null after closing the link 'file-gone' / 'project-deleted'. */
  const fileNow = (l: Link): PickupFile | null => {
    if (!projectExists(l.projectId)) { shut(l, 'project-deleted'); return null; }
    let f: ReturnType<typeof pickupFileOf>;
    try { f = pickupFileOf(deps.store, deps.store.getJob(l.jobId)); } catch { f = { reason: 'file_missing' }; }
    if ('reason' in f || f.bytes !== l.bytes || f.projectId !== l.projectId) { shut(l, 'file-gone'); return null; }
    return f;
  };
  const projectExists = (id: string) => !!deps.store.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id);

  // ---------- routes ----------
  const servePage = (L: Listener, req: IncomingMessage, res: ServerResponse) => {
    const length = req.headers['content-length'];
    if (req.headers['transfer-encoding'] !== undefined || (length !== undefined && parseContentLength(length) !== 0)) return send(req, res, 400, 'invalid_request');
    const p = page ?? (page = deps.page());
    const conn = L.conns.get(req.socket);
    if (conn) {
      if (conn.unread > 0 && conn.unread + p.body.length > limits.maxUnreadResponseBytes) { forget(L, req.socket); req.socket.destroy(); return; }
      conn.unread += p.body.length;
      let done = false;
      const release = () => { if (!done) { done = true; conn.unread -= p.body.length; } };
      res.once('finish', release); res.once('close', release);
    }
    res.writeHead(200, { ...PICKUP_BASE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': p.body.length, 'Content-Security-Policy': p.csp });
    res.end(p.body);
  };

  const hello = async (L: Listener, peer: string, req: IncomingMessage, res: ServerResponse) => {
    const type = (typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : '').split(';')[0]!.trim().toLowerCase();
    if (type !== 'application/json') return send(req, res, 400, 'invalid_request');
    const raw = await readSmall(req, limits.maxHelloBytes);
    if (raw === null) return send(req, res, 400, 'invalid_request');
    let token: string;
    try {
      const body: unknown = JSON.parse(raw.toString('utf8'));
      if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('object');
      const keys = Object.keys(body);
      const v = (body as Record<string, unknown>).token;
      if (keys.length !== 1 || keys[0] !== 'token' || typeof v !== 'string' || v.length === 0 || v.length > 128) throw new Error('token');
      token = v;
    } catch { return send(req, res, 400, 'invalid_request'); }
    const d = digest(token);
    // always compare against every link this process knows
    let hit: Link | null = null;
    for (const l of links) if (same(d, l.tokenDigest)) hit = l;
    if (!hit) {
      const lock = countWrong(L, peer);
      send(req, res, 401, 'code_invalid');
      if (lock) lockAll();
      return;
    }
    const l = hit;
    if (l.state === 'waiting' && now() >= l.issuedAt + limits.claimMs) shut(l, 'expired');
    if (l.state === 'closed') return send(req, res, 410, 'link_closed');
    if (l.state === 'sending' && l.device && l.device.ip !== peer) return send(req, res, 409, 'link_used');
    const f = fileNow(l);
    if (!f) return send(req, res, 410, 'file_gone');
    const ticket = rid(32);
    if (l.state === 'waiting') {
      l.state = 'sending';
      l.token = null;
      l.device = { ip: peer, claimedAt: now(), sentInFullAt: null, ticket: digest(ticket), void: [], coverage: createCoverage(64), written: 0 };
      cutOthers(L);
      log('[pickup] a phone claimed a link');
    } else {
      l.device!.void.push(l.device!.ticket);
      l.device!.ticket = digest(ticket);
      log('[pickup] the same phone claimed its link again; the earlier link is void');
    }
    emit(l);
    const answer: PickupHelloResponse = {
      ticket, name: pickupFileName(f.name, f.detail), ext: f.ext, mimeType: f.mimeType, bytes: f.bytes,
      seconds: f.seconds, width: f.width, height: f.height, closesInSeconds: Math.max(0, Math.ceil((l.issuedAt + limits.maxLifeMs - now()) / 1000)),
    };
    json(res, answer);
  };

  const file = (L: Listener, peer: string, req: IncomingMessage, res: ServerResponse, ticket: string, conn: Conn | undefined) => {
    const dest = req.headers['sec-fetch-dest'];
    if (typeof dest === 'string' && (PICKUP_REFUSED_FETCH_DEST as readonly string[]).includes(dest)) return send(req, res, 403, 'forbidden');
    const d = digest(ticket);
    let current: Link | null = null, voided: Link | null = null, closed = false;
    for (const l of links) {
      const dev = l.device;
      if (!dev) continue;
      if (same(d, dev.ticket)) { if (l.state === 'closed') closed = true; else current = l; }
      for (const v of dev.void) if (same(d, v)) { if (l.state === 'closed') closed = true; else voided = l; }
    }
    if (closed) return send(req, res, 410, 'link_closed');
    if (voided) return send(req, res, 410, 'ticket_replaced');
    if (!current) {
      const lock = countWrong(L, peer);
      send(req, res, 401, 'ticket_invalid');
      if (lock) lockAll();
      return;
    }
    const l = current;
    const dev = l.device!;
    if (dev.ip !== peer) return send(req, res, 401, 'ticket_invalid');
    const f = fileNow(l);
    if (!f) return send(req, res, 410, 'file_gone');
    const head = req.method === 'HEAD';
    const lastModified = new Date(Math.floor(f.mtimeMs / 1000) * 1000).toUTCString();
    let range = parseRange(typeof req.headers.range === 'string' ? req.headers.range : undefined, f.bytes, limits.maxRangeHeaderBytes);
    const ifRange = req.headers['if-range'];
    if (ifRange !== undefined && ifRange !== lastModified) range = null;
    const common: Record<string, string | number> = {
      ...PICKUP_BASE_HEADERS, 'Content-Type': f.mimeType, 'Accept-Ranges': 'bytes', 'Last-Modified': lastModified,
      'Content-Disposition': contentDisposition(pickupFileName(f.name, f.detail), f.ext, dateIn(f.finishedAt, deps.homeZone)),
    };
    if (range === 'unsatisfiable') {
      res.writeHead(416, { ...common, 'Content-Range': `bytes */${f.bytes}`, 'Content-Length': 0 });
      res.end();
      return;
    }
    const start = range ? range.start : 0, end = range ? range.end : f.bytes - 1;
    const length = end - start + 1;
    const budget = limits.budgetFactor * f.bytes + limits.budgetExtraBytes;
    if (!head && length > budget - dev.written) return send(req, res, 429, 'budget_spent');
    const headers = { ...common, 'Content-Length': length, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${f.bytes}` } : {}) };
    if (head) { res.writeHead(range ? 206 : 200, headers); res.end(); return; }
    // the read stream opens only now, after every check
    const stream = fs.createReadStream(f.path, { start, end });
    const flight: Flight = { res, socket: req.socket };
    l.flights.add(flight);
    if (conn) conn.fileActive = true;
    let ok = false;
    stream.once('open', () => { res.writeHead(range ? 206 : 200, headers); stream.pipe(res); });
    stream.on('data', (chunk) => {
      dev.written += chunk.length;
      if (now() - l.lastProgress >= PROGRESS_EVERY_MS && l.state !== 'closed') { l.lastProgress = now(); emit(l); }
    });
    stream.once('error', () => { res.destroy(); });
    res.once('finish', () => {
      ok = true;
      l.flights.delete(flight);
      if (conn) conn.fileActive = false;
      dev.coverage.add(start, end + 1);
      if (dev.sentInFullAt === null && dev.coverage.complete(f.bytes)) {
        dev.sentInFullAt = now();
        log('[pickup] a file was sent in full');
        shut(l, 'sent');
      } else if (l.state !== 'closed') emit(l);
      if (!listener || listener !== L) req.socket.destroy();
    });
    res.once('close', () => {
      stream.destroy();
      l.flights.delete(flight);
      if (conn) conn.fileActive = false;
      if (!ok && l.state !== 'closed') emit(l);
    });
  };

  const onRequest = (L: Listener, req: IncomingMessage, res: ServerResponse) => {
    const socket = req.socket;
    const peer = plainIPv4(socket.remoteAddress);
    if (!sameSubnet(peer, L.address, L.netmask)) { socket.destroy(); return; }
    const conn = L.conns.get(socket);
    // one file answer in flight per connection: anything pipelined behind it destroys the socket (C5)
    if (conn?.fileActive) { forget(L, socket); socket.destroy(); return; }
    const url = req.url ?? '';
    if (!url.startsWith('/') || req.headers.host !== L.host) return send(req, res, 404, null);
    const site = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    if ((site !== undefined && !(PICKUP_FETCH_RULES.allowedSecFetchSite as readonly unknown[]).includes(site)) || (origin !== undefined && origin !== L.origin)) return send(req, res, 403, 'forbidden');
    if ((L.peerBad.get(peer) ?? 0) >= limits.maxBadPerPeer) return send(req, res, 403, 'locked');
    const fileMatch = /^\/f\/([^/?#]*)$/.exec(url);
    const cls: RouteClass = url === '/hello' && req.method === 'POST' ? 'hello' : fileMatch && (req.method === 'GET' || req.method === 'HEAD') ? 'file' : 'page';
    let b = L.buckets.get(peer);
    if (!b) {
      if (L.buckets.size >= MAX_BUCKET_PEERS) L.buckets.clear();
      b = { page: new TokenBucket(limits.pageBurst, limits.pagePerMinute, now), hello: new TokenBucket(limits.helloBurst, limits.helloPerMinute, now), file: new TokenBucket(limits.fileBurst, limits.filePerMinute, now) };
      L.buckets.set(peer, b);
    }
    const taken = b[cls].take();
    if (!taken.ok) return send(req, res, 429, 'rate_limited', { 'Retry-After': String(taken.retryAfterSeconds) });
    const fail = (e: unknown) => { log(`[pickup] internal error (${e instanceof Error ? e.name : 'unknown'})`); send(req, res, 500, 'internal_error'); };
    try {
      if (req.method === 'GET' && url === '/') return servePage(L, req, res);
      if (cls === 'hello') { void hello(L, peer, req, res).catch(fail); return; }
      if (cls === 'file' && PICKUP_TICKET_PATTERN.test(fileMatch![1]!)) return file(L, peer, req, res, fileMatch![1]!, conn);
      return send(req, res, 404, null);
    } catch (e) { fail(e); }
  };

  const listen = async (address: string, netmask: string): Promise<Listener> => {
    let resolveClosed: () => void = () => {};
    const closed = new Promise<void>((r) => { resolveClosed = r; });
    const L: Listener = { server: null as unknown as http.Server, address, netmask, port: deps.port, host: '', origin: '', closed, sockets: new Map(), conns: new Map(), peerBad: new Map(), bad: 0, buckets: new Map() };
    const server = http.createServer({
      maxHeaderSize: limits.maxHeaderBytes, headersTimeout: limits.headersTimeoutMs, requestTimeout: limits.requestTimeoutMs,
      keepAliveTimeout: limits.keepAliveTimeoutMs, connectionsCheckingInterval: limits.connectionsCheckingIntervalMs,
      requireHostHeader: true, joinDuplicateHeaders: false,
    }, (req, res) => onRequest(L, req, res));
    L.server = server;
    server.maxConnections = limits.maxConnections + 1;
    server.maxRequestsPerSocket = limits.maxRequestsPerSocket;
    server.setTimeout(limits.idleSocketMs, (s: Socket) => s.destroy());
    server.on('connection', (s: Socket) => admit(L, s));
    server.on('clientError', (err: NodeJS.ErrnoException, socket: Socket) => {
      if (!socket.writable || err.code === 'ECONNRESET') { socket.destroy(); return; }
      const st = err.code === 'HPE_HEADER_OVERFLOW' ? 431 : err.code === 'ERR_HTTP_REQUEST_TIMEOUT' ? 408 : 400;
      socket.end(`HTTP/1.1 ${st} ${http.STATUS_CODES[st]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    });
    server.once('close', () => resolveClosed());
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen({ port: deps.port, host: address, exclusive: true }, () => { server.removeListener('error', reject); resolve(); });
      });
    } catch (e) {
      resolveClosed();
      log(`[pickup] could not listen on port ${deps.port} (${(e as NodeJS.ErrnoException).code ?? (e as Error).name})`);
      throw pickupError('listenFailed', deps.port);
    }
    server.on('error', (e: NodeJS.ErrnoException) => log(`[pickup] listener error (${e.code ?? e.name})`));
    const bound = server.address();
    L.port = typeof bound === 'object' && bound ? bound.port : deps.port;
    L.host = `${address}:${L.port}`;
    L.origin = PICKUP_FETCH_RULES.originMustEqual(address, L.port);
    closing.add(closed);
    void closed.then(() => closing.delete(closed));
    log(`[pickup] the door is listening on port ${L.port}`);
    return L;
  };

  const issue = async (by: Principal, projectId: string, jobId: string, address: string): Promise<PickupLinkView> => {
    pickupOwner(by);
    if (!projectExists(projectId)) throw new ApiError(404, 'project_not_found', `project ${projectId} not found`, { projectId });
    let job;
    try { job = deps.store.getJob(jobId); } catch { throw pickupError('jobNotFound'); }
    if (job.projectId !== projectId) throw pickupError('jobNotFound');
    const f = pickupFileOf(deps.store, job);
    if ('reason' in f) throw pickupError('notSendable', f.reason);
    const list = door.addresses();
    if (list.length === 0) throw pickupError('noPrivateNetwork');
    const chosen = list.find((a) => a.address === address);
    if (!chosen) throw pickupError('invalidAddress');
    for (const l of live()) if (l.jobId === jobId) shut(l, 'replaced');
    if (listener && listener.address !== chosen.address) for (const l of live()) shut(l, 'replaced');
    if (live().length >= limits.maxLive) throw pickupError('tooManyLinks');
    if (!listener) listener = await listen(chosen.address, chosen.netmask);
    const L = listener;
    const token = rid(16);
    const at = now();
    const l: Link = {
      pickupId: `pku_${rid(9).replace(/[-_]/g, 'x')}`, projectId, jobId, bytes: f.bytes, token, tokenDigest: digest(token),
      state: 'waiting', closeReason: null, issuedAt: at, closedAt: null, device: null, address: L.address, port: L.port,
      timers: [], flights: new Set(), lastProgress: 0,
    };
    l.timers.push(later(() => { if (l.state === 'waiting') shut(l, 'expired'); }, limits.claimMs));
    l.timers.push(later(() => shut(l, 'max-life'), limits.maxLifeMs));
    links.push(l);
    log('[pickup] a link opened');
    emit(l);
    return linkView(l);
  };

  const onProjects = (e: { projectId?: string; change?: string }) => {
    if (e?.change !== 'deleted') return;
    for (const l of live()) if (l.projectId === e.projectId) shut(l, 'project-deleted');
  };
  deps.store.events.on('projects', onProjects);

  const door: PickupDoor = {
    events,
    addresses: () => candidateAddresses(interfaces(), deps.admitAddresses, preferred()),
    open(by, projectId, jobId, address) {
      const next = chain.then(() => issue(by, projectId, jobId, address));
      chain = next.catch(() => undefined);
      return next;
    },
    list(projectId) {
      const t = now();
      return links.filter((l) => l.projectId === projectId && (l.state !== 'closed' || t - (l.closedAt ?? 0) < limits.closedViewMs)).sort((a, b) => b.issuedAt - a.issuedAt).map(linkView);
    },
    close(projectId, pickupId, reason) {
      const l = links.find((x) => x.pickupId === pickupId && x.projectId === projectId);
      if (!l) throw pickupError('notFound');
      shut(l, reason);
      return linkView(l);
    },
    listening: () => (listener ? { address: listener.address, port: listener.port } : null),
    async stop() {
      await chain;
      deps.store.events.off('projects', onProjects);
      for (const l of live()) shut(l, 'shutdown');
      closeListener();
      await Promise.all([...closing]);
    },
  };
  return door;
}
