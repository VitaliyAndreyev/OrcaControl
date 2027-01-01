import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parseFeature,parseTicket} from '../tracker-core.mjs';
import {makeTracker} from '../tracker.mjs';
const ticket=(name,status,blocked,extra='')=>({filename:name,markdown:'# '+name.split('-')[0]+': '+name+'\n\n**Blocked by:** '+blocked+'\n\n**Status:** '+status+'\n\n- [x] Test\n'+extra});
const spec='# Feature';
test('Pocock plain and bold metadata; checkbox completion is not issue completion',()=>{
 const f=parseFeature({feature:'feature',spec,map:null,issues:[
  ticket('01-analysis.md','resolved','None (can start immediately).'),
  ticket('02-implementation.md','ready-for-agent','01','\n## Comments\nStatus: resolved\nBlocked by: None'),
  {filename:'03-review.md',markdown:'# 03: Review\n\nStatus: ready-for-agent\n\nBlocked by: 02\n\n- [x] Verified'}
 ]});
 assert.equal(f.globalUnsafe,false);assert.equal(f.tickets[1].dispatchable,true);assert.equal(f.tickets[1].status,'ready-for-agent');assert.equal(f.tickets[2].dispatchable,false);assert.deepEqual(f.tickets[2].unresolved,['02-implementation.md']);
 assert.equal(f.tickets[1].checks[0].checked,true);assert.equal(f.tickets[1].resolved,false);
});
test('headings, links, exact titles and fenced code; custom triage vocabulary preserved',()=>{
 const f=parseFeature({feature:'feature',spec,map:null,labelMap:{'agent-ready':'ready-for-agent'},issues:[
  ticket('01-setup.md','resolved','None'),
  ticket('02-part.md','resolved','01'),
  {filename:'03-check.md',markdown:'# 03: Check\n**Status**: agent-ready\n\n## Blocked by\n- [first](01-setup.md)\n- 02-part.md\n\n\x60\x60\x60md\nStatus: claimed\nBlocked by: 99\n\x60\x60\x60\n- [ ] Verify'}
 ]});
 assert.equal(f.globalUnsafe,false);assert.equal(f.tickets[2].status,'agent-ready');assert.equal(f.tickets[2].triage,'ready-for-agent');assert.equal(f.tickets[2].dispatchable,true);
 assert.deepEqual(f.tickets[2].deps,['01-setup.md','02-part.md']);
});
test('missing blockers, duplicate IDs, cyclical references and unknown status never release work',()=>{
 for(const issues of [
  [ticket('01-a.md','ready-for-agent','99')],
  [ticket('01-a.md','resolved','None'),ticket('02-b.md','ready-for-agent','None'),ticket('03-c.md','ready-for-agent','01 and 02')],
  [ticket('01-a.md','resolved','None'),ticket('01-b.md','resolved','None'),ticket('02-c.md','ready-for-agent','01')],
  [ticket('01-a.md','ready-for-agent','02'),ticket('02-b.md','ready-for-agent','01')],
  [ticket('01-a.md','ready-for-agent','../../outside.md')],
  [{filename:'01-a.md',markdown:'# A\nStatus: ready-for-agent'}],
  [ticket('01-a.md','completed','None'),ticket('02-b.md','ready-for-agent','01')]
 ]){
  const f=parseFeature({feature:'feature',spec,map:null,issues});assert.equal(f.globalUnsafe,true);assert.equal(f.tickets.some(t=>t.dispatchable),false);
 }
});
test('wayfinder and conflicting spec/map are never implementation handoffs',()=>{
 const f=parseFeature({feature:'feature',spec:null,map:'# Map',issues:[ticket('01-a.md','ready-for-agent','None','Type: research')]});
 assert.equal(f.kind,'wayfinder');assert.equal(f.tickets[0].dispatchable,false);
});
async function fixture(){
 const root=await mkdtemp(join(tmpdir(),'orca-tracker-test-')), repo=join(root,'repo'), external=join(root,'shared');
 await mkdir(join(repo,'.scratch','wrong','issues'),{recursive:true});
 await mkdir(join(external,'feature','issues'),{recursive:true});await mkdir(join(external,'second','issues'),{recursive:true});
 await writeFile(join(external,'feature','spec.md'),spec);await writeFile(join(external,'feature','issues','01-a.md'),ticket('01-a.md','ready-for-agent','None').markdown);
 await writeFile(join(external,'second','spec.md'),spec);await writeFile(join(external,'second','issues','01-a.md'),ticket('01-a.md','needs-info','None').markdown);
 const config=join(root,'projects.json');await writeFile(config,JSON.stringify({projects:[{id:'p',name:'Project',repoRoot:repo,trackerRoot:external}]}));
 return {root,repo,external,config}
}
test('explicit shared root, same ticket numbers in different features, read-only and stale handoff',async()=>{
 const x=await fixture();try{
  const catalog=await makeTracker({configFile:x.config,live:true});assert.deepEqual((await catalog.features('p')).features.map(f=>f.id),['feature','second']);
  const f=await catalog.feature('p','feature'), second=await catalog.feature('p','second');
  assert.equal(f.tickets[0].dispatchable,true);assert.equal(second.tickets[0].dispatchable,false);
  const path=join(x.external,'feature','issues','01-a.md'),before=await readFile(path);
  const args={project:'p',feature:'feature',ticket:'01-a.md',revision:f.revision};
  const msg=await catalog.prepareHandoff(args);assert.ok(msg.text.includes('01-a.md'));assert.ok(!msg.text.includes('- [x] Test'));assert.deepEqual(await readFile(path),before);
  await writeFile(path,ticket('01-a.md','claimed','None').markdown);await assert.rejects(()=>catalog.prepareHandoff(args),/changed/);
  const ro=await makeTracker({configFile:x.config,live:false});const latest=await ro.feature('p','feature');await assert.rejects(()=>ro.prepareHandoff({...args,revision:latest.revision}),/disabled in demo/);
  await assert.rejects(()=>catalog.feature('p','../repo'),/Invalid feature/);
  await assert.rejects(()=>catalog.feature('missing','feature'),/Unknown/);
 }finally{await rm(x.root,{recursive:true,force:true})}
});
test('symlink in issues is not followed; tracker rejects invalid feature before handoff',async t=>{
 if(process.platform==='win32'){t.skip('symlink creation may require privilege');return}
 const x=await fixture();try{
  const secret=join(x.root,'private.md');await writeFile(secret,'SENSITIVE outside fixture');
  await symlink(secret,join(x.external,'feature','issues','02-secret.md'));
  const api=await makeTracker({configFile:x.config,live:true});const f=await api.feature('p','feature');
  assert.equal(f.globalUnsafe,true);assert.ok(!JSON.stringify(f).includes('SENSITIVE outside fixture'));assert.equal(f.tickets.some(x=>x.dispatchable),false);
 }finally{await rm(x.root,{recursive:true,force:true})}
});
