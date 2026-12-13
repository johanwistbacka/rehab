import {defaults, validSettings, signature, plan, dayKey, preparationSeconds, mergeExerciseHistory} from './model.js';

const feelings = ['good', 'hard', 'pain'];
const timedPhases = ['up', 'down', 'hold', 'rest', 'squat', 'exerciseEnd', 'transition'];
const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  validDate(value + 'T12:00:00') && dayKey(new Date(value + 'T12:00:00')) === value;
const nonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function checkedSettings(value) {
  if (!value || typeof value !== 'object') throw Error('Upplägget saknas i filen.');
  // Old snapshots used manually confirmed squats; preserve that behavior.
  const settings = validSettings(value.squatSeconds===undefined?{...value,squatSeconds:0}:value);
  if (Object.keys(defaults).filter(key=>key!=='order'&&(key!=='squatSeconds'||value.squatSeconds!==undefined)).some(key => value[key] !== settings[key]) ||
      (value.order !== undefined && (!Array.isArray(value.order) || value.order.length !== settings.order.length || value.order.some((ei,i)=>ei!==settings.order[i])))) {
    throw Error('Filen innehåller ett upplägg som inte stöds.');
  }
  return settings;
}

export function checkedRecord(value, pending = false) {
  if (!value || typeof value.id !== 'string' || !value.id || value.id.length > 200 ||
      !validDate(value.at) || !validDay(value.day) ||
      (!pending && !feelings.includes(value.feel)) ||
      (value.next != null && !feelings.includes(value.next)) ||
      (value.durationMs !== undefined && !nonnegative(value.durationMs))) {
    throw Error('Filen innehåller ett pass som inte kan läsas.');
  }
  const settings = checkedSettings(value.settings);
  return {id: value.id, at: value.at, day: value.day, settings, signature: signature(settings),
    ...(pending ? {} : {feel: value.feel}), next: value.next ?? null,
    ...(value.durationMs === undefined ? {} : {durationMs: value.durationMs})};
}

function checkedExerciseHistory(rows){
  if(!Array.isArray(rows)||rows.length>10000)throw Error('Ogiltig övningshistorik.');
  for(const row of rows)if(!row||!validDay(row.day)||!Array.isArray(row.done)||row.done.length>8||row.done.some(ei=>!Number.isInteger(ei)||ei<0||ei>7))throw Error('Filen innehåller övningshistorik som inte kan läsas.');
  return mergeExerciseHistory([],rows);
}
export function parseBackup(text) {
  let value;
  try { value = JSON.parse(text); } catch { throw Error('Filen är inte en giltig JSON-säkerhetskopia.'); }
  if (!value || value.version !== 1 || !Array.isArray(value.history) || value.history.length > 10000) {
    throw Error('Välj en historikfil exporterad från Rehab-appen (version 1).');
  }
  const history=value.history.map(x=>checkedRecord(x));
  const exercises=checkedExerciseHistory(value.exerciseHistory??[]);
  const legacy=value.dailyExercises?checkedExerciseHistory([value.dailyExercises]):[];
  return {version:1,settings:checkedSettings(value.settings),history,exerciseHistory:mergeExerciseHistory(exercises,[...legacy,...history.map(record=>({day:record.day,done:[0,1,2,3,4,5,6,7]}))])};
}

// Existing answers win; a backup may fill in a previously unanswered follow-up.
export function mergeHistory(existing, incoming) {
  const history = existing.map(record => ({...record}));
  const byId = new Map(history.map(record => [record.id, record]));
  const byDate = new Map(history.map(record => [record.at + '|' + record.day, record]));
  let added = 0, duplicates = 0, updated = 0;
  for (const record of incoming) {
    const date = record.at + '|' + record.day;
    const match = byId.get(record.id) || byDate.get(date);
    if (match) {
      duplicates++;
      if (!match.next && record.next) { match.next = record.next; updated++; }
      if (match.durationMs === undefined && record.durationMs !== undefined) match.durationMs = record.durationMs;
    } else {
      const addedRecord = {...record};
      history.push(addedRecord);byId.set(record.id, addedRecord);byDate.set(date, addedRecord);added++;
    }
  }
  history.sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at));
  return {history, added, duplicates, updated};
}

