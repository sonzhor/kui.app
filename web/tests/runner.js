// Браузерный раннер тестов (вынесен из HTML из-за CSP: script-src 'self').
import { run } from './harness.js';
import { TEST_FILES } from './files.js';

// ?only=lang — запустить один файл
const only = new URLSearchParams(location.search).get('only');
const loadErrors = [];
for (const f of TEST_FILES.filter((f) => !only || f.includes(only))) {
  try { await import(f); } catch (e) { loadErrors.push({ suite: 'загрузка', name: f, ok: false, error: String(e && e.stack || e) }); }
}
const results = [...loadErrors, ...(await run())];
const bySuite = new Map();
for (const r of results) { if (!bySuite.has(r.suite)) bySuite.set(r.suite, []); bySuite.get(r.suite).push(r); }
const out = document.getElementById('out');
for (const [name, rs] of bySuite) {
  const fails = rs.filter((r) => !r.ok);
  const d = document.createElement('details');
  if (fails.length) d.open = true;
  const s = document.createElement('summary');
  s.textContent = `${fails.length ? '✗' : '✓'} ${name} — ${rs.length - fails.length}/${rs.length}`;
  s.className = fails.length ? 'f' : 'p';
  d.append(s);
  const ul = document.createElement('ul');
  for (const r of rs) {
    const li = document.createElement('li');
    li.className = r.ok ? 'p' : 'f';
    li.textContent = `${r.ok ? '✓' : '✗'} ${r.name}`;
    if (!r.ok) { const pre = document.createElement('pre'); pre.textContent = r.error; li.append(pre); }
    ul.append(li);
  }
  d.append(ul);
  out.append(d);
}
const failed = results.filter((r) => !r.ok);
const sum = document.getElementById('sum');
sum.textContent = `${results.length - failed.length} из ${results.length} тестов пройдено${failed.length ? `, упало: ${failed.length}` : ''}.`;
sum.className = failed.length ? 'f' : 'p';
window.__KUI_TESTS__ = { total: results.length, failed: failed.map((r) => `${r.suite} :: ${r.name} :: ${r.error}`) };
