// Twilio WhatsApp (Sandbox or a registered sender). Inbound webhook: POST /webhook/twilio
import crypto from 'node:crypto';
import { saveMedia, publicUrl, renderText } from '../media.js';

const env = () => ({ sid: process.env.TWILIO_ACCOUNT_SID, token: process.env.TWILIO_AUTH_TOKEN, from: process.env.TWILIO_WHATSAPP_FROM || 'whatsapp:+14155238886' });
export const twilioConfigured = () => !!(env().sid && env().token);
const auth = () => 'Basic ' + Buffer.from(env().sid + ':' + env().token).toString('base64');

export function verifyTwilio(req) {
  const { token } = env();
  if (!token || !process.env.PUBLIC_URL || process.env.TWILIO_VALIDATE === '0') return true;
  const url = process.env.PUBLIC_URL.replace(/\/$/, '') + req.originalUrl;
  const data = Object.keys(req.body).sort().reduce((a, k) => a + k + req.body[k], url);
  const expected = crypto.createHmac('sha1', token).update(Buffer.from(data, 'utf-8')).digest('base64');
  const got = req.get('X-Twilio-Signature') || '';
  return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

export async function parseTwilio(body) {
  const from = String(body.From || '').replace(/^whatsapp:/, '');
  const m = { from, name: body.ProfileName || null, text: body.Body || '' };
  if (body.Latitude && body.Longitude) m.location = { lat: +body.Latitude, lng: +body.Longitude, label: body.Label || body.Address || null };
  if (+body.NumMedia > 0 && /^image\//.test(body.MediaContentType0 || '')) {
    const r = await fetch(body.MediaUrl0, { headers: { Authorization: auth() } });
    if (r.ok) m.image = saveMedia(Buffer.from(await r.arrayBuffer()), body.MediaContentType0);
  }
  if (body.ButtonPayload) m.optionId = body.ButtonPayload;
  return m;
}

export async function sendTwilio(to, reply) {
  const { sid, from } = env();
  const form = new URLSearchParams({ From: from, To: 'whatsapp:' + to, Body: renderText(reply).slice(0, 1600) });
  const media = publicUrl(reply.image);
  if (media) form.append('MediaUrl', media);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: 'POST', headers: { Authorization: auth(), 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  if (!r.ok) throw new Error('Twilio ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
