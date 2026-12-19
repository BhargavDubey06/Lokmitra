// Channel-agnostic WhatsApp complaint bot.
// Channels (Twilio, Meta Cloud API, the web simulator) turn their webhooks into
//   { from, name, text, image: {url, path, mime}, location: {lat, lng, label}, optionId }
// and render the replies, which look like { text, options: [{id, title}], image }.
import {
  CATS, CAT_KEYS, CAT_EMOJI, WARDS, SLA_HOURS, PRI_LABEL, DEPTS, routeDept, unitFor, officerFor, escalationOfficer,
  findWard, cityFromCoords, nearestWard, wardLabel, score, detectLang, distanceKm
} from './data.js';
import { t, CAT_NAMES, STATUS_NAMES, LANGS } from './i18n.js';
import { SEED } from './seed.js';

const ID_RE = /\bLM-[MP]-\d{3,6}\b/i;
const GREET = new Set(['hi', 'hii', 'hello', 'hey', 'menu', 'start', 'namaste', 'namaskar', 'नमस्कार', 'नमस्ते', 'मेनू', '0', 'main menu']);
const CANCEL = new Set(['cancel', 'stop', 'रद्द', 'रद्द करा', 'रद्द करें', 'exit']);
const HELP = new Set(['help', 'मदत', 'मदद', '?']);
const OPEN = c => c.status !== 'Resolved';

