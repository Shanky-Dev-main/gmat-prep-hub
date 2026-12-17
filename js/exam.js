// Test screen modelled on the official practice layout:
// title bar (bookmark, "N of M"), blue tool bar (Questions, notes, calculator, timer),
// light action bar (Confidence Rating, Pause, Next), then Question Review & Edit (3 edits).
import { sb } from './db.js';
import { questionBody, wireBody, readAnswer, isCorrect, esc } from './render.js';
import { createCalculator } from './calc.js';
import { scoreSection } from './adaptive.js';

const LOAD_MS = 400;
const SECTION_NAMES = { quant: 'Quantitative Reasoning', verbal: 'Verbal Reasoning', di: 'Data Insights', mixed: 'Practice Set' };

const ICON = {
  bookmark: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M6 3h12v18l-6-4.5L6 21z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  bookmarkOn: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M6 3h12v18l-6-4.5L6 21z" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  grid: '<svg viewBox="0 0 24 24" width="24" height="24"><rect x="3" y="3" width="8" height="8" rx="1" fill="currentColor"/><rect x="13" y="3" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="3" y="13" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13" y="13" width="8" height="8" rx="1" fill="currentColor"/></svg>',
  notes: '<svg viewBox="0 0 24 24" width="22" height="22"><rect x="5" y="3" width="14" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 8h8M8 12h8M8 16h5" stroke="currentColor" stroke-width="1.8"/></svg>',
  calc: '<svg viewBox="0 0 24 24" width="22" height="22"><rect x="5" y="2.5" width="14" height="19" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="8" y="5.5" width="8" height="4" fill="currentColor"/><g fill="currentColor"><circle cx="9" cy="13" r="1.1"/><circle cx="12" cy="13" r="1.1"/><circle cx="15" cy="13" r="1.1"/><circle cx="9" cy="17" r="1.1"/><circle cx="12" cy="17" r="1.1"/><circle cx="15" cy="17" r="1.1"/></g></svg>',
  clock: '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#fff"/><path d="M12 6v6l4 2" stroke="#2b6aa3" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M7 12h9M12.5 8l4 4-4 4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="6" y="4" width="4" height="16" fill="currentColor"/><rect x="14" y="4" width="4" height="16" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>'
};

