// Запуск тестов в Node.js 18+: node web/tests/run-node.mjs
// Тесты, которым нужен DOM или Web Audio, в Node пропускаются (см. ui.test.js).
import { run } from './harness.js';
import { TEST_FILES } from './files.js';

for (const f of TEST_FILES) await import(new URL(f, import.meta.url));
const results = await run();
const failed = results.filter((r) => !r.ok);
for (const r of failed) console.log(`✗ ${r.suite} :: ${r.name}
   ${r.error}`);
console.log(`${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
