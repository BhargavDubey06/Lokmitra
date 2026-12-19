// End-to-end conversation test of the bot core (offline rules, no network).
import assert from 'node:assert/strict';
import { createBot } from '../src/core/bot.js';
import { rulesClassify } from '../src/core/rules.js';

const store = { data: { seq: { M: 1000, P: 1000 }, tickets: [], sessions: {}, cpgrams: [], contacts: {} }, save() {} };
const outbox = [];
let clock = Date.parse('2026-12-18T10:00:00Z');
const OFF = '+919000000001', CIT = '+919820012345', CIT2 = '+919820099999';
const bot = createBot({ store, triage: async a => rulesClassify(a.text, a.city, a.catHint), send: async (to, r) => outbox.push({ to, ...r }), now: () => clock, config: { officerPhones: [OFF], slaHourMs: 3600e3 } });
bot.seedIfEmpty();
assert.equal(store.data.tickets.length, 24, 'seeded');

const say = async (from, m) => { const r = await bot.handle({ from, ...m }); return r; };
const last = r => r[r.length - 1];
let r;

// 1. Menu → file → Mumbai → Drainage → text → skip photo → location text → confirm → submit
r = await say(CIT, { text: 'hi', name: 'Asha Patil' });
assert.match(last(r).text, /LokMitra/); assert.equal(last(r).options.length, 4);
r = await say(CIT, { text: '1' }); assert.match(last(r).text, /Which city/);
r = await say(CIT, { text: '1' }); assert.match(last(r).text, /type of problem/);
r = await say(CIT, { optionId: 'cat:drain' }); assert.match(last(r).text, /Describe/);
r = await say(CIT, { text: 'Gutter cover is open, school children walk here every day' }); assert.match(last(r).text, /photo/);
r = await say(CIT, { text: '1' }); assert.match(last(r).text, /Where is it/);
r = await say(CIT, { text: 'Ranade Road near Dadar station' });
assert.match(last(r).text, /check your complaint/); assert.match(last(r).text, /G\/N/); assert.match(last(r).text, /Storm Water Drains/);
console.log('--- confirm card ---\n' + last(r).text + '\n');
r = await say(CIT, { text: '1' });
assert.match(last(r).text, /Complaint registered: LM-M-1015/);
const tk = bot.findTicket('LM-M-1015');
assert.equal(tk.ward, 'G/N'); assert.ok(['P1', 'P2'].includes(tk.pri), 'open manhole near school is high priority: ' + tk.pri);
assert.ok(outbox.some(o => o.to === OFF && /New P\d/.test(o.text)), 'officer alerted');
console.log('--- filed ---\n' + last(r).text + '\n');

// 2. Smart shortcut: photo + caption with a location pin in Pune, no menu
r = await say(CIT2, { text: 'कोथरूड मध्ये कचरा उचलला नाही, खूप दुर्गंधी', image: { url: '/media/x.jpg', path: '/nonexistent', mime: 'image/jpeg' } });
assert.match(r[0].text, /तक्रार/); // Marathi auto-detected
assert.match(last(r).text, /प्रकार निवडा/); // Kothrud → Pune detected, so it skips the city question
r = await say(CIT2, { text: '4' }); // garbage
assert.match(last(r).text, /कृपया तक्रार तपासा/); assert.match(last(r).text, /Kothrud-Bawdhan/); assert.match(last(r).text, /PMC · Solid Waste/);
r = await say(CIT2, { optionId: 'confirm:submit' });
assert.match(last(r).text, /LM-P-1011/);
console.log('--- Marathi photo complaint ---\n' + last(r).text + '\n');

// 3. Duplicate: a second citizen reports the same open gutter with a location pin near Dadar
const CIT3 = '+919811100000';
r = await say(CIT3, { text: 'Open gutter cover near Dadar station on Ranade road, dangerous for kids going to school' });
assert.match(last(r).text, /type of problem/); // "Dadar" → Mumbai, city question skipped
r = await say(CIT3, { optionId: 'cat:drain' }); assert.match(last(r).text, /photo/);
r = await say(CIT3, { optionId: 'skip' }); assert.match(last(r).text, /check your complaint/); // ward came from the text
r = await say(CIT3, { optionId: 'confirm:submit' });
assert.match(last(r).text, /already reported as \*LM-M-1015\*/);
assert.equal(bot.findTicket('LM-M-1015').plus, 1);
console.log('--- duplicate ---\n' + last(r).text + '\n');
assert.ok(outbox.some(o => o.to === OFF && /Another citizen reported LM-M-1015/.test(o.text)), 'officer alerted on duplicate');

