// Tiny JSON-file store. Good enough for a hackathon demo; swap for Postgres/Mongo in production.
import fs from 'node:fs';
import path from 'node:path';

export function createStore(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let data = { seq: { M: 1000, P: 1000 }, tickets: [], sessions: {}, cpgrams: [], contacts: {} };
  try { data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* first run */ }
  let timer = null;
  const flush = () => { timer = null; const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); };
  return {
    get data() { return data; },
    save() { if (!timer) timer = setTimeout(flush, 200); },
    flush,
    reset() { data = { seq: { M: 1000, P: 1000 }, tickets: [], sessions: {}, cpgrams: [], contacts: {} }; flush(); }
  };
}