export function startExam(root, opts) {
  const { title, userName = '', timeLimitSec, setId, section, confirmResponses = false, onDone, onExit } = opts;
  // A test left with Save and exit comes back with its saved state (from attempt_drafts) and carries on.
  const resume = opts.resume || null;
  // Adaptive sections start empty: each next question is chosen from the first answers so far.
  // On resume, the questions already shown are passed in and the engine continues from its saved state.
  const engine = opts.adaptive || null;
  const questions = engine ? [...(opts.questions || [])] : opts.questions;
  const n = engine ? engine.n : questions.length;
  const firstCorrect = resume?.firstCorrect ? [...resume.firstCorrect] : [];
  const pathSoFar = () => questions.map((q, i) => ({ q, correct: firstCorrect[i] }));
  const st = {
    phase: 'intro', idx: 0, answers: {}, times: {}, bookmarks: new Set(), confidence: {}, notes: {},
    edited: new Set(), editsLeft: 3, remaining: timeLimitSec, paused: false, readOnly: false,
    startedAt: null, enterAt: null, warned: false, timer: null, reviewOrigin: {}, finished: false
  };
  if (resume) Object.assign(st, {
    answers: resume.answers || {}, times: resume.times || {}, bookmarks: new Set(resume.bookmarks || []),
    confidence: resume.confidence || {}, notes: resume.notes || {}, edited: new Set(resume.edited || []),
    editsLeft: resume.editsLeft ?? 3, remaining: resume.remaining ?? timeLimitSec, warned: !!resume.warned,
    startedAt: resume.startedAt ? new Date(resume.startedAt) : null
  });
  const answeredCount = () => questions.filter((q, i) => st.answers[i]).length;

  root.innerHTML = `
  <div class="exam">
    <div class="ex-top">
      <div class="ex-title">${esc(title)}${userName ? ' - ' + esc(userName) : ''}</div>
      <div class="ex-status">
        <button class="ex-icon ex-bookmark" type="button" title="Bookmark for review" aria-pressed="false"></button>
        <span class="ex-count"></span>
      </div>
    </div>
    <div class="ex-tools">
      <button class="ex-tool ex-qlist" type="button" title="Questions">Questions <span class="ic">${ICON.grid}</span></button>
      <button class="ex-tool ex-notes-btn" type="button" title="Notes">${ICON.notes}</button>
      <button class="ex-tool ex-calc-btn" type="button" title="Calculator" ${section === 'di' ? '' : 'hidden'}>${ICON.calc}</button>
      <span class="ex-spacer"></span>
      <button class="ex-time" type="button" title="Hide or show the timer">${ICON.clock}<span class="ex-time-txt"></span></button>
    </div>
    <div class="ex-actions">
      <div class="ex-conf"><span class="ex-conf-lbl">Confidence Rating:</span>
        ${['low', 'medium', 'high'].map(c => `<button class="conf-btn" data-c="${c}" type="button">${c[0].toUpperCase() + c.slice(1)}</button>`).join('')}
      </div>
      <span class="ex-spacer"></span>
      <button class="ex-link ex-end" type="button">Exit</button>
      <button class="ex-link ex-pause" type="button">Pause <span class="ic">${ICON.pause}</span></button>
      <button class="ex-link ex-review-back" type="button" hidden>Review &amp; Edit <span class="ic">${ICON.next}</span></button>
      <button class="ex-link ex-next" type="button"><span class="lbl">Next</span> <span class="ic">${ICON.next}</span></button>
    </div>
    <div class="ex-body"></div>
    <div class="ex-loading" hidden><div class="spinner"></div><div>Loading…</div></div>
    <div class="ex-paused" hidden><div class="ex-paused-box"><h2>Paused</h2><p>The timer is stopped and the question is hidden.</p>
      <div class="ex-paused-btns"><button class="ex-btn ex-resume" type="button">Resume</button><button class="ex-btn ex-saveexit" type="button">Save and exit</button><button class="ex-btn ex-endexam" type="button">End exam</button></div>
      <p class="ex-paused-note">Save and exit keeps your place and the time left; you can resume later from any device. End exam finishes now and shows your results.</p></div></div>
    <div class="ex-modal-wrap" hidden><div class="ex-modal" role="dialog" aria-modal="true"></div></div>
    <div class="ex-panel ex-notes" hidden>
      <div class="ex-panel-head">Notes <span class="ex-notes-q"></span><button class="ex-panel-x" type="button" aria-label="Close notes">&#10005;</button></div>
      <textarea class="ex-notes-txt" placeholder="Scratch work for this question. Saved with your results."></textarea>
    </div>
    <div class="calc-host"></div>
  </div>`;

  const $ = s => root.querySelector(s);
  const examEl = $('.exam');
  const body = $('.ex-body');
  const calc = section === 'di' ? createCalculator($('.calc-host')) : null;

  const fmt = sec => {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return (h ? h + ':' : '') + `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  const inQ = () => st.phase === 'q' || st.phase === 'reviewq';
  let showTime = true;

  function renderTop() {
    const t = $('.ex-time-txt');
    t.textContent = st.phase === 'intro' ? fmt(timeLimitSec) : (showTime ? fmt(st.remaining) : 'Show time');
    $('.ex-time').classList.toggle('low', st.phase !== 'intro' && st.remaining <= 300);
    $('.ex-count').textContent = inQ() ? `${st.idx + 1} of ${n}` : `${n} questions`;
    const bm = $('.ex-bookmark');
    bm.hidden = !inQ();
    const on = st.bookmarks.has(st.idx);
    bm.innerHTML = on ? ICON.bookmarkOn : ICON.bookmark;
    bm.classList.toggle('on', on);
    bm.setAttribute('aria-pressed', String(on));
    $('.ex-conf').style.visibility = inQ() ? 'visible' : 'hidden';
    root.querySelectorAll('.conf-btn').forEach(b => {
      b.classList.toggle('on', st.confidence[st.idx] === b.dataset.c);
      b.disabled = st.phase === 'reviewq' && st.readOnly;
    });
    $('.ex-notes-btn').disabled = !inQ();
    $('.ex-pause').hidden = st.phase === 'intro' || st.finished;
    $('.ex-end').hidden = st.phase !== 'intro';
    $('.ex-review-back').hidden = st.phase !== 'reviewq';
    $('.ex-next').hidden = st.phase === 'reviewq' || st.finished;
    $('.ex-next .lbl').textContent = st.phase === 'intro' ? (resume ? 'Resume' : 'Start') : st.phase === 'review' ? 'End Section' : 'Next';
    $('.ex-notes-q').textContent = inQ() ? `(question ${st.idx + 1})` : '';
  }

  function tick() {
    // The exam screen was left (back button or a link): stop the clock instead of ticking on a removed page.
    if (!examEl.isConnected) { clearInterval(st.timer); if (!st.finished) { if (inQ()) leaveQuestion(); saveDraft(); } return; }
    if (st.finished || st.paused) return;
    st.remaining -= 1;
    if (st.remaining % 30 === 0) saveDraft();
    if (!st.warned && st.remaining <= 300 && st.remaining > 0 && timeLimitSec > 600) {
      st.warned = true;
      modal('Time Warning', 'You have 5 minutes remaining in this section.', [{ label: 'OK' }]);
    }
    if (st.remaining <= 0) { st.remaining = 0; renderTop(); timeUp(); return; }
    renderTop();
  }

  function loading(cb) {
    $('.ex-loading').hidden = false;
    setTimeout(() => { $('.ex-loading').hidden = true; cb(); }, LOAD_MS);
  }

  function modal(heading, text, buttons) {
    return new Promise(resolve => {
      const wrap = $('.ex-modal-wrap');
      const m = $('.ex-modal');
      const prev = document.activeElement;
      m.innerHTML = `<div class="ex-modal-head">${esc(heading)}</div><div class="ex-modal-text">${text}</div>
        <div class="ex-modal-btns">${buttons.map((b, i) => `<button class="ex-btn" data-i="${i}" type="button">${esc(b.label)}</button>`).join('')}</div>`;
      wrap.hidden = false;
      m.querySelector('button')?.focus();
      m.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
        wrap.hidden = true;
        prev?.focus?.();
        resolve(buttons[Number(btn.dataset.i)].value);
      }));
    });
  }

  function saveNotes() {
    if (inQ()) {
      const v = $('.ex-notes-txt').value.trim();
      if (v) st.notes[st.idx] = v; else delete st.notes[st.idx];
    }
  }

  function enterQuestion(i) {
    st.idx = i;
    st.enterAt = performance.now();
    const q = questions[i];
    st.reviewOrigin[i] = JSON.stringify(st.answers[i] ?? null);
    body.innerHTML = `<div class="q-wrap ${q.qtype}">${questionBody(q, q.stim, st.answers[i])}</div>`;
    body.scrollTop = 0;
    wireBody(body);
    if (st.phase === 'reviewq' && st.readOnly) body.querySelectorAll('input, select.gi-select').forEach(el => { el.disabled = true; });
    $('.ex-notes-txt').value = st.notes[i] || '';
    renderTop();
  }

  function leaveQuestion() {
    saveNotes();
    const i = st.idx;
    if (st.enterAt != null) {
      st.times[i] = (st.times[i] || 0) + (performance.now() - st.enterAt) / 1000;
      st.enterAt = null;
    }
  }

  // Progress is saved to the account after every answer, on pause, every 30 seconds and when the page is hidden,
  // so Save and exit (or a closed tab) can be resumed. Saves run one at a time; the latest state always wins.
  let saving = null, saveAgain = false;
  function draftState() {
    const times = { ...st.times };
    if (inQ() && st.enterAt != null) times[st.idx] = (times[st.idx] || 0) + (performance.now() - st.enterAt) / 1000;
    return {
      phase: st.phase === 'intro' ? 'q' : st.phase, idx: st.idx, answers: st.answers, times,
      bookmarks: [...st.bookmarks], confidence: st.confidence, notes: st.notes, edited: [...st.edited],
      editsLeft: st.editsLeft, remaining: Math.max(0, Math.round(st.remaining)), warned: st.warned,
      startedAt: st.startedAt?.toISOString() || null, firstCorrect, engine: engine ? engine.state() : null
    };
  }
  async function saveDraft() {
    if (st.finished || !setId || (st.phase === 'intro' && !resume)) return true;
    if (saving) { saveAgain = true; return saving; }
    saving = (async () => {
      let ok = true;
      do {
        saveAgain = false;
        const state = draftState();
        const { error } = await sb.from('attempt_drafts').upsert({
          set_id: setId, question_ids: questions.map(q => q.id), answered: answeredCount(), total: n,
          remaining_sec: state.remaining, state, updated_at: new Date().toISOString()
        }, { onConflict: 'user_id,set_id' });
        ok = !error;
      } while (saveAgain && !st.finished);
      saving = null;
      return ok;
    })();
    return saving;
  }

  function showIntro() {
    st.phase = 'intro';
    const sec = SECTION_NAMES[section] || 'Practice Set';
    if (resume) {
      body.innerHTML = `<div class="intro">
        <h2>${esc(sec)}</h2>
        <p><b>${esc(title)}</b></p>
        <ul><li>Answered so far: ${answeredCount()} of ${n}</li><li>Time left: ${fmt(st.remaining)}</li></ul>
        <p>You saved this ${engine ? 'section' : 'set'} and left. Your answers, bookmarks, confidence ratings and notes are as you left them.</p>
        <p>Click <b>Resume</b> to carry on. The clock starts again when you do.</p></div>`;
      renderTop();
      return;
    }
    body.innerHTML = `<div class="intro">
      <h2>${esc(sec)}</h2>
      <p><b>${esc(title)}</b></p>
      <ul><li>Questions: ${n}</li><li>Time: ${Math.round(timeLimitSec / 60)} minutes</li></ul>
      <p>Answer each question before moving on. Use <b>Bookmark</b> (top right) to mark questions to revisit, and the <b>Confidence Rating</b> buttons to record how sure you were. <b>Notes</b> opens a scratch pad${section === 'di' ? ' and the <b>calculator</b> icon opens the on-screen calculator' : ''}.</p>
      <p>After the last question you can review any question and change up to <b>three</b> answers while time remains.</p>
      ${engine ? `<p><b>This section is adaptive</b>, like the real GMAT: each answer decides how hard the next question is. Your section score (60–90) depends on how hard the questions you answer correctly are, not only on how many you get right. Questions you don't reach before time runs out lower your score, so answer every question.</p>` : ''}
      <p>Click <b>Start</b> to begin. The clock starts on the first question.</p></div>`;
    renderTop();
  }

  async function next() {
    if (st.phase === 'intro') {
      st.timer = setInterval(tick, 1000);
      if (resume) {
        // Back to where it was left: the review screen, or the first question not yet answered.
        const firstOpen = questions.findIndex((q, i) => !st.answers[i]);
        const atReview = resume.phase === 'review' || resume.phase === 'reviewq' || (firstOpen < 0 && questions.length >= n);
        if (atReview) { loading(showReview); return; }
        st.phase = 'q';
        let i = firstOpen < 0 ? questions.length : firstOpen;
        if (engine && i >= questions.length && questions.length < n) questions.push(...engine.next(pathSoFar()));
        if (i >= questions.length) { loading(showReview); return; }
        loading(() => enterQuestion(i));
        return;
      }
      st.phase = 'q';
      st.startedAt = new Date();
      if (engine) questions.push(...engine.next([]));
      loading(() => enterQuestion(0));
      return;
    }
    if (st.phase === 'q') {
      const ans = readAnswer(body, questions[st.idx]);
      if (!ans) {
        await modal('Answer Required', 'You cannot continue with this question unanswered.', [{ label: 'OK' }]);
        return;
      }
      if (confirmResponses) {
        const ok = await modal('Response Confirmation', 'Click <b>Yes</b> to confirm your response and continue to the next question.', [{ label: 'Yes', value: true }, { label: 'No', value: false }]);
        if (!ok) return;
      }
      st.answers[st.idx] = ans;
      firstCorrect[st.idx] = isCorrect(questions[st.idx], ans);
      leaveQuestion();
      if (engine && st.idx === questions.length - 1 && questions.length < n) questions.push(...engine.next(pathSoFar()));
      if (st.idx < questions.length - 1) { st.idx += 1; loading(() => enterQuestion(st.idx)); }
      else { st.phase = 'review'; loading(showReview); }
      saveDraft();
      return;
    }
    if (st.phase === 'review') {
      const ok = await modal('End Section', 'Are you sure you want to end this section? You will not be able to return to it.', [{ label: 'Yes', value: true }, { label: 'No', value: false }]);
      if (ok) finish();
    }
  }

  function confLabel(i) { return st.confidence[i] ? st.confidence[i][0].toUpperCase() + st.confidence[i].slice(1) : ''; }

  function showReview() {
    st.phase = 'review';
    body.innerHTML = `<div class="review">
      <h2>Question Review &amp; Edit</h2>
      <p>Click a question to review it. You may change your answers to up to <b>three</b> questions. Edits remaining: <b class="edits-left">${st.editsLeft}</b></p>
      <table class="review-table"><thead><tr><th>Question</th><th>Bookmarked</th><th>Confidence</th><th>Status</th></tr></thead><tbody>
      ${questions.map((q, i) => `<tr data-i="${i}" class="review-row" tabindex="0"><td><span class="lnk">${i + 1}</span></td>
        <td>${st.bookmarks.has(i) ? '<span class="bm-on">' + ICON.bookmarkOn + '</span>' : ''}</td>
        <td>${confLabel(i)}</td>
        <td>${st.answers[i] ? (st.edited.has(i) ? 'Answered (edited)' : 'Answered') : 'Not answered'}</td></tr>`).join('')}
      </tbody></table></div>`;
    body.querySelectorAll('.review-row').forEach(tr => {
      const open = () => openForReview(Number(tr.dataset.i));
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });
    renderTop();
  }

  function openForReview(i) {
    if (st.editsLeft === 0 && !st.edited.has(i)) {
      modal('No Edits Remaining', 'You have used all three edits. You can still view this question, but your answer will not change.', [{ label: 'OK' }])
        .then(() => { st.phase = 'reviewq'; st.readOnly = true; loading(() => enterQuestion(i)); });
      return;
    }
    st.phase = 'reviewq';
    st.readOnly = false;
    loading(() => enterQuestion(i));
  }

  function backToReview() {
    const i = st.idx;
    const ans = readAnswer(body, questions[i]);
    if (ans && !st.readOnly && JSON.stringify(ans) !== st.reviewOrigin[i]) {
      if (!st.edited.has(i)) { st.edited.add(i); st.editsLeft -= 1; }
      st.answers[i] = ans;
    }
    leaveQuestion();
    saveDraft();
    loading(showReview);
  }

  function showQuestionList() {
    const canJump = st.phase === 'review' || st.phase === 'reviewq';
    const rows = questions.map((q, i) => `<tr data-i="${i}" class="${canJump ? 'review-row' : ''} ${i === st.idx && inQ() ? 'cur' : ''}">
      <td>${i + 1}</td><td>${q.qtype}</td><td>${st.bookmarks.has(i) ? '<span class="bm-on">' + ICON.bookmarkOn + '</span>' : ''}</td>
      <td>${confLabel(i)}</td><td>${st.answers[i] ? 'Answered' : (i === st.idx && inQ() ? 'Current' : 'Not answered')}</td></tr>`).join('');
    const wrap = $('.ex-modal-wrap');
    const m = $('.ex-modal');
    m.classList.add('wide');
    m.innerHTML = `<div class="ex-modal-head">Questions</div>
      <div class="ex-modal-text"><div class="qlist-scroll"><table class="review-table"><thead><tr><th>#</th><th>Type</th><th>Bookmarked</th><th>Confidence</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted-s">${canJump ? 'Click a question to open it.' : 'You can open any question after you reach Question Review &amp; Edit at the end of the section.'}</p></div>
      <div class="ex-modal-btns"><button class="ex-btn ql-close" type="button">Close</button></div>`;
    wrap.hidden = false;
    const close = () => { wrap.hidden = true; m.classList.remove('wide'); };
    m.querySelector('.ql-close').addEventListener('click', close);
    m.querySelector('.ql-close').focus();
    if (canJump) m.querySelectorAll('tr[data-i]').forEach(tr => tr.addEventListener('click', () => {
      close();
      if (st.phase === 'reviewq') { backToReviewThen(Number(tr.dataset.i)); } else openForReview(Number(tr.dataset.i));
    }));
  }

  function backToReviewThen(i) {
    const cur = st.idx;
    const ans = readAnswer(body, questions[cur]);
    if (ans && !st.readOnly && JSON.stringify(ans) !== st.reviewOrigin[cur]) {
      if (!st.edited.has(cur)) { st.edited.add(cur); st.editsLeft -= 1; }
      st.answers[cur] = ans;
    }
    leaveQuestion();
    saveDraft();
    st.phase = 'review';
    openForReview(i);
  }

  function setPaused(p) {
    if (st.phase === 'intro' || st.finished) return;
    st.paused = p;
    $('.ex-paused').hidden = !p;
    if (p && inQ()) leaveQuestion();
    if (!p && inQ()) st.enterAt = performance.now();
    if (!p) $('.ex-pause').focus(); else { $('.ex-resume').focus(); saveDraft(); }
  }

  // Save and exit: nothing is scored or shown; the test waits to be resumed.
  async function saveAndExit() {
    const btn = $('.ex-saveexit');
    btn.disabled = true; btn.textContent = 'Saving…';
    const ok = await saveDraft();
    btn.disabled = false; btn.textContent = 'Save and exit';
    if (!ok) { await modal('Could Not Save', 'Your progress could not be saved. Check your connection and try again, or resume the test.', [{ label: 'OK' }]); return; }
    st.finished = true;
    clearInterval(st.timer);
    calc?.hide();
    onExit && onExit();
  }

  // End exam: finish now and score it. Unanswered questions count as wrong (in a sectional, questions
  // not reached lower the score, as on the official exam).
  async function endExam() {
    const text = engine
      ? 'End this section now? It will be scored as it stands: questions you have not reached lower your score, as on the official exam. You will then see your results and the solutions.'
      : 'End this set now? Unanswered questions count as wrong and as seen. You will then see your results and the solutions for every question.';
    const ok = await modal('End Exam', text, [{ label: 'End exam', value: true }, { label: 'Cancel', value: false }]);
    if (!ok) return;
    $('.ex-paused').hidden = true;
    st.paused = false;
    finish();
  }

  function timeUp() {
    clearInterval(st.timer);
    if (inQ()) leaveQuestion();
    modal('Time Expired', 'Time for this section has expired. Your answers have been recorded.', [{ label: 'OK' }]).then(finish);
  }

  async function finish() {
    if (st.finished) return;
    st.finished = true;
    clearInterval(st.timer);
    calc?.hide();
    $('.ex-notes').hidden = true;
    renderTop();
    body.innerHTML = '<div class="intro"><h2>Saving your results…</h2></div>';
    const rows = questions.map((q, i) => ({
      question_id: q.id, position: i + 1, answer: st.answers[i] ?? null,
      correct: isCorrect(q, st.answers[i]), time_sec: Math.round((st.times[i] || 0) * 10) / 10,
      bookmarked: st.bookmarks.has(i), changed: st.edited.has(i),
      confidence: st.confidence[i] || null, notes: st.notes[i] || null
    }));
    const correct = rows.filter(r => r.correct).length;
    const totalTime = rows.reduce((a, r) => a + r.time_sec, 0);
    // Adaptive score: final answers (after Review & Edit) on the questions shown, weighted by their
    // difficulty; questions not reached count as wrong.
    const sc = engine ? scoreSection(section, questions.map((q, i) => ({ q, correct: rows[i].correct }))) : null;
    try {
      const { data: att, error } = await sb.from('attempts').insert({
        set_id: setId ?? null, title, mode: engine ? 'adaptive' : 'timed', started_at: st.startedAt?.toISOString(),
        finished_at: new Date().toISOString(), total_time_sec: Math.round(totalTime), correct, total: n,
        edits_used: 3 - st.editsLeft, section: section === 'mixed' ? null : section, adaptive: !!engine,
        theta: sc ? Math.round(sc.theta * 1000) / 1000 : null, theta_se: sc ? Math.round(sc.se * 1000) / 1000 : null,
        section_score: sc ? sc.score : null
      }).select('id').single();
      if (error) throw error;
      const { error: e2 } = await sb.from('responses').insert(rows.map(r => ({ ...r, attempt_id: att.id })));
      if (e2) throw e2;
      // The test now counts; its saved progress is no longer needed. Wait for any save still in flight first,
      // so it can't recreate the draft after the delete.
      if (setId) { if (saving) await saving; await sb.from('attempt_drafts').delete().eq('set_id', setId); }
      onDone && onDone(att.id);
    } catch (err) {
      localStorage.setItem('unsaved-attempt', JSON.stringify({ title, setId, rows, at: Date.now() }));
      body.innerHTML = `<div class="intro"><h2>Could not save</h2><p>${esc(err.message)}</p><p>Your answers are kept in this browser. Reload the page to retry saving.</p></div>`;
    }
  }

  // Panels
  function dragBy(panel, handle) {
    handle.addEventListener('mousedown', e => {
      if (e.target.closest('button')) return;
      const r = panel.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = ev => { panel.style.left = Math.max(0, ev.clientX - dx) + 'px'; panel.style.top = Math.max(0, ev.clientY - dy) + 'px'; panel.style.right = 'auto'; };
      const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
  }
  dragBy($('.ex-notes'), $('.ex-notes .ex-panel-head'));
  $('.ex-notes-txt').addEventListener('input', saveNotes);
  $('.ex-notes .ex-panel-x').addEventListener('click', () => { $('.ex-notes').hidden = true; $('.ex-notes-btn').focus(); });

  // Wiring
  $('.ex-next').addEventListener('click', next);
  $('.ex-review-back').addEventListener('click', backToReview);
  $('.ex-time').addEventListener('click', () => { showTime = !showTime; renderTop(); });
  $('.ex-bookmark').addEventListener('click', () => {
    if (st.bookmarks.has(st.idx)) st.bookmarks.delete(st.idx); else st.bookmarks.add(st.idx);
    renderTop();
  });
  root.querySelectorAll('.conf-btn').forEach(b => b.addEventListener('click', () => {
    if (!inQ()) return;
    st.confidence[st.idx] = st.confidence[st.idx] === b.dataset.c ? undefined : b.dataset.c;
    if (!st.confidence[st.idx]) delete st.confidence[st.idx];
    renderTop();
  }));
  $('.ex-qlist').addEventListener('click', showQuestionList);
  $('.ex-notes-btn').addEventListener('click', () => {
    const p = $('.ex-notes'); p.hidden = !p.hidden; if (!p.hidden) $('.ex-notes-txt').focus();
  });
  $('.ex-calc-btn').addEventListener('click', () => calc?.toggle());
  $('.ex-pause').addEventListener('click', () => setPaused(true));
  $('.ex-resume').addEventListener('click', () => setPaused(false));
  // Exit is only offered before the clock starts; once started, leaving goes through Pause.
  $('.ex-end').addEventListener('click', () => { if (st.phase === 'intro') onExit && onExit(); });
  $('.ex-saveexit').addEventListener('click', saveAndExit);
  $('.ex-endexam').addEventListener('click', endExam);
  // Closing the tab or switching away counts as Save and exit: the latest state is saved.
  const onHide = () => {
    if (!examEl.isConnected || st.finished) { document.removeEventListener('visibilitychange', onHide); return; }
    if (document.visibilityState === 'hidden') saveDraft();
  };
  document.addEventListener('visibilitychange', onHide);

  showIntro();
}
