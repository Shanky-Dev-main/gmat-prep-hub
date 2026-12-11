// On-screen calculator for Data Insights: basic four-function calculator with
// memory, square root, percent and reciprocal, like the one in the test.
// Keyboard: digits, . + - * / Enter(=) Backspace Escape(C) while it is open.

const KEYS = [
  ['MC', 'mem'], ['MR', 'mem'], ['MS', 'mem'], ['M+', 'mem'], ['M−', 'mem'],
  ['←', 'fn'], ['CE', 'fn'], ['C', 'fn'], ['±', 'fn'], ['√', 'fn'],
  ['7', 'num'], ['8', 'num'], ['9', 'num'], ['÷', 'op'], ['%', 'fn'],
  ['4', 'num'], ['5', 'num'], ['6', 'num'], ['×', 'op'], ['1/x', 'fn'],
  ['1', 'num'], ['2', 'num'], ['3', 'num'], ['−', 'op'], ['=', 'eq'],
  ['0', 'num zero'], ['.', 'num'], ['+', 'op']
];

export function createCalculator(host) {
  const el = document.createElement('div');
  el.className = 'calc';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Calculator');
  el.innerHTML = `<div class="calc-head"><span>Calculator</span><button class="calc-x" type="button" aria-label="Close calculator">&#10005;</button></div>
    <div class="calc-screen"><div class="calc-expr"></div><div class="calc-main"><span class="calc-mem" hidden>M</span><output class="calc-disp">0</output></div></div>
    <div class="calc-keys">${KEYS.map(([k, cls]) => `<button type="button" class="ck ${cls}${k === '=' ? ' eq' : ''}" data-k="${k}">${k}</button>`).join('')}</div>`;
  host.appendChild(el);

  const disp = el.querySelector('.calc-disp');
  const exprEl = el.querySelector('.calc-expr');
  const memEl = el.querySelector('.calc-mem');
  let cur = '0', acc = null, op = null, fresh = true, mem = 0, err = false, expr = '';

  const fmt = v => {
    if (!isFinite(v)) return 'Error';
    let s = String(Math.round(v * 1e10) / 1e10);
    if (s.replace(/[-.]/g, '').length > 14) s = v.toPrecision(10).replace(/\.?0+(e|$)/, '$1');
    return s;
  };
  const num = () => Number(cur);
  const apply = (a, b, o) => o === '+' ? a + b : o === '−' ? a - b : o === '×' ? a * b : o === '÷' ? (b === 0 ? NaN : a / b) : b;
  const show = () => {
    disp.value = cur; disp.textContent = cur;
    exprEl.textContent = expr || ' ';
    memEl.hidden = mem === 0;
    el.classList.toggle('err', err);
  };
  const setResult = v => { const s = fmt(v); err = s === 'Error'; cur = s; fresh = true; };

  function press(k) {
    if (err && k !== 'C' && k !== 'CE') return;
    if (/^[0-9]$/.test(k)) {
      if (fresh || cur === '0') { cur = k; fresh = false; } else if (cur.replace(/[-.]/g, '').length < 14) cur += k;
      if (!op) expr = '';
    } else if (k === '.') {
      if (fresh) { cur = '0.'; fresh = false; } else if (!cur.includes('.')) cur += '.';
    } else if (k === '←') {
      if (!fresh) { cur = cur.length > 1 && !(cur.length === 2 && cur[0] === '-') ? cur.slice(0, -1) : '0'; }
    } else if (k === 'CE') { cur = '0'; fresh = true; err = false; }
    else if (k === 'C') { cur = '0'; acc = null; op = null; fresh = true; err = false; expr = ''; }
    else if (k === '±') { if (cur !== '0') cur = cur.startsWith('-') ? cur.slice(1) : '-' + cur; }
    else if (k === '√') { expr = `√(${cur})`; setResult(num() < 0 ? NaN : Math.sqrt(num())); }
    else if (k === '1/x') { expr = `1/(${cur})`; setResult(num() === 0 ? NaN : 1 / num()); }
    else if (k === '%') {
      // a + b% → a + (a·b/100); a × b% → a × (b/100); alone → b/100
      const v = acc !== null && (op === '+' || op === '−') ? acc * num() / 100 : num() / 100;
      setResult(v);
    }
    else if (k === 'MC') mem = 0;
    else if (k === 'MR') { cur = fmt(mem); fresh = true; }
    else if (k === 'MS') { mem = num(); fresh = true; }
    else if (k === 'M+') { mem += num(); fresh = true; }
    else if (k === 'M−') { mem -= num(); fresh = true; }
    else if (k === '=') {
      if (op !== null) {
        const b = num();
        expr = `${fmt(acc)} ${op} ${fmt(b)} =`;
        setResult(apply(acc, b, op));
        acc = null; op = null;
      }
    } else { // operator
      if (op !== null && !fresh) setResult(apply(acc, num(), op));
      acc = num(); op = k; fresh = true;
      expr = `${fmt(acc)} ${op}`;
    }
    show();
  }

  el.querySelector('.calc-keys').addEventListener('click', e => {
    const b = e.target.closest('button[data-k]');
    if (b) press(b.dataset.k);
  });
  const KEYMAP = { '+': '+', '-': '−', '*': '×', 'x': '×', '/': '÷', 'Enter': '=', '=': '=', 'Backspace': '←', 'Escape': 'C', 'Delete': 'CE', '.': '.', ',': '.', '%': '%' };
  document.addEventListener('keydown', e => {
    if (el.hidden || e.target.matches('textarea, input[type=text], select')) return;
    const k = /^[0-9]$/.test(e.key) ? e.key : KEYMAP[e.key];
    if (!k) return;
    e.preventDefault();
    press(k);
    const btn = el.querySelector(`button[data-k="${CSS.escape(k)}"]`);
    if (btn) { btn.classList.add('flash'); setTimeout(() => btn.classList.remove('flash'), 110); }
  });

  // drag by header
  const head = el.querySelector('.calc-head');
  head.addEventListener('mousedown', e => {
    if (e.target.closest('button')) return;
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = ev => { el.style.left = Math.max(0, ev.clientX - dx) + 'px'; el.style.top = Math.max(0, ev.clientY - dy) + 'px'; el.style.right = 'auto'; };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  });
  el.querySelector('.calc-x').addEventListener('click', () => { el.hidden = true; });

  show();
  return {
    toggle() { el.hidden = !el.hidden; },
    hide() { el.hidden = true; },
    press
  };
}
