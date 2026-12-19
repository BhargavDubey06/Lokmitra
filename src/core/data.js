// Reference data and rules shared by the bot, the triage engine and the dashboard.
// Taxonomy, wards, routing and scoring match the LokMitra web demo, so both tell the same story.

export const CATS = {
  roads: 'Roads & potholes', water: 'Water supply', drain: 'Drainage & sewerage',
  waste: 'Garbage & waste', light: 'Streetlights & power', health: 'Mosquitoes & public health',
  trees: 'Trees & gardens', encroach: 'Encroachment', other: 'Other'
};
export const CAT_KEYS = Object.keys(CATS);
export const CAT_EMOJI = { roads: '🛣️', water: '🚰', drain: '🕳️', waste: '🗑️', light: '💡', health: '🦟', trees: '🌳', encroach: '🚧', other: '📝' };

// [code, area names, approx. centroid lat, lng]. Centroids are approximate and only used
// to snap a shared WhatsApp pin to the nearest ward office. Production should use the
// official BMC / PMC ward boundary GeoJSON with a point-in-polygon test.
export const WARDS = {
  Mumbai: [
    ['A', 'Colaba, Fort', 18.925, 72.832], ['B', 'Dongri', 18.957, 72.836], ['C', 'Kalbadevi', 18.950, 72.826],
    ['D', 'Malabar Hill, Grant Rd', 18.960, 72.810], ['E', 'Byculla', 18.976, 72.834], ['F/S', 'Parel, Sewri', 19.000, 72.842],
    ['F/N', 'Matunga, Sion', 19.027, 72.860], ['G/S', 'Worli, Lower Parel', 19.008, 72.818], ['G/N', 'Dadar, Mahim, Dharavi', 19.027, 72.843],
    ['H/E', 'Bandra E, Santacruz E', 19.068, 72.852], ['H/W', 'Bandra W, Khar', 19.062, 72.833], ['K/E', 'Andheri E, Jogeshwari E', 19.115, 72.868],
    ['K/W', 'Andheri W, Juhu, Versova', 19.128, 72.828], ['L', 'Kurla, Saki Naka', 19.075, 72.885], ['M/E', 'Govandi, Mankhurd', 19.055, 72.925],
    ['M/W', 'Chembur', 19.060, 72.900], ['N', 'Ghatkopar, Vikhroli', 19.092, 72.912], ['S', 'Bhandup, Powai', 19.140, 72.932],
    ['T', 'Mulund', 19.175, 72.952], ['P/S', 'Goregaon', 19.162, 72.850], ['P/N', 'Malad', 19.188, 72.845],
    ['R/S', 'Kandivali', 19.206, 72.845], ['R/C', 'Borivali', 19.230, 72.856], ['R/N', 'Dahisar', 19.255, 72.862]
  ],
  Pune: [
    ['Aundh-Baner', 'Aundh, Baner, Pashan', 18.560, 73.800], ['Yerawada-Kalas', 'Yerawada, Dhanori', 18.562, 73.890],
    ['Shivajinagar', 'Shivajinagar, Deccan', 18.530, 73.845], ['Dhole Patil Rd', 'Koregaon Park', 18.535, 73.880],
    ['Nagar Rd', 'Viman Nagar, Kharadi', 18.565, 73.915], ['Kothrud-Bawdhan', 'Kothrud, Bavdhan', 18.505, 73.807],
    ['Kasba', 'Kasba, Sadashiv Peth', 18.518, 73.857], ['Bhavani Peth', 'Bhavani Peth, Nana Peth', 18.507, 73.870],
    ['Hadapsar-Mundhwa', 'Hadapsar, Magarpatta', 18.505, 73.930], ['Warje-Karvenagar', 'Warje, Karvenagar', 18.485, 73.805],
    ['Sinhagad Rd', 'Sinhagad Rd, Dhayari', 18.470, 73.825], ['Bibwewadi', 'Bibwewadi, Market Yard', 18.475, 73.865],
    ['Wanowrie-Ramtekdi', 'Wanowrie', 18.490, 73.900], ['Dhankawadi', 'Dhankawadi, Katraj', 18.460, 73.855],
    ['Kondhwa-Yewalewadi', 'Kondhwa, Undri', 18.455, 73.890]
  ]
};

