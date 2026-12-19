// LokMitra WhatsApp bot server.
//   /webhook/twilio   Twilio WhatsApp webhook
//   /webhook/meta     WhatsApp Cloud API webhook
//   /simulator.html   two-phone WhatsApp simulator (citizen + officer) for demos without a WhatsApp account
//   /dashboard.html   officer dashboard (live)
//   /api/...          JSON API used by the simulator and dashboard
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createBot } from '../core/bot.js';
import { DEPTS, AGENCIES } from '../core/data.js';
import { createStore } from './store.js';
import { triage, aiEnabled } from './ai.js';
import { MEDIA_DIR, saveDataUrl } from './media.js';
import { twilioConfigured, verifyTwilio, parseTwilio, sendTwilio } from './channels/twilio.js';
import { metaConfigured, verifyMetaSubscribe, verifyMetaSignature, parseMeta, sendMeta } from './channels/meta.js';

// --- .env loader (no dependency) ---
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }

const PORT = +process.env.PORT || 3000;
const DEMO_OFFICER = process.env.DEMO_OFFICER_PHONE || '+919000000001';
const OFFICERS = [DEMO_OFFICER, ...(process.env.OFFICER_PHONES || '').split(',').map(s => s.trim()).filter(Boolean)];
const SLA_HOUR_MS = +process.env.SLA_HOUR_MS || 3600e3; // set to e.g. 10000 to make 1 SLA hour = 10 s for a live escalation demo
const store = createStore(path.join(process.env.DATA_DIR || path.join(root, 'data'), 'db.json'));

// --- outbound dispatch: each phone remembers the channel it last wrote from ---
const sim = { clients: new Map() }; // chat history is kept in the store so it survives a restart
function simPush(phone, msg) {
  const H = (store.data.simHist ||= {}); H[phone] = [...(H[phone] || []), msg].slice(-150); store.save();
  for (const res of sim.clients.get(phone) || []) res.write(`data: ${JSON.stringify(msg)}\n\n`);
}
async function send(phone, reply) {
  const ch = store.data.contacts[phone] || (phone === DEMO_OFFICER ? 'sim' : process.env.DEFAULT_CHANNEL || 'sim');
  if (ch === 'twilio' && twilioConfigured()) return sendTwilio(phone, reply);
  if (ch === 'meta' && metaConfigured()) return sendMeta(phone, reply);
  simPush(phone, { dir: 'in', t: Date.now(), ...reply });
}

// --- dashboard live events ---
const dashClients = new Set();
const emit = (type, id) => { for (const r of dashClients) r.write(`data: ${JSON.stringify({ type, id })}\n\n`); };

const bot = createBot({ store, triage, send, emit, config: { officerPhones: OFFICERS, slaHourMs: SLA_HOUR_MS } });
bot.seedIfEmpty();

// Process messages from one phone in order, after acking the webhook (providers expect a fast 200).
const queues = new Map();
function enqueue(m, channel) {
  store.data.contacts[m.from] = channel;
  const prev = queues.get(m.from) || Promise.resolve();
  const p = prev.then(async () => {
    const replies = await bot.handle(m);
    for (const r of replies) await send(m.from, r);
    store.save();
  }).catch(e => { console.error('[bot] error', e); send(m.from, { text: '⚠️ Something went wrong. Please send *menu* to start again.' }).catch(() => {}); });
  queues.set(m.from, p);
  return p;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: false }));
app.use('/media', express.static(MEDIA_DIR, { maxAge: '7d' }));
app.use(express.static(path.join(root, 'public')));
app.get('/', (_req, res) => res.redirect('/simulator.html'));
app.get('/health', (_req, res) => res.json({ ok: true }));

// --- Twilio ---
app.post('/webhook/twilio', async (req, res) => {
  if (!verifyTwilio(req)) return res.status(403).send('bad signature');
  res.type('text/xml').send('<Response></Response>');
  try { enqueue(await parseTwilio(req.body), 'twilio'); } catch (e) { console.error('[twilio]', e); }
});

// --- Meta WhatsApp Cloud API ---
app.get('/webhook/meta', (req, res) => { const c = verifyMetaSubscribe(req.query); c ? res.send(c) : res.sendStatus(403); });
app.post('/webhook/meta', async (req, res) => {
  if (!verifyMetaSignature(req)) return res.sendStatus(403);
  res.sendStatus(200);
  try { for (const m of await parseMeta(req.body)) enqueue(m, 'meta'); } catch (e) { console.error('[meta]', e); }
});

