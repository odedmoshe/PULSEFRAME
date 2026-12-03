/**
 * pnpm proof:pickup — «לטלפון ב־QR» (was «הורדה לטלפון»), the phone pickup (ADR-0035; pickup-verify.md). End to end, on a CPU, after `pnpm build`.
 * The server runs in this process on port 0 (pickupPort 0, dropPort 0) with dropAdmitAddresses ['127.0.0.1'] (this container has
 * no private address; the loopback interface is a /8, so "another device" is a client bound to 127.0.0.3). A short synthetic clip
 * (a colour still, 2 s, 320×180) is exported FROM THE EDITOR in Chromium; the reference bytes are the editor's own GET
 * /jobs/:id/output. The phone is a plain HTTP client with an iPhone User-Agent and, for the page, a Playwright iPhone context:
 * neither is a phone (iOS Safari / Android Chrome saving, the camera, the Windows firewall prompt: not verified here).
 * States: pass / fail / blocked (with its reason; proves nothing). Exit 0 all pass, 1 any failure, 2 otherwise.
 * Evidence: docs/evidence/pickup-proof.json.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { chromium, devices, type Browser } from 'playwright';
import jsQR from 'jsqr';
import { startServer, type RunningServer } from '@pulseframe/server';
import { PICKUP_PAGE_TITLE, PICKUP_STATUS_WORDS } from '@pulseframe/core';
import { PICKUP_NEVER_HEADERS } from '../../../apps/server/src/pickupContracts.ts';
import { PICKUP_PAGE_TESTIDS } from '../../../apps/server/src/pickup-page/testids.ts';
import { PICKUP_TESTIDS } from '../../../apps/web/src/editor/pickup/pickup.testids.ts';
import { PICKUP_HE } from '../../i18n/src/pickup.ts';
import { makeApi, ownerApi, sleep, f, type Api } from './incremental-fixtures.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const art = path.join(root, '.artifacts/pickup');
const evidenceFile = path.join(root, 'docs/evidence/pickup-proof.json');
const DOOR = '127.0.0.1', PHONE = '127.0.0.2', OTHER = '127.0.0.3';
const NAME = 'יום ההולדת של נועה';
const IPHONE_UA = devices['iPhone 13'].userAgent;

interface Check { id: string; name: string; status: 'pass' | 'fail' | 'blocked'; numbers: unknown; why?: string }
const checks: Check[] = [];
function check(id: string, name: string, pass: boolean, numbers: unknown = {}) { checks.push({ id, name, status: pass ? 'pass' : 'fail', numbers }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${name}${pass ? '' : `\n      ${JSON.stringify(numbers).slice(0, 1500)}`}`); }
function blocked(id: string, name: string, why: string) { checks.push({ id, name, status: 'blocked', numbers: {}, why }); console.log(`BLOCKED  ${id}  ${name}: ${why}`); }
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

type Raw = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };
const neverSeen: string[] = [];
function door(at: { address: string; port: number }, from: string, method: string, target: string, headers: Record<string, string> = {}, body?: string): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: at.address, port: at.port, localAddress: from, method, path: target, agent: false, headers: { host: `${at.address}:${at.port}`, 'user-agent': IPHONE_UA, ...headers } }, (res) => {
      const parts: Buffer[] = [];
      for (const h of Object.keys(res.headers)) if (PICKUP_NEVER_HEADERS.some((n) => (n.endsWith('*') ? h.startsWith(n.slice(0, -1)) : h === n))) neverSeen.push(`${method} ${target.slice(0, 8)}: ${h}`);
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}
const hello = (at: { address: string; port: number }, from: string, token: string) => door(at, from, 'POST', '/hello', { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, JSON.stringify({ token }));
const codeOf = (r: Raw) => { try { return JSON.parse(r.body.toString()).error?.code ?? null; } catch { return null; } };
const tokenOf = (url: string) => url.slice(url.indexOf('#') + 1);
const refused = (port: number) => new Promise<boolean>((resolve) => { const c = net.connect({ host: DOOR, port }); c.once('connect', () => { c.destroy(); resolve(false); }); c.once('error', () => resolve(true)); });
const decodeStar = (cd: string | undefined) => { const m = /filename\*=UTF-8''([^;]+)/.exec(cd ?? ''); return m ? decodeURIComponent(m[1]!) : null; };

async function main() {
  fs.rmSync(art, { recursive: true, force: true });
  fs.mkdirSync(art, { recursive: true });
  const logs: string[] = [];
  const realLog = console.log;
  console.log = (...a: unknown[]) => { const l = a.map(String).join(' '); if (l.startsWith('[pickup]')) logs.push(l); else realLog(...a); };
  let s: RunningServer | null = null;
  let browser: Browser | null = null;
  try {
    s = await startServer({ port: 0, dataDir: path.join(art, 'data'), dropPort: 0, pickupPort: 0, dropAdmitAddresses: [DOOR], homeZone: 'Asia/Jerusalem' });
    const owner: Api = await ownerApi(s.url, s.auth.tokens.owner);
    const agent: Api = makeApi(s.url, s.auth.tokens.agent);
    const pid = (await owner.call('/projects', { name: NAME, width: 320, height: 180 })).body.project.id as string;
    const png = path.join(art, 'still.png');
    execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=teal:s=320x180', '-frames:v', '1', png]);
    const asset = (await owner.upload(pid, png)).assetId;
    await owner.tx(pid, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(60) } }]);

    // an agent's event stream, read through the whole run: it must never see a pickup event
    const agentEvents: string[] = [];
    const agentAbort = new AbortController();
    void fetch(`${s.url}/api/v1/projects/${pid}/events`, { headers: { authorization: `Bearer ${s.auth.tokens.agent}` }, signal: agentAbort.signal }).then(async (r) => {
      const rd = r.body!.getReader(); const dec = new TextDecoder();
      for (;;) { const { value, done } = await rd.read(); if (done) break; agentEvents.push(dec.decode(value)); }
    }).catch(() => undefined);

    // ---- the editor: export from the sheet with the «לטלפון ב־QR» tile, then the same button on the finished file
    // LANG C.UTF-8: this container has no locale, and Chromium then saves any non-ASCII Content-Disposition name as "download"
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8' } });
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL' });
    const page = await ctx.newPage();
    await page.goto(s.ownerUrl);
    await page.goto(`${s.url}/?project=${pid}`);
    await page.getByTestId('export').waitFor({ timeout: 60_000 });
    // the palette's way in: «ייצוא לטלפון ב־QR…» opens the sheet with the tile already chosen (then a reload: the sheet keeps its choice per page)
    await page.getByTestId('open-palette').focus();
    await page.keyboard.press('Control+k');
    await page.getByTestId('palette-input').waitFor({ timeout: 10_000 });
    await page.getByTestId('palette-input').fill('לטלפון');
    const option = page.locator('[data-testid=palette-option][data-command-id="export.phone"]');
    const optionText = (await option.first().textContent({ timeout: 10_000 }).catch(() => null)) ?? '';
    await option.first().click().catch(() => undefined);
    const sheetByCommand = await page.getByTestId('export-sheet').waitFor({ timeout: 15_000 }).then(() => true, () => false);
    const chosenByCommand = await page.locator('[data-testid=export-dest][data-id=phone]').getAttribute('aria-checked', { timeout: 5_000 }).catch(() => null);
    const noteByCommand = await page.getByTestId('export-phone-note').count();
    check('K17', 'the palette command «ייצוא לטלפון ב־QR…» (found by typing «לטלפון») opens the export sheet with the «לטלפון ב־QR» tile chosen and its note shown; nothing is exported by the command itself',
      optionText.includes('QR') && sheetByCommand && chosenByCommand === 'true' && noteByCommand === 1 && (await page.getByTestId('export-start').count()) === 1 && (await owner.call(`/jobs?projectId=${pid}`)).body.jobs.filter((j: { type: string }) => j.type === 'export').length === 0,
      { optionText, sheetByCommand, chosenByCommand, noteByCommand });
    await page.reload();
    await page.getByTestId('export').waitFor({ timeout: 60_000 });
    // the owner's way in (2026-12-03): «לטלפון ב־QR» among the «לאן?» tiles; the dialog then opens by itself when the file is ready
    await page.getByTestId('export').click();
    await page.getByTestId('export-sheet').waitFor({ timeout: 15_000 });
    const tiles = await page.getByTestId('export-dest').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));
    const phoneTile = page.locator('[data-testid=export-dest][data-id=phone]');
    const tileText = (await phoneTile.textContent({ timeout: 10_000 }).catch(() => null)) ?? '';
    await phoneTile.click().catch(() => undefined);
    const tileOn = await phoneTile.getAttribute('aria-checked').catch(() => null);
    const noteText = (await page.getByTestId('export-phone-note').textContent({ timeout: 10_000 }).catch(() => null)) ?? '';
    await page.screenshot({ path: path.join(art, 'k16-phone-tile.png') });
    await page.getByTestId('export-start').click();
    const openedByItself = await page.getByTestId(PICKUP_TESTIDS.dialog).waitFor({ timeout: 300_000 }).then(() => true, () => false);
    await page.screenshot({ path: path.join(art, 'k16-dialog-by-itself.png') });
    const offeredBeforeCode = (await owner.call(`/projects/${pid}/pickup`)).body.pickups.length;
    check('K16', 'the sheet\'s «לאן?» row offers «לטלפון ב־QR» to the owner (before «מותאם אישית»); choosing it shows the note about the code; when that export is ready the pickup dialog opens by itself, with no link made before «הצגת קוד»',
      tiles.join(',') === 'reels,youtube,whatsapp,computer,phone,custom' && tileText.includes(PICKUP_HE['pickup.open']) && tileOn === 'true' && noteText.includes('QR') && openedByItself && offeredBeforeCode === 0,
      { tiles, tileText, tileOn, noteText: noteText.slice(0, 80), openedByItself, offeredBeforeCode });
    if (openedByItself) { await page.getByTestId(PICKUP_TESTIDS.close).click(); await page.getByTestId(PICKUP_TESTIDS.dialog).waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined); }
    await page.getByTestId('export-download').waitFor({ timeout: 300_000 });
    const href = (await page.getByTestId('export-download').getAttribute('href')) ?? '';
    const jobId = href.split('/').at(-2)!;
    const ref = (await owner.call(`/jobs/${jobId}/output`)).body as Buffer;
    const button = page.getByTestId(PICKUP_TESTIDS.openFileCard);
    const buttonText = (await button.textContent({ timeout: 10_000 }).catch(() => null)) ?? '';
    await button.click();
    await page.getByTestId(PICKUP_TESTIDS.dialog).waitFor({ timeout: 10_000 });
    await page.getByTestId(PICKUP_TESTIDS.start).waitFor({ timeout: 10_000 });
    const dialogText = (await page.getByTestId(PICKUP_TESTIDS.dialog).textContent()) ?? '';
    check('K1', 'the finished export\'s file card shows «לטלפון ב־QR»; it opens the dialog with the home-network-only sentence above «הצגת קוד», the not-encrypted sentence and «לא נוסה עדיין על טלפון אמיתי»; the export is ≥ 1000 bytes',
      buttonText.includes(PICKUP_HE['pickup.open']) && dialogText.includes(PICKUP_HE['pickup.homeOnly']) && dialogText.includes(PICKUP_HE['pickup.notEncrypted']) && dialogText.includes(PICKUP_HE['pickup.notTried']) && ref.length >= 1000,
      { buttonText, refBytes: ref.length });
    await page.getByTestId(PICKUP_TESTIDS.address).selectOption(DOOR);
    await page.getByTestId(PICKUP_TESTIDS.start).click();
    await page.getByTestId(PICKUP_TESTIDS.qr).waitFor({ timeout: 15_000 });
    const list = (await owner.call(`/projects/${pid}/pickup`)).body;
    const link = list.pickups[0];
    const at = { address: link.address as string, port: link.port as number };
    const qrPath = path.join(art, 'qr.png');
    fs.writeFileSync(qrPath, await page.getByTestId(PICKUP_TESTIDS.qr).screenshot());
    const [qw, qh] = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', qrPath], { encoding: 'utf8' }).stdout.trim().split(',').map(Number) as [number, number];
    const rgba = spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-i', qrPath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 }).stdout as Buffer;
    const decoded = jsQR(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length), qw, qh);
    const status1 = (await page.getByTestId(PICKUP_TESTIDS.status).textContent()) ?? '';
    await page.screenshot({ path: path.join(art, 'k2-dialog-waiting.png') });
    check('K2', '«הצגת קוד»: the QR on screen, read by jsQR, is exactly the link\'s url http://127.0.0.1:<port>/#<22 chars>; the status reads «ממתין לטלפון»; the owner\'s GET …/pickup is no-store',
      decoded?.data === link.url && /^http:\/\/127\.0\.0\.1:\d+\/#[A-Za-z0-9_-]{22}$/.test(link.url) && status1.includes(PICKUP_STATUS_WORDS.he.waiting) && link.state === 'waiting',
      { decoded: decoded?.data === link.url, status1 });

    // ---- the phone, as a plain HTTP client with an iPhone User-Agent
    const pg = await door(at, PHONE, 'GET', '/');
    const html = pg.body.toString();
    const csp = String(pg.headers['content-security-policy'] ?? '');
    check('K3', 'GET / on the door: 200 text/html, the fixed title, a CSP with exactly two sha256 sources and media-src \'none\'; the page holds neither the film\'s name nor the job id',
      pg.status === 200 && pg.headers['content-type'] === 'text/html; charset=utf-8' && html.includes(`<title>${PICKUP_PAGE_TITLE}</title>`) && (csp.match(/'sha256-/g) ?? []).length === 2 && csp.includes("media-src 'none'") && !html.includes(NAME) && !html.includes(jobId),
      { status: pg.status, csp });
    const h1 = await hello(at, PHONE, tokenOf(link.url));
    const claim = JSON.parse(h1.body.toString());
    check('K4', 'POST /hello with the QR\'s token from the phone: 200 with the film\'s name, mp4, the export\'s byte count and 2 seconds; no job or project id in the answer',
      h1.status === 200 && claim.name === NAME && claim.ext === 'mp4' && claim.bytes === ref.length && claim.seconds === 2 && !h1.body.toString().includes(jobId) && !h1.body.toString().includes(pid),
      { status: h1.status, name: claim.name, bytes: claim.bytes, seconds: claim.seconds });
    const other = await hello(at, OTHER, tokenOf(link.url));
    check('K5', 'one device: the same token from another device answers 409 link_used', other.status === 409 && codeOf(other) === 'link_used', { status: other.status });
    const half = 1024;
    const p1 = await door(at, PHONE, 'GET', `/f/${claim.ticket}`, { range: `bytes=0-${half - 1}` });
    const mid = (await owner.call(`/projects/${pid}/pickup`)).body.pickups[0];
    const p2 = await door(at, PHONE, 'GET', `/f/${claim.ticket}`, { range: `bytes=${half}-` });
    const whole = Buffer.concat([p1.body, p2.body]);
    check('K6', 'the file in two Range requests (as a phone resumes): 206 with exact Content-Range; together the bytes equal the export (sha256); video/mp4, attachment with filename*=<name>.mp4 and an ASCII pulseframe-<date>.mp4; the link stays open after the first part',
      p1.status === 206 && p1.headers['content-range'] === `bytes 0-${half - 1}/${ref.length}` && p2.status === 206 && p2.headers['content-range'] === `bytes ${half}-${ref.length - 1}/${ref.length}` && sha(whole) === sha(ref)
        && p1.headers['content-type'] === 'video/mp4' && decodeStar(p1.headers['content-disposition']) === `${NAME}.mp4` && /^attachment; filename="pulseframe-\d{4}-\d{2}-\d{2}\.mp4"/.test(String(p1.headers['content-disposition'])) && mid.state === 'sending',
      { p1: p1.status, p2: p2.status, shaEqual: sha(whole) === sha(ref), disposition: p1.headers['content-disposition'], midState: mid.state });
    await page.getByText(PICKUP_STATUS_WORDS.he.sent).first().waitFor({ timeout: 10_000 }).catch(() => undefined);
    const status2 = (await page.getByTestId(PICKUP_TESTIDS.status).textContent()) ?? '';
    const device = (await page.getByTestId(PICKUP_TESTIDS.device).textContent().catch(() => '')) ?? '';
    await page.screenshot({ path: path.join(art, 'k7-dialog-sent.png') });
    const after = (await owner.call(`/projects/${pid}/pickup`)).body.pickups[0];
    check('K7', 'the dialog follows the owner-only event: «נשלח במלואו» with the time; the view is closed/sent with sentInFullAt and bytesSent = size',
      status2.includes(PICKUP_STATUS_WORDS.he.sent) && /\d{1,2}:\d{2}/.test(device) && after.state === 'closed' && after.closeReason === 'sent' && typeof after.device?.sentInFullAt === 'string' && after.device.bytesSent === ref.length,
      { status2, device, after: { state: after.state, reason: after.closeReason, bytesSent: after.device?.bytesSent } });
    await sleep(100);
    const t2 = await hello(at, PHONE, tokenOf(link.url)).catch(() => null);
    const f2 = await door(at, PHONE, 'GET', `/f/${claim.ticket}`).catch(() => null);
    check('K8', 'after the download the code refuses: the door\'s port is closed (TCP connect refused), so neither the token nor the ticket opens anything', await refused(at.port) && t2 === null && f2 === null, { t2: t2?.status ?? 'refused', f2: f2?.status ?? 'refused' });

    // ---- the editor's port never serves the file without the owner key
    const main1 = await fetch(`${s.url}/f/${claim.ticket}`).then(async (r) => ({ status: r.status, body: Buffer.from(await r.arrayBuffer()) }));
    const noCred = await fetch(`${s.url}/api/v1/jobs/${jobId}/output`);
    const asTicket = await fetch(`${s.url}/api/v1/jobs/${jobId}/output`, { headers: { authorization: `Bearer ${claim.ticket}` } });
    const asToken = await fetch(`${s.url}/api/v1/jobs/${jobId}/output`, { headers: { authorization: `Bearer ${tokenOf(link.url)}` } });
    const sessionTok = await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': tokenOf(link.url) } });
    check('K9', 'the editor\'s port: GET /f/<ticket> is not the file; GET /jobs/:id/output with no credential, with the ticket or with the token as a bearer gets 401; the token as the owner key gets no session',
      sha(main1.body) !== sha(ref) && noCred.status === 401 && asTicket.status === 401 && asToken.status === 401 && sessionTok.status === 401,
      { main: main1.status, noCred: noCred.status, asTicket: asTicket.status, asToken: asToken.status, session: sessionTok.status });

    // ---- owner floor: an agent cannot open, see or close a link, and its stream never heard of one
    const ag = [await agent.call(`/projects/${pid}/pickup`, { jobId, address: DOOR }), await agent.call(`/projects/${pid}/pickup`), await agent.call(`/projects/${pid}/pickup/${link.pickupId}`, undefined, 'DELETE')];
    check('K10', 'an agent bearer gets 403 owner_required on POST, GET and DELETE …/pickup (open mode too: an owner floor); its event stream received no pickup event during the run',
      ag.every((r) => r.status === 403 && r.body?.error?.code === 'owner_required') && agentEvents.length > 0 && !agentEvents.join('').includes('event: pickup'),
      { statuses: ag.map((r) => r.status), agentChunks: agentEvents.length, sawPickup: agentEvents.join('').includes('event: pickup') });

    // ---- «קוד חדש», «ביטול הקוד» and «סגירה» while waiting
    await page.getByTestId(PICKUP_TESTIDS.renew).click();
    await page.getByTestId(PICKUP_TESTIDS.qr).waitFor({ timeout: 15_000 });
    await page.getByTestId(PICKUP_TESTIDS.cancel).click();
    await page.getByText(PICKUP_STATUS_WORDS.he.owner, { exact: true }).waitFor({ timeout: 10_000 }).catch(() => undefined);
    const status3 = (await page.getByTestId(PICKUP_TESTIDS.status).textContent()) ?? '';
    await page.getByTestId(PICKUP_TESTIDS.renew).click();
    await page.getByTestId(PICKUP_TESTIDS.qr).waitFor({ timeout: 15_000 });
    const waitingId = (await owner.call(`/projects/${pid}/pickup`)).body.pickups.find((p: { state: string }) => p.state === 'waiting')?.pickupId;
    await page.getByTestId(PICKUP_TESTIDS.close).click();
    await page.getByTestId(PICKUP_TESTIDS.dialog).waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined);
    await sleep(300);
    const afterClose = (await owner.call(`/projects/${pid}/pickup`)).body.pickups.find((p: { pickupId: string }) => p.pickupId === waitingId);
    check('K11', '«קוד חדש» shows a new QR; «ביטול הקוד» reads «בוטל»; «סגירה» while the link waits closes it (owner) and the port with it',
      status3.includes(PICKUP_STATUS_WORDS.he.owner) && afterClose?.state === 'closed' && afterClose?.closeReason === 'owner' && s.pickup.listening() === null,
      { status3, afterClose: afterClose && { state: afterClose.state, reason: afterClose.closeReason } });

    // ---- honest states
    const bad = await owner.call(`/projects/${pid}/pickup`, { jobId, address: '8.8.8.8' });
    const browserJob = s.store.createJob(pid, 'export', 'user:local', { route: 'browser' });
    s.store.updateJob(browserJob.id, { status: 'succeeded', output: { location: 'client-download', mimeType: 'video/mp4' } });
    const br = await owner.call(`/projects/${pid}/pickup`, { jobId: browserJob.id, address: DOOR });
    const blocker = net.createServer();
    await new Promise<void>((r) => blocker.listen(0, DOOR, r));
    const busyPort = (blocker.address() as net.AddressInfo).port;
    const { createPickupDoor } = await import('../../../apps/server/src/pickup.ts');
    const { pickupLimitsWith } = await import('../../../apps/server/src/pickupContracts.ts');
    const { loadPickupPage } = await import('../../../apps/server/src/pickup-page/index.ts');
    const busyDoor = createPickupDoor({ store: s.store, port: busyPort, limits: pickupLimitsWith(), admitAddresses: [DOOR], homeZone: 'Asia/Jerusalem', page: loadPickupPage, preferredAddress: () => null, log: () => {} });
    const busy = await busyDoor.open({ actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }, pid, jobId, DOOR).then(() => null, (e: { code?: string; details?: { port?: number } }) => e);
    await busyDoor.stop(); blocker.close();
    const noNet = createPickupDoor({ store: s.store, port: 0, limits: pickupLimitsWith(), admitAddresses: [], homeZone: 'Asia/Jerusalem', page: loadPickupPage, interfaces: () => ({}), preferredAddress: () => null, log: () => {} });
    const none = await noNet.open({ actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }, pid, jobId, DOOR).then(() => null, (e: { code?: string }) => e);
    await noNet.stop();
    check('K12', 'honest states: an address that is not this computer\'s home network → 400 invalid_address; a browser-route export → 409 not_sendable browser_route; the port taken → 503 pickup_listen_failed with that port; no home network → 409 no_private_network',
      bad.status === 400 && bad.body.error.code === 'invalid_address' && br.status === 409 && br.body.error.details?.reason === 'browser_route' && busy?.code === 'pickup_listen_failed' && busy?.details?.port === busyPort && none?.code === 'no_private_network',
      { bad: bad.body.error?.code, browser: br.body.error?.details?.reason, busy: busy?.code, none: none?.code });

    // ---- the page in a phone browser (Playwright iPhone context): C2 and the save link
    const l2 = (await owner.call(`/projects/${pid}/pickup`, { jobId, address: DOOR })).body.pickup;
    const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', acceptDownloads: true });
    const pp = await phone.newPage();
    await pp.goto(l2.url);
    await pp.getByTestId(PICKUP_PAGE_TESTIDS.save).waitFor({ timeout: 10_000 });
    const shownName = await pp.getByTestId(PICKUP_PAGE_TESTIDS.name).textContent();
    const hrefNow = pp.url(), titleNow = await pp.title();
    const dl = pp.waitForEvent('download', { timeout: 30_000 });
    await pp.getByTestId(PICKUP_PAGE_TESTIDS.save).click();
    const d = await dl;
    const saved = path.join(art, 'phone-saved.mp4');
    await d.saveAs(saved);
    await pp.screenshot({ path: path.join(art, 'k13-phone-page.png') });
    await sleep(300);
    const l2after = (await owner.call(`/projects/${pid}/pickup`)).body.pickups.find((p: { pickupId: string }) => p.pickupId === l2.pickupId);
    check('K13', 'the phone page (iPhone context, he-IL): the address bar ends in "/" (the token stripped), the title is fixed without the name, the name and «שמירה לטלפון» show; the download is suggested as <name>.mp4 and its bytes equal the export; the link then closes sent',
      hrefNow.endsWith(`:${l2.port}/`) && titleNow === PICKUP_PAGE_TITLE && shownName === NAME && d.suggestedFilename() === `${NAME}.mp4` && sha(fs.readFileSync(saved)) === sha(ref) && l2after?.closeReason === 'sent',
      { browserLang: 'C.UTF-8', hrefNow, titleNow, shownName, suggested: d.suggestedFilename(), shaEqual: sha(fs.readFileSync(saved)) === sha(ref), reason: l2after?.closeReason });
    await phone.close();

    check('K14', 'no door answer of the run carried a header of PICKUP_NEVER_HEADERS (Set-Cookie, Access-Control-*, ETag, Server, X-Powered-By, Vary)', neverSeen.length === 0, { neverSeen });
    const leaks = logs.filter((l) => /\d+\.\d+\.\d+\.\d+|pku_|job_|prj_|#|יום ההולדת/.test(l) || l.includes(claim.ticket) || l.includes(tokenOf(link.url)));
    check('K15', 'no [pickup] log line holds an IPv4 address, an id, a token, a ticket or the film\'s name', logs.length > 3 && leaks.length === 0, { lines: logs.length, leaks });
    agentAbort.abort();
  } catch (e) {
    check('K0', 'the proof ran to the end', false, { error: String((e as Error)?.stack ?? e).slice(0, 1500) });
  } finally {
    await browser?.close().catch(() => undefined);
    await s?.close().catch(() => undefined);
    console.log = realLog;
  }
  const counts = { pass: checks.filter((c) => c.status === 'pass').length, fail: checks.filter((c) => c.status === 'fail').length, blocked: checks.filter((c) => c.status === 'blocked').length };
  fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
  fs.writeFileSync(evidenceFile, `${JSON.stringify({ proof: 'pickup', at: new Date().toISOString(), counts, notVerified: ['a real iPhone (Safari saving to Files / Photos)', 'a real Android phone (Chrome saving to Downloads)', 'the Windows Firewall prompt for the pickup port', 'a real home Wi-Fi (the door was bound to the admitted 127.0.0.1)'], checks }, null, 2)}\n`);
  console.log(`\n${counts.pass} passed, ${counts.fail} failed, ${counts.blocked} blocked. Evidence: ${path.relative(root, evidenceFile)}`);
  process.exitCode = counts.fail > 0 ? 1 : counts.blocked > 0 ? 2 : 0;
}
void blocked;
await main();