// Locality / landmark → ward. English, Marathi and Hindi spellings.
export const LOC = {
  Mumbai: { 'colaba': 'A', 'fort': 'A', 'cuffe parade': 'A', 'churchgate': 'A', 'sassoon': 'A', 'cst': 'A', 'कुलाबा': 'A', 'dongri': 'B', 'masjid': 'B', 'marine lines': 'C', 'kalbadevi': 'C', 'malabar hill': 'D', 'grant road': 'D', 'tardeo': 'D', 'byculla': 'E', 'भायखळा': 'E', 'parel': 'F/S', 'lalbaug': 'F/S', 'sewri': 'F/S', 'लालबाग': 'F/S', 'परळ': 'F/S', 'matunga': 'F/N', 'sion': 'F/N', 'wadala': 'F/N', 'सायन': 'F/N', 'dadar': 'G/N', 'mahim': 'G/N', 'dharavi': 'G/N', 'shivaji park': 'G/N', 'ranade road': 'G/N', 'दादर': 'G/N', 'धारावी': 'G/N', 'worli': 'G/S', 'prabhadevi': 'G/S', 'lower parel': 'G/S', 'वरळी': 'G/S', 'bandra east': 'H/E', 'kalina': 'H/E', 'santacruz east': 'H/E', 'bandra': 'H/W', 'khar': 'H/W', 'santacruz': 'H/W', 'linking road': 'H/W', 'बांद्रा': 'H/W', 'वांद्रे': 'H/W', 'andheri east': 'K/E', 'marol': 'K/E', 'jogeshwari': 'K/E', 'andheri': 'K/W', 'lokhandwala': 'K/W', 'juhu': 'K/W', 'versova': 'K/W', 'vile parle': 'K/W', 'अंधेरी': 'K/W', 'लोखंडवाला': 'K/W', 'kurla': 'L', 'saki naka': 'L', 'chandivali': 'L', 'कुर्ला': 'L', 'chembur': 'M/W', 'चेंबूर': 'M/W', 'govandi': 'M/E', 'mankhurd': 'M/E', 'deonar': 'M/E', 'ghatkopar': 'N', 'vikhroli': 'N', 'घाटकोपर': 'N', 'powai': 'S', 'bhandup': 'S', 'kanjurmarg': 'S', 'भांडुप': 'S', 'पवई': 'S', 'mulund': 'T', 'मुलुंड': 'T', 'goregaon': 'P/S', 'गोरेगाव': 'P/S', 'malad': 'P/N', 'मालाड': 'P/N', 'kandivali': 'R/S', 'charkop': 'R/S', 'कांदिवली': 'R/S', 'borivali': 'R/C', 'बोरिवली': 'R/C', 'dahisar': 'R/N', 'दहिसर': 'R/N' },
  Pune: { 'aundh': 'Aundh-Baner', 'baner': 'Aundh-Baner', 'balewadi': 'Aundh-Baner', 'pashan': 'Aundh-Baner', 'औंध': 'Aundh-Baner', 'बाणेर': 'Aundh-Baner', 'shivajinagar': 'Shivajinagar', 'deccan': 'Shivajinagar', 'model colony': 'Shivajinagar', 'fc road': 'Shivajinagar', 'शिवाजीनगर': 'Shivajinagar', 'koregaon park': 'Dhole Patil Rd', 'dhole patil': 'Dhole Patil Rd', 'yerawada': 'Yerawada-Kalas', 'dhanori': 'Yerawada-Kalas', 'vishrantwadi': 'Yerawada-Kalas', 'येरवडा': 'Yerawada-Kalas', 'viman nagar': 'Nagar Rd', 'kharadi': 'Nagar Rd', 'kalyani nagar': 'Nagar Rd', 'wadgaon sheri': 'Nagar Rd', 'kothrud': 'Kothrud-Bawdhan', 'karve road': 'Kothrud-Bawdhan', 'bawdhan': 'Kothrud-Bawdhan', 'कोथरूड': 'Kothrud-Bawdhan', 'warje': 'Warje-Karvenagar', 'karvenagar': 'Warje-Karvenagar', 'वारजे': 'Warje-Karvenagar', 'kasba': 'Kasba', 'sadashiv peth': 'Kasba', 'shaniwar wada': 'Kasba', 'narayan peth': 'Kasba', 'कसबा': 'Kasba', 'bhavani peth': 'Bhavani Peth', 'nana peth': 'Bhavani Peth', 'hadapsar': 'Hadapsar-Mundhwa', 'mundhwa': 'Hadapsar-Mundhwa', 'magarpatta': 'Hadapsar-Mundhwa', 'हडपसर': 'Hadapsar-Mundhwa', 'wanowrie': 'Wanowrie-Ramtekdi', 'ramtekdi': 'Wanowrie-Ramtekdi', 'kondhwa': 'Kondhwa-Yewalewadi', 'undri': 'Kondhwa-Yewalewadi', 'कोंढवा': 'Kondhwa-Yewalewadi', 'bibwewadi': 'Bibwewadi', 'market yard': 'Bibwewadi', 'katraj': 'Dhankawadi', 'dhankawadi': 'Dhankawadi', 'sahakarnagar': 'Dhankawadi', 'कात्रज': 'Dhankawadi', 'sinhagad road': 'Sinhagad Rd', 'dhayari': 'Sinhagad Rd', 'vadgaon': 'Sinhagad Rd', 'सिंहगड': 'Sinhagad Rd' }
};

