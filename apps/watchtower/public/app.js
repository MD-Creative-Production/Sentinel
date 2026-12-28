'use strict';
const $=id=>document.getElementById(id);
const nodes={form:$('watch-form'),contracts:$('contracts'),lookback:$('lookback'),threshold:$('threshold'),scan:$('scan'),sample:$('sample'),demo:$('demo'),auto:$('auto'),status:$('status'),error:$('error'),severity:$('severity'),alerts:$('alerts'),events:$('events'),export:$('export')};
let report=null, busy=false, timer=null, demoContract=null, stale=false;
function element(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;}
function empty(parent,message){parent.replaceChildren(element('p',message,'empty'));}
function shortened(value){return value.length>22?value.slice(0,12)+'…'+value.slice(-7):value;}
function meta(event,synthetic){
  const m=element('div',undefined,'meta');
  m.append(element('span','Ledger '+event.ledger),element('span',new Date(event.closedAt).toLocaleString()),element('span','Contract '+shortened(event.contractId),'mono'));
  if(!synthetic && /^[0-9a-f]{64}$/.test(event.txHash)){
    const link=element('a','View transaction ↗');
    link.href='https://stellar.expert/explorer/testnet/tx/'+event.txHash;link.target='_blank';link.rel='noopener noreferrer';m.append(link);
  } else m.append(element('span','Synthetic evidence only'));
  return m;
}
function render(){
  if(!report)return;
  const synthetic=report.network==='sample';
  const isPartial=!report.coverage.complete;
  $('event-label').textContent=synthetic?'Sample events':'Confirmed events';
  $('event-description').textContent=synthetic?'Synthetic sample events — not on-chain evidence.':'Confirmed events in the displayed ledger window.';
  $('event-count').textContent=report.events.length;
  $('alert-count').textContent=report.alerts.length;
  $('high-count').textContent=report.alerts.filter(a=>a.severity==='high').length;
  $('coverage').textContent=synthetic?'Sample':isPartial?'Partial':'Complete';
  $('coverage-detail').textContent=synthetic?'Not live data':report.coverage.startLedger+'–'+report.coverage.endLedger;
  const eventMap=new Map(report.events.map(e=>[e.id,e]));
  const alerts=report.alerts.filter(a=>nodes.severity.value==='all'||a.severity===nodes.severity.value);
  nodes.alerts.replaceChildren();nodes.events.replaceChildren();
  if(!alerts.length)empty(nodes.alerts,isPartial?'No matching alerts in the returned partial data.':'No review alerts matched in this window.');
  for(const a of alerts){
    const e=eventMap.get(a.eventId);if(!e)continue;
    const row=element('article',undefined,'entry'),head=element('div',undefined,'entry-head');
    head.append(element('h3',a.title),element('span',a.severity, 'pill '+(a.severity==='high'?'high':'medium')));
    row.append(head,element('p',a.reason),element('p',a.ruleId,'mono'),meta(e,synthetic));nodes.alerts.append(row);
  }
  if(!report.events.length)empty(nodes.events,isPartial?'No events returned in partial data.':'No confirmed events found in this window. Try a larger lookback or publish a demo event.');
  for(const e of report.events){
    const row=element('article',undefined,'entry'),head=element('div',undefined,'entry-head');
    const matched=report.alerts.some(a=>a.eventId===e.id);
    head.append(element('h3',e.topic||'Unrecognized topic'),element('span',matched?'Review':'Observed', 'pill '+(matched?'medium':'unknown')));
    row.append(head);
    if(e.unsignedValue!==null && e.unsignedValue!==undefined)row.append(element('p','Unsigned value: '+e.unsignedValue));
    if(e.booleanValue!==null && e.booleanValue!==undefined)row.append(element('p','Boolean value: '+e.booleanValue));
    row.append(meta(e,synthetic));
    const det=element('details');det.append(element('summary','Raw event evidence'));
    det.append(element('pre',JSON.stringify({id:e.id,transactionHash:e.txHash,contractId:e.contractId,topicsXdr:e.topicsXdr,valueXdr:e.valueXdr},null,2)));row.append(det);nodes.events.append(row);
  }
  nodes.export.disabled=synthetic||stale||busy;
}
function stopAuto(){clearTimeout(timer);timer=null;}
function clearError(){nodes.error.hidden=true;nodes.error.textContent='';}
function edit(){stopAuto();nodes.auto.checked=false;if(report){stale=true;nodes.status.textContent='Inputs changed. Displayed report is from previous scan.';render();}}
function schedule(){stopAuto();if(nodes.auto.checked)timer=setTimeout(run,15000);}
function setBusy(state){busy=state;for(const id of ['contracts','lookback','threshold','scan','sample','demo'])nodes[id].disabled=state;nodes.export.disabled=state||!report||report.network==='sample'||stale;nodes.scan.textContent=state?'Scanning…':'Scan Testnet';}
async function run(){
  if(busy)return;
  stopAuto();
  if(!nodes.form.reportValidity()) {nodes.auto.checked=false;return;}
  const query=new URLSearchParams({contracts:nodes.contracts.value.trim(),lookback:nodes.lookback.value,threshold:nodes.threshold.value});
  setBusy(true);clearError();nodes.status.textContent='Reading Stellar Testnet…';
  try {
    const res=await fetch('/api/scan?'+query,{signal:AbortSignal.timeout(55000),cache:'no-store'});
    const data=await res.json();
    if(!res.ok)throw new Error(data.error||'Scan failed.');
    if(data.network!=='testnet'||!Array.isArray(data.events)||!Array.isArray(data.alerts)||!data.coverage)throw new Error('Unexpected scan response.');
    report=data;stale=false;
    nodes.status.textContent=(data.coverage.complete?'Testnet scan complete':'Partial scan — coverage limited')+' · '+new Date(data.scannedAt).toLocaleTimeString();
    render();
    if(!data.coverage.complete){nodes.error.hidden=false;nodes.error.textContent='RPC history or pagination limit prevented full coverage. A lack of alerts does not establish safety.';}
  } catch(e){stale=!!report;nodes.error.hidden=false;nodes.error.textContent=e.message||'Scan failed.';nodes.status.textContent=report?'Scan failed; showing previous data (stale).':'Scan failed. No live result.';if(resolvableInputError(e.message))nodes.auto.checked=false;render();}
  finally{setBusy(false);schedule();}
}
function resolvableInputError(text){return /contract C-address|whole number|must be between|unsupported|repeated/i.test(text||'');}
nodes.form.addEventListener('submit',e=>{e.preventDefault();void run();});
for(const id of ['contracts','lookback','threshold'])nodes[id].addEventListener('input',edit);
nodes.auto.addEventListener('change',()=>nodes.auto.checked?void run():stopAuto());
nodes.severity.addEventListener('change',render);
nodes.sample.addEventListener('click',()=>{
  stopAuto();nodes.auto.checked=false;clearError();
  const e=(id,topic,value)=>({id:'sample-'+id,topic,ledger:100+id,closedAt:'2026-01-01T00:00:00Z',contractId:'SAMPLE CONTRACT',txHash:'not-a-real-transaction',topicsXdr:[],valueXdr:'sample only',unsignedValue:typeof value==='number'?value:null,booleanValue:typeof value==='boolean'?value:null});
  const events=[e(3,'demo_volume',1500),e(2,'paused',true),e(1,'demo_volume',10)];
  report={network:'sample',coverage:{complete:false},events,alerts:[{eventId:events[0].id,title:'Demo volume threshold exceeded',severity:'medium',ruleId:'STL-DEMO-VOLUME',reason:'1500 sample units; illustrative threshold 1000.'},{eventId:events[1].id,title:'Contract paused',severity:'high',ruleId:'STL-PAUSE',reason:'Illustrative review signal, not a live incident.'}]};
  stale=false;nodes.status.textContent='SYNTHETIC SAMPLE · not a live scan';render();
});
nodes.demo.addEventListener('click',()=>{if(demoContract){nodes.contracts.value=demoContract;edit();void run();}});
nodes.export.addEventListener('click',()=>{
  if(!report||report.network!=='testnet'||stale||busy)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));
  const a=element('a');a.href=url;a.download='sentinel-testnet-evidence.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
fetch('/api/config',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(c=>{
  if(c&&typeof c.demoContract==='string'&&/^C[A-Z2-7]{55}$/.test(c.demoContract)){demoContract=c.demoContract;nodes.demo.hidden=false;if(!nodes.contracts.value)nodes.contracts.value=demoContract;}
}).catch(()=>{});
