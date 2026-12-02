import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePetCompatibility as evaluate } from './pet-matching.js';
import { matchPetCompatibility } from './script.js';
const household={hasYard:false,hasKids:false,activityLevel:'low'};
const pet={needsYard:false,energyLevel:'low',goodWithKids:true};
test('irrelevant yard and child criteria do not penalize a compatible household',()=>{
  assert.equal(evaluate(household,pet).score,100);
  assert.equal(evaluate({...household,hasYard:true},pet).score,100);
  assert.equal(evaluate(household,{...pet,goodWithKids:undefined}).score,100);
});
test('unknown fields never count as matching values',()=>{
  assert.equal(evaluate({},{}).score,null);
  assert.equal(matchPetCompatibility({},{}),null);
  for(const input of [null,undefined,[],42]) assert.equal(evaluate(input,pet).score,null);
  assert.equal(evaluate({...household,hasYard:'false'},pet).score,null);
  assert.equal(evaluate({...household,activityLevel:'extreme'},pet).score,null);
});
test('child and yard mismatches remain explicit even when other criteria match',()=>{
  const result=evaluate({...household,hasKids:true},{...pet,needsYard:true,goodWithKids:false});
  assert.equal(result.score,40); assert.equal(result.warnings.length,2);
  assert.equal(evaluate({...household,hasKids:true},{...pet,goodWithKids:undefined}).score,null);
});
test('activity gaps are differentiated and scores stay bounded',()=>{
  assert.equal(evaluate(household,{...pet,energyLevel:'medium'}).score,80);
  assert.equal(evaluate(household,{...pet,energyLevel:'high'}).score,60);
  for(const hasYard of [true,false]) for(const hasKids of [true,false])
    for(const activityLevel of ['low','medium','high']) for(const energyLevel of ['low','medium','high']) {
      const result=evaluate({hasYard,hasKids,activityLevel},{needsYard:true,goodWithKids:false,energyLevel});
      assert.ok(result.score>=0&&result.score<=100);
    }
});
test('deterministic evaluation preserves input objects and wrapper returns the score',()=>{
  const before=JSON.stringify([household,pet]);
  assert.deepEqual(evaluate(household,pet),evaluate(household,pet));
  assert.equal(matchPetCompatibility(household,pet),100);
  assert.equal(JSON.stringify([household,pet]),before);
});
