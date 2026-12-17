import { sb, must } from './db.js';
import { startExam } from './exam.js';
import { questionBody, wireBody, isCorrect, answerText, esc, stripTags, LETTERS } from './render.js';
import { createAdaptive, poolIsEnough, SECTION_SIZE, SECTION_TIME, totalScore, totalAtLevel, percentile } from './adaptive.js';

const app = document.getElementById('app');
let session = null;
let profile = null;

const TYPES = {
  quant: [['PS', 'Problem Solving']],
  verbal: [['CR', 'Critical Reasoning'], ['RC', 'Reading Comprehension']],
  di: [['DS', 'Data Sufficiency'], ['MSR', 'Multi-Source Reasoning'], ['TA', 'Table Analysis'], ['GI', 'Graphics Interpretation'], ['TPA', 'Two-Part Analysis']]
};
const SEC_LABEL = { quant: 'Quant', verbal: 'Verbal', di: 'Data Insights' };
const SEC_PACE = { quant: 45 * 60 / 21, verbal: 45 * 60 / 23, di: 45 * 60 / 20 };
const REVIEW_GAPS = [1, 3, 7, 14, 30];
const REASONS = [['concept', 'Concept gap'], ['careless', 'Careless'], ['timing', 'Timing'], ['misread', 'Misread'], ['guess', 'Guessed'], ['other', 'Other']];

// ---------- helpers ----------
const fmtSec = s => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const levelTag = q => q.level_band ? `<span class="lvl">${esc(q.level_band)} level</span>` : esc(q.difficulty || '');

