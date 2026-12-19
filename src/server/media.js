import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MEDIA_DIR = path.resolve(process.env.DATA_DIR || 'data', 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX = 8 * 1024 * 1024;

/** Save an inbound image; returns { path, url, mime } where url is served at /media/... */
export function saveMedia(buf, mime = 'image/jpeg') {
  if (!EXT[mime]) throw new Error('Unsupported media type ' + mime);
  if (buf.length > MAX) throw new Error('Image too large');
  const name = crypto.randomUUID() + '.' + EXT[mime];
  const file = path.join(MEDIA_DIR, name);
  fs.writeFileSync(file, buf);
  return { path: file, url: '/media/' + name, mime };
}
export function saveDataUrl(dataUrl) {
  const m = /^data:(image\/[a-z]+);base64,(.+)$/s.exec(dataUrl || '');
  if (!m) throw new Error('Bad image data');
  return saveMedia(Buffer.from(m[2], 'base64'), m[1]);
}
/** Absolute URL for outbound media (WhatsApp providers fetch it themselves). */
export const publicUrl = u => !u ? null : /^https?:/.test(u) ? u : process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') + u : null;

/** Plain-text rendering of a reply for channels without native buttons. */
export function renderText(reply) {
  let s = reply.text || '';
  if (reply.options?.length) s += '\n\n' + reply.options.map((o, i) => `*${i + 1}.* ${o.title}`).join('\n') + '\n_Reply with a number_';
  return s;
}
