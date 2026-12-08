// Ежедневные задания: три задачи на день, одинаковые для профиля в течение дня.

import { rng } from '../audio/synth.js';
import { makeExercise } from './exercises.js';
import { dayKey } from '../store/progress.js';
import { byId } from '../rhythm/patterns.js';

function hash(str) {
  let h = 2166136261;
  for (const c of str) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * @returns {Array<{id:string, title:string, kind:string, goal:{type:'score'|'count', value:number}, exercise:object}>}
 */
export function dailyTasks({ profileId, level, now = Date.now() }) {
  const day = dayKey(now);
  const rand = rng(hash(day + ':' + profileId));
  const language = ['rhyme', 'count', 'meterFix'][Math.floor(rand() * 3)];
  const creative = level === 'beginner' ? 'couplet' : ['couplet', 'improv'][Math.floor(rand() * 2)];
  const tasks = [
    { id: `${day}-lang`, kind: language, goal: language === 'count' ? { type: 'count', value: 5 } : { type: 'count', value: 3 } },
    { id: `${day}-create`, kind: creative, goal: { type: 'score', value: 0.7 } },
    { id: `${day}-rhythm`, kind: 'rhythm', goal: { type: 'score', value: level === 'advanced' ? 0.85 : 0.7 } },
  ];
  return tasks.map((t) => {
    const ex = makeExercise(t.kind, { level, rand });
    const title = {
      rhyme: `${t.goal.value} ұйқас табыңыз`, count: `${t.goal.value} жолдың буынын санаңыз`, meterFix: `${t.goal.value} жолдың өлшемін түзетіңіз`,
      couplet: `Қос жолды ${Math.round(t.goal.value * 100)}+ ұпайға аяқтаңыз`, improv: `${Math.round(t.goal.value * 100)}+ ұпайлық суырыпсалма`,
      rhythm: `«${byId(ex.pattern).name}» ырғағы, ${ex.bpm} BPM, дәлдік ${Math.round(t.goal.value * 100)}%+`,
    }[t.kind];
    return { ...t, title, exercise: ex, day };
  });
}

/** Обновить счётчик задания после результата упражнения. Возвращает true, если задание выполнено. */
export function applyResult(task, counters, result) {
  const c = counters[task.id] || 0;
  if (task.goal.type === 'count') {
    if (result.ok) counters[task.id] = c + 1;
    return (counters[task.id] || 0) >= task.goal.value;
  }
  return result.score >= task.goal.value;
}