function shell(active, inner) {
  const nav = [['today', 'Today'], ['quant', 'Quant'], ['verbal', 'Verbal'], ['di', 'Data Insights'], ['practice', 'Practice'], ['errors', 'Error Log'], ['analytics', 'Analytics'], ['mine', 'My questions'], ['profile', 'Profile']];
  app.innerHTML = `<div class="hub">
    <header class="hub-head"><a class="brand" href="#/today">GMAT <b>Prep Hub</b></a>
      <nav>${nav.map(([k, l]) => `<a href="#/${k}" class="${active === k ? 'active' : ''}"${active === k ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
      <div class="who"><span class="avatar" aria-hidden="true">${esc((profile?.display_name || '?').trim().charAt(0).toUpperCase())}</span>${esc(profile?.display_name || '')} <button class="link signout" type="button">Sign out</button></div></header>
    <main class="hub-main">${inner}</main></div>`;
  app.querySelector('.signout').addEventListener('click', async () => { await sb.auth.signOut(); location.hash = '#/login'; });
  return app.querySelector('.hub-main');
}

function bar(value, max = 100, cls = '') {
  return `<div class="bar ${cls}"><span style="width:${Math.min(100, max ? 100 * value / max : 0)}%"></span></div>`;
}

function flash(main, msg, kind = 'ok') {
  const d = document.createElement('div');
  d.className = `flash ${kind}`; d.textContent = msg;
  main.prepend(d); setTimeout(() => d.remove(), 3500);
}

// Reads every row of a query, 1,000 at a time (the API returns at most 1,000 rows per request).
async function fetchAll(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await must(build().range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

// What this account has already been shown in any test: question ids, and the passages or
// data sets (stimuli) those questions belonged to.
// Questions in a test left with Save and exit are held for that test too, so resuming never repeats one
// elsewhere; pass that set's id as exceptSetId when resuming it.
async function seenSoFar(exceptSetId = null) {
  const [rows, drafts] = await Promise.all([
    fetchAll(() => sb.from('responses').select('question_id,correct,question:questions(stimulus_id)').order('id')),
    must(sb.from('attempt_drafts').select('set_id,question_ids'))
  ]);
  const ids = new Set(rows.map(r => r.question_id));
  const stims = new Set(rows.map(r => r.question?.stimulus_id).filter(Boolean));
  const held = drafts.filter(dr => dr.set_id !== exceptSetId).flatMap(dr => dr.question_ids);
  if (held.length) {
    const hq = await must(sb.from('questions').select('id,stimulus_id').in('id', held));
    hq.forEach(q => { ids.add(q.id); if (q.stimulus_id) stims.add(q.stimulus_id); });
  }
  return { ids, stims };
}

// No repeats: drop any question already seen, and any question whose passage or data set was already shown.
function unseenOnly(qs, seen) {
  return qs.filter(q => !seen.ids.has(q.id) && !(q.stimulus_id && seen.stims.has(q.stimulus_id)));
}

async function loadQuestions(ids) {
  if (!ids.length) return [];
  const qs = await must(sb.from('questions').select('*').in('id', ids));
  const stimIds = [...new Set(qs.map(q => q.stimulus_id).filter(Boolean))];
  const stims = stimIds.length ? await must(sb.from('stimuli').select('*').in('id', stimIds)) : [];
  const byId = Object.fromEntries(stims.map(s => [s.id, s]));
  const qById = Object.fromEntries(qs.map(q => [q.id, { ...q, stim: q.stimulus_id ? byId[q.stimulus_id] : null }]));
  return ids.map(id => qById[id]).filter(Boolean);
}

// ---------- views ----------
// Accounts are created by the site owner; each username maps to an internal sign-in address.
const usernameToEmail = u => `${u.trim().toLowerCase()}@users.gmat-prep-hub.app`;

// Sign-in backdrop: a faint answer sheet (A–E bubbles, a few filled) crossed by the 205–805 score scale. Decorative only.
function loginBackdrop() {
  const bands = [[205, 555, 'Easy'], [555, 645, 'Medium'], [645, 705, 'Hard'], [705, 805, '700+']];
  let sheet = '';
  for (let n = 1; n <= 200; n++) {
    const on = n % 3 === 0 ? (n * 7 + 3) % 5 : -1;
    sheet += `<div class="lb-q"><b>${n}</b>${'ABCDE'.split('').map((L, i) => `<i${i === on ? ' class="on"' : ''}>${L}</i>`).join('')}</div>`;
  }
  return `<div class="lb" aria-hidden="true"><div class="lb-sheet">${sheet}</div>
    <div class="lb-track"><div class="lb-ends"><span>205</span><span>805</span></div>
      <div class="lb-scale">${bands.map(([a, b, l]) => `<span style="left:${(a - 205) / 6}%;width:${(b - a) / 6}%"><i>${l}</i></span>`).join('')}<div class="lb-fill"></div></div></div></div>`;
}

function viewLogin() {
  app.innerHTML = `<div class="login">${loginBackdrop()}<div class="login-card">
    <h1>GMAT Prep Hub</h1>
    <p class="login-sub">Sign in to continue your practice.</p>
    <form class="login-form">
      <label>Username<input name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>
      <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
      <button class="btn primary" type="submit">Sign in</button>
      <p class="msg" role="status"></p>
    </form>
    <p class="muted small-note">Accounts are set up by the site owner.</p></div></div>`;
  const form = app.querySelector('.login-form');
  form.username.focus();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form); const msg = form.querySelector('.msg');
    const btn = form.querySelector('button[type=submit]');
    msg.textContent = 'Signing in…'; btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: usernameToEmail(fd.get('username')), password: fd.get('password') });
    btn.disabled = false;
    if (error) { msg.textContent = /invalid/i.test(error.message) ? 'Wrong username or password.' : error.message; return; }
    if (location.hash === '#/today') route(); else location.hash = '#/today';
  });
}

const SECTIONS = ['quant', 'verbal', 'di'];
const LEVELS = [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard'], ['700+', '700+']];
// Topic sprint rows on each section page, in this order. A set's `topic` must match one of these.
const TOPICS = {
  quant: ['Number properties', 'Percents, ratios & fractions', 'Algebra, exponents & roots', 'Inequalities & absolute value', 'Sequences & functions', 'Rates, work & word problems', 'Statistics & overlapping sets', 'Counting & probability'],
  // Verbal has several numbered sprints per level: 7 mixed CR sprints and 5 RC sprints (4 passages each).
  verbal: ['Critical Reasoning', 'Reading Comprehension'],
  di: ['DS: Number properties', 'DS: Algebra & word problems', 'Two-Part Analysis', 'Table Analysis', 'Graphics Interpretation', 'Multi-Source Reasoning']
};

// The question bank each section is on now. The bank was rebuilt in December 2026 (version 3);
// attempts taken on an earlier bank stay viewable but don't count toward scores.
const BANK_VERSION = { quant: 3, verbal: 3, di: 3 };
const prevBank = a => (a.rating_version || 0) < (BANK_VERSION[a.section] || 2);

// Sets this account can take, and what it has done with each. Shared by Today and the section pages.
async function loadSetData() {
  const uid = session.user.id;
  const [sets, attempts, seen, bankQs, draftRows] = await Promise.all([
    must(sb.from('sets').select('id,name,description,section,question_ids,time_limit_sec,for_user,created_by,created_at,kind,rating_version,topic,level,retired').eq('created_by', 'claude').eq('retired', false).order('id')),
    must(sb.from('attempts').select('id,set_id,title,correct,total,finished_at,adaptive,section,section_score,rating_version').order('finished_at', { ascending: false }).limit(500)),
    seenSoFar(),
    fetchAll(() => sb.from('questions').select('id,stimulus_id').order('id')),
    must(sb.from('attempt_drafts').select('set_id,answered,total,remaining_sec,updated_at,set:sets(name,section,kind,topic)').order('updated_at', { ascending: false }))
  ]);
  // Tests left with Save and exit, by set: they show only Resume until they are finished.
  const drafts = Object.fromEntries(draftRows.map(dr => [dr.set_id, dr]));
  const qById = Object.fromEntries(bankQs.map(q => [q.id, q]));
  const doneSets = new Set(attempts.map(a => a.set_id));
  const lastAttempt = {};
  attempts.forEach(a => { if (!lastAttempt[a.set_id]) lastAttempt[a.set_id] = a; }); // newest first
  // An adaptive sectional is taken once; its questions are picked live from the unseen pool.
  const freshCount = s => s.kind === 'adaptive' ? (doneSets.has(s.id) ? 0 : 1) : unseenOnly(s.question_ids.map(id => qById[id]).filter(Boolean), seen).length;
  const qCount = s => s.kind === 'adaptive' ? SECTION_SIZE[s.section] : s.question_ids.length;
  const assigned = sets.filter(s => s.for_user === uid || s.for_user === null).sort((a, b) => (a.kind === 'adaptive' ? 0 : 1) - (b.kind === 'adaptive' ? 0 : 1) || a.id - b.id);
  return { attempts, assigned, freshCount, qCount, lastAttempt, doneSets, drafts, draftRows };
}

// "6 of 10 answered, 14:20 left" for a test waiting to be resumed.
const draftMeta = dr => `Paused: ${dr.answered} of ${dr.total} answered, ${fmtSec(dr.remaining_sec)} left`;

const LEVEL_BAND = { easy: 'below 555', medium: '555–645', hard: '645–705', '700+': '705 and up' };
const minutes = s => Math.round((s.time_limit_sec || 0) / 60);
const cleanName = s => s.name.replace(/^(Quant|Verbal|DI|Data Insights) · /, '');
// The topic-sprint level that matches a sectional score; Medium until there is one.
const levelFor = att => {
  if (!att?.section_score) return 'medium';
  const t = totalAtLevel(att.section_score);
  return t >= 705 ? '700+' : t >= 645 ? 'hard' : t >= 555 ? 'medium' : 'easy';
};

// One line in a list: name and details on the left, what you can do on the right.
const rowItem = (title, meta, act, extra = '') =>
  `<li class="ri${extra ? ' ri-wide' : ''}"><div class="ri-main"><span class="ri-title">${title}</span>${meta ? `<span class="ri-meta">${meta}</span>` : ''}</div>${extra}<div class="ri-act">${act}</div></li>`;

// What can be done with one set: the last result, and Start while it still has unseen questions.
function setActs(s, d, label) {
  const fresh = d.freshCount(s), att = d.lastAttempt[s.id], total = d.qCount(s);
  if (d.drafts[s.id]) return `<a class="go resume" href="#/set/${s.id}" aria-label="Resume ${label}">Resume</a>`;
  const res = att ? `<a class="res" href="#/result/${att.id}" aria-label="${label}: result">${att.adaptive && att.section_score ? `<b>${att.section_score}</b>` : `<b>${att.correct}</b>/${att.total}`}</a>` : '';
  if (s.kind === 'adaptive') return res || `<a class="go" href="#/set/${s.id}" aria-label="Start ${label}">Start</a>`;
  if (!fresh) return res || '<span class="muted">Seen</span>';
  const go = `<a class="go" href="#/set/${s.id}" aria-label="Start ${label}">${att || fresh < total ? `${fresh} new` : 'Start'}</a>`;
  return res + go;
}

// One page per section: adaptive mocks, sprints, and topic sprints by level.
async function viewSection(sec) {
  const main = shell(sec, '<div class="loadingtxt">Loading…</div>');
  const d = await loadSetData();
  const ss = d.assigned.filter(s => s.section === sec);
  const mocks = ss.filter(s => s.kind === 'adaptive');
  const sprints = ss.filter(s => s.kind === 'fixed');
  const topicSets = ss.filter(s => s.kind === 'topic' && s.topic && s.level);
  const latest = scoreSummary(d.attempts).latest[sec];
  const at = k => topicSets.filter(s => s.level === k);
  const doneAt = k => at(k).filter(s => d.lastAttempt[s.id]).length;
  const saved = localStorage.getItem(`level-${sec}`);
  let cur = LEVELS.some(([k]) => k === saved) ? saved : levelFor(latest);

  // Several sprints for one topic and level show as numbered chips: score once taken, the next one outlined.
  const chips = (topic, lbl, list) => {
    let marked = false;
    return `<div class="chips">${list.map((s, i) => {
      const fresh = d.freshCount(s), att = d.lastAttempt[s.id], n = i + 1, what = `${esc(topic)}, ${lbl}, sprint ${n}`;
      const dr = d.drafts[s.id];
      if (dr) { marked = true; return `<a class="chip paused" href="#/set/${s.id}" title="Sprint ${n}: ${draftMeta(dr)}" aria-label="Resume ${what}. ${draftMeta(dr)}"><span>${n}</span>Resume</a>`; }
      if (att) return `<a class="chip done" href="#/result/${att.id}" title="Sprint ${n}: ${att.correct} of ${att.total}" aria-label="${what}: result ${att.correct} of ${att.total}"><span>${n}</span>${att.correct}/${att.total}</a>`;
      if (!fresh) return `<span class="chip seen" title="Sprint ${n}: questions already seen elsewhere">${n}</span>`;
      const next = !marked; marked = true;
      return `<a class="chip${next ? ' next' : ''}" href="#/set/${s.id}" title="Sprint ${n}: ${s.question_ids.length} questions, ${minutes(s)} min" aria-label="Start ${what}">${n}</a>`;
    }).join('')}</div>`;
  };
  const topicRows = k => {
    const lbl = LEVELS.find(([x]) => x === k)[1];
    return TOPICS[sec].map(t => {
      const list = at(k).filter(s => s.topic === t);
      if (!list.length) return rowItem(esc(t), '', '<span class="muted">Coming soon</span>');
      if (list.length > 1) {
        const qs = list.map(s => s.question_ids.length), lo = Math.min(...qs), hi = Math.max(...qs);
        const paused = list.map((s, i) => d.drafts[s.id] ? `Sprint ${i + 1} paused: ${d.drafts[s.id].answered} of ${d.drafts[s.id].total} answered, ${fmtSec(d.drafts[s.id].remaining_sec)} left` : '').filter(Boolean)[0];
        const meta = paused || `${list.length} sprints of ${lo === hi ? lo : `${lo}–${hi}`} questions, ${lo === hi ? '' : 'about '}${minutes(list[0])} min each`;
        return rowItem(esc(t), meta, '', chips(t, lbl, list));
      }
      const s = list[0], att = d.lastAttempt[s.id];
      return rowItem(esc(t), d.drafts[s.id] ? draftMeta(d.drafts[s.id]) : att ? `Done ${new Date(att.finished_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : '', setActs(s, d, `${esc(t)}, ${lbl}`));
    }).join('');
  };
  const tab = ([k, l]) => `<button type="button" role="tab" id="tab-${k === '700+' ? '700' : k}" aria-controls="lvl-panel" aria-selected="${k === cur}" tabindex="${k === cur ? 0 : -1}" data-l="${k}">${l}<span class="tab-n">${doneAt(k)}/${at(k).length}</span></button>`;

  main.innerHTML = `
  <header class="page-head"><h1>${SEC_LABEL[sec]}</h1>
    <p class="page-sub">${latest ? `Latest sectional score <b>${latest.section_score}</b>, ${new Date(latest.finished_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'No sectional score yet. Start with a sectional mock to find your level.'}</p></header>
  <section class="block" aria-labelledby="h-mocks"><div class="block-head"><h2 id="h-mocks">Sectional mocks</h2><p class="muted">Adaptive, ${SECTION_SIZE[sec]} questions in 45 minutes, scored 60–90</p></div>
    ${mocks.length ? `<ul class="rows">${mocks.map(s => rowItem(esc(cleanName(s)), d.drafts[s.id] ? draftMeta(d.drafts[s.id]) : d.lastAttempt[s.id] ? `Taken ${new Date(d.lastAttempt[s.id].finished_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'Not taken', setActs(s, d, esc(cleanName(s))))).join('')}</ul>` : '<p class="empty">No sectional mocks yet.</p>'}
  </section>
  ${sprints.length ? `<section class="block" aria-labelledby="h-sprints"><div class="block-head"><h2 id="h-sprints">Sprints</h2><p class="muted">One level, mixed topics, real pace</p></div>
    <ul class="rows">${sprints.map(s => rowItem(esc(cleanName(s)), `${d.qCount(s)} questions, ${minutes(s)} min`, setActs(s, d, esc(cleanName(s))))).join('')}</ul></section>` : ''}
  <section class="block" aria-labelledby="h-topics"><div class="block-head"><h2 id="h-topics">Topic sprints</h2><p class="muted">Practice by topic at one level, at real pace</p></div>
    <div class="seg" role="tablist" aria-label="Level">${LEVELS.map(tab).join('')}</div>
    <div id="lvl-panel" role="tabpanel" aria-labelledby="tab-${cur === '700+' ? '700' : cur}"><p class="band-note"></p><ul class="rows"></ul></div>
  </section>
  <p class="foot">You never see the same question twice. If a set includes questions you've already met elsewhere, they're skipped and the time is cut to match.</p>`;

  const panel = main.querySelector('#lvl-panel');
  const tabs = [...main.querySelectorAll('[role=tab]')];
  const show = (k, animate) => {
    cur = k;
    tabs.forEach(b => { const on = b.dataset.l === k; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on) panel.setAttribute('aria-labelledby', b.id); });
    // One sprint per topic (Quant, DI): the note gives the size once instead of on every row.
    const one = at(k).length && TOPICS[sec].every(t => at(k).filter(s => s.topic === t).length <= 1) ? at(k)[0] : null;
    panel.querySelector('.band-note').textContent = `${LEVELS.find(([x]) => x === k)[1]}: questions at the ${LEVEL_BAND[k]} level.${one ? ` Each sprint is ${one.question_ids.length} questions in ${minutes(one)} minutes.` : ''}`;
    panel.querySelector('.rows').innerHTML = topicRows(k);
    if (animate) { panel.classList.remove('swap'); void panel.offsetWidth; panel.classList.add('swap'); }
  };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => { localStorage.setItem(`level-${sec}`, b.dataset.l); show(b.dataset.l, true); });
    b.addEventListener('keydown', e => {
      const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
      if (j < 0) return;
      e.preventDefault(); tabs[j].focus(); tabs[j].click();
    });
  });
  show(cur, false);
}

