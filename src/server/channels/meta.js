// WhatsApp Business Cloud API (Meta). Webhook: GET/POST /webhook/meta
// Renders options as native reply buttons (up to 3) or a list message (up to 10).
import crypto from 'node:crypto';
import { saveMedia, publicUrl, renderText } from '../media.js';

const env = () => ({ token: process.env.META_ACCESS_TOKEN, phoneId: process.env.META_PHONE_NUMBER_ID, verify: process.env.META_VERIFY_TOKEN, secret: process.env.META_APP_SECRET, v: process.env.META_GRAPH_VERSION || 'v21.0' });
export const metaConfigured = () => !!(env().token && env().phoneId);
const graph = p => `https://graph.facebook.com/${env().v}/${p}`;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function verifyMetaSubscribe(q) {
  return q['hub.mode'] === 'subscribe' && env().verify && q['hub.verify_token'] === env().verify ? q['hub.challenge'] : null;
}
export function verifyMetaSignature(req) {
  if (!env().secret) return true;
  const sig = req.get('X-Hub-Signature-256') || '';
  const exp = 'sha256=' + crypto.createHmac('sha256', env().secret).update(req.rawBody || '').digest('hex');
  return sig.length === exp.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp));
}

async function download(mediaId) {
  const h = { Authorization: 'Bearer ' + env().token };
  const meta = await (await fetch(graph(mediaId), { headers: h })).json();
  const r = await fetch(meta.url, { headers: h });
  return saveMedia(Buffer.from(await r.arrayBuffer()), meta.mime_type?.split(';')[0] || 'image/jpeg');
}

/** Returns a list of normalised inbound messages from one webhook payload. */
export async function parseMeta(body) {
  const out = [];
  for (const e of body.entry || []) for (const ch of e.changes || []) {
    const v = ch.value || {};
    const names = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, c.profile?.name]));
    for (const msg of v.messages || []) {
      const m = { from: '+' + msg.from, name: names[msg.from] || null, text: '' };
      if (msg.type === 'text') m.text = msg.text.body;
      else if (msg.type === 'image') { m.text = msg.image.caption || ''; m.image = await download(msg.image.id); }
      else if (msg.type === 'location') m.location = { lat: msg.location.latitude, lng: msg.location.longitude, label: msg.location.name || msg.location.address || null };
      else if (msg.type === 'interactive') { const r = msg.interactive.button_reply || msg.interactive.list_reply; m.optionId = r?.id; m.text = r?.title || ''; }
      else if (msg.type === 'button') { m.optionId = msg.button.payload; m.text = msg.button.text; }
      else m.text = '';
      out.push(m);
    }
  }
  return out;
}

async function post(payload) {
  const r = await fetch(graph(env().phoneId + '/messages'), { method: 'POST', headers: { Authorization: 'Bearer ' + env().token, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }) });
  if (!r.ok) throw new Error('Meta ' + r.status + ' ' + (await r.text()).slice(0, 300));
}

export async function sendMeta(to, reply) {
  const toId = to.replace(/^\+/, '');
  const link = publicUrl(reply.image);
  if (link) await post({ to: toId, type: 'image', image: { link } });
  const opts = reply.options || [];
  const text = reply.text || '';
  if (!opts.length) return post({ to: toId, type: 'text', text: { body: text.slice(0, 4096), preview_url: true } });
  if (opts.length > 10) return post({ to: toId, type: 'text', text: { body: renderText(reply).slice(0, 4096) } });
  let body = text;
  if (body.length > 1024) { await post({ to: toId, type: 'text', text: { body: body.slice(0, 4096) } }); body = '👇'; }
  const useButtons = opts.length <= 3 && opts.every(o => o.title.length <= 20);
  const interactive = useButtons
    ? { type: 'button', body: { text: body }, action: { buttons: opts.map(o => ({ type: 'reply', reply: { id: o.id, title: o.title } })) } }
    : { type: 'list', body: { text: body }, action: { button: 'Choose', sections: [{ title: 'Options', rows: opts.map(o => ({ id: o.id, title: cut(o.title, 24), ...(o.title.length > 24 ? { description: cut(o.title, 72) } : {}) })) }] } };
  return post({ to: toId, type: 'interactive', interactive });
}
