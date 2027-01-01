#!/usr/bin/env node
import { demo } from '../demo.mjs';
const a=process.argv.slice(2);
let result;
if(a[0]==='orchestration'&&a[1]==='run-list')result={runs:demo.runs};
else if(a[0]==='orchestration'&&a[1]==='task-list'&&a.includes('run_demo'))result={tasks:demo.tasks};
else if(a[0]==='orchestration'&&a[1]==='gate-list'&&a.includes('run_demo'))result={gates:demo.gates};
else if(a[0]==='orchestration'&&a[1]==='check'&&a.includes('--peek')&&a.includes('run_demo'))result={messages:demo.messages};
else if(a[0]==='agent'&&a[1]==='list')result={agents:demo.agents};
else if(a[0]==='worktree'&&a[1]==='ps')result={worktrees:[{id:'workspace_mock',name:'Mock',branch:'mock'}]};
else if(a[0]==='agent'&&a[1]==='read'&&a[2]===demo.agents[0].id)result={messages:[{role:'assistant',content:'Test history'}]};
else if(a[0]==='agent'&&a[1]==='send'&&a.length===5&&a[2]===demo.agents[0].id)result={accepted:true,requestId:'mock-request',text:a[3]};
else {console.error('Unrecognized test command');process.exit(2)}
console.log(JSON.stringify({ok:true,result}));
