// Мини-фреймворк тестов без зависимостей. Работает в браузере (tests/index.html)
// и в Node.js 18+ (`node web/tests/run-node.mjs`).

const suites = [];
let current = null;

export function describe(name, fn) {
  const suite = { name, tests: [] };
  suites.push(suite);
  const prev = current;
  current = suite;
  fn();
  current = prev;
}

export function test(name, fn) {
  if (!current) describe('(без группы)', () => test(name, fn));
  else current.tests.push({ name, fn });
}

class AssertionError extends Error {}

const fmt = (v) => { try { return JSON.stringify(v); } catch { return String(v); } };

export function expect(actual) {
  const fail = (msg) => { throw new AssertionError(msg); };
  return {
    toBe: (exp) => { if (!Object.is(actual, exp)) fail(`ожидалось ${fmt(exp)}, получено ${fmt(actual)}`); },
    toEqual: (exp) => { if (fmt(actual) !== fmt(exp)) fail(`ожидалось ${fmt(exp)}, получено ${fmt(actual)}`); },
    toBeTruthy: () => { if (!actual) fail(`ожидалось истинное значение, получено ${fmt(actual)}`); },
    toBeFalsy: () => { if (actual) fail(`ожидалось ложное значение, получено ${fmt(actual)}`); },
    toBeGreaterThan: (n) => { if (!(actual > n)) fail(`ожидалось > ${n}, получено ${fmt(actual)}`); },
    toBeGreaterThanOrEqual: (n) => { if (!(actual >= n)) fail(`ожидалось ≥ ${n}, получено ${fmt(actual)}`); },
    toBeLessThan: (n) => { if (!(actual < n)) fail(`ожидалось < ${n}, получено ${fmt(actual)}`); },
    toBeLessThanOrEqual: (n) => { if (!(actual <= n)) fail(`ожидалось ≤ ${n}, получено ${fmt(actual)}`); },
    toContain: (x) => { if (!(actual && actual.includes && actual.includes(x))) fail(`${fmt(actual)} не содержит ${fmt(x)}`); },
    toBeOneOf: (arr) => { if (!arr.includes(actual)) fail(`${fmt(actual)} не входит в ${fmt(arr)}`); },
    toBeCloseTo: (exp, tol = 1e-6) => { if (!(Math.abs(actual - exp) <= tol)) fail(`ожидалось ${exp}±${tol}, получено ${fmt(actual)}`); },
  };
}

export async function run({ onResult } = {}) {
  const results = [];
  for (const s of suites) {
    for (const t of s.tests) {
      const t0 = Date.now();
      let ok = true, error = '';
      try { await t.fn(); } catch (e) { ok = false; error = e instanceof AssertionError ? e.message : (e && e.stack) || String(e); }
      const r = { suite: s.name, name: t.name, ok, error, ms: Date.now() - t0 };
      results.push(r);
      onResult && onResult(r);
    }
  }
  return results;
}