export function createBot({ store, triage, send = async () => {}, now = () => Date.now(), config = {}, emit = () => {} }) {
  const hourMs = config.slaHourMs || 3600e3;
  const officerPhones = new Set(config.officerPhones || []);
  const db = () => store.data;

  // ---------- helpers ----------
  const fmtTime = ts => new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const dur = ms => { const m = Math.round(Math.abs(ms) / 60e3 * (3600e3 / hourMs)); if (m < 60) return m + ' min'; const h = Math.floor(m / 60); return h < 48 ? h + ' h ' + (m % 60) + ' m' : Math.floor(h / 24) + ' d ' + (h % 24) + ' h'; };
  const deadline = c => c.created + c.slaH * hourMs;
  const cpRef = () => 'GOVMH/E/2026/' + String(Math.floor(Math.random() * 9e6) + 1e6).padStart(7, '0');
  const catName = (lang, k) => CAT_NAMES[lang]?.[k] || CATS[k];
  const findTicket = id => db().tickets.find(x => x.id.toUpperCase() === String(id).toUpperCase());
  const session = phone => (db().sessions[phone] ||= { state: 'idle', lang: null, draft: null, opts: [], created: now() });
  const isOfficer = phone => officerPhones.has(phone);

  function slaText(c, lang = 'en') {
    if (c.status === 'Resolved') return t(lang, 'resolved_on', { t: fmtTime(c.resolvedAt) });
    const left = deadline(c) - now();
    return left >= 0 ? t(lang, 'sla_left', { t: dur(left) }) + ` (${fmtTime(deadline(c))})` : t(lang, 'sla_over', { t: dur(left) });
  }
  function view(c) {
    const left = deadline(c) - now();
    return { ...c, deadline: deadline(c), late: OPEN(c) && left < 0, slaText: slaText(c), slaPct: Math.min(100, Math.max(0, (now() - c.created) / (c.slaH * hourMs) * 100)), catName: CATS[c.cat], wardName: wardLabel(c.city, c.ward), phone: c.reporters?.[0] ? mask(c.reporters[0]) : null, reporters: undefined };
  }
  const D = c => c.unit && c.unit !== 'Distribution' ? `${c.dept} · ${c.unit}` : c.dept;
  const mask = p => String(p).replace(/^(.*)(\d{4})$/, (_, a, b) => a.replace(/\d/g, '•') + b);

  // Remember option ids so a typed "2" maps to the second option of the last menu.
  function track(phone, replies) {
    const s = session(phone);
    const last = [...replies].reverse().find(r => r.options);
    if (last) s.opts = last.options.map(o => o.id);
    else if (replies.length) s.opts = [];
    return replies;
  }
  async function push(phone, reply) {
    const s = session(phone);
    if (reply.options) s.opts = reply.options.map(o => o.id);
    store.save();
    try { await send(phone, reply); } catch (e) { console.error('[notify] failed for', mask(phone), e.message); }
  }

  // ---------- CPGRAMS adapter (mock) ----------
  function cpPayload(c) {
    return {
      registration_no: c.cp, source_system: 'LOKMITRA_WHATSAPP', state: 'Maharashtra',
      organisation: c.city === 'Mumbai' ? 'Brihanmumbai Municipal Corporation' : 'Pune Municipal Corporation',
      department: c.dept, sub_department: c.unit, category: CATS[c.cat], sub_category: c.sub, grievance_text: c.en || c.text, original_text: c.text,
      language: c.lang, location: { city: c.city, ward: c.ward, landmark: c.locality || null, lat: c.location?.lat ?? null, lng: c.location?.lng ?? null },
      priority: c.pri, priority_score: c.score, officer_role: c.officer, status: c.status, escalation_level: c.esc,
      sla_due: new Date(deadline(c)).toISOString(), duplicates_merged: c.plus, citizen_rating: c.rating ?? null, external_ref: c.id
    };
  }
  function cpLog(c, kind) {
    db().cpgrams.unshift({ t: now(), id: c.id, kind, cp: c.cp, status: c.status, payload: cpPayload(c) });
    db().cpgrams = db().cpgrams.slice(0, 60);
  }

  // ---------- ticket construction ----------
  function buildTicket(o) {
    const ward = o.ward || (o.city === 'Mumbai' ? 'G/N' : 'Kasba');
    const dept = o.dept || routeDept(o.city, o.cat, ward, (o.en || '') + ' ' + (o.text || ''));
    const off = o.central ? { id: (o.city === 'Mumbai' ? 'BMC' : 'PMC') + '-CCC', name: 'Duty officer', role: 'Central Complaint Cell', title: 'Central Complaint Cell (manual ward tagging)' } : officerFor(o.city, dept, ward, o.cat);
    const c = {
      ...o, ward, dept, unit: unitFor(dept, o.cat), body: dept, officer: off.title, officerId: off.id, officerName: off.name,
      plus: o.plus || 0, created: o.created ?? now(), esc: 0, status: o.status || 'Assigned', history: o.history || [], cp: o.cp || cpRef(), reporters: o.reporters || []
    };
    Object.assign(c, score(c));
    c.slaH = SLA_HOURS[c.pri];
    return c;
  }
  const hist = (c, ev, extra = {}) => c.history.push({ t: now(), ev, ...extra });

  function seedIfEmpty() {
    if (db().tickets.length) return;
    const n = now();
    SEED.forEach(([city, ch, text, en, cat, sub, sev, hazards, sites, scope, age, status, plus], i) => {
      const created = n - age * hourMs - i * 97e3, k = city[0];
      const c = buildTicket({ id: 'LM-' + k + '-' + (++db().seq[k]), city, channel: ch, text, en, lang: detectLang(text), cat, sub, sev, hazards, sites, scope, status, plus, created, ward: findWard(city, en, text), by: 'ai', conf: 0.9, summary: null, assignMs: 1800 + ((i * 733) % 3200), sample: true });
      c.history = [{ t: created, ev: 'Received via ' + ch }, { t: created + 3e3, ev: 'AI classified as ' + CATS[cat] + ' · ' + c.pri }, { t: created + 4e3, ev: 'Routed to ' + D(c) + ' → ' + c.officerName + ', ' + c.officer }, { t: created + 5e3, ev: 'Mirrored to CPGRAMS as ' + c.cp }];
      for (let j = 0; j < plus; j++) c.history.push({ t: created + (j + 1) * (age * hourMs / (plus + 2)), ev: 'Duplicate report merged (+1)' });
      if (status !== 'Assigned') c.history.push({ t: created + Math.min(age * 0.3, c.slaH * 0.4) * hourMs, ev: 'Work started by field team' });
      if (status === 'Resolved') { c.resolvedAt = created + Math.min(age * 0.7, c.slaH * 0.8) * hourMs; c.history.push({ t: c.resolvedAt, ev: 'Resolved: repair done, closure photo attached' }); c.rating = 4 + (i % 2); }
      c.history.sort((a, b) => a.t - b.t);
      db().tickets.push(c);
    });
    escalate(true);
    store.save();
  }

  // ---------- duplicate detection: same city, ward, category, open, < 14 days, and near or similar ----------
  const toks = s => new Set((s || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length > 3));
  const sim = (a, b) => { const A = toks(a), B = toks(b); let n = 0; A.forEach(w => B.has(w) && n++); return n / Math.max(1, Math.min(A.size, B.size)); };
  function findDup(c) {
    let best = null, bs = 0;
    for (const o of db().tickets) {
      if (!OPEN(o) || o.city !== c.city || o.ward !== c.ward || o.cat !== c.cat || now() - o.created > 14 * 24 * hourMs) continue;
      let s = sim((c.en || c.text) + ' ' + (c.locality || ''), (o.en || o.text) + ' ' + (o.locality || ''));
      if (c.locality && o.locality && c.locality.toLowerCase() === o.locality.toLowerCase()) s += 0.3;
      if (c.location && o.location) { const d = distanceKm(c.location.lat, c.location.lng, o.location.lat, o.location.lng); s += d < 0.15 ? 0.6 : d > 1 ? -0.5 : 0; }
      if (s > bs) { bs = s; best = o; }
    }
    return bs >= 0.3 ? best : null;
  }

  // ---------- menus ----------
  const menu = s => {
    s.state = 'menu'; s.draft = null;
    return [{ text: t(s.lang, 'welcome', { name: s.name ? ' ' + s.name : '' }), options: [{ id: 'menu:file', title: '📝 ' + t(s.lang, 'm_file') }, { id: 'menu:track', title: '🔎 ' + t(s.lang, 'm_track') }, { id: 'menu:mine', title: '📋 ' + t(s.lang, 'm_mine') }, { id: 'menu:lang', title: '🌐 ' + t(s.lang, 'm_lang') }] }];
  };
  const askCity = s => { s.state = 'city'; return [{ text: t(s.lang, 'ask_city'), options: [{ id: 'city:Mumbai', title: '🏙️ ' + t(s.lang, 'c_mum') }, { id: 'city:Pune', title: '🏛️ ' + t(s.lang, 'c_pun') }] }]; };
  const askCat = s => { s.state = 'cat'; return [{ text: t(s.lang, 'ask_cat'), options: [...CAT_KEYS.filter(k => k !== 'other').map(k => ({ id: 'cat:' + k, title: CAT_EMOJI[k] + ' ' + catName(s.lang, k) })), { id: 'cat:other', title: '🤖 ' + t(s.lang, 'c_unsure') }] }]; };

  // The filing flow fills a draft; next() asks for whatever is still missing.
  async function next(s, phone, pre = []) {
    const d = s.draft;
    if (!d.city) return [...pre, ...askCity(s)];
    if (!d.cat) return [...pre, ...askCat(s)];
    if (!d.text && !d.image) { s.state = 'desc'; return [...pre, { text: t(s.lang, 'ask_desc') }]; }
    if (d.image && !d.text && !d.textSkipped) { s.state = 'desc'; return [...pre, { text: t(s.lang, 'ask_desc_photo'), options: [{ id: 'skip', title: '⏭️ ' + t(s.lang, 'skip') }] }]; }
    if (!d.image && !d.photoSkipped) { s.state = 'photo'; return [...pre, { text: t(s.lang, 'ask_photo'), options: [{ id: 'skip', title: '⏭️ ' + t(s.lang, 'skip') }] }]; }
    if (!d.ward && !d.central) { s.state = 'loc'; return [...pre, { text: t(s.lang, 'ask_loc') }]; }
    return [...pre, ...await analyse(s, phone)];
  }

  async function analyse(s, phone) {
    const d = s.draft;
    await push(phone, { text: t(s.lang, 'analysing') });
    const started = now();
    const cl = await triage({ text: [d.text, d.locText].filter(Boolean).join('\n'), city: d.city, catHint: d.cat === 'other' ? null : d.cat, image: d.image });
    let cat = d.cat === 'other' ? (cl.aiCat || cl.cat) : d.cat, note = null;
    if (d.cat !== 'other' && cl.by === 'ai' && cl.aiCat && cl.aiCat !== d.cat && cl.aiCat !== 'other' && cl.conf >= 0.85 && !d.catLocked) {
      note = t(s.lang, 'cat_override', { chosen: catName(s.lang, d.cat), ai: catName(s.lang, cl.aiCat) }); cat = cl.aiCat;
    }
    if (!d.ward && !d.central) { const w = findWard(d.city, cl.locality, cl.en); if (w) d.ward = w; }
    const c = buildTicket({
      city: d.city, channel: 'WhatsApp', text: d.text || '(photo only)', en: cl.en && cl.en !== d.text ? cl.en : null, lang: cl.lang, cat, sub: cl.sub, sev: cl.sev,
      hazards: cl.hazards, sites: cl.sites, scope: cl.scope, locality: d.locText || cl.locality || '', summary: cl.summary, action: cl.action, ward: d.ward, central: d.central,
      location: d.location || null, photo: d.image?.url || null, by: cl.by, conf: cl.conf, imageCheck: cl.imageCheck || null, name: s.name || null, reporters: [phone], assignMs: now() - started
    });
    d.preview = c;
    s.state = 'confirm';
    const why = [...c.hazards, ...c.sites.map(x => 'near ' + x)].slice(0, 3).join(', ');
    const loc = (d.central ? 'Not mapped (central cell will tag the ward)' : wardLabel(c.city, c.ward)) + (c.locality ? ' · ' + c.locality : '') + (c.location ? ` · 📌 pin` : '');
    const msgs = [];
    if (note) msgs.push({ text: note });
    msgs.push({
      text: t(s.lang, 'confirm', { emoji: CAT_EMOJI[c.cat], cat: catName(s.lang, c.cat), sub: c.sub && c.sub !== CATS[c.cat] ? ' · ' + c.sub : '', loc, pri: PRI_LABEL[c.pri] + ' (' + c.score + '/100)', why: why ? '\n     ↳ ' + why : '', dept: D(c), officer: c.officerName + ', ' + c.officer, due: fmtTime(deadline(c)) + ' (' + c.slaH + ' h)', summary: c.summary || c.en || c.text }) + (c.imageCheck ? '\n📷 ' + c.imageCheck : ''),
      options: [{ id: 'confirm:submit', title: '✅ ' + t(s.lang, 'o_submit') }, { id: 'confirm:change', title: '✏️ ' + t(s.lang, 'o_change') }, { id: 'confirm:cancel', title: '❌ ' + t(s.lang, 'o_cancel') }]
    });
    return msgs;
  }

  async function submit(s, phone) {
    const c = s.draft.preview; s.draft = null; s.state = 'idle';
    const dup = findDup(c);
    if (dup) {
      dup.plus = (dup.plus || 0) + 1;
      if (!dup.reporters.includes(phone)) dup.reporters.push(phone);
      Object.assign(dup, score(dup)); dup.slaH = Math.min(dup.slaH, SLA_HOURS[dup.pri]);
      hist(dup, 'Duplicate report merged via WhatsApp (+1)' + (c.photo ? ', photo added' : ''), c.photo ? { photo: c.photo } : {});
      if (!dup.photo && c.photo) dup.photo = c.photo;
      cpLog(dup, 'status'); store.save(); emit('ticket', dup.id);
      notifyOfficer(dup, 'dup');
      return [{ text: t(s.lang, 'dup', { id: dup.id, summary: dup.summary || (dup.en || dup.text).slice(0, 60), n: dup.plus + 1, pri: PRI_LABEL[dup.pri] }) }];
    }
    const k = c.city[0];
    c.id = 'LM-' + k + '-' + (++db().seq[k]);
    c.created = now();
    c.history = [
      { t: now(), ev: 'Received via WhatsApp' + (c.photo ? ' with photo' : '') + (c.location ? ' and location pin' : '') },
      { t: now(), ev: (c.by === 'ai' ? 'AI' : 'Rules engine') + ' classified as ' + CATS[c.cat] + ' · ' + c.pri + ' (' + c.score + '/100)' },
      { t: now(), ev: 'Location mapped to ' + wardLabel(c.city, c.ward) },
      { t: now(), ev: 'Routed to ' + D(c) + ' → ' + c.officerName + ', ' + c.officer },
      { t: now(), ev: 'Mirrored to CPGRAMS as ' + c.cp }
    ];
    db().tickets.push(c);
    cpLog(c, 'create'); store.save(); emit('ticket', c.id);
    notifyOfficer(c, 'new');
    return [{ text: t(s.lang, 'filed', { id: c.id, dept: D(c), officer: c.officerName, secs: c.assignMs < 1000 ? '<1' : (c.assignMs / 1000).toFixed(1), pri: PRI_LABEL[c.pri], due: fmtTime(deadline(c)), cp: c.cp }) }];
  }

  function statusReply(lang, c) {
    const tl = c.history.slice(-5).map(h => `• ${fmtTime(h.t)}: ${h.ev}`).join('\n');
    return { text: t(lang, 'status', { id: c.id, status: STATUS_NAMES[lang]?.[c.status] || c.status, esc: c.esc ? ' · ⬆️ L' + c.esc : '', summary: c.summary || c.en || c.text, dept: D(c), officer: c.officerName + ', ' + c.officer, sla: slaText(c, lang), timeline: tl }) + (c.plus ? `\n\n👥 ${c.plus + 1} citizens reported this` : '') };
  }

  // ---------- officer side ----------
  function officerAlert(c, kind) {
    const pin = c.location ? `\n🗺️ https://maps.google.com/?q=${c.location.lat},${c.location.lng}` : '';
    const head = kind === 'new' ? `🆕 *New ${PRI_LABEL[c.pri]} complaint ${c.id}*` : kind === 'esc' ? `⬆️ *Escalated L${c.esc}: ${c.id}* (past SLA)` : kind === 'dup' ? `🔁 *Another citizen reported ${c.id}* (${c.plus + 1} reports, now ${PRI_LABEL[c.pri]})` : `🔄 *Reopened by citizen: ${c.id}*`;
    return {
      text: `${head}\n${CAT_EMOJI[c.cat]} ${CATS[c.cat]}${c.sub && c.sub !== CATS[c.cat] ? ' · ' + c.sub : ''}\n📝 ${c.summary || c.en || c.text}\n📍 ${wardLabel(c.city, c.ward)}${c.locality ? ' · ' + c.locality : ''}${pin}\n👷 ${c.officerName}, ${c.officer}\n⏱ ${slaText(c)}${c.action ? '\n💡 Suggested: ' + c.action : ''}`,
      image: c.photo || undefined,
      options: [...(c.status !== 'In progress' ? [{ id: 'off:start:' + c.id, title: '🚧 Start work' }] : []), { id: 'off:resolve:' + c.id, title: '✅ Mark resolved' }, { id: 'off:view:' + c.id, title: '📄 Details' }]
    };
  }
  function notifyOfficer(c, kind) { for (const p of officerPhones) push(p, officerAlert(c, kind)); }
  function notifyCitizens(c, key, vars = {}, extra = {}) {
    for (const p of c.reporters || []) {
      const s = session(p);
      push(p, { text: t(s.lang || 'en', key, { id: c.id, officer: c.officerName + ', ' + c.officer, dept: D(c), ...vars }), ...extra });
    }
  }

  /** Officer actions, shared by the WhatsApp officer flow and the dashboard API. */
  function officerAction(id, action, { by = 'Officer', note = '', photo = null, dept = null } = {}) {
    const c = findTicket(id);
    if (!c) throw new Error('Unknown complaint ' + id);
    if (action === 'start') {
      if (!OPEN(c)) throw new Error(id + ' is already resolved');
      c.status = 'In progress'; hist(c, 'Work started by field team (' + by + ')' + (note ? ': ' + note : ''));
      notifyCitizens(c, 'upd_started');
    } else if (action === 'resolve') {
      if (!OPEN(c)) throw new Error(id + ' is already resolved');
      c.status = 'Resolved'; c.resolvedAt = now(); if (photo) c.closePhoto = photo;
      hist(c, 'Resolved by ' + by + (note ? ': ' + note : '') + (photo ? ' (closure photo attached)' : ''), photo ? { photo } : {});
      for (const p of c.reporters || []) {
        const s = session(p), L = s.lang || 'en';
        push(p, {
          text: t(L, 'upd_resolved', { id: c.id, officer: c.officerName + ', ' + c.officer, note: note ? '\n💬 ' + note : '' }), image: photo || undefined,
          options: [1, 2, 3, 4, 5].map(r => ({ id: `rate:${c.id}:${r}`, title: '⭐'.repeat(r) + ' ' + r })).concat([{ id: 'reopen:' + c.id, title: '🔄 Not fixed, reopen' }])
        });
      }
    } else if (action === 'reassign') {
      if (!dept || dept === c.dept) throw new Error('Pick a different department');
      const old = c.dept; c.dept = dept; c.body = dept; c.unit = unitFor(dept, c.cat);
      const off = officerFor(c.city, dept, c.ward, c.cat); Object.assign(c, { officer: off.title, officerId: off.id, officerName: off.name });
      hist(c, `Reassigned from ${old} to ${dept} → ${off.name} (routing feedback saved)`);
      notifyCitizens(c, 'upd_reassigned');
    } else throw new Error('Unknown action ' + action);
    cpLog(c, 'status'); store.save(); emit('ticket', c.id);
    return c;
  }

  // Buttons that fit the ticket's current state: Assigned/Reopened → Start + Resolve, In progress → Resolve.
  const offButtons = c => !OPEN(c) ? undefined : [
    ...(c.status !== 'In progress' ? [{ id: 'off:start:' + c.id, title: '🚧 Start work' }] : []),
    { id: 'off:resolve:' + c.id, title: '✅ Mark resolved' }, { id: 'off:queue', title: '📋 Back to queue' }];
  const ST_ICON = { Assigned: '🟡', 'In progress': '🔵', Reopened: '🟠', Resolved: '🟢' };
  const line = c => `${ST_ICON[c.status] || ''} ${c.pri} *${c.id}* ${CAT_EMOJI[c.cat]} ${(c.summary || c.en || c.text).slice(0, 46)}\n      ${c.status} · ${c.ward} · ${slaText(c)}`;

  async function officerHandle(phone, s, m) {
    const text = (m.text || '').trim(), low = text.toLowerCase();
    const opt = m.optionId || '';
    const isCommand = /^(hi|hello|menu|queue|my queue|start|resolve|done|view|progress|in progress|inprogress|wip)\b/i.test(low) || ID_RE.test(text);
    let mm;
    try {
      if (s.state === 'off_resolve') {
        if (m.image || opt === 'skip' || (text && !opt && !isCommand)) {
          const id = s.ctx; s.state = 'idle';
          const c = officerAction(id, 'resolve', { by: 'officer via WhatsApp', photo: m.image?.url || null, note: opt === 'skip' ? '' : text });
          return [{ text: `✅ ${c.id} marked *resolved*. The citizen has been notified and asked for a rating.`, options: [{ id: 'off:queue', title: '📋 Back to queue' }, { id: 'off:inprog', title: '🔵 In progress list' }] }];
        }
        s.state = 'idle'; // any other command cancels the pending resolve
      }
      if (opt === 'off:inprog' || /^(progress|in progress|inprogress|wip)$/.test(low)) {
        const L = db().tickets.filter(c => c.status === 'In progress').sort((a, b) => deadline(a) - deadline(b));
        if (!L.length) return [{ text: '🔵 No complaints are *In progress* right now. Start one from the queue.', options: [{ id: 'off:queue', title: '📋 Back to queue' }] }];
        return [{
          text: `🔵 *In progress* (${L.length})\nTap one to mark it resolved.\n\n` + L.slice(0, 9).map(line).join('\n'),
          options: [...L.slice(0, 9).map(c => ({ id: 'off:resolve:' + c.id, title: `✅ Resolve ${c.id}` })), { id: 'off:queue', title: '📋 Back to queue' }]
        }];
      }
      if ((mm = opt.match(/^off:(start|resolve|view):(.+)$/)) || (mm = low.match(/^(start|resolve|view|done)\s+(lm-[mp]-\d+)/))) {
        const act = mm[1] === 'done' ? 'resolve' : mm[1], id = mm[2].toUpperCase();
        const c = findTicket(id); if (!c) return [{ text: '❌ No complaint ' + id }];
        if (act === 'view') return [{ ...statusReply('en', c), image: c.photo || undefined, options: offButtons(c) }];
        if (!OPEN(c)) return [{ text: `🟢 ${id} is already resolved.`, options: [{ id: 'off:queue', title: '📋 Back to queue' }] }];
        if (act === 'start') {
          if (c.status === 'In progress') return [{ text: `🔵 ${id} is already *In progress*. Mark it resolved when the work is done.`, options: offButtons(c) }];
          officerAction(id, 'start', { by: 'officer via WhatsApp' });
          return [{ text: `🚧 ${id} is now *In progress*. The citizen has been told.\nWhen the work is done, tap *Mark resolved* and send a closure photo.`, options: offButtons(c) }];
        }
        if (m.image) { officerAction(id, 'resolve', { by: 'officer via WhatsApp', photo: m.image.url, note: text.replace(/^(resolve|done)\s+lm-[mp]-\d+/i, '').trim() }); return [{ text: `✅ ${id} resolved with closure photo. Citizen notified.`, options: [{ id: 'off:queue', title: '📋 Back to queue' }] }]; }
        s.state = 'off_resolve'; s.ctx = id;
        return [{ text: `📷 Send a *closure photo* for ${id} (📷 button, add a caption as the resolution note), or tap *Skip photo* to resolve without one.`, options: [{ id: 'skip', title: '⏭️ Skip photo' }] }];
      }
      if (ID_RE.test(text)) { const c = findTicket(text.match(ID_RE)[0]); return c ? [{ ...statusReply('en', c), options: offButtons(c) }] : [{ text: '❌ Not found' }]; }
    } catch (e) { return [{ text: '⚠️ ' + e.message }]; }
    // default: queue. In-progress work is listed first so it can be closed, then the rest by urgency.
    s.state = 'idle';
    const open = db().tickets.filter(OPEN);
    const prog = open.filter(c => c.status === 'In progress').sort((a, b) => deadline(a) - deadline(b));
    const todo = open.filter(c => c.status !== 'In progress').sort((a, b) => ((deadline(b) < now()) - (deadline(a) < now())) || b.score - a.score);
    const late = open.filter(c => deadline(c) < now()).length;
    const q = [...prog.slice(0, 4), ...todo.slice(0, 8 - Math.min(4, prog.length))];
    return [{
      text: `👷 *Officer desk* (demo officer sees every ward)\n${open.length} open · 🔵 ${prog.length} in progress · ${late} past SLA\n\n` +
        (prog.length ? '*🔵 In progress: mark resolved when done*\n' + prog.slice(0, 4).map(line).join('\n') + '\n\n' : '') +
        '*To start*\n' + todo.slice(0, 8 - Math.min(4, prog.length)).map(line).join('\n') +
        '\n\nTap a complaint to open it. Commands: *start LM-M-1001*, *resolve LM-M-1001*, *progress*.',
      options: [...q.map(c => ({ id: 'off:view:' + c.id, title: `${ST_ICON[c.status]} ${c.pri} ${c.id}` })), { id: 'off:inprog', title: `🔵 In progress (${prog.length})` }]
    }];
  }

  // ---------- SLA watcher ----------
  function escalate(silent = false) {
    for (const c of db().tickets) {
      if (!OPEN(c)) continue;
      const d = deadline(c), n = now();
      if (c.esc < 1 && n > d) {
        c.esc = 1; const to = escalationOfficer(c.city, c.ward, 1);
        c.history.push({ t: silent ? d : n, ev: 'SLA missed. Auto-escalated to ' + to, esc: 1 });
        if (!silent) { notifyCitizens(c, 'upd_escalated', { to }); notifyOfficer(c, 'esc'); cpLog(c, 'status'); emit('ticket', c.id); }
      }
      if (c.esc < 2 && n > d + c.slaH * hourMs * 0.5) {
        c.esc = 2; const to = escalationOfficer(c.city, c.ward, 2);
        c.history.push({ t: silent ? d + c.slaH * hourMs * 0.5 : n, ev: 'Still open. Escalated to ' + to, esc: 2 });
        if (!silent) { notifyCitizens(c, 'upd_escalated', { to }); cpLog(c, 'status'); emit('ticket', c.id); }
      }
    }
    store.save();
  }

  // ---------- main entry ----------
  async function handle(m) {
    const phone = m.from;
    const s = session(phone);
    if (m.name && !s.name) s.name = String(m.name).split(' ')[0].slice(0, 20);
    let text = (m.text || '').trim();
    let opt = m.optionId || null;
    if (!opt && /^\d{1,2}$/.test(text) && s.opts[+text - 1]) opt = s.opts[+text - 1];
    if (!opt && text) { const i = (m.optionTitles || []).indexOf(text); if (i >= 0) opt = s.opts[i]; }
    if (!s.lang) s.lang = /[\u0900-\u097F]/.test(text) ? (detectLang(text) === 'Marathi' ? 'mr' : 'hi') : 'en';
    if (s.state !== 'idle' && now() - (s.last || 0) > 2 * 3600e3) { s.state = 'idle'; s.draft = null; }
    s.last = now();
    const L = s.lang, low = text.toLowerCase();

    if (isOfficer(phone)) return track(phone, await officerHandle(phone, s, { ...m, optionId: opt }));

    // Global intents
    let mm;
    if ((mm = (opt || '').match(/^rate:(.+):(\d)$/)) || (s.state === 'rate' && /^[1-5]$/.test(text) && (mm = [, s.ctx, text]))) {
      const c = findTicket(mm[1]); s.state = 'idle';
      if (c) { c.rating = +mm[2]; hist(c, 'Citizen rated the resolution ' + mm[2] + '/5'); cpLog(c, 'feedback'); store.save(); emit('ticket', c.id); }
      return track(phone, [{ text: t(L, 'thanks_rating', { id: mm[1], r: mm[2] }) }]);
    }
    if ((mm = (opt || '').match(/^reopen:(.+)$/)) || (/^reopen\b/i.test(text) && (mm = [, (text.match(ID_RE) || [])[0] || [...db().tickets].reverse().find(x => x.status === 'Resolved' && x.reporters?.includes(phone))?.id]))) {
      const c = mm[1] && findTicket(mm[1]);
      if (c && c.status === 'Resolved') {
        c.status = 'Reopened'; c.resolvedAt = null; c.created = now(); c.esc = 0; c.slaH = Math.max(24, Math.round(c.slaH / 2));
        hist(c, 'Reopened by citizen: problem not fixed. New SLA ' + c.slaH + ' h'); cpLog(c, 'status'); store.save(); emit('ticket', c.id);
        notifyOfficer(c, 'reopen');
        s.state = 'idle';
        return track(phone, [{ text: t(L, 'reopened', { id: c.id, officer: c.officerName + ', ' + c.officer }) }]);
      }
    }
    if (GREET.has(low)) return track(phone, menu(s));
    if (CANCEL.has(low)) { s.state = 'idle'; s.draft = null; return track(phone, [{ text: t(L, 'cancelled') }]); }
    if (HELP.has(low)) return track(phone, [{ text: t(L, 'help') }]);
    if (opt?.startsWith('lang:')) { s.lang = opt.slice(5); s.state = 'idle'; return track(phone, [{ text: t(s.lang, 'lang_set') }, ...menu(s)]); }
    if (opt?.startsWith('menu:')) {
      const k = opt.slice(5);
      if (k === 'file') { s.draft = {}; return track(phone, await next(s, phone)); }
      if (k === 'track') { s.state = 'track'; return track(phone, [{ text: t(L, 'ask_track') }]); }
      if (k === 'lang') { s.state = 'lang'; return track(phone, [{ text: t(L, 'lang_pick'), options: Object.entries(LANGS).map(([k2, v]) => ({ id: 'lang:' + k2, title: v })) }]); }
      if (k === 'mine') {
        const mine = db().tickets.filter(c => c.reporters?.includes(phone)).slice(-10).reverse();
        s.state = 'idle';
        if (!mine.length) return track(phone, [{ text: t(L, 'mine_none') }, ...menu(s)]);
        return track(phone, [{ text: t(L, 'mine', { list: mine.map(c => `• *${c.id}* ${CAT_EMOJI[c.cat]} ${STATUS_NAMES[L]?.[c.status] || c.status} · ${(c.summary || c.text).slice(0, 40)}`).join('\n') }), options: mine.slice(0, 10).map(c => ({ id: 'view:' + c.id, title: c.id })) }]);
      }
    }
    if ((mm = (opt || '').match(/^view:(.+)$/))) { const c = findTicket(mm[1]); if (c) return track(phone, [statusReply(L, c)]); }
    if (ID_RE.test(text) && s.state !== 'desc') {
      const id = text.match(ID_RE)[0].toUpperCase(), c = findTicket(id);
      s.state = 'idle';
      return track(phone, [c ? statusReply(L, c) : { text: t(L, 'not_found', { id }) }]);
    }

    const d = s.draft;
    switch (s.state) {
      case 'city': {
        if (m.location) { const city = cityFromCoords(m.location.lat, m.location.lng); if (city) { d.city = city; setPin(d, m.location); return track(phone, await next(s, phone)); } }
        const city = opt?.startsWith('city:') ? opt.slice(5) : /mumbai|bombay|bmc|मुंबई/i.test(text) ? 'Mumbai' : /pune|pmc|पुणे/i.test(text) ? 'Pune' : null;
        if (!city) return track(phone, [{ text: t(L, 'invalid') }, ...askCity(s)]);
        d.city = city; if (d.ward && !WARDS[city].some(w => w[0] === d.ward)) d.ward = null;
        return track(phone, await next(s, phone));
      }
      case 'cat': {
        const cat = opt?.startsWith('cat:') ? opt.slice(4) : null;
        if (!cat || !CATS[cat]) {
          if (text.length > 15 || m.image) { d.cat = 'other'; absorb(d, m); return track(phone, await next(s, phone)); } // user skipped ahead and described it
          return track(phone, [{ text: t(L, 'invalid') }, ...askCat(s)]);
        }
        d.cat = cat; d.catLocked = !!d.changing; d.changing = false;
        return track(phone, await next(s, phone));
      }
      case 'desc': {
        if (opt === 'skip') { d.textSkipped = true; return track(phone, await next(s, phone)); }
        if (!text && !m.image && !m.location) return track(phone, [{ text: t(L, 'ask_desc') }]);
        absorb(d, m);
        return track(phone, await next(s, phone));
      }
      case 'photo': {
        if (opt === 'skip' || /^(skip|no|nahi|नाही|नहीं|वगळा|छोड़ें)$/i.test(text)) { d.photoSkipped = true; return track(phone, await next(s, phone)); }
        if (!m.image && !text && !m.location) return track(phone, [{ text: t(L, 'ask_photo'), options: [{ id: 'skip', title: '⏭️ ' + t(L, 'skip') }] }]);
        if (!m.image) d.photoSkipped = true;
        absorb(d, m);
        return track(phone, await next(s, phone));
      }
      case 'loc': {
        if (m.location) {
          const city = cityFromCoords(m.location.lat, m.location.lng);
          if (!city) return track(phone, [{ text: t(L, 'loc_outside', { city: d.city }) }]);
          const pre = [];
          if (city !== d.city) { d.city = city; pre.push({ text: t(L, 'loc_city_switch', { city }) }); }
          setPin(d, m.location);
          return track(phone, await next(s, phone, pre));
        }
        if (!text) return track(phone, [{ text: t(L, 'ask_loc') }]);
        const ward = findWard(d.city, text);
        if (ward) { d.ward = ward; d.locText = text; return track(phone, await next(s, phone)); }
        d.locTries = (d.locTries || 0) + 1;
        if (d.locTries >= 2) { d.central = true; d.locText = text; return track(phone, await next(s, phone)); }
        const ex = d.city === 'Mumbai' ? '_Dadar_, _Andheri West_, _Kurla_' : '_Kothrud_, _Hadapsar_, _Baner_';
        return track(phone, [{ text: t(L, 'loc_unknown', { q: text.slice(0, 40), city: d.city, ex }) }]);
      }
      case 'confirm': {
        if (opt === 'confirm:submit' || /^(yes|ok|submit|हो|हाँ|हां)$/i.test(text)) return track(phone, await submit(s, phone));
        if (opt === 'confirm:change') { d.cat = null; d.changing = true; d.preview = null; return track(phone, askCat(s)); }
        if (opt === 'confirm:cancel') { s.state = 'idle'; s.draft = null; return track(phone, [{ text: t(L, 'cancelled') }]); }
        return track(phone, [{ text: t(L, 'invalid') }, ...await analyse(s, phone)]);
      }
      case 'track':
        return track(phone, [{ text: t(L, 'not_found', { id: text.slice(0, 20) || '?' }) }]);
      case 'lang': case 'menu': case 'rate':
        if (s.state !== 'menu' || (!text && !m.image)) return track(phone, [{ text: t(L, 'invalid') }, ...menu(s)]);
      // fall through: in the menu, a free-text complaint starts filing
      default: {
        // Idle: a photo, a pin or a real sentence is treated as a new complaint (smart shortcut).
        if (m.image || m.location || text.split(/\s+/).length >= 4) {
          s.draft = {};
          absorb(s.draft, m);
          if (m.location) { const city = cityFromCoords(m.location.lat, m.location.lng); if (city) { s.draft.city = city; setPin(s.draft, m.location); } }
          if (!s.draft.city && text) { const g = /mumbai|bombay|मुंबई/i.test(text) ? 'Mumbai' : /pune|पुणे/i.test(text) ? 'Pune' : null; if (g) s.draft.city = g; else { for (const c of ['Mumbai', 'Pune']) if (findWard(c, text)) { s.draft.city = c; break; } } }
          if (s.draft.city && text) { const w = findWard(s.draft.city, text); if (w) { s.draft.ward = w; } }
          return track(phone, await next(s, phone, [{ text: t(L, 'shortcut') }]));
        }
        return track(phone, menu(s));
      }
    }
  }
  function absorb(d, m) {
    const text = (m.text || '').trim();
    if (m.image) d.image = m.image;
    if (text) d.text = d.text ? d.text + '\n' + text : text;
    if (m.location && d.city && cityFromCoords(m.location.lat, m.location.lng) === d.city) setPin(d, m.location);
  }
  function setPin(d, loc) {
    d.location = { lat: +loc.lat, lng: +loc.lng, label: loc.label || null };
    d.ward = nearestWard(d.city, +loc.lat, +loc.lng);
    if (loc.label) d.locText = loc.label;
  }

  return { handle, officerAction, escalate, seedIfEmpty, view, cpPayload, findTicket, deadline, DEPTS };
}
