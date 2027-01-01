import {test} from 'node:test';
import assert from 'node:assert/strict';
import {template,validatePlan,planMarkdown,handoff} from '../plan.mjs';
test('validates, normalizes and exports plan',()=>{
 const v=validatePlan(template);assert.equal(v.valid,true);assert.equal(v.plan.tasks.length,6);
 assert.match(planMarkdown(template),/Критерии/);assert.match(handoff(template,'run_demo'),/run_demo/);
 const copy=structuredClone(template);copy.secret='discard';copy.tasks[0].arbitrary='discard';
 assert.equal(validatePlan(copy).plan.secret,undefined);assert.equal(validatePlan(copy).plan.tasks[0].arbitrary,undefined);
});
test('rejects unknown dependencies, cycle, duplicates, empty acceptance and invalid input',()=>{
 for(const mutate of [p=>p.tasks[0].deps=['no-such'],p=>p.tasks[0].deps=['accept'],p=>p.tasks[0].deps=['spec'],p=>p.tasks[1].id='spec',p=>p.tasks[0].acceptance='',p=>p.tasks[0].deps='not-array',p=>p.tasks[0].id='--injection']){
  const p=structuredClone(template);mutate(p);assert.equal(validatePlan(p).valid,false);assert.throws(()=>planMarkdown(p));
 }
 assert.equal(validatePlan(null).valid,false);
});
