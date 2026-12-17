// Adaptive sectionals, modelled on how the GMAT Focus Edition works.
//
// Item response theory (three-parameter logistic model). Every question has
//   b  difficulty, taken from its score band ("645-675 level" means a test taker scoring about 660
//      overall gets it right about 60 percent of the time),
//   a  discrimination (how sharply it separates weaker from stronger test takers),
//   c  the chance of guessing it right (1/5 for five-choice questions, less for multi-part ones).
// Ability (theta) is on the same scale: theta = (total score - 505) / 100, so theta 0 is a 505
// test taker and theta 2.3 is a 735 test taker. A section score of 60-90 is 75 + 5 * theta.
//
// During the section the next question is the one that measures best at the current ability
// estimate (maximum information), picked at random from the few best so that two people at the
// same level don't get identical tests, while keeping the official mix of question types.
// The score uses the final answers (after Review & Edit), weighted by the difficulty of each
// question, and every question not reached counts as wrong, as on the real test.

export const D = 1.7;
export const SECTION_SIZE = { quant: 21, verbal: 23, di: 20 };
export const SECTION_TIME = { quant: 45 * 60, verbal: 45 * 60, di: 45 * 60 };
const A = 1.3; // discrimination used for every question

const DIFF_BAND = { easy: '505-555', medium: '605-645', hard: '645-675', '700+': '705-755' };

export function bandTheta(band) {
  const [lo, hi] = String(band).split('-').map(Number);
  return ((lo + hi) / 2 - 505) / 100;
}

export function guessRate(q) {
  switch (q.qtype) {
    case 'TPA': return 0.03;   // two columns of 5-6 options: about 1 in 30
    case 'GI': return 0.08;    // two drop-downs of 3-4 options
    case 'TA': return 0.125;   // three yes/no statements, all must be right
    case 'MSR': return Array.isArray(q.choices) ? 0.2 : 0.125;
    default: return 0.2;       // five answer choices (PS, DS, CR, RC)
  }
}

export function itemParams(q) {
  return { a: A, b: bandTheta(q.level_band || DIFF_BAND[q.difficulty] || '605-645'), c: guessRate(q) };
}

export function prob(p, theta) {
  return p.c + (1 - p.c) / (1 + Math.exp(-D * p.a * (theta - p.b)));
}

export function information(p, theta) {
  const P = prob(p, theta);
  const r = (P - p.c) / (1 - p.c);
  return (D * p.a) ** 2 * ((1 - P) / P) * r * r;
}

// Expected a posteriori estimate. responses: [{ p: {a,b,c}, correct: bool }]
const GRID = Array.from({ length: 401 }, (_, i) => -4 + i * 0.02);
export function estimate(responses, prior = { mean: 0.5, sd: 1.25 }) {
  const logp = GRID.map(t => {
    let s = -((t - prior.mean) ** 2) / (2 * prior.sd ** 2);
    for (const r of responses) { const P = prob(r.p, t); s += Math.log(r.correct ? P : 1 - P); }
    return s;
  });
  const m = Math.max(...logp);
  const w = logp.map(x => Math.exp(x - m));
  const tot = w.reduce((a, b) => a + b, 0);
  const theta = GRID.reduce((a, t, i) => a + t * w[i], 0) / tot;
  const sd = Math.sqrt(GRID.reduce((a, t, i) => a + (t - theta) ** 2 * w[i], 0) / tot);
  return { theta, se: sd };
}

export const sectionScore = theta => Math.max(60, Math.min(90, Math.round(75 + 5 * theta)));
// GMAT Focus total (205-805, always ending in 5) from the three section scores (60-90 each).
export function totalScore(q, v, di) {
  const t = 205 + (q + v + di - 180) * 20 / 3;
  return Math.max(205, Math.min(805, Math.round((t - 5) / 10) * 10 + 5));
}
// The overall score a test taker at this section level would get if all three sections were equal.
export const totalAtLevel = s => totalScore(s, s, s);
// GMAC has not published the exact conversion; this equal-weight linear mapping matches the published
// percentiles (all sections 78 -> 565, the median; all 85 -> 705, 97.5th percentile).

