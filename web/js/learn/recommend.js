// Персональные рекомендации: что тренировать дальше, по навыкам и недавним ошибкам.

import { EXERCISES } from './exercises.js';

/**
 * @param {import('../store/progress.js').Progress} progress
 * @returns {Array<{text:string, exercise?:string, view?:string, priority:number}>}
 */
export function learningAdvice(progress) {
  const skills = progress.skills();
  const hist = progress.history(60);
  const out = [];
  const untouched = skills.filter((s) => s.count === 0);
  if (untouched.length === skills.length) {
    return [{ text: '«Неше буын?» жаттығуынан бастаңыз: ол жолдың өлшемін естуге үйретеді.', exercise: 'count', priority: 10 }];
  }
  const map = { meter: 'meterFix', rhyme: 'rhyme', improv: 'improv', rhythm: 'rhythm', tempo: 'rhythm' };
  untouched.forEach((s) => out.push({ text: `«${s.name}» (${s.hint}) дағдысын әлі жаттықтырған жоқсыз. «${EXERCISES[map[s.id]].name}» жаттығуын байқап көріңіз.`, exercise: map[s.id], priority: 6 }));

  const tried = skills.filter((s) => s.count > 0).sort((a, b) => a.mastery - b.mastery);
  const weakest = tried[0];
  if (weakest && weakest.mastery < 70) out.push({ text: `Ең әлсіз дағды — «${weakest.name}» (${weakest.mastery}/100). Жаттығу: «${EXERCISES[map[weakest.id]].name}».`, exercise: map[weakest.id], priority: 8 });
  tried.filter((s) => s.trend !== null && s.trend <= -10).forEach((s) => out.push({ text: `«${s.name}»: соңғы нәтижелер бұрынғыдан төмен (${s.trend}). Жеңілірек деңгейге оралыңыз.`, exercise: map[s.id], priority: 7 }));
  tried.filter((s) => s.trend !== null && s.trend >= 10).forEach((s) => out.push({ text: `«${s.name}» өсіп келеді (+${s.trend}). Осылай жалғастырыңыз!`, priority: 2 }));

  // Ошибки размера в айтысе: чаще длиннее или короче?
  const meterDeltas = hist.filter((h) => h.detail && typeof h.detail.meterDelta === 'number').map((h) => h.detail.meterDelta);
  if (meterDeltas.length >= 3) {
    const longer = meterDeltas.filter((d) => d > 0).length, shorter = meterDeltas.filter((d) => d < 0).length;
    if (longer >= meterDeltas.length * 0.5) out.push({ text: 'Жолдарыңыз көбіне өлшемнен ұзын: артық шылаулар мен ұзын жалғауларды алып тастаңыз.', exercise: 'meterFix', priority: 7 });
    else if (shorter >= meterDeltas.length * 0.5) out.push({ text: 'Жолдарыңыз көбіне өлшемнен қысқа: анықтауыш, қаратпа сөз қосыңыз («ағайын», «халқым»).', exercise: 'meterFix', priority: 7 });
  }
  // Ритм: постоянный сдвиг
  const biases = hist.filter((h) => h.detail && typeof h.detail.bias === 'number').slice(0, 5).map((h) => h.detail.bias);
  if (biases.length >= 2) {
    const m = biases.reduce((a, b) => a + b, 0) / biases.length;
    if (Math.abs(m) > 0.025) out.push({ text: `Ырғақта үнемі ${m > 0 ? 'кешігесіз' : 'асығасыз'} (~${Math.round(Math.abs(m) * 1000)} мс). Әр сабақта осылай болса, кідірісті калибрлеуді тексеріңіз.`, view: 'settings', priority: 6 });
  }
  if (!out.length) out.push({ text: 'Барлық дағды жақсы. ЖИ-қарсыласпен 11 буынды айтысқа шығып көріңіз.', view: 'aytys', priority: 1 });
  return out.sort((a, b) => b.priority - a.priority).slice(0, 5);
}
