import test from 'node:test';
import assert from 'node:assert/strict';
import {optimizeMenu,validatePlan,importPlan,exportPlan,SAMPLE_MENU} from './menu-planner.js';
const dish=(id,price,servings,category='main')=>({id,name:id,priceCents:price,servings,category,maxQuantity:3,allergens:[],tags:['vegan']});
const request=(overrides={})=>({groupSize:4,budgetCents:10000,requiredCategories:['main'],exclusions:[],requiredTags:[],strictUnknown:true,...overrides});
test('sample constraints, known exclusions and unknown metadata remain strict',()=>{
 const result=optimizeMenu(SAMPLE_MENU,request({exclusions:['dairy'],requiredTags:['vegan']}));
 assert.ok(result.feasible);assert.ok(result.totalServings>=4);assert.ok(result.items.every(d=>d.tags.includes('vegan')&&!d.allergens.includes('dairy')));
 assert.ok(result.exclusions.some(d=>d.id==='special'));
});
test('infeasible budgets and absent categories never relax constraints',()=>{
 assert.equal(optimizeMenu([dish('a',100,1)],request({budgetCents:99})).feasible,false);
 assert.equal(optimizeMenu([dish('a',0,12)],request({requiredCategories:['dessert']})).feasible,false);
});
test('exact optimizer matches brute force on deterministic small combinations',()=>{
 for(let seed=1;seed<=80;seed++){
  const menu=[dish('a',seed%7,1,'starter'),dish('b',seed%11,2),dish('c',seed%13,3)];
  const r=request({groupSize:seed%9+1,budgetCents:seed%30,requiredCategories:seed%2?['starter','main']:['main']});
  let best;
  for(let a=0;a<=3;a++)for(let b=0;b<=3;b++)for(let c=0;c<=3;c++){
   const qs=[a,b,c],cost=qs.reduce((n,q,i)=>n+q*menu[i].priceCents,0),servings=qs.reduce((n,q,i)=>n+q*menu[i].servings,0);
   if(cost>r.budgetCents||servings<r.groupSize||r.requiredCategories.some(cat=>!qs.some((q,i)=>q&&menu[i].category===cat)))continue;
   const key=[cost,servings,...qs]; if(!best||key.some((v,i)=>v<best[i]&&key.slice(0,i).every((n,j)=>n===best[j])))best=key;
  }
  const actual=optimizeMenu(menu,r);assert.equal(actual.feasible,!!best);
  if(best){assert.equal(actual.totalCents,best[0]);assert.equal(actual.totalServings,best[1]);assert.deepEqual(menu.map(d=>actual.items.find(i=>i.id===d.id)?.quantity||0),best.slice(2));}
 }
});
test('input remains unchanged; exact ties are independent of menu order',()=>{
 const menu=[dish('b',100,2),dish('a',100,2)],before=JSON.stringify(menu);const a=optimizeMenu(menu,request());
 assert.deepEqual(a,optimizeMenu([...menu].reverse(),request()));assert.equal(JSON.stringify(menu),before);
});
test('reject malformed bounds, numeric values, duplicate IDs and requests',()=>{
 for(const groupSize of [0,25,1.5,NaN,Infinity])assert.throws(()=>optimizeMenu([dish('a',1,1)],request({groupSize})));
 for(const priceCents of [-1,0.5,Infinity])assert.throws(()=>validatePlan([{...dish('a',1,1),priceCents}],request()));
 assert.throws(()=>validatePlan([dish('a',1,1),dish('a',2,1)],request()));
 assert.throws(()=>validatePlan([dish('a',1,1)],request({requiredCategories:['main','main']})));
});
test('versioned import validates schema/size and preserves planning results',()=>{
 const r=request();const parsed=importPlan(exportPlan(SAMPLE_MENU,r));assert.deepEqual(optimizeMenu(parsed.menu,parsed.request),optimizeMenu(SAMPLE_MENU,r));
 for(const raw of ['null','{}','broken',JSON.stringify({version:2}),' '.repeat(65537)])assert.throws(()=>importPlan(raw));
});
