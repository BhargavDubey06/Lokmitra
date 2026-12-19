// Offline triage: multilingual keyword rules. Used when no AI key is configured,
// when the AI call fails, and as a cross-check.
import { CATS, LOC, detectLang } from './data.js';

const KW = {
  roads: ['pothole', 'road', 'khadda', 'speed breaker', 'footpath broken', 'crater', 'खड्डा', 'खड्डे', 'गड्ढा', 'गड्ढे', 'सड़क', 'रस्ता', 'रस्त्या'],
  water: ['water supply', 'no water', 'pipeline', 'pipe', 'leak', 'tanker', 'tap', 'pressure', 'contaminated water', 'पाणी नाही', 'पाण्याची', 'पानी', 'नळ', 'पाइपलाइन'],
  drain: ['drain', 'gutter', 'sewage', 'manhole', 'waterlog', 'overflow', 'nala', 'गटार', 'गटर', 'नाला', 'झाकण', 'ढक्कन', 'तुंबले', 'साचले'],
  waste: ['garbage', 'kachra', 'waste', 'dustbin', 'trash', 'dump', 'debris', 'कचरा', 'कूड़ा', 'कचरे'],
  light: ['streetlight', 'street light', 'power cut', 'electricity', 'outage', 'light', 'pole', 'दिवे', 'दिवा', 'बिजली', 'वीज', 'लाइट'],
  health: ['mosquito', 'dengue', 'malaria', 'fogging', 'stagnant', 'rats', 'मच्छर', 'डास', 'डेंग्यू'],
  trees: ['tree', 'branch', 'झाड', 'फांदी', 'पेड़', 'डाल'],
  encroach: ['illegal', 'encroach', 'hawker', 'stall', 'hoarding', 'अनधिकृत', 'अतिक्रमण', 'फेरीवाले']
};
const HZ = [['accident risk', /accident|fell|skid|पडला|पडले|गिर गया|अपघात|दुर्घटना/], ['open manhole', /manhole|cover (is )?(open|missing|broken)|open (gutter|drain|cover)|uncovered|ढक्कन|झाकण/], ['live wire', /wire|तार|current|shock/], ['sewage overflow', /sewage|overflow|सांडपाणी/], ['flooding', /flood|waterlog|साचले|पानी भर/], ['disease outbreak', /dengue|malaria|डेंग्यू|cholera/], ['road blocked', /blocked|fallen|रस्ता बंद|पडले आहे/], ['women safety', /women|महिला|unsafe|असुरक्षित/]];
const SITES = [['school', /school|शाळ|स्कूल/], ['hospital', /hospital|रुग्णालय|अस्पताल|हॉस्पिटल|clinic/], ['railway station', /station|स्टेशन|स्थानक/]];

const clip = (s, n) => s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n) > n * 0.6 ? s.lastIndexOf(' ', n) : n) + '…';

export function rulesClassify(text = '', city = 'Mumbai', catHint = null) {
  const t = text.toLowerCase();
  let best = 'other', bs = 0;
  for (const [k, ws] of Object.entries(KW)) {
    const s = ws.reduce((a, w) => a + (t.includes(w) ? w.length : 0), 0);
    if (s > bs) { bs = s; best = k; }
  }
  const cat = catHint && catHint !== 'other' ? catHint : best;
  const hazards = HZ.filter(h => h[1].test(t)).map(h => h[0]);
  const sites = SITES.filter(s => s[1].test(t)).map(s => s[0]);
  const scope = /all along|whole|entire|पूर्ण|पूरे/.test(t) ? 'area' : /society|building|colony|area|locality|परिसर|इमारत|सोसायटी/.test(t) ? 'locality' : 'street';
  const keys = Object.keys(LOC[city] || {}).sort((a, b) => b.length - a.length);
  const locality = keys.find(k => t.includes(k)) || '';
  return {
    lang: detectLang(text), en: null, cat, sub: CATS[cat], sev: Math.min(5, 2 + hazards.length + (sites.length ? 1 : 0)),
    hazards, sites, scope, locality, summary: clip(text.replace(/\s+/g, ' '), 100) || CATS[cat], action: '',
    conf: bs ? 0.6 : 0.3, aiCat: best, by: 'rules'
  };
}