// Percentile ranks, from GMAC's concordance tables (August 2026, test takers July 2021 - June 2026).
// Data Insights: GMAC's table is not yet published for 2026; the figures are the earlier ones, so treat them as approximate.
const PCT = {
  quant: { 90: 100, 89: 96.6, 88: 95.4, 87: 93.4, 86: 90.9, 85: 87.8, 84: 84.6, 83: 80.1, 82: 75.3, 81: 69.8, 80: 63.9, 79: 57.3, 78: 50.2, 77: 43.4, 76: 37.7, 75: 32.6, 74: 27.6, 73: 23.4, 72: 19.9, 71: 16.6, 70: 13.8, 69: 11.4, 68: 9.1, 67: 7.2, 66: 5.4, 65: 4.1, 64: 3.1, 63: 2.4, 62: 1.8, 61: 1.4, 60: 1.0 },
  verbal: { 90: 100, 89: 99.0, 88: 98.4, 87: 97.4, 86: 95.7, 85: 92.6, 84: 87.3, 83: 81.1, 82: 72.9, 81: 64.3, 80: 54.4, 79: 46.0, 78: 37.7, 77: 29.9, 76: 23.0, 75: 18.2, 74: 14.0, 73: 10.5, 72: 7.8, 71: 5.8, 70: 4.3, 69: 3.4, 68: 2.8, 67: 2.2, 66: 1.8, 65: 1.5, 64: 1.3, 63: 1.1, 62: 0.9, 61: 0.8, 60: 0.7 },
  di: { 90: 100, 89: 100, 88: 99, 87: 99, 86: 99, 85: 98, 84: 97, 83: 95, 82: 93, 81: 89, 80: 83, 79: 76, 78: 69, 77: 62, 76: 53, 75: 47, 74: 41, 73: 35, 72: 29, 71: 25, 70: 21, 69: 17, 68: 14, 67: 12, 66: 10, 65: 8, 64: 7, 63: 6, 62: 5, 61: 4, 60: 4 },
  total: { 805: 100, 795: 100, 785: 100, 775: 100, 765: 99.9, 755: 99.8, 745: 99.6, 735: 99.4, 725: 98.9, 715: 98.6, 705: 97.5, 695: 96.9, 685: 95.1, 675: 94.0, 665: 91.2, 655: 89.6, 645: 85.6, 635: 80.9, 625: 78.2, 615: 75.4, 605: 69.4, 595: 66.3, 585: 59.9, 575: 56.7, 565: 50.4, 555: 47.4, 545: 41.7, 535: 39.1, 525: 34.0, 515: 31.6, 505: 27.3, 495: 25.4, 485: 21.7, 475: 20.1, 465: 17.1, 455: 15.7, 445: 13.2, 435: 12.1, 425: 10.2, 415: 9.3, 405: 7.7, 395: 7.0, 385: 5.8, 375: 5.2, 365: 4.3, 355: 3.9, 345: 3.1, 335: 2.8, 325: 2.2, 315: 2.0, 305: 1.5, 295: 1.3, 285: 1.0, 275: 0.9, 265: 0.7, 255: 0.6, 245: 0.4, 235: 0.4, 225: 0.3, 215: 0.3, 205: 0.2 }
};
export const percentile = (kind, score) => PCT[kind]?.[score];

// Fixed order of question types inside a section (the official mix).
function plan(section, rand) {
  if (section === 'quant') return Array(21).fill({ type: 'PS', k: 1 });
  if (section === 'verbal') {
    const CR = { type: 'CR', k: 1 };
    return [CR, CR, { type: 'RC', k: 4 }, CR, CR, { type: 'RC', k: 3 }, CR, CR, CR, { type: 'RC', k: 3 }, CR, CR, CR, { type: 'RC', k: 3 }];
  }
  const units = [
    ...Array(7).fill({ type: 'DS', k: 1 }), ...Array(3).fill({ type: 'TPA', k: 1 }),
    ...Array(3).fill({ type: 'TA', k: 1 }), ...Array(3).fill({ type: 'GI', k: 1 }),
    { type: 'MSR', k: 2 }, { type: 'MSR', k: 2 }
  ];
  for (let i = units.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [units[i], units[j]] = [units[j], units[i]]; }
  return units;
}
const GROUPED = new Set(['RC', 'MSR']);
const FALLBACK = { RC: 'CR', MSR: 'DS', TPA: 'DS', TA: 'DS', GI: 'DS', CR: 'CR', DS: 'DS', PS: 'PS' };

