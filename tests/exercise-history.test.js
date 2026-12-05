import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fresh,mergeExerciseHistory,exerciseLog,dailyExerciseProgress,remainingExerciseIds} from '../dist/model.js';
import {parseBackup} from '../dist/storage.js';

test('daily history merges unique exercises by day without mutating or inflating repeats',()=>{
  const existing=[{day:'2026-12-01',done:[1,3]}],incoming=[{day:'2026-12-01',done:[1,2]},{day:'2026-11-30',done:[0]}];
  const merged=mergeExerciseHistory(existing,incoming);
  assert.deepEqual(merged,[{day:'2026-11-30',done:[0]},{day:'2026-12-01',done:[1,2,3]}]);
  assert.deepEqual(existing,[{day:'2026-12-01',done:[1,3]}]);assert.deepEqual(mergeExerciseHistory(merged,incoming),merged);
});
test('legacy full passes and the last saved partial day are preserved',()=>{
  const state={...fresh(),history:[{day:'2026-11-30'},{day:'2026-11-30'}],dailyExercises:{day:'2026-12-01',done:[1,5]}};
  const log=exerciseLog(state);assert.equal(log.length,2);assert.equal(log[0].done.length,8);assert.deepEqual(log[1].done,[1,5]);
});
test('archive supports today\'s counter, retains past work after reopening, and resets daily work next day',()=>{
  const state={...fresh(),exerciseHistory:[{day:'2026-12-01',done:[0,1]}],dailyExercises:{day:'2026-12-01',done:[1],reopened:[0]}};
  assert.equal(dailyExerciseProgress(state,{today:'2026-12-01'}).remaining,7);
  assert.deepEqual(exerciseLog(state)[0].done,[0,1]);assert.equal(remainingExerciseIds(state,{today:'2026-12-02'}).length,8);
});
test('backup round-trip retains partial daily history and importing repeats is idempotent',()=>{
  const state={...fresh(),exerciseHistory:[{day:'2026-12-01',done:[1,3]}]};
  const restored=parseBackup(JSON.stringify(state));assert.deepEqual(restored.exerciseHistory,state.exerciseHistory);
  assert.deepEqual(mergeExerciseHistory(state.exerciseHistory,restored.exerciseHistory),state.exerciseHistory);
  const legacy={...fresh(),dailyExercises:{day:'2026-12-01',done:[2]}};assert.deepEqual(parseBackup(JSON.stringify(legacy)).exerciseHistory,[{day:'2026-12-01',done:[2]}]);
});
test('invalid imported history is rejected, and malformed saved rows cannot invent completed work',()=>{
  for(const exerciseHistory of [[{day:'2026-02-30',done:[1]}],[{day:'2026-12-01',done:[8]}],[{day:'2026-12-01',done:['1']}],{}]){
    assert.throws(()=>parseBackup(JSON.stringify({...fresh(),exerciseHistory})));
  }
  assert.deepEqual(mergeExerciseHistory([],[{day:'2026-02-30',done:[1]},{day:'2026-12-01',done:[-1,8,'2']}]),[]);
});