export const ISLAND = ['A', 'B', 'C', 'D', 'E', 'F/S', 'F/N', 'G/S', 'G/N'];
export const SLA_HOURS = { P1: 24, P2: 72, P3: 168, P4: 360 }; // demo Right to Services timelines

// Agencies a complaint can be routed to. "dept" on a ticket is the agency; "unit" is the section inside it.
export const AGENCIES = {
  BMC: 'Roads, water, sanitation, waste, streetlights (Mumbai)',
  PMC: 'Roads, water, sanitation, waste (Pune)',
  PWD: 'Roads: state highways, flyovers',
  'Adani Electricity': 'Electricity (Mumbai western suburbs)',
  BEST: 'Electricity (Mumbai island city)',
  'Tata Power': 'Electricity (Mumbai eastern suburbs)',
  MSEDCL: 'Electricity (Pune)'
};
export const DEPTS = {
  Mumbai: ['BMC', 'PWD', 'BEST', 'Adani Electricity', 'Tata Power'],
  Pune: ['PMC', 'PWD', 'MSEDCL']
};
// Mumbai power distribution by ward (demo mapping): island city → BEST, eastern suburbs → Tata Power, rest → Adani.
const EAST = ['L', 'M/E', 'M/W', 'N', 'S', 'T'];
const UNIT = { roads: 'Roads & Traffic', water: 'Water Supply', drain: 'Storm Water Drains & Sewerage', waste: 'Solid Waste Mgmt', light: 'Electrical / Streetlights', health: 'Public Health', trees: 'Garden & Tree Authority', encroach: 'Encroachment Removal', other: 'Ward Office' };

/** Routing: city + category (+ ward and text hints) → agency.
 *  Roads: BMC/PMC, or PWD for highways and flyovers · Water, sanitation, waste: BMC/PMC
 *  Electricity: Mumbai streetlights → BMC, power supply → BEST / Adani / Tata Power by ward · Pune → MSEDCL */
export function routeDept(city, cat, ward, text) {
  const t = (text || '').toLowerCase(), M = city === 'Mumbai', local = M ? 'BMC' : 'PMC';
  if (cat === 'roads') return /flyover|highway|expressway|महामार्ग|उड्डाणपूल/.test(t) ? 'PWD' : local;
  if (cat === 'light') {
    if (!M) return 'MSEDCL';
    const outage = /power cut|outage|no electricity|electricity|transformer|meter|wire|बिजली|वीज|light gone|load ?shedding/.test(t);
    if (!outage) return 'BMC';
    return ISLAND.includes(ward) ? 'BEST' : EAST.includes(ward) ? 'Tata Power' : 'Adani Electricity';
  }
  return local;
}
export const unitFor = (dept, cat) => ['BMC', 'PMC'].includes(dept) ? UNIT[cat] || UNIT.other : dept === 'PWD' ? 'Roads (state)' : 'Distribution';

