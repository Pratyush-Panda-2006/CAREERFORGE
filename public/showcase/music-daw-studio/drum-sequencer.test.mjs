import test from 'node:test';
import assert from 'node:assert/strict';
import { DrumSequencer, emptyPattern, validateState, loadState, saveState } from './drum-sequencer.js';
function fixture() {
  let now=0, timers=0, cancellations=0;
  const events=[]; const pattern=emptyPattern(); pattern[0].fill(true);
  const engine=new DrumSequencer({clock:()=>now,schedule:(track,time)=>events.push({track,time}),cancel:()=>cancellations++,every:()=>++timers,clear:()=>timers--,pattern});
  return {engine,events,time:t=>now=t,counts:()=>[timers,cancellations]};
}
test('sixteenth notes loop in order using the audio clock',()=>{
  const f=fixture(); f.engine.start();
  for(let i=1;i<=16;i++){ f.time(i*0.125); f.engine.tick(); }
  assert.equal(f.events.length,17);
  f.events.forEach((event,i)=>assert.ok(Math.abs(event.time-(0.02+i*0.125))<1e-9));
  assert.equal(f.engine.step,1);
});
test('start is idempotent; stop cancels future voices and restart resets position',()=>{
  const f=fixture(); f.engine.start(); f.engine.start(); assert.equal(f.counts()[0],1);
  f.engine.stop(); assert.deepEqual(f.counts(),[0,1]);
  const count=f.events.length; f.engine.tick(); assert.equal(f.events.length,count);
  f.engine.start(); assert.equal(f.engine.step,1); assert.equal(f.counts()[0],1);
});
test('tempo changes affect subsequent intervals without reordering scheduled notes',()=>{
  const f=fixture(); f.engine.start(); f.engine.setTempo(240); f.time(.125); f.engine.tick();
  assert.ok(Math.abs(f.events[2].time-f.events[1].time-.0625)<1e-9);
  assert.throws(()=>f.engine.setTempo(0)); assert.equal(f.engine.bpm,240);
});
test('a suspended clock skips stale playback instead of flooding the scheduler',()=>{
  const f=fixture(); f.engine.start(); f.time(300); f.engine.tick();
  assert.ok(f.events.length<4); assert.ok(f.events.at(-1).time>=300);
});
test('saved state is validated, copied, and storage failures are safe',()=>{
  const state={bpm:120,pattern:emptyPattern()}; let value;
  const storage={setItem:(_key,v)=>value=v,getItem:()=>value};
  assert.equal(saveState(storage,state),true); assert.deepEqual(loadState(storage),state);
  const copy=validateState(state); copy.pattern[0][0]=true; assert.equal(state.pattern[0][0],false);
  for(const bad of [null,{}, {...state,bpm:NaN},{...state,pattern:[[1]]}]) assert.throws(()=>validateState(bad));
  value='broken'; assert.deepEqual(loadState(storage),state);
  assert.deepEqual(loadState(undefined),state); assert.equal(saveState(undefined,state),false);
});