// The 205–805 total-score scale with the level bands, your adaptive total and your target.
function scoreTrack(total, target, official) {
  const at = v => `${((Math.min(805, Math.max(205, v)) - 205) / 6).toFixed(2)}%`;
  const bands = [[205, 555, 'Easy'], [555, 645, 'Medium'], [645, 705, 'Hard'], [705, 805, '700+']];
  return `<div class="track" role="img" aria-label="Score scale 205 to 805.${total ? ` Your adaptive total is ${total}.` : ''}${target ? ` Target ${target}.` : ''}${official ? ` Last official mock ${official}.` : ''}">
    <div class="track-line">${bands.map(([a, b, l]) => `<span class="band" style="left:${at(a)};width:${((b - a) / 6).toFixed(2)}%"><i>${l}</i></span>`).join('')}
      ${total ? `<span class="fill" style="width:${at(total)}"></span><span class="mk now" style="--x:${at(total)}"><b>${total}</b></span>` : ''}
      ${official ? `<span class="mk off" style="--x:${at(official)}" title="Last official mock ${official}"></span>` : ''}
      ${target ? `<span class="mk tgt" style="--x:${at(target)}"><em><b>${target}</b> target</em></span>` : ''}
    </div>
    <div class="track-ends"><span>205</span><span>805</span></div></div>`;
}

// If the target label would touch your score above the scale, it moves below the line,
// and any level name it would cover there is hidden. Measured from the final positions, not the animation.
function fitTrack(root) {
  const line = root.querySelector('.track-line'), tgt = line?.querySelector('.mk.tgt');
  if (!tgt) return;
  tgt.classList.remove('below');
  line.querySelectorAll('.band i').forEach(i => { i.style.visibility = ''; });
  const W = line.clientWidth, x = el => parseFloat(el.style.getPropertyValue('--x') || el.style.left) / 100 * W;
  const em = tgt.querySelector('em'), tx = x(tgt), span = [tx - em.offsetWidth / 2, tx + em.offsetWidth / 2];
  const now = line.querySelector('.mk.now'), nb = now?.querySelector('b');
  const hit = (a, b) => a[0] < b[1] + 8 && b[0] < a[1] + 8;
  if (!nb || !hit(span, [x(now) - nb.offsetWidth / 2, x(now) + nb.offsetWidth / 2])) return;
  tgt.classList.add('below');
  line.querySelectorAll('.band').forEach(b => { const i = b.querySelector('i'), l = x(b) + i.offsetLeft; if (hit(span, [l, l + i.offsetWidth])) i.style.visibility = 'hidden'; });
}

