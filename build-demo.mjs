import {readFile,writeFile} from 'node:fs/promises';
import {makeTracker} from './tracker.mjs';
const offlineTracker=await makeTracker();
const catalog=await offlineTracker.catalog(), featureLists={}, features={};
for(const p of catalog.projects){featureLists[p.id]=await offlineTracker.features(p.id);for(const f of featureLists[p.id].features)features[p.id+':'+f.id]=await offlineTracker.feature(p.id,f.id)}
const offlineData='const trackerOffline='+JSON.stringify({catalog,featureLists,features}).replaceAll('<','\\u003c')+';';
const read=p=>readFile(new URL(p,import.meta.url),'utf8');
const [html,css,demo,plan,shim,app]=await Promise.all(['public/index.html','public/style.css','demo.mjs','plan.mjs','demo-offline-shim.mjs','public/app.js'].map(read));
const body=[demo.replace('export const demo','const demo'),plan.replaceAll('export const ','const ').replaceAll('export function ','function '),offlineData,shim,app.split('\n').slice(1).join('\n')].join('\n');
const result=html.replace('<link rel="stylesheet" href="/style.css">','<style>'+css+'</style>').replace('<script type="module" src="/app.js"></script>','<script type="module">'+body+'</script>');
if(!result.includes('const offline=')||result.includes('src="/app.js"'))throw Error('Standalone demo build failed');
await writeFile(new URL('Demo.html',import.meta.url),result);
