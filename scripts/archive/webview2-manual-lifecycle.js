'use strict';
// No input or clipboard access. Only explicit coordinator authorization releases an owned test window.
const fs=require('fs'),path=require('path');
module.exports=async function waitForCleanup(app,out,report,label='final'){
 const gate=path.join(out,'cleanup-'+label+'.json');
 report.cleanup={status:'awaiting-user-confirmation',gate,pid:app.child.pid,outcome:report.failure?'failed':'finished'};
 const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));save();
 fs.writeFileSync(path.join(out,'pending.json'),JSON.stringify({pid:app.child.pid,stage:label,step:'waiting-for-user-confirmed-cleanup',gate,outcome:report.cleanup.outcome},null,2));
 console.log('MANUAL_CLEANUP_REQUIRED',JSON.stringify({out,gate,pid:app.child.pid}));
 while(app.child.exitCode===null&&app.child.signalCode===null){
  if(fs.existsSync(gate)){let approval;try{approval=JSON.parse(fs.readFileSync(gate,'utf8'))}catch{}if(approval?.userConfirmedCleanup===true){report.cleanup.status='authorized-owned-process-cleanup';save();await app.close();return;}}
  await new Promise(r=>setTimeout(r,250));
 }
 report.cleanup.status='process-already-exited-without-harness-cleanup';report.cleanup.exitCode=app.child.exitCode;report.cleanup.signal=app.child.signalCode;save();
};