async function viewToday() {
  const main = shell('today', '<div class="loadingtxt">Loading…</div>');
  const [d, due, mocks, recent] = await Promise.all([
    loadSetData(),
    must(sb.from('error_log').select('id', { count: 'exact' }).eq('resolved', false).lte('next_review', today())),
    must(sb.from('mock_results').select('*').order('taken_on', { ascending: false })),
    must(sb.from('responses').select('correct,time_sec,created_at').gte('created_at', addDays(today(), -6)))
  ]);
  const { attempts, assigned, freshCount, lastAttempt } = d;
  const scores = scoreSummary(attempts);
  const daysLeft = profile.test_date ? Math.ceil((new Date(profile.test_date) - new Date(today())) / 864e5) : null;
  const weekCorrect = recent.filter(r => r.correct).length;
  const latestMock = mocks[0];
  const shortDate = x => new Date(x).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  // Next up: reviews due, then one thing per section. No sectional score yet means a sectional first;
  // after that, the topic sprint at your level whose topic you've practised least.
  const next = [];
  // Paused tests first: they hold their questions until finished.
  d.draftRows.forEach(dr => {
    const s = dr.set || {}, no = ((s.name || '').match(/Sprint (\d+)/) || [])[1];
    const name = s.kind === 'topic' ? `${s.topic}${no ? `, sprint ${no}` : ''}` : (s.name || 'Practice set').replace(/^(Quant|Verbal|DI|Data Insights) · /, '');
    next.push(rowItem(esc(name), `${SEC_LABEL[s.section] ? `${SEC_LABEL[s.section]}. ` : ''}${draftMeta(dr)}`, `<a class="go resume" href="#/set/${dr.set_id}">Resume</a>`));
  });
  if (due.length) next.push(rowItem('Review missed questions', `${plural(due.length, 'question')} due in your error log`, '<a class="go" href="#/errors">Review</a>'));
  SECTIONS.forEach(k => {
    const ss = assigned.filter(s => s.section === k && !d.drafts[s.id]);
    const mock = ss.find(s => s.kind === 'adaptive' && freshCount(s) > 0);
    const lv = levelFor(scores.latest[k]);
    const lvLabel = LEVELS.find(([x]) => x === lv)[1];
    const tried = t => ss.filter(s => s.kind === 'topic' && s.topic === t && lastAttempt[s.id]).length;
    const sprint = ss.filter(s => s.kind === 'topic' && s.level === lv && !lastAttempt[s.id] && freshCount(s) > 0)
      .sort((a, b) => tried(a.topic) - tried(b.topic) || a.id - b.id)[0];
    const pick = !scores.latest[k] && mock ? mock : sprint || mock;
    if (!pick) return;
    const meta = pick.kind === 'adaptive' ? `${SEC_LABEL[k]}, adaptive, ${SECTION_SIZE[k]} questions in 45 min` : `${SEC_LABEL[k]}, ${lvLabel} level, ${pick.question_ids.length} questions, ${minutes(pick)} min`;
    const sprintNo = (pick.name.match(/Sprint (\d+)/) || [])[1];
    const title = pick.kind === 'topic' ? `${pick.topic}${sprintNo ? `, sprint ${sprintNo}` : ''}` : cleanName(pick);
    next.push(rowItem(esc(title), meta, `<a class="go" href="#/set/${pick.id}">Start</a>`));
  });

  const first = esc((profile.display_name || '').trim().split(' ')[0]);
  const longDate = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const sectionsTaken = k => assigned.filter(s => s.section === k && s.kind === 'adaptive' && lastAttempt[s.id] && !prevBank(lastAttempt[s.id])).length;
  const ofMocks = k => assigned.filter(s => s.section === k && s.kind === 'adaptive').length;
  main.innerHTML = `
  <header class="page-head today-head"><div><h1>Hi ${first}</h1>
    <p class="page-sub">${daysLeft != null ? `${plural(daysLeft, 'day')} to your test` : '<a href="#/profile">Set your test date</a>'}${profile.target_score ? `, aiming for ${profile.target_score}` : ''}.</p></div>
    <p class="today-date">${longDate}</p></header>
  <section class="panel score" aria-labelledby="h-score">
    <div class="score-top"><h2 id="h-score">Adaptive score</h2><p class="muted">${scores.total ? 'From your latest sectional in each section' : 'Take a sectional in all three sections to see your total'}</p></div>
    ${scoreTrack(scores.total, profile.target_score, latestMock?.total)}
    <div class="secs">${SECTIONS.map(k => `<a class="sec" href="#/${k}"><span class="sec-name">${SEC_LABEL[k]}</span><span class="sec-v">${scores.latest[k]?.section_score ?? '–'}</span><span class="sec-meta">${sectionsTaken(k)} of ${ofMocks(k)} sectionals</span></a>`).join('')}</div>
    ${attempts.some(a => a.adaptive && prevBank(a)) ? '<p class="fine">Sectionals taken on the previous question bank are not counted.</p>' : ''}
  </section>
  <div class="today-grid">
    <section class="block" aria-labelledby="h-next"><div class="block-head"><h2 id="h-next">Next up</h2></div>
      ${next.length ? `<ul class="rows">${next.join('')}</ul>` : '<p class="empty">Everything is done for now. Ask Claude for a new batch.</p>'}</section>
    <aside class="block side" aria-label="This week">
      <dl class="facts">
        <div><dt>Last 7 days</dt><dd>${plural(recent.length, 'question')}</dd><dd class="muted">${recent.length ? `${pct(weekCorrect, recent.length)}% correct` : 'Nothing yet this week'}</dd></div>
        <div><dt>Reviews due</dt><dd>${due.length}</dd><dd><a href="#/errors">Open error log</a></dd></div>
        <div><dt>Last official mock</dt><dd>${latestMock ? latestMock.total : 'None yet'}</dd><dd class="muted">${latestMock ? `Q ${latestMock.quant}, V ${latestMock.verbal}, DI ${latestMock.di}` : 'Add one under Analytics'}</dd></div>
      </dl></aside>
  </div>
  ${profile.focus?.today ? `<section class="block" aria-labelledby="h-plan"><div class="block-head"><h2 id="h-plan">Today's plan</h2></div><div class="panel plan">${profile.focus.today}</div></section>` : ''}
  <section class="block" aria-labelledby="h-recent"><div class="block-head"><h2 id="h-recent">Recent attempts</h2></div>
    ${attempts.length ? `<ul class="rows">${attempts.slice(0, 6).map(a => rowItem(`<a href="#/result/${a.id}">${esc(a.title.replace(/ · /g, ', '))}</a>${prevBank(a) ? ' <span class="lvl">previous bank</span>' : ''}`, `${shortDate(a.finished_at)}, ${new Date(a.finished_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`, `<span class="res-plain">${a.adaptive && a.section_score ? `<b>${a.section_score}</b>` : `<b>${a.correct}</b>/${a.total}`}</span>`)).join('')}</ul>` : '<p class="empty">Nothing attempted yet. Pick something from Next up.</p>'}
  </section>`;
  fitTrack(main);
  const refit = () => { if (main.isConnected) fitTrack(main); else window.removeEventListener('resize', refit); };
  window.addEventListener('resize', refit);
}

async function viewPractice() {
  const main = shell('practice', `<h1>Build a custom set</h1>
  <div class="card"><form class="builder">
    <div class="row"><label>Section<select name="section">${Object.entries(SEC_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Questions<input name="count" type="number" min="1" max="40" value="10"></label>
      <label>Minutes per question<input name="pace" type="number" step="0.01" min="0.5" max="6" value=""></label>
      <label>Questions from<select name="src"><option value="all">Bank and my questions</option><option value="bank">Question bank only</option><option value="mine">My questions only</option></select></label></div>
    <div class="row types"></div>
    <div class="row"><span class="lbl">Difficulty</span>${['easy', 'medium', 'hard', '700+'].map(d => `<label class="chk"><input type="checkbox" name="diff" value="${d}" ${d !== 'easy' ? 'checked' : ''}> ${d}</label>`).join('')}</div>
    <p class="muted">Sets only use questions you haven't seen before. To revisit a missed question, open it from your error log.</p>
    <div class="row"><label class="grow">Sub-topic contains (optional)<input name="sub" placeholder="e.g. weaken, inference, remainders"></label></div>
    <button class="btn primary" type="submit">Build and start</button> <span class="avail muted"></span>
  </form></div>
  <div class="card"><h2>Question bank</h2><div class="bank">Loading…</div></div>`);
  const form = main.querySelector('.builder');
  const typesRow = form.querySelector('.types');
  const paceIn = form.querySelector('[name=pace]');
  const drawTypes = () => {
    const sec = form.section.value;
    typesRow.innerHTML = `<span class="lbl">Types</span>` + TYPES[sec].map(([k, l]) => `<label class="chk"><input type="checkbox" name="type" value="${k}" checked> ${l}</label>`).join('');
    paceIn.value = (SEC_PACE[sec] / 60).toFixed(2);
  };
  form.section.addEventListener('change', drawTypes); drawTypes();

  // The builder uses the custom pool (and your own questions); adaptive and sprint questions are kept for sectionals and sprints.
  const bankRows = await fetchAll(() => sb.from('questions').select('section,qtype,difficulty').eq('pool', 'custom').eq('active', true).order('id'));
  const agg = {};
  bankRows.forEach(q => { const k = `${q.section}|${q.qtype}`; agg[k] = agg[k] || { easy: 0, medium: 0, hard: 0, '700+': 0 }; agg[k][q.difficulty]++; });
  main.querySelector('.bank').innerHTML = `<table class="list"><thead><tr><th>Section</th><th>Type</th><th>Easy</th><th>Medium</th><th>Hard</th><th>700+</th></tr></thead><tbody>
    ${Object.entries(agg).sort().map(([k, v]) => { const [s, t] = k.split('|'); return `<tr><td>${SEC_LABEL[s]}</td><td>${t}</td><td>${v.easy}</td><td>${v.medium}</td><td>${v.hard}</td><td>${v['700+']}</td></tr>`; }).join('')}
    </tbody></table><p class="muted">${bankRows.length} questions available for custom sets. The rest of the bank is kept for the adaptive sectionals and the sprints.</p>`;

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const section = fd.get('section'); const types = fd.getAll('type'); const diffs = fd.getAll('diff');
    const count = Number(fd.get('count')); const sub = (fd.get('sub') || '').trim().toLowerCase();
    if (!types.length || !diffs.length) { flash(main, 'Pick at least one type and one difficulty.', 'err'); return; }
    const src = fd.get('src');
    let pool = await fetchAll(() => {
      let q = sb.from('questions').select('id,stimulus_id,subtopic,tags').eq('section', section).eq('pool', 'custom').eq('active', true).in('qtype', types).in('difficulty', diffs);
      if (src === 'mine') q = q.eq('owner', session.user.id); else if (src === 'bank') q = q.is('owner', null);
      return q.order('id');
    });
    if (sub) pool = pool.filter(q => (q.subtopic || '').toLowerCase().includes(sub) || (q.tags || []).some(t => t.toLowerCase().includes(sub)));
    pool = unseenOnly(pool, await seenSoFar());
    if (!pool.length) { flash(main, 'No unseen questions match. Loosen the filters, add your own under My questions, or ask Claude for a new batch.', 'err'); return; }
    // shuffle, then keep passage-based questions together
    pool.sort(() => Math.random() - 0.5);
    const picked = pool.slice(0, count);
    const order = [];
    const seenStim = new Set();
    picked.forEach(q => {
      if (!q.stimulus_id) { order.push(q.id); return; }
      if (seenStim.has(q.stimulus_id)) return;
      seenStim.add(q.stimulus_id);
      picked.filter(p => p.stimulus_id === q.stimulus_id).forEach(p => order.push(p.id));
    });
    const pace = Number(fd.get('pace')) || SEC_PACE[section] / 60;
    const name = `Custom ${SEC_LABEL[section]}: ${types.join('/')} · ${diffs.join('/')}${sub ? ' · ' + sub : ''}`;
    const set = await must(sb.from('sets').insert({ name, section, question_ids: order, time_limit_sec: Math.round(order.length * pace * 60), for_user: session.user.id, created_by: 'user' }).select('id').single());
    if (order.length < count) sessionStorage.setItem('note', `Only ${order.length} matching questions were available.`);
    location.hash = `#/set/${set.id}`;
  });
}

async function viewSet(id) {
  app.innerHTML = '<div class="boot">Loading…</div>';
  const set = await must(sb.from('sets').select('*').eq('id', id).single());
  const [draft] = await must(sb.from('attempt_drafts').select('*').eq('set_id', set.id).limit(1));
  if (set.kind === 'adaptive') return startAdaptive(set, draft);
  const exits = {
    onDone: attemptId => { location.hash = `#/result/${attemptId}`; },
    onExit: () => { location.hash = SECTIONS.includes(set.section) ? `#/${set.section}` : '#/today'; }
  };
  if (draft) {
    // Resume a test left with Save and exit: the same questions, answers and time left.
    const questions = await loadQuestions(draft.question_ids);
    startExam(app, {
      title: set.name, userName: profile.display_name || '', questions, section: set.section || 'mixed', setId: set.id,
      timeLimitSec: draft.remaining_sec, resume: draft.state,
      confirmResponses: profile.focus?.confirm_responses === true, ...exits
    });
    return;
  }
  const [all, seen] = await Promise.all([loadQuestions(set.question_ids), seenSoFar()]);
  const questions = unseenOnly(all, seen);
  const section = set.section || 'mixed';
  if (!questions.length) {
    const main = shell('', '');
    main.innerHTML = `<h1>${esc(set.name)}</h1><div class="card"><p>You've already seen every question in this set, so there's nothing new to attempt here.</p>
      <p><a href="#/${SECTIONS.includes(set.section) ? set.section : 'today'}">Back to ${SEC_LABEL[set.section] || 'Today'}</a> · <a href="#/practice">Build a set from unseen questions</a></p></div>`;
    return;
  }
  const fullTime = set.time_limit_sec || Math.round(all.length * (SEC_PACE[section] || 120));
  startExam(app, {
    title: set.name, userName: profile.display_name || '', questions, section, setId: set.id,
    timeLimitSec: Math.round(fullTime * questions.length / all.length),
    confirmResponses: profile.focus?.confirm_responses === true,
    onDone: attemptId => { location.hash = `#/result/${attemptId}`; },
    onExit: () => { location.hash = SECTIONS.includes(set.section) ? `#/${set.section}` : '#/today'; }
  });
}

// Adaptive sectional: questions are picked one at a time from this account's unseen adaptive pool.
async function startAdaptive(set, draft = null) {
  const sec = set.section;
  const [done, poolRows, seen] = await Promise.all([
    must(sb.from('attempts').select('id').eq('set_id', set.id).limit(1)),
    fetchAll(() => sb.from('questions').select('*').eq('section', sec).eq('pool', 'adaptive').eq('active', true).is('owner', null).order('id')),
    seenSoFar(draft ? set.id : null)
  ]);
  if (done.length) { location.hash = `#/result/${done[0].id}`; return; }
  const pool = unseenOnly(poolRows, seen);
  if (!draft && !poolIsEnough(sec, pool)) {
    const main = shell('', '');
    main.innerHTML = `<h1>${esc(set.name)}</h1><div class="card"><p>There aren't enough questions you haven't seen yet to run a full adaptive ${SEC_LABEL[sec]} section. Ask Claude to add a new batch.</p><p><a href="#/${sec}">Back to ${SEC_LABEL[sec]}</a></p></div>`;
    return;
  }
  const stimIds = [...new Set(pool.map(q => q.stimulus_id).filter(Boolean))];
  const stims = stimIds.length ? await must(sb.from('stimuli').select('*').in('id', stimIds)) : [];
  const byId = Object.fromEntries(stims.map(s => [s.id, s]));
  pool.forEach(q => { q.stim = q.stimulus_id ? byId[q.stimulus_id] : null; });
  // Resuming: the questions already shown come back in order, and the engine carries on from its saved state.
  const shown = draft ? (await loadQuestions(draft.question_ids)) : [];
  startExam(app, {
    title: set.name, userName: profile.display_name || '', section: sec, setId: set.id,
    adaptive: createAdaptive(sec, pool, { init: draft?.state?.engine || null }), questions: shown, resume: draft?.state || null,
    timeLimitSec: draft ? draft.remaining_sec : SECTION_TIME[sec],
    confirmResponses: profile.focus?.confirm_responses === true,
    onDone: attemptId => { location.hash = `#/result/${attemptId}`; },
    onExit: () => { location.hash = SECTIONS.includes(set.section) ? `#/${set.section}` : '#/today'; }
  });
}

// Latest adaptive section score for each section, and the total they add up to.
function scoreSummary(attempts) {
  const latest = {};
  // Attempts taken on an earlier question bank are left out.
  attempts.filter(a => a.adaptive && a.section_score && !prevBank(a)).forEach(a => { if (!latest[a.section] || a.finished_at > latest[a.section].finished_at) latest[a.section] = a; });
  const q = latest.quant?.section_score, v = latest.verbal?.section_score, d = latest.di?.section_score;
  return { latest, total: q && v && d ? totalScore(q, v, d) : null };
}

async function viewResult(id) {
  const main = shell('', '<div class="loadingtxt">Loading…</div>');
  const att = await must(sb.from('attempts').select('*').eq('id', id).single());
  const allResp = await must(sb.from('responses').select('*').eq('attempt_id', id).order('position'));
  const found = Object.fromEntries((await loadQuestions(allResp.map(r => r.question_id))).map(q => [q.id, q]));
  // Keep answers and questions paired; a question that can no longer be read is left out, not misaligned.
  const resp = allResp.filter(r => found[r.question_id]);
  const qs = resp.map(r => found[r.question_id]);
  const missingQs = allResp.length - resp.length;
  const logged = await must(sb.from('error_log').select('question_id').in('question_id', resp.map(r => r.question_id)));
  const loggedIds = new Set(logged.map(l => l.question_id));
  const byType = {};
  resp.forEach((r, i) => { const t = qs[i].qtype; byType[t] = byType[t] || [0, 0, 0]; byType[t][0]++; byType[t][1] += r.correct ? 1 : 0; byType[t][2] += Number(r.time_sec); });
  const avgC = resp.filter(r => r.correct), avgW = resp.filter(r => !r.correct);
  const mean = arr => arr.length ? arr.reduce((a, r) => a + Number(r.time_sec), 0) / arr.length : 0;
  const note = sessionStorage.getItem('note'); sessionStorage.removeItem('note');
  main.innerHTML = `${note ? `<div class="flash warn">${esc(note)}</div>` : ''}
  <h1>${esc(att.title)}</h1>
  ${missingQs ? `<div class="flash warn">${missingQs} question${missingQs > 1 ? 's are' : ' is'} no longer in the question bank, so ${missingQs > 1 ? 'they are' : 'it is'} not listed below. Your score still counts ${missingQs > 1 ? 'them' : 'it'}.</div>` : ''}
  ${att.section && prevBank(att) ? `<div class="flash warn">Taken on the previous question bank. In December 2026 the ${SEC_LABEL[att.section]} bank was rewritten to match official question length and difficulty, so this result is kept for your records but no longer counts toward your scores.</div>` : ''}
  ${att.adaptive && att.section_score ? `<div class="cards">
    <div class="card stat big"><div class="k">${SEC_LABEL[att.section]} score</div><div class="v">${att.section_score}</div><div class="s">likely range ${Math.max(60, Math.round(att.section_score - 5 * att.theta_se))}–${Math.min(90, Math.round(att.section_score + 5 * att.theta_se))} · scale 60–90</div></div>
    <div class="card stat"><div class="k">Percentile</div><div class="v">${percentile(att.section, att.section_score) ?? '—'}${percentile(att.section, att.section_score) != null ? '%' : ''}</div><div class="s">of GMAT test takers${att.section === 'di' ? ' (approximate)' : ''}</div></div>
    <div class="card stat"><div class="k">Total at this level</div><div class="v">${totalAtLevel(att.section_score)}</div><div class="s">if all three sections scored ${att.section_score}</div></div>
    ${att.total > allResp.length ? `<div class="card stat warn"><div class="k">Not reached</div><div class="v">${att.total - allResp.length}</div><div class="s">counted as wrong</div></div>` : ''}
  </div>
  <p class="muted">Adaptive scoring: the score depends on how hard the questions you got right were, not only how many. Your final answers, including Review &amp; Edit changes, are what count. Question levels are Claude's calibrated estimates, so treat the score as a close guide, not an official one.</p>` : ''}
  <div class="cards">
    <div class="card stat"><div class="k">Correct</div><div class="v">${att.correct}/${att.total}</div><div class="s">${pct(att.correct, att.total)}%</div></div>
    <div class="card stat"><div class="k">Time used</div><div class="v">${fmtSec(att.total_time_sec)}</div><div class="s">avg ${fmtSec(att.total_time_sec / Math.max(1, att.total))} per question</div></div>
    <div class="card stat"><div class="k">Avg time, correct</div><div class="v">${fmtSec(mean(avgC))}</div></div>
    <div class="card stat ${mean(avgW) > mean(avgC) * 1.3 ? 'warn' : ''}"><div class="k">Avg time, wrong</div><div class="v">${fmtSec(mean(avgW))}</div></div>
    <div class="card stat"><div class="k">Edits used</div><div class="v">${att.edits_used}/3</div></div>
  </div>
  <div class="card"><h2>By question type</h2><table class="list"><tbody>${Object.entries(byType).map(([t, [n, c, s]]) => `<tr><td>${t}</td><td>${c}/${n}</td><td style="width:40%">${bar(c, n)}</td><td>${fmtSec(s / n)} avg</td></tr>`).join('')}</tbody></table></div>
  <div class="card"><h2>Question by question</h2>
  <table class="list qtable"><thead><tr><th>#</th><th>Result</th><th>Time</th><th>Type</th><th>Sub-topic</th><th>Level</th><th>Confidence</th><th>Yours</th><th>Correct</th><th></th></tr></thead><tbody>
  ${resp.map((r, i) => { const q = qs[i]; const slow = Number(r.time_sec) > (SEC_PACE[q.section] || 120) * 1.6; const conf = r.confidence || ''; const confFlag = (conf === 'high' && !r.correct) ? 'slow' : ''; return `<tr class="${r.correct ? 'ok' : 'bad'}">
    <td>${r.position}${r.bookmarked ? ' <span class="bm-on">&#9873;</span>' : ''}</td><td>${r.answer ? (r.correct ? 'Correct' : 'Incorrect') : 'Not answered'}${r.changed ? ' (edited)' : ''}</td>
    <td class="${slow ? 'slow' : ''}">${fmtSec(r.time_sec)}</td><td>${q.qtype}</td><td>${esc(q.subtopic || '')}</td><td>${levelTag(q)}</td>
    <td class="${confFlag}">${conf ? conf[0].toUpperCase() + conf.slice(1) : '—'}</td>
    <td>${esc(answerText(q, r.answer))}</td><td>${esc(answerText(q, q.answer))}</td>
    <td><button class="link toggle" data-i="${i}" type="button">Review</button></td></tr>
    <tr class="detail" data-d="${i}" hidden><td colspan="10"><div class="detail-q"></div>
      <p class="lvl-line">Question level: ${levelTag(q)}</p>
      ${r.notes ? `<div class="mynotes"><b>Your notes:</b> ${esc(r.notes)}</div>` : ''}
      <div class="expl"><h3>Explanation</h3>${q.explanation || '<p class="muted">No explanation yet.</p>'}</div>
      <div class="log-row">${loggedIds.has(q.id) ? '<span class="muted">In your error log.</span>' : `
        Add to error log: <select class="reason">${REASONS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
        <input class="lnote" placeholder="What to remember (optional)"> <button class="btn small addlog" data-i="${i}" type="button">Add</button>`}
        <button class="link flagq" data-i="${i}" type="button">Report a problem with this question</button></div></td></tr>`; }).join('')}
  </tbody></table></div>`;

  main.querySelectorAll('.toggle').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.i); const row = main.querySelector(`tr[data-d="${i}"]`);
    row.hidden = !row.hidden;
    const box = row.querySelector('.detail-q');
    if (!row.hidden && !box.innerHTML) {
      box.innerHTML = `<div class="exam-preview">${questionBody(qs[i], qs[i].stim, resp[i].answer)}</div>`;
      wireBody(box); box.querySelectorAll('input,select.gi-select').forEach(el => { el.disabled = true; });
      markCorrect(box, qs[i]);
    }
  }));
  main.querySelectorAll('.addlog').forEach(b => b.addEventListener('click', async () => {
    const i = Number(b.dataset.i); const q = qs[i]; const r = resp[i]; const wrap = b.closest('.log-row');
    const { error } = await sb.from('error_log').insert({
      question_id: q.id, source: 'app', section: q.section, qtype: q.qtype, subtopic: q.subtopic, difficulty: q.difficulty,
      result: r.correct ? 'slow' : 'wrong', reason: wrap.querySelector('.reason').value, time_sec: r.time_sec,
      notes: wrap.querySelector('.lnote').value || null, next_review: addDays(today(), 1)
    });
    if (error) { flash(main, error.message, 'err'); return; }
    wrap.innerHTML = '<span class="muted">Added to your error log.</span>';
  }));
  main.querySelectorAll('.flagq').forEach(b => b.addEventListener('click', async () => {
    const note = prompt('What looks wrong with this question?');
    if (note === null) return;
    const { error } = await sb.from('question_flags').insert({ question_id: qs[Number(b.dataset.i)].id, note });
    flash(main, error ? error.message : 'Reported. Claude will check it.', error ? 'err' : 'ok');
  }));
}

function markCorrect(box, q) {
  const a = q.answer;
  if (a.choice !== undefined) box.querySelectorAll('.choice')[a.choice]?.classList.add('is-correct');
  if (a.rows) a.rows.forEach((c, r) => box.querySelector(`input[name="row${r}"][value="${c}"]`)?.closest('td').classList.add('is-correct'));
  if (a.cols) a.cols.forEach((r, c) => box.querySelector(`input[name="col${c}"][value="${r}"]`)?.closest('td').classList.add('is-correct'));
}

async function viewErrors() {
  const main = shell('errors', '<div class="loadingtxt">Loading…</div>');
  const rows = await must(sb.from('error_log').select('*').order('next_review'));
  const open = rows.filter(r => !r.resolved);
  const due = open.filter(r => r.next_review <= today());
  const reasons = {}; rows.forEach(r => { reasons[r.reason || 'other'] = (reasons[r.reason || 'other'] || 0) + 1; });
  main.innerHTML = `<h1>Error log</h1>
  <div class="cards">
    <div class="card stat ${due.length ? 'warn' : ''}"><div class="k">Due today</div><div class="v">${due.length}</div></div>
    <div class="card stat"><div class="k">Open</div><div class="v">${open.length}</div></div>
    <div class="card stat"><div class="k">Resolved</div><div class="v">${rows.length - open.length}</div></div>
    <div class="card stat"><div class="k">Top reason</div><div class="v small">${Object.entries(reasons).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'}</div></div>
  </div>
  <div class="card"><h2>Log a question from outside the app</h2><p class="muted">Official Guide, practice exams, GMAT Club: anything you got wrong, guessed or spent too long on.</p>
  <form class="extlog row wrap">
    <label>Source<select name="source"><option>OG</option><option>OG Quant Review</option><option>OG Verbal Review</option><option>OG DI Review</option><option>Official mock</option><option>GMAT Club</option><option>Other</option></select></label>
    <label>Question ref / link<input name="ref" placeholder="e.g. OG #412 or a URL"></label>
    <label>Section<select name="section"><option value="quant">Quant</option><option value="verbal">Verbal</option><option value="di">Data Insights</option></select></label>
    <label>Type<select name="qtype">${['PS', 'CR', 'RC', 'DS', 'MSR', 'TA', 'GI', 'TPA'].map(t => `<option>${t}</option>`).join('')}</select></label>
    <label>Sub-topic<input name="subtopic" placeholder="e.g. weaken, inference"></label>
    <label>Difficulty<select name="difficulty"><option>easy</option><option selected>medium</option><option>hard</option><option>700+</option></select></label>
    <label>Result<select name="result"><option value="wrong">Wrong</option><option value="guessed">Guessed</option><option value="slow">Right but slow</option></select></label>
    <label>Reason<select name="reason">${REASONS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label>Time (sec)<input name="time" type="number" min="0"></label>
    <label class="grow">What to remember<input name="notes"></label>
    <button class="btn primary" type="submit">Add</button></form></div>
  <div class="card"><h2>Reviews</h2>
  <div class="filters"><label class="chk"><input type="checkbox" class="showall"> Show everything, not only what's due</label></div>
  <table class="list errs"><thead><tr><th>Due</th><th>Source</th><th>Section</th><th>Type</th><th>Sub-topic</th><th>Result</th><th>Reason</th><th>Notes</th><th></th></tr></thead><tbody></tbody></table></div>`;

  const tbody = main.querySelector('.errs tbody');
  const draw = all => {
    const list = all ? rows : due;
    tbody.innerHTML = list.length ? list.map(r => `<tr class="${r.resolved ? 'done' : ''}"><td>${r.next_review}</td>
      <td>${r.question_id ? `<a href="#/q/${r.question_id}">App #${r.question_id}</a>` : esc(r.source)}${r.external_ref ? `<div class="muted">${/^https?:/.test(r.external_ref) ? `<a href="${esc(r.external_ref)}" target="_blank" rel="noopener">link</a>` : esc(r.external_ref)}</div>` : ''}</td>
      <td>${SEC_LABEL[r.section] || ''}</td><td>${r.qtype || ''}</td><td>${esc(r.subtopic || '')}</td><td>${r.result || ''}</td><td>${r.reason || ''}</td><td>${esc(r.notes || '')}</td>
      <td class="nowrap">${r.resolved ? 'Resolved' : `<button class="btn small rev" data-id="${r.id}" data-ok="1" type="button">Got it</button> <button class="btn small rev" data-id="${r.id}" data-ok="0" type="button">Still shaky</button> <button class="link res" data-id="${r.id}" type="button">Resolve</button>`}</td></tr>`).join('')
      : `<tr><td colspan="9" class="muted">${all ? 'Nothing logged yet.' : 'Nothing due today.'}</td></tr>`;
    tbody.querySelectorAll('.rev').forEach(b => b.addEventListener('click', async () => {
      const r = rows.find(x => x.id === Number(b.dataset.id));
      const ok = b.dataset.ok === '1';
      const count = ok ? r.review_count + 1 : 0;
      const resolved = ok && count >= REVIEW_GAPS.length;
      await must(sb.from('error_log').update({ review_count: count, next_review: addDays(today(), REVIEW_GAPS[Math.min(count, REVIEW_GAPS.length - 1)]), resolved }).eq('id', r.id));
      viewErrors();
    }));
    tbody.querySelectorAll('.res').forEach(b => b.addEventListener('click', async () => {
      await must(sb.from('error_log').update({ resolved: true }).eq('id', Number(b.dataset.id))); viewErrors();
    }));
  };
  main.querySelector('.showall').addEventListener('change', e => draw(e.target.checked));
  draw(false);
  main.querySelector('.extlog').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const { error } = await sb.from('error_log').insert({
      source: fd.get('source'), external_ref: fd.get('ref') || null, section: fd.get('section'), qtype: fd.get('qtype'),
      subtopic: fd.get('subtopic') || null, difficulty: fd.get('difficulty'), result: fd.get('result'), reason: fd.get('reason'),
      time_sec: fd.get('time') ? Number(fd.get('time')) : null, notes: fd.get('notes') || null, next_review: addDays(today(), 1)
    });
    if (error) { flash(main, error.message, 'err'); return; }
    viewErrors();
  });
}

async function viewQuestion(id) {
  const main = shell('', '<div class="loadingtxt">Loading…</div>');
  const [q] = await loadQuestions([Number(id)]);
  if (!q) { main.innerHTML = '<p>Question not found.</p>'; return; }
  main.innerHTML = `<h1>Question #${q.id} <span class="muted">${q.qtype} · ${esc(q.subtopic || '')}</span> ${levelTag(q)}</h1>
    <div class="card"><div class="exam-preview">${questionBody(q, q.stim, null)}</div>
    <p><button class="btn reveal" type="button">Show answer and explanation</button></p><div class="expl" hidden><p><b>Answer:</b> ${esc(answerText(q, q.answer))}</p>${q.explanation || ''}</div></div>`;
  wireBody(main);
  main.querySelector('.reveal').addEventListener('click', () => { main.querySelector('.expl').hidden = false; markCorrect(main, q); });
}

async function viewAnalytics() {
  const main = shell('analytics', '<div class="loadingtxt">Loading…</div>');
  const [allResp, mocks, errs] = await Promise.all([
    fetchAll(() => sb.from('responses').select('correct,time_sec,created_at,answer,confidence,question:questions(section,qtype,subtopic,difficulty,level_band,rating_version)').order('id')),
    must(sb.from('mock_results').select('*').order('taken_on')),
    must(sb.from('error_log').select('section,qtype,subtopic,reason,source'))
  ]);
  // Answers to questions from an earlier bank are left out; their topics and levels no longer match.
  const resp = allResp.filter(r => r.question && !prevBank(r.question));
  const prevCount = allResp.length - resp.length;
  const group = keyFn => {
    const g = {};
    resp.forEach(r => { if (!r.question) return; const k = keyFn(r); g[k] = g[k] || { n: 0, c: 0, t: 0, tc: 0, tw: 0, nw: 0 }; const x = g[k]; x.n++; x.t += Number(r.time_sec); if (r.correct) { x.c++; x.tc += Number(r.time_sec); } else { x.nw++; x.tw += Number(r.time_sec); } });
    return Object.entries(g).sort((a, b) => a[1].c / a[1].n - b[1].c / b[1].n);
  };
  const table = (rows, label) => rows.length ? `<table class="list"><thead><tr><th>${label}</th><th>Done</th><th>Accuracy</th><th></th><th>Avg time</th><th>Avg time when wrong</th></tr></thead><tbody>
    ${rows.map(([k, x]) => `<tr><td>${esc(k)}</td><td>${x.n}</td><td>${pct(x.c, x.n)}%</td><td style="width:30%">${bar(x.c, x.n, pct(x.c, x.n) < 60 ? 'low' : pct(x.c, x.n) < 75 ? 'mid' : '')}</td><td>${fmtSec(x.t / x.n)}</td><td>${x.nw ? fmtSec(x.tw / x.nw) : '—'}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No practice data yet.</p>';
  const byDay = {};
  resp.forEach(r => { const d = r.created_at.slice(0, 10); byDay[d] = byDay[d] || [0, 0]; byDay[d][0]++; if (r.correct) byDay[d][1]++; });
  const days = Object.entries(byDay).sort().slice(-21);
  const maxN = Math.max(1, ...days.map(d => d[1][0]));
  const errReasons = {}; errs.forEach(e => { errReasons[e.reason || 'other'] = (errReasons[e.reason || 'other'] || 0) + 1; });

  main.innerHTML = `<h1>Analytics</h1>
  ${prevCount ? `<p class="muted">${plural(prevCount, 'answer')} to questions from the previous bank ${prevCount > 1 ? 'are' : 'is'} not included.</p>` : ''}
  <div class="card"><h2>Official mocks</h2>${mocks.length ? `<table class="list"><thead><tr><th>Date</th><th>Exam</th><th>Total</th><th>Quant</th><th>Verbal</th><th>DI</th><th>Weight</th></tr></thead><tbody>
    ${mocks.map(m => `<tr><td>${m.taken_on}</td><td>${esc(m.exam)}</td><td><b>${m.total}</b></td><td>${m.quant}</td><td>${m.verbal}</td><td>${m.di}</td><td class="muted">${esc(m.weight)}</td></tr>`).join('')}</tbody></table>
    ${mocks.some(m => m.details?.subskills) ? `<h3>Sub-skill percentiles from official mocks</h3><table class="list"><thead><tr><th>Skill</th>${mocks.map(m => `<th>${m.taken_on}</th>`).join('')}</tr></thead><tbody>
      ${[...new Set(mocks.flatMap(m => Object.keys(m.details?.subskills || {})))].map(k => `<tr><td>${esc(k)}</td>${mocks.map(m => { const v = m.details?.subskills?.[k]; return `<td class="${v !== undefined && v < 30 ? 'slow' : ''}">${v ?? '—'}</td>`; }).join('')}</tr>`).join('')}</tbody></table>` : ''}`
    : '<p class="muted">No mocks recorded.</p>'}</div>
  <div class="card"><h2>Practice volume, last 3 weeks</h2>${days.length ? `<p class="legend"><span><i class="l-ok"></i>Correct</span><span><i class="l-all"></i>Wrong</span></p><div class="spark">${days.map(([d, [n, c]]) => `<div class="sp-col" title="${d}: ${n} questions, ${pct(c, n)}% correct"><span class="sp-bar" style="height:${100 * n / maxN}%"><span class="sp-ok" style="height:${pct(c, n)}%"></span></span><span class="sp-lbl">${d.slice(8)}</span></div>`).join('')}</div>` : '<p class="muted">No practice yet.</p>'}</div>
  <div class="grid2">
    <div class="card"><h2>By section</h2>${table(group(r => SEC_LABEL[r.question.section]), 'Section')}</div>
    <div class="card"><h2>By question level (score band)</h2>${table(group(r => r.question.level_band || r.question.difficulty), 'Level')}</div>
  </div>
  <div class="card"><h2>By confidence rating</h2><p class="muted">"High" with low accuracy means you are confidently wrong: review those first.</p>${table(group(r => r.confidence ? r.confidence[0].toUpperCase() + r.confidence.slice(1) : 'Not rated'), 'Confidence')}</div>
  <div class="card"><h2>By question type</h2>${table(group(r => `${SEC_LABEL[r.question.section]} · ${r.question.qtype}`), 'Type')}</div>
  <div class="card"><h2>By sub-topic (weakest first)</h2>${table(group(r => `${r.question.qtype} · ${r.question.subtopic || '—'}`), 'Sub-topic')}</div>
  <div class="card"><h2>Why you miss questions</h2>${Object.keys(errReasons).length ? `<table class="list"><tbody>${Object.entries(errReasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td><td style="width:50%">${bar(v, errs.length)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Log errors to see this.</p>'}</div>`;
}

async function viewProfile() {
  const main = shell('profile', '');
  main.innerHTML = `<h1>Profile</h1><div class="card"><form class="prof row wrap">
    <label>Name<input name="display_name" value="${esc(profile.display_name || '')}"></label>
    <label>Target score<input name="target_score" type="number" min="205" max="805" step="10" value="${profile.target_score ?? ''}"></label>
    <label>Test date<input name="test_date" type="date" value="${profile.test_date ?? ''}"></label>
    <label class="chk"><input type="checkbox" name="confirm" ${profile.focus?.confirm_responses === true ? 'checked' : ''}> Ask "Response Confirmation" after each answer</label>
    <button class="btn primary" type="submit">Save</button></form></div>
    <div class="card"><h2>Change password</h2><form class="pw row wrap">
      <label>Username<input value="${esc(profile.username || '')}" readonly autocomplete="username"></label>
      <label>New password<input name="pw1" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Repeat new password<input name="pw2" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="btn" type="submit">Change password</button></form></div>
    ${profile.focus?.summary ? `<div class="card"><h2>Your focus areas</h2><div class="plan">${profile.focus.summary}</div></div>` : ''}`;
  main.querySelector('.pw').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    if (f.pw1.value !== f.pw2.value) { flash(main, 'The two passwords do not match.', 'err'); return; }
    const { error } = await sb.auth.updateUser({ password: f.pw1.value });
    if (error) { flash(main, error.message, 'err'); return; }
    f.reset(); flash(main, 'Password changed.');
  });
  main.querySelector('.prof').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const upd = { display_name: fd.get('display_name'), target_score: fd.get('target_score') ? Number(fd.get('target_score')) : null, test_date: fd.get('test_date') || null, focus: { ...(profile.focus || {}), confirm_responses: !!fd.get('confirm') } };
    profile = await must(sb.from('profiles').update(upd).eq('id', session.user.id).select().single());
    flash(main, 'Saved.');
  });
}

// ---------- my questions (private to this account) ----------
const BAND = { easy: '505-555', medium: '605-645', hard: '645-675', '700+': '705-755' };
// Plain text in, safe HTML out: blank lines start a new paragraph, single line breaks stay.
const paras = t => String(t || '').trim().split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
const toHtml = t => paras(t).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

async function viewMine() {
  const main = shell('mine', '<div class="loadingtxt">Loading…</div>');
  const uid = session.user.id;
  const [mine, myStims] = await Promise.all([
    fetchAll(() => sb.from('questions').select('id,section,qtype,subtopic,difficulty,stem,stimulus_id,created_at').eq('owner', uid).eq('active', true).order('id', { ascending: false })),
    must(sb.from('stimuli').select('id,title').eq('owner', uid).eq('kind', 'passage').order('id', { ascending: false }))
  ]);
  main.innerHTML = `<h1>My questions</h1>
  <p class="muted">Questions you add here are private to your account: no other account can see them. They are used in your custom sets (Practice), and the no-repeat rule applies to them too. Supported types: Problem Solving, Data Sufficiency, Critical Reasoning and Reading Comprehension.</p>
  <div class="card"><h2>Add a question</h2><form class="addq">
    <div class="row wrap"><label>Type<select name="qtype"><option value="PS">Quant · Problem Solving</option><option value="DS">Data Insights · Data Sufficiency</option><option value="CR">Verbal · Critical Reasoning</option><option value="RC">Verbal · Reading Comprehension</option></select></label>
      <label>Difficulty<select name="difficulty">${Object.entries(BAND).map(([d, b]) => `<option value="${d}" ${d === 'hard' ? 'selected' : ''}>${d} (${b})</option>`).join('')}</select></label>
      <label class="grow">Sub-topic<input name="subtopic" placeholder="e.g. Weaken, Remainders, Inference" maxlength="80"></label>
      <label class="grow">Source note (optional)<input name="srcnote" placeholder="e.g. OG 2025 Q123" maxlength="80"></label></div>
    <div class="rc-only" hidden><div class="row wrap"><label class="grow">Passage<select name="stim"><option value="new">New passage…</option>${myStims.map(s => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select></label></div>
      <div class="new-passage"><label class="grow">Passage title<input name="ptitle" maxlength="120"></label>
      <label class="grow">Passage text (leave a blank line between paragraphs)<textarea name="ptext" rows="8"></textarea></label></div></div>
    <label class="grow"><span class="stem-lbl">Question</span><textarea name="stem" rows="4" required></textarea></label>
    <div class="ds-only" hidden><label class="grow">Statement (1)<input name="s1"></label><label class="grow">Statement (2)<input name="s2"></label></div>
    <div class="mc-only">${LETTERS.slice(0, 5).map((L, i) => `<label class="grow">Choice ${L}<input name="c${i}"></label>`).join('')}</div>
    <div class="row wrap"><label>Correct answer<select name="ans">${LETTERS.slice(0, 5).map((L, i) => `<option value="${i}">${L}</option>`).join('')}</select></label></div>
    <label class="grow">Explanation (optional)<textarea name="expl" rows="4"></textarea></label>
    <button class="btn primary" type="submit">Save question</button>
  </form></div>
  <div class="card"><h2>Saved (${mine.length})</h2>${mine.length ? `<table class="list"><thead><tr><th>#</th><th>Type</th><th>Sub-topic</th><th>Difficulty</th><th>Question</th><th></th></tr></thead><tbody>
    ${mine.map(q => `<tr><td><a href="#/q/${q.id}">${q.id}</a></td><td>${q.qtype}</td><td>${esc(q.subtopic || '')}</td><td>${q.difficulty}</td><td>${esc(stripTags(q.stem).slice(0, 90))}</td><td><button class="link del" data-id="${q.id}" type="button">Remove</button></td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">None yet.</p>'}</div>`;

  const f = main.querySelector('.addq');
  const sync = () => {
    const t = f.qtype.value;
    main.querySelector('.rc-only').hidden = t !== 'RC';
    main.querySelector('.new-passage').hidden = t !== 'RC' || f.stim.value !== 'new';
    main.querySelector('.ds-only').hidden = t !== 'DS';
    main.querySelector('.mc-only').hidden = t === 'DS';
    main.querySelector('.stem-lbl').textContent = t === 'DS' ? 'Question (without the statements)' : 'Question';
  };
  f.qtype.addEventListener('change', sync); f.stim.addEventListener('change', sync); sync();

  f.addEventListener('submit', async e => {
    e.preventDefault();
    const t = f.qtype.value;
    const section = t === 'PS' ? 'quant' : t === 'DS' ? 'di' : 'verbal';
    let stem = toHtml(f.stem.value);
    let choices = null;
    if (t === 'DS') {
      if (!f.s1.value.trim() || !f.s2.value.trim()) { flash(main, 'Enter both statements.', 'err'); return; }
      stem += `<p>(1) ${esc(f.s1.value.trim())}<br>(2) ${esc(f.s2.value.trim())}</p>`;
    } else {
      choices = [0, 1, 2, 3, 4].map(i => f[`c${i}`].value.trim());
      if (choices.some(c => !c)) { flash(main, 'Fill in all five answer choices.', 'err'); return; }
      choices = choices.map(esc);
    }
    try {
      let stimulus_id = null;
      if (t === 'RC') {
        if (f.stim.value === 'new') {
          if (!f.ptitle.value.trim() || !paras(f.ptext.value).length) { flash(main, 'Enter the passage title and text.', 'err'); return; }
          const s = await must(sb.from('stimuli').insert({ kind: 'passage', title: f.ptitle.value.trim(), content: { paragraphs: paras(f.ptext.value).map(p => esc(p).replace(/\n/g, ' ')) }, owner: uid }).select('id').single());
          stimulus_id = s.id;
        } else stimulus_id = Number(f.stim.value);
      }
      const d = f.difficulty.value;
      const note = f.srcnote.value.trim();
      await must(sb.from('questions').insert({
        section, qtype: t, subtopic: f.subtopic.value.trim() || null, difficulty: d, level_band: BAND[d], stimulus_id,
        stem, choices, answer: { choice: Number(f.ans.value) }, explanation: toHtml(f.expl.value) || null,
        tags: note ? ['mine', note] : ['mine'], source: 'user', batch: 'user', owner: uid
      }));
      sessionStorage.setItem('note', 'Question saved.');
      viewMine();
    } catch (err) {
      flash(main, /duplicate key/.test(err.message) ? 'You have already saved this question.' : err.message, 'err');
    }
  });

  main.querySelectorAll('.del').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Remove this question? It will no longer appear in new sets. Past results that used it are kept.')) return;
    await must(sb.from('questions').update({ active: false }).eq('id', b.dataset.id).eq('owner', uid));
    viewMine();
  }));
  const note = sessionStorage.getItem('note');
  if (note) { sessionStorage.removeItem('note'); flash(main, note); }
}

// ---------- router ----------
async function route() {
  const { data } = await sb.auth.getSession();
  session = data.session;
  const hash = location.hash.replace(/^#\/?/, '') || 'today';
  if (!session) { viewLogin(); return; }
  const [name, arg] = hash.split('/');
  const views = { quant: () => viewSection('quant'), verbal: () => viewSection('verbal'), di: () => viewSection('di'), practice: viewPractice, set: viewSet, result: viewResult, errors: viewErrors, analytics: viewAnalytics, profile: viewProfile, q: viewQuestion, mine: viewMine };
  try {
    if (!profile || profile.id !== session.user.id) {
      profile = await must(sb.from('profiles').select('*').eq('id', session.user.id).single());
    }
    await (views[name] || viewToday)(arg);
  } catch (err) {
    app.innerHTML = `<div class="boot">Something went wrong: ${esc(err.message)} <a href="#/today">Back</a></div>`;
  }
}

window.addEventListener('hashchange', route);
sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') { profile = null; route(); } });
route();