// Checks there are enough unseen questions of each kind for a full section.
export function poolIsEnough(section, pool) {
  const by = t => pool.filter(q => q.qtype === t);
  const groups = t => new Map(by(t).map(q => [q.stimulus_id, 0])).size;
  if (section === 'quant') return by('PS').length >= 21 + 6;
  if (section === 'verbal') return by('CR').length >= 10 + 4 && groups('RC') >= 4 + 1;
  return by('DS').length >= 7 + 3 && by('TPA').length >= 3 && by('TA').length >= 3 && by('GI').length >= 3 && groups('MSR') >= 2;
}

// pool: unseen questions for this section (with qtype, level_band, subtopic, stimulus_id).
// init: the engine's saved state from state(), to resume a section left with Save and exit.
export function createAdaptive(section, pool, { rand = Math.random, topK = 4, start = 0.5, init = null } = {}) {
  const n = SECTION_SIZE[section];
  const items = pool.map(q => ({ q, p: itemParams(q) }));
  const used = new Set(init?.used || []);
  const usedSub = new Set(init?.usedSub || []);
  const slots = init?.slots || plan(section, rand);
  let slot = init?.slot || 0;
  let served = init?.served || 0;
  const state = () => ({ slots, slot, served, used: [...used], usedSub: [...usedSub] });
  const pick = arr => arr[Math.floor(rand() * Math.min(topK, arr.length))];
  const thetaNow = history => history.length ? estimate(history.map(h => ({ p: itemParams(h.q), correct: h.correct }))).theta : start;

  function single(type, theta) {
    let cands = items.filter(x => x.q.qtype === type && !used.has(x.q.id) && !GROUPED.has(x.q.qtype));
    if (!cands.length) return null;
    // Spread sub-topics: prefer ones not yet used in this section when enough remain.
    const fresh = cands.filter(x => !usedSub.has(`${type}|${x.q.subtopic}`));
    if (fresh.length >= topK) cands = fresh;
    cands.sort((x, y) => information(y.p, theta) - information(x.p, theta));
    return [pick(cands)];
  }

  function group(type, k, theta) {
    const groups = new Map();
    items.filter(x => x.q.qtype === type && !used.has(x.q.id)).forEach(x => {
      const g = groups.get(x.q.stimulus_id) || []; g.push(x); groups.set(x.q.stimulus_id, g);
    });
    const scored = [...groups.values()].filter(g => g.length >= k).map(g => {
      const best = [...g].sort((x, y) => information(y.p, theta) - information(x.p, theta)).slice(0, k);
      return { best, info: best.reduce((s, x) => s + information(x.p, theta), 0) };
    }).sort((x, y) => y.info - x.info);
    if (!scored.length) return null;
    return pick(scored).best.sort((x, y) => x.q.id - y.q.id);
  }

  // Returns the next question(s) to show: one, or a whole passage / data set.
  function next(history) {
    if (served >= n) return [];
    const theta = thetaNow(history);
    const s = slots[slot++] || { type: FALLBACK[section === 'quant' ? 'PS' : section === 'verbal' ? 'CR' : 'DS'], k: 1 };
    const k = Math.min(s.k, n - served);
    let got = GROUPED.has(s.type) ? group(s.type, k, theta) : single(s.type, theta);
    if (!got) {
      // Not enough of this type left: fill the same number of places with the section's main type.
      got = [];
      for (let i = 0; i < k; i++) { const x = single(FALLBACK[s.type], theta); if (!x) break; got.push(x[0]); used.add(x[0].q.id); }
    }
    got.forEach(x => { used.add(x.q.id); usedSub.add(`${x.q.qtype}|${x.q.subtopic}`); });
    served += got.length;
    return got.map(x => x.q);
  }

  return { n, next, thetaNow, state };
}

// Final score from the final answers. history: [{ q, correct }] for questions shown.
// Questions not reached count as wrong answers to questions at the level reached.
export function scoreSection(section, history) {
  const n = SECTION_SIZE[section];
  const resp = history.map(h => ({ p: itemParams(h.q), correct: !!h.correct }));
  const reached = estimate(resp).theta;
  for (let i = history.length; i < n; i++) resp.push({ p: { a: A, b: reached, c: 0.2 }, correct: false });
  const { theta, se } = estimate(resp);
  const score = sectionScore(theta);
  return { theta, se, score, low: sectionScore(theta - se), high: sectionScore(theta + se), notReached: Math.max(0, n - history.length) };
}