// 4. Location pin flow + pin outside city
r = await say(CIT, { text: 'menu' }); r = await say(CIT, { optionId: 'menu:file' });
r = await say(CIT, { optionId: 'city:Mumbai' }); r = await say(CIT, { optionId: 'cat:roads' });
r = await say(CIT, { text: 'Huge pothole, two bikes skidded today', image: { url: '/media/p.jpg', path: '/nope', mime: 'image/jpeg' } });
assert.match(last(r).text, /Where is it/);
r = await say(CIT, { location: { lat: 28.61, lng: 77.2 } }); assert.match(last(r).text, /outside Mumbai/);
r = await say(CIT, { location: { lat: 19.1365, lng: 72.8275, label: 'Lokhandwala Circle' } });
assert.match(last(r).text, /K\/W/); assert.match(last(r).text, /Roads & Traffic/);
r = await say(CIT, { optionId: 'confirm:submit' });
const pothole = last(r).text.match(/LM-M-\d+/)[0]; assert.equal(pothole, 'LM-M-1001', 'Lokhandwala pin merges into the seeded pothole');

// 5. Track
r = await say(CIT, { text: 'status ' + pothole }); assert.match(last(r).text, /Assigned|In progress/); assert.match(last(r).text, /Timeline/);
r = await say(CIT, { optionId: 'menu:mine' }); assert.match(last(r).text, new RegExp(pothole));

// 6. Officer on WhatsApp: queue, start, resolve with photo → citizen notified and rates
r = await say(OFF, { text: 'hi' }); assert.match(last(r).text, /Officer desk/);
outbox.length = 0;
r = await say(OFF, { optionId: 'off:start:' + pothole }); assert.match(last(r).text, /In progress/);
// LM-M-1001 is already in progress in the sample data, so start is a no-op that offers Resolve
assert.ok(last(r).options.some(o => o.id === 'off:resolve:' + pothole));
r = await say(OFF, { text: 'hi' }); assert.match(last(r).text, /In progress: mark resolved/); assert.match(last(r).text, new RegExp(pothole));
r = await say(OFF, { text: 'progress' }); assert.ok(last(r).options.some(o => o.id === 'off:resolve:' + pothole));
// start a fresh one: citizen told, reply offers Resolve
r = await say(OFF, { optionId: 'off:start:LM-M-1003' }); assert.match(last(r).text, /now \*In progress\*/);
assert.ok(last(r).options.some(o => o.id === 'off:resolve:LM-M-1003') && !last(r).options.some(o => o.id.startsWith('off:start')));
// pressing Resolve then going back to the queue must NOT resolve it
r = await say(OFF, { optionId: 'off:resolve:LM-M-1003' }); r = await say(OFF, { optionId: 'off:queue', text: '📋 Back to queue' });
assert.equal(bot.findTicket('LM-M-1003').status, 'In progress');
r = await say(OFF, { optionId: 'off:resolve:' + pothole }); assert.match(last(r).text, /closure photo/);
r = await say(OFF, { text: 'Patched with cold mix', image: { url: '/media/done.jpg' } }); assert.match(last(r).text, /resolved/);
const note = outbox.find(o => o.to === CIT && /resolved/.test(o.text));
assert.ok(note && note.options.length === 6 && note.image === '/media/done.jpg');
r = await say(CIT, { text: '4' }); assert.match(last(r).text, /rated/); assert.equal(bot.findTicket(pothole).rating, 4);
r = await say(CIT, { text: 'reopen ' + pothole }); assert.match(last(r).text, /reopened/); assert.equal(bot.findTicket(pothole).status, 'Reopened');

// 7. SLA escalation: jump the clock past the deadline
outbox.length = 0;
clock += 400 * 3600e3; bot.escalate();
const esc = bot.findTicket('LM-P-1011');
assert.ok(esc.esc >= 1, 'escalated');
assert.ok(outbox.some(o => o.to === CIT2 && /escalated|पाठवली/.test(o.text)), 'citizen told about escalation');

// 8. Dashboard reassign
const c = bot.officerAction('LM-M-1015', 'reassign', { dept: 'PWD' });
assert.match(c.officer, /PWD/);
assert.ok(store.data.cpgrams.length >= 5, 'CPGRAMS mirror log written');

// 9. Language switch to Hindi
r = await say(CIT3, { optionId: 'menu:lang' }); r = await say(CIT3, { text: '3' }); assert.match(r[0].text, /हिंदी/);
console.log('All conversation tests passed ✔');

// Agency mapping
import { routeDept } from '../src/core/data.js';
assert.equal(routeDept('Mumbai', 'roads', 'G/N', 'pothole'), 'BMC');
assert.equal(routeDept('Mumbai', 'roads', 'G/N', 'crack on the flyover'), 'PWD');
assert.equal(routeDept('Pune', 'water', 'Kasba', ''), 'PMC');
assert.equal(routeDept('Mumbai', 'light', 'K/W', 'streetlight not working'), 'BMC');
assert.equal(routeDept('Mumbai', 'light', 'A', 'power cut since morning'), 'BEST');
assert.equal(routeDept('Mumbai', 'light', 'K/W', 'power cut since morning'), 'Adani Electricity');
assert.equal(routeDept('Mumbai', 'light', 'N', 'no electricity in building'), 'Tata Power');
assert.equal(routeDept('Pune', 'light', 'Kasba', 'streetlight off'), 'MSEDCL');
console.log('Agency mapping tests passed ✔');
