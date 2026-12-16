// Renders one question in the test layout and reads the answer back.
// Content in stems, passages and explanations is written by the question author (trusted HTML).

export const DS_CHOICES = [
  'Statement (1) ALONE is sufficient, but statement (2) alone is not sufficient.',
  'Statement (2) ALONE is sufficient, but statement (1) alone is not sufficient.',
  'BOTH statements TOGETHER are sufficient, but NEITHER statement ALONE is sufficient.',
  'EACH statement ALONE is sufficient.',
  'Statements (1) and (2) TOGETHER are NOT sufficient.'
];

export const DS_DIRECTIONS = 'This data sufficiency problem consists of a question and two statements, labeled (1) and (2), in which certain data are given. You have to decide whether the data given in the statements are sufficient for answering the question. Using the data given in the statements, plus your knowledge of mathematics and everyday facts, choose the answer that best describes the data.';

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function radioList(name, options, selected) {
  return `<div class="choices">${options.map((opt, i) => `
    <label class="choice${selected === i ? ' selected' : ''}">
      <input type="radio" name="${name}" value="${i}" ${selected === i ? 'checked' : ''}>
      <span class="radio"></span><span class="choice-text">${opt}</span>
    </label>`).join('')}</div>`;
}

function stimulusPane(stim) {
  if (!stim) return '';
  const c = stim.content || {};
  if (stim.kind === 'passage') {
    return `<div class="stim-body passage">${(c.paragraphs || []).map(p => `<p>${p}</p>`).join('')}</div>`;
  }
  if (stim.kind === 'msr') {
    const tabs = c.tabs || [];
    return `<div class="msr">
      <div class="msr-tabs">${tabs.map((t, i) => `<button type="button" class="msr-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${esc(t.title)}</button>`).join('')}</div>
      ${tabs.map((t, i) => `<div class="stim-body msr-panel" data-panel="${i}" ${i === 0 ? '' : 'hidden'}>${t.html}</div>`).join('')}
    </div>`;
  }
  if (stim.kind === 'table') return tablePane(c);
  if (stim.kind === 'graph') return `<div class="stim-body">${c.html || ''}</div>`;
  return '';
}

function tablePane(c) {
  const cols = c.columns || [];
  return `<div class="stim-body ta">
    ${c.intro ? `<p>${c.intro}</p>` : ''}
    <div class="ta-sort">Sort By: <select class="ta-sort-select"><option value="">Select…</option>${cols.map((col, i) => `<option value="${i}">${esc(col)}</option>`).join('')}</select></div>
    <table class="data-table"><thead><tr>${cols.map(col => `<th>${esc(col)}</th>`).join('')}</tr></thead>
    <tbody>${(c.rows || []).map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  </div>`;
}

function yesNoTable(q, answer) {
  const ch = q.choices;
  const sel = answer?.rows || [];
  return `${ch.prompt ? `<p class="q-prompt">${ch.prompt}</p>` : ''}
  <table class="yn-table"><thead><tr>${ch.labels.map(l => `<th class="yn-col">${esc(l)}</th>`).join('')}<th></th></tr></thead>
  <tbody>${ch.statements.map((s, r) => `<tr>${ch.labels.map((_, c) => `
    <td class="yn-col"><label class="yn-cell"><input type="radio" name="row${r}" value="${c}" ${sel[r] === c ? 'checked' : ''}><span class="radio"></span></label></td>`).join('')}
    <td class="yn-text">${s}</td></tr>`).join('')}</tbody></table>`;
}

function tpaTable(q, answer) {
  const ch = q.choices;
  const sel = answer?.cols || [];
  return `<table class="tpa-table"><thead><tr>${ch.columns.map(c => `<th class="tpa-col">${esc(c)}</th>`).join('')}<th class="tpa-opt"></th></tr></thead>
  <tbody>${ch.options.map((o, r) => `<tr>${ch.columns.map((_, c) => `
    <td class="tpa-col"><label class="yn-cell"><input type="radio" name="col${c}" value="${r}" ${sel[c] === r ? 'checked' : ''}><span class="radio"></span></label></td>`).join('')}
    <td class="tpa-opt">${o}</td></tr>`).join('')}</tbody></table>`;
}

function gi(q, answer) {
  // stem contains [[0]], [[1]] placeholders; choices.blanks = [[opts...], ...]
  const sel = answer?.blanks || [];
  let html = q.stem;
  (q.choices.blanks || []).forEach((opts, b) => {
    const s = `<select class="gi-select" data-blank="${b}"><option value="">Select…</option>${opts.map((o, i) => `<option value="${i}" ${sel[b] === i ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    html = html.replace(`[[${b}]]`, s);
  });
  return `<div class="q-stem">${html}</div>`;
}

export function questionBody(q, stim, answer) {
  const sel = answer?.choice;
  let right = '';
  switch (q.qtype) {
    case 'DS':
      right = `<div class="q-stem">${q.stem}</div>${radioList('ans', DS_CHOICES, sel)}`;
      break;
    case 'TPA':
      right = `<div class="q-stem">${q.stem}</div>${tpaTable(q, answer)}`;
      break;
    case 'GI':
      right = gi(q, answer);
      break;
    case 'TA':
      right = `<div class="q-stem">${q.stem}</div>${yesNoTable(q, answer)}`;
      break;
    case 'MSR':
      right = `<div class="q-stem">${q.stem}</div>${q.choices?.format === 'yesno' ? yesNoTable(q, answer) : radioList('ans', q.choices, sel)}`;
      break;
    default:
      right = `<div class="q-stem">${q.stem}</div>${radioList('ans', q.choices || [], sel)}`;
  }
  const split = stim && ['RC', 'MSR', 'TA', 'GI'].includes(q.qtype);
  const directions = q.qtype === 'DS' ? `<p class="ds-directions">${DS_DIRECTIONS}</p>` : '';
  if (split) {
    return `<div class="split"><div class="split-left">${stimulusPane(stim)}</div><div class="split-right">${right}</div></div>`;
  }
  return `<div class="single">${directions}${stim ? stimulusPane(stim) : ''}${right}</div>`;
}

export function wireBody(root) {
  root.querySelectorAll('.msr-tab').forEach(btn => btn.addEventListener('click', () => {
    const wrap = btn.closest('.msr');
    wrap.querySelectorAll('.msr-tab').forEach(b => b.classList.toggle('active', b === btn));
    wrap.querySelectorAll('.msr-panel').forEach(p => { p.hidden = p.dataset.panel !== btn.dataset.tab; });
  }));
  root.querySelectorAll('.ta-sort-select').forEach(selEl => selEl.addEventListener('change', () => {
    const col = Number(selEl.value);
    if (selEl.value === '') return;
    const tbody = selEl.closest('.ta').querySelector('tbody');
    const rows = [...tbody.querySelectorAll('tr')];
    const key = r => r.children[col].textContent.trim();
    const num = v => Number(v.replace(/−/g, '-').replace(/[^0-9.\-]/g, ''));
    const allNum = rows.every(r => key(r) !== '' && !isNaN(num(key(r))));
    rows.sort((a, b) => allNum ? num(key(a)) - num(key(b)) : key(a).localeCompare(key(b)));
    rows.forEach(r => tbody.appendChild(r));
  }));
  root.querySelectorAll('.choice input').forEach(inp => inp.addEventListener('change', () => {
    root.querySelectorAll('.choice').forEach(l => l.classList.toggle('selected', l.querySelector('input').checked));
  }));
}

export function readAnswer(root, q) {
  if (q.qtype === 'TPA') {
    const cols = q.choices.columns.map((_, c) => {
      const el = root.querySelector(`input[name="col${c}"]:checked`);
      return el ? Number(el.value) : null;
    });
    return cols.every(v => v !== null) ? { cols } : null;
  }
  if (q.qtype === 'TA' || (q.qtype === 'MSR' && q.choices?.format === 'yesno')) {
    const rows = q.choices.statements.map((_, r) => {
      const el = root.querySelector(`input[name="row${r}"]:checked`);
      return el ? Number(el.value) : null;
    });
    return rows.every(v => v !== null) ? { rows } : null;
  }
  if (q.qtype === 'GI') {
    const blanks = [...root.querySelectorAll('.gi-select')].map(s => s.value === '' ? null : Number(s.value));
    return blanks.every(v => v !== null) ? { blanks } : null;
  }
  const el = root.querySelector('input[name="ans"]:checked');
  return el ? { choice: Number(el.value) } : null;
}

export function isCorrect(q, ans) {
  if (!ans) return false;
  const a = q.answer;
  if (a.choice !== undefined) return ans.choice === a.choice;
  if (a.cols) return JSON.stringify(ans.cols) === JSON.stringify(a.cols);
  if (a.rows) return JSON.stringify(ans.rows) === JSON.stringify(a.rows);
  if (a.blanks) return JSON.stringify(ans.blanks) === JSON.stringify(a.blanks);
  return false;
}

export function answerText(q, ans) {
  if (!ans) return '—';
  if (ans.choice !== undefined) return LETTERS[ans.choice];
  if (ans.cols) return ans.cols.map((r, c) => `${q.choices.columns[c]}: ${stripTags(q.choices.options[r])}`).join('; ');
  if (ans.rows) return ans.rows.map(r => q.choices.labels[r]).join(', ');
  if (ans.blanks) return ans.blanks.map((v, b) => q.choices.blanks[b][v]).join('; ');
  return '—';
}

export function stripTags(s) { return String(s ?? '').replace(/<[^>]*>/g, ''); }
