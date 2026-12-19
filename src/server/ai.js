// AI triage with Claude (vision + structured JSON output). Falls back to the offline rules
// engine when no credentials are set, when the call fails or times out, or on a refusal.
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod/v4';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { CATS, CAT_KEYS } from '../core/data.js';
import { rulesClassify } from '../core/rules.js';

const Triage = z.object({
  lang: z.enum(['Marathi', 'Hindi', 'English', 'Mixed']),
  en: z.string().describe('Faithful English translation; same text if already English'),
  cat: z.enum(CAT_KEYS),
  sub: z.string().describe('Short subcategory, 2-4 words'),
  sev: z.number().describe('Integer 1-5; 5 = immediate danger to life'),
  hazards: z.array(z.string()),
  sites: z.array(z.enum(['school', 'hospital', 'railway station'])),
  scope: z.enum(['individual', 'street', 'locality', 'area']),
  locality: z.string().describe('Neighbourhood, road or landmark named, in English; empty if none'),
  summary: z.string().describe('One-line English summary for an officer, under 15 words'),
  action: z.string().describe('One-line recommended first action for the field team'),
  conf: z.number().describe('0-1 confidence in the category'),
  image_check: z.string().describe('If a photo is attached: one short line on what it shows and whether it matches the text. Empty if no photo.')
});

const hasCreds = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
let client = null;
const model = () => process.env.CLAUDE_MODEL || 'claude-opus-5-5';
export const aiEnabled = () => hasCreds() && process.env.AI_DISABLED !== '1';

export async function triage({ text = '', city = 'Mumbai', catHint = null, image = null }) {
  const fallback = () => rulesClassify(text, city, catHint);
  if (!aiEnabled()) return fallback();
  client ||= new Anthropic({ timeout: 25_000, maxRetries: 1 });
  const content = [];
  if (image?.path) {
    try {
      const mime = /png|webp|gif/.test(image.mime || '') ? image.mime : 'image/jpeg';
      content.push({ type: 'image', source: { type: 'base64', media_type: mime, data: fs.readFileSync(image.path).toString('base64') } });
    } catch (e) { console.warn('[ai] could not read image', e.message); }
  }
  content.push({
    type: 'text',
    text: `You are the triage engine of a municipal grievance system for ${city}, Maharashtra, India (${city === 'Mumbai' ? 'BMC' : 'PMC'}), receiving complaints on WhatsApp.
Read the citizen complaint (Marathi, Hindi, English or mixed)${content.length ? ' and the attached photo' : ''} and fill in the fields.
Categories: ${CAT_KEYS.map(k => `${k} = ${CATS[k]}`).join('; ')}. (drain covers drains, sewage, manholes and waterlogging; light covers streetlights and power supply; health covers mosquitoes, disease and rodents; encroach covers illegal stalls, construction and hoardings.)
${catHint ? `The citizen picked the category "${catHint}". Keep it unless the text or photo clearly shows a different problem.` : 'The citizen did not pick a category.'}
Hazards are short labels such as "open manhole", "live wire", "accident risk", "sewage overflow", "flooding", "disease outbreak", "road blocked", "women safety". Only list sites the complaint mentions.
Complaint: """${(text || '(no text, photo only)').replace(/"""/g, '')}"""`
  });
  try {
    const res = await client.messages.parse({
      model: model(), max_tokens: 2000,
      output_config: { effort: 'low', format: zodOutputFormat(Triage) },
      messages: [{ role: 'user', content }]
    });
    if (res.stop_reason === 'refusal' || !res.parsed_output) throw new Error('no structured output (' + res.stop_reason + ')');
    const r = res.parsed_output;
    return {
      lang: r.lang, en: r.en || null, cat: r.cat, aiCat: r.cat, sub: r.sub || CATS[r.cat], sev: Math.max(1, Math.min(5, Math.round(+r.sev || 3))),
      hazards: r.hazards.slice(0, 4), sites: r.sites.slice(0, 3), scope: r.scope, locality: r.locality || '', summary: r.summary || '', action: r.action || '',
      conf: Math.max(0, Math.min(1, +r.conf || 0.8)), imageCheck: r.image_check || null, by: 'ai'
    };
  } catch (e) {
    console.warn('[ai] triage failed, using rules:', e.message);
    return fallback();
  }
}