// ---- Officer directory (SAMPLE DATA: names are placeholders for the demo) ----
const ROLE = { roads: 'Assistant Engineer (Roads)', water: 'Assistant Engineer (Water Works)', drain: 'Assistant Engineer (Storm Water Drains)', waste: 'Junior Overseer (Solid Waste Mgmt)', light: 'Assistant Engineer (Electrical)', health: 'Insecticide Officer', trees: 'Tree Officer', encroach: 'Designated Officer (Encroachment)', other: 'Ward Grievance Officer' };
const roleFor = (dept, cat) => ['BEST', 'Adani Electricity', 'Tata Power', 'MSEDCL'].includes(dept) ? 'Section Engineer, ' + dept : dept === 'PWD' ? 'Executive Engineer, PWD' : ROLE[cat] || ROLE.other;
const NAMES = ['S. Patil', 'R. Deshmukh', 'A. Kulkarni', 'M. Jadhav', 'P. Shinde', 'V. Pawar', 'N. More', 'K. Gaikwad', 'S. Joshi', 'R. Kale', 'D. Chavan', 'T. Bhosale', 'A. Sawant', 'P. Naik', 'G. Shaikh', 'F. Khan', 'J. D\'Souza', 'H. Mehta', 'L. Wagh', 'U. Thakur'];
const hash = s => { let h = 7; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };

export function officerFor(city, dept, ward, cat = 'other') {
  const role = roleFor(dept, cat);
  const where = city === 'Mumbai' ? 'Ward ' + ward : ward + ' ward office';
  const code = (city === 'Mumbai' ? 'BMC' : 'PMC') + '-' + ward.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() + '-' + (dept.replace(/[^A-Z]/g, '').slice(0, 4) || 'X') + '-' + cat.slice(0, 3).toUpperCase();
  return { id: code, name: NAMES[hash(dept + ward + cat) % NAMES.length], role, title: role + ', ' + where };
}
export function escalationOfficer(city, ward, level) {
  const M = city === 'Mumbai';
  return level === 1 ? (M ? 'Asst. Municipal Commissioner, Ward ' + ward : 'Asst. Commissioner, ' + ward + ' ward office')
    : (M ? 'Deputy Municipal Commissioner (Zone)' : 'Deputy Commissioner (Zone)');
}

// ---- Location ----
export function findWard(city, ...texts) {
  const keys = Object.keys(LOC[city] || {}).sort((a, b) => b.length - a.length);
  for (const tx of texts) {
    const t = (tx || '').toLowerCase();
    for (const k of keys) {
      const re = /^[a-z ]+$/.test(k) ? new RegExp('\\b' + k + '\\b') : null; // word match for Latin names
      if (re ? re.test(t) : t.includes(k)) return LOC[city][k];
    }
  }
  return null;
}
export function cityFromCoords(lat, lng) {
  if (lat > 18.85 && lat < 19.32 && lng > 72.76 && lng < 73.0) return 'Mumbai';
  if (lat > 18.38 && lat < 18.68 && lng > 73.72 && lng < 74.02) return 'Pune';
  return null;
}
function km(a, b, c, d) { const R = 6371, r = x => x * Math.PI / 180; const x = r(d - b) * Math.cos(r((a + c) / 2)), y = r(c - a); return Math.sqrt(x * x + y * y) * R; }
export function nearestWard(city, lat, lng) {
  let best = null, bd = 1e9;
  for (const [code, , la, ln] of WARDS[city] || []) { const d = km(lat, lng, la, ln); if (d < bd) { bd = d; best = code; } }
  return best;
}
export const distanceKm = km;
export function wardLabel(city, ward) {
  const w = (WARDS[city] || []).find(x => x[0] === ward);
  return city === 'Mumbai' ? `Ward ${ward}${w ? ' (' + w[1] + ')' : ''}` : `${ward} ward office`;
}

// ---- Priority ----
export function score(c) {
  const b = {
    Severity: (c.sev || 3) * 7,
    'Safety hazard': c.hazards?.length ? 20 : 0,
    'Near school or hospital': c.sites?.length ? 15 : 0,
    'People affected': { individual: 0, street: 5, locality: 10, area: 15 }[c.scope] ?? 5,
    'Repeat reports': Math.min(15, 5 * (c.plus || 0))
  };
  const s = Math.min(100, Object.values(b).reduce((a, v) => a + v, 0));
  return { score: s, pri: s >= 70 ? 'P1' : s >= 50 ? 'P2' : s >= 30 ? 'P3' : 'P4', brk: b };
}
export const PRI_LABEL = { P1: 'P1 · Critical', P2: 'P2 · High', P3: 'P3 · Medium', P4: 'P4 · Low' };

export function detectLang(t) {
  if (!/[\u0900-\u097F]/.test(t || '')) return 'English';
  return /(आहे|मध्ये|नाही|झाले|पाणी|च्या|ला |रस्त्या|झाकण|आहेत)/.test(t) ? 'Marathi' : 'Hindi';
}
