import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
// Intentional DOM contract stub: exercises the actual bundled JS, not browser rendering.
class Node {
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attributes={};this.className='';this._text='';this.value='';this.hidden=false;this.isConnected=true;this.scrollWidth=1000;this.scrollHeight=500;
  this.classList={add:(...s)=>{this.className=[...new Set([...this.className.split(/\s+/),...s])].join(' ')},toggle:(s,v)=>{const a=new Set(this.className.split(/\s+/));if(v===undefined)v=!a.has(s);v?a.add(s):a.delete(s);this.className=[...a].join(' ');return v}};
 }
 get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 set textContent(t){this._text=String(t);this.children=[]}
 append(...nodes){this.children.push(...nodes.map(n=>typeof n==='string'?Object.assign(new Node('text'),{_text:n}):n))}
 prepend(...nodes){this.children.unshift(...nodes)}
 replaceChildren(...nodes){this._text='';this.children=[];this.append(...nodes)}
 setAttribute(k,v){this.attributes[k]=String(v)}
 getBoundingClientRect(){return {top:0,left:0,right:200,height:100}}
 scrollIntoView(){}
 querySelectorAll(q){
  const found=[];const match=n=>q.startsWith('.')?n.className.split(/\s+/).includes(q.slice(1)):q.startsWith('#')?n.id===q.slice(1):n.tagName.toLowerCase()===q.toLowerCase();
  const walk=n=>{for(const child of n.children){if(match(child))found.push(child);walk(child)}};walk(this);return found
 }
 querySelector(q){return this.querySelectorAll(q)[0]||null}
}
test('standalone demo UI wiring: Markdown tab, filter, detail and confirmed handoff',async()=>{
 const html=await readFile(new URL('../Demo.html',import.meta.url),'utf8');const script=html.split('<script type="module">')[1].split('</script>')[0];
 const body=new Node('body');for(const m of html.slice(0,html.indexOf('<script type="module">')).matchAll(/id="([^"]+)"/g)){const node=new Node();node.id=m[1];body.append(node)}
 for(const m of html.slice(0,html.indexOf('<script type="module">')).matchAll(/data-tab="([^"]+)"/g)){const node=new Node('button');node.className='tab';node.dataset.tab=m[1];body.append(node)}
 const store=new Map();const context=vm.createContext({document:{body,hidden:false,querySelector:q=>body.querySelector(q),querySelectorAll:q=>body.querySelectorAll(q),createElement:t=>new Node(t),createElementNS:(ns,t)=>new Node(t)},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},URL,URLSearchParams,Response,Blob,TextDecoder,structuredClone,crypto:globalThis.crypto,confirm:()=>true,setInterval:()=>0,setTimeout,requestAnimationFrame:cb=>cb(),console});
 context.window=context;
 await vm.runInContext('(async()=>{'+script+'\n})()',context);
 const tab=body.querySelectorAll('.tab').find(n=>n.dataset.tab==='tracker');assert.ok(tab);
 tab.onclick();
 const view=body.querySelector('#view');for(let i=0;i<30&&!view.textContent.includes('Реализовать проверку');i++)await new Promise(r=>setTimeout(r,10));
 assert.match(view.textContent,/Локальный Markdown-трекер/);assert.match(view.textContent,/Реализовать проверку/);assert.match(view.textContent,/Кандидат к запуску/);
 const cards=view.querySelectorAll('.card');assert.equal(cards.length,4);
 const filter=view.querySelectorAll('input')[0];filter.value='реализовать';filter.oninput();assert.equal(view.querySelectorAll('.card').length,1);
 view.querySelectorAll('.card')[0].onclick();
 const detail=view.querySelector('.tracker-detail');assert.match(detail.textContent,/Оригинальный Markdown/);
 const select=detail.querySelector('select');select.value='orca_session_id:00000000-0000-4000-8000-000000000001';
 const form=detail.querySelector('form');assert.ok(form);await form.onsubmit({preventDefault(){}});
 assert.match(body.querySelector('#toast').textContent,/Демо: поручение добавлено/);
 const auditTab=body.querySelectorAll('.tab').find(n=>n.dataset.tab==='audit');auditTab.onclick();
 for(let i=0;i<30&&!view.textContent.includes('02-implementation.md');i++)await new Promise(r=>setTimeout(r,10));
 assert.match(view.textContent,/02-implementation.md/);
});