export function restoreDraft(text) {
  const value = JSON.parse(text);
  if (!value || value.version !== 1) throw Error('Okänt passformat.');
  if (value.completed) return {completed: checkedRecord(value.completed, true)};
  const raw = value.session;
  if (!raw || !validDate(raw.started) || !nonnegative(value.elapsedMs)) throw Error('Passet kunde inte läsas.');
  const settings = checkedSettings(raw.settings);
  if(raw.exerciseIds!==undefined&&(!Array.isArray(raw.exerciseIds)||raw.exerciseIds.length===0))throw Error('Felaktigt övningsval.');
  const steps = plan(settings,raw.exerciseIds??null);
  if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index >= steps.length ||
      !Number.isInteger(raw.rep) || raw.rep < 1 || raw.rep > settings.reps) throw Error('Felaktig passposition.');
  if(raw.skippedExerciseIds!==undefined){
    const skipped=raw.skippedExerciseIds;
    if(!Array.isArray(skipped)||new Set(skipped).size!==skipped.length||skipped.some(ei=>!Number.isInteger(ei)||!steps.some(step=>step.ei===ei)||steps.findLastIndex(step=>step.ei===ei)>=raw.index))throw Error('Felaktiga överhoppade övningar.');
  }
  const step = steps[raw.index];
  const phases = ['ready', 'done', 'rest', 'exerciseEnd', 'transition', ...(step.kind === 'heel' ? ['up', 'down'] : step.kind === 'stretch' ? ['hold'] : settings.squatSeconds>0?['squat']:['manual'])];
  if(raw.phase==='exerciseEnd'&&steps[raw.index+1]?.ei===step.ei)throw Error('Övningen är inte klar.');
  if (!phases.includes(raw.phase)) throw Error('Felaktig passfas.');
  if(raw.finishedAt!==undefined||raw.finishedDay!==undefined){
    if(!validDate(raw.finishedAt)||!validDay(raw.finishedDay)||raw.index!==steps.length-1||!['done','exerciseEnd'].includes(raw.phase))throw Error('Felaktigt slutdatum för passet.');
  }
  if (raw.phase === 'transition' && !(step.kind === 'heel' ? ['up','down'] : step.kind === 'stretch' ? ['hold'] : settings.squatSeconds>0?['squat']:['manual']).includes(raw.nextPhase)) throw Error('Felaktigt nästa steg.');
  if (timedPhases.includes(raw.phase)) {
    let expected = raw.phase==='exerciseEnd'?3:raw.phase==='transition'?preparationSeconds(raw.nextPhase,settings):raw.phase==='up'?1 : raw.phase === 'down' ? settings.lower : raw.phase === 'hold' ? settings.stretch : raw.phase === 'squat' ? settings.squatSeconds : settings.rest;
    // Preserve an already-running one-second transition from older app versions.
    if(raw.phase==='transition'&&expected===5&&value.duration===1)expected=1;
    if (value.duration !== expected || !nonnegative(value.remaining) || value.remaining > expected * 1000) throw Error('Felaktig timer.');
  }
  return {session: {settings, steps, ...(raw.finishedAt===undefined?{}:{finishedAt:raw.finishedAt,finishedDay:raw.finishedDay}), ...(raw.skippedExerciseIds===undefined?{}:{skippedExerciseIds:[...raw.skippedExerciseIds]}), ...(raw.exerciseIds===undefined?{}:{exerciseIds:[...raw.exerciseIds]}), index: raw.index, rep: raw.rep, phase: raw.phase, ...(raw.phase === 'transition' ? {nextPhase: raw.nextPhase} : {}), started: raw.started},
    remaining: value.remaining ?? 0, duration: value.duration ?? 0, elapsedMs: value.elapsedMs};
}

export function estimatedSeconds(settings,selection=null) {
  const steps = plan(settings,selection);
  return steps.reduce((total, step, index) => total +
    (step.kind === 'stretch' ? step.seconds + preparationSeconds('hold',settings) : step.kind === 'heel' ? step.reps * (1 + step.lower + 2) : step.reps * (preparationSeconds('squat',settings) + step.squatSeconds)) +
    (index > 0 && steps[index - 1].ei === step.ei && steps[index - 1].set !== step.set ? settings.rest : 0) +
    (steps[index+1]?.ei!==step.ei?3:0), 0);
}

export function formatDuration(ms) {
  const seconds = Math.floor(Math.max(0, ms) / 1000), minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes} min${seconds % 60 ? ` ${seconds % 60} s` : ''}` : `${seconds} s`;
}