// --- Simulator ---
const phoneOk = p => /^\+\d{8,15}$/.test(p || '');
app.post('/api/sim/send', async (req, res) => {
  const { from, name, text, image, location, optionId, optionTitle } = req.body || {};
  if (!phoneOk(from)) return res.status(400).json({ error: 'from must look like +919876543210' });
  const m = { from, name, text: String(text || '').slice(0, 2000), optionId: optionId || null };
  try { if (image) m.image = saveDataUrl(image); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (location && isFinite(location.lat) && isFinite(location.lng)) m.location = { lat: +location.lat, lng: +location.lng, label: location.label || null };
  simPush(from, { dir: 'out', t: Date.now(), text: optionTitle || m.text, image: m.image?.url, location: m.location });
  res.json({ ok: true });
  enqueue(m, 'sim');
});
app.get('/api/sim/stream', (req, res) => {
  const phone = req.query.phone;
  if (!phoneOk(phone)) return res.sendStatus(400);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  for (const m of (store.data.simHist || {})[phone] || []) res.write(`data: ${JSON.stringify(m)}\n\n`);
  const set = sim.clients.get(phone) || new Set(); set.add(res); sim.clients.set(phone, set);
  const ping = setInterval(() => res.write(': ping\n\n'), 25e3);
  req.on('close', () => { clearInterval(ping); set.delete(res); });
});
app.post('/api/sim/clear', (req, res) => { const p = req.body?.phone; if (store.data.simHist) delete store.data.simHist[p]; delete store.data.sessions[p]; store.save(); res.json({ ok: true }); });

// --- Dashboard API ---
app.get('/api/config', (_req, res) => res.json({ ai: aiEnabled(), model: aiEnabled() ? (process.env.CLAUDE_MODEL || 'claude-opus-5-5') : null, twilio: twilioConfigured(), meta: metaConfigured(), officerPhone: DEMO_OFFICER, slaHourMs: SLA_HOUR_MS, depts: DEPTS, agencies: AGENCIES }));
app.get('/api/tickets', (_req, res) => res.json(store.data.tickets.map(bot.view)));
app.get('/api/tickets/:id', (req, res) => { const c = bot.findTicket(req.params.id); c ? res.json({ ...bot.view(c), cpgrams: bot.cpPayload(c) }) : res.sendStatus(404); });
app.post('/api/tickets/:id/action', (req, res) => {
  try { const { action, note, dept, photo } = req.body || {}; const p = photo ? saveDataUrl(photo).url : null; res.json(bot.view(bot.officerAction(req.params.id, action, { by: 'dashboard officer', note, dept, photo: p }))); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.get('/api/cpgrams', (_req, res) => res.json(store.data.cpgrams.slice(0, 30)));
app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  dashClients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25e3);
  req.on('close', () => { clearInterval(ping); dashClients.delete(res); });
});
app.post('/api/admin/reset', (req, res) => {
  if (process.env.ADMIN_TOKEN && req.get('x-admin-token') !== process.env.ADMIN_TOKEN) return res.sendStatus(403);
  store.reset(); bot.seedIfEmpty(); emit('reset'); res.json({ ok: true });
});

setInterval(() => bot.escalate(), Math.min(15e3, Math.max(2e3, SLA_HOUR_MS / 4))).unref();
process.on('SIGINT', () => { store.flush(); process.exit(0); });
process.on('SIGTERM', () => { store.flush(); process.exit(0); });

export const server = app.listen(PORT, () => {
  console.log(`LokMitra WhatsApp bot on http://localhost:${PORT}`);
  console.log(`  simulator  http://localhost:${PORT}/simulator.html`);
  console.log(`  dashboard  http://localhost:${PORT}/dashboard.html`);
  console.log(`  AI triage: ${aiEnabled() ? 'Claude (' + (process.env.CLAUDE_MODEL || 'claude-opus-5-5') + ')' : 'offline rules (set ANTHROPIC_API_KEY to enable Claude)'}`);
  console.log(`  Twilio: ${twilioConfigured() ? 'configured' : 'not configured'} · Meta Cloud API: ${metaConfigured() ? 'configured' : 'not configured'}`);
});
