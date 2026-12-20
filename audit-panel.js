(()=>{
  const $=s=>document.getElementById(s),net=chrome.devtools.network,rows=new Map(),timeline=[];
  let start=0,end=0,until=0,epoch=0,timer,n=0,note='Off',pending=0;
  const now=()=>Date.now(),limit=1024*1024;
  function render(){
    const notificationCalls=[...rows.values()].filter(r=>r.category==='Notifications').reduce((a,r)=>a+r.calls,0);
    $('state').textContent=(until?'Recording · ends '+new Date(until).toLocaleTimeString():note)+' · '+n+' calls · '+rows.size+' operations · '+notificationCalls+' notification calls';
    $('start').disabled=!!until;$('stop').disabled=!until;$('save').disabled=!n;$('clear').disabled=!n&&!until;
    const existing=new Map([...$('list').children].map(d=>[d.dataset.key,d]));
    for(const [key,r] of rows){
      if($('filter').value!=='All'&&r.category!==$('filter').value)continue;
      let d=existing.get(key);existing.delete(key);
      if(!d){d=document.createElement('details');d.dataset.key=key;d.append(document.createElement('summary'),document.createElement('pre'));$('list').append(d);}
      const [s,p]=d.children;
      s.textContent=r.category+' · '+r.method+' '+r.operation+' · '+r.calls+'× · HTTP '+Object.keys(r.statuses).join('/');
      p.textContent=JSON.stringify(r,null,2);
    }
    for(const d of existing.values())d.remove();
  }
  function stop(reason='Stopped'){
    if(until){net.onRequestFinished.removeListener(record);net.onNavigated.removeListener(navigate);end=now();}
    until=0;clearTimeout(timer);epoch++;pending=0;note=reason;render();
  }
  function navigate(url){let origin;try{origin=new URL(url).origin;}catch{}if(!ApiReview.origins.has(origin))stop('Stopped after leaving Upwork');}
  function record(e){
    if(!until||now()>=until){if(until)stop('Time limit reached');return;}
    const at=Date.parse(e.startedDateTime);if(!Number.isFinite(at)||at<start)return;
    const a=ApiReview.identify(e);if(!a)return;
    const key=[a.category,a.method,a.endpoint,a.operation].join(' '),code=Number(e.response.status)||0;
    let r=rows.get(key);
    if(!r){r={category:a.category,method:a.method,endpoint:a.endpoint,operation:a.operation,calls:0,statuses:{},maxMs:0,inspected:0,fields:[],lastCounts:{},coverage:{}};rows.set(key,r);}
    n++;r.calls++;r.statuses[code]=(r.statuses[code]||0)+1;r.maxMs=Math.max(r.maxMs,Math.round(e.time)||0);
    timeline.push({ms:at-start,operation:a.operation,method:a.method,status:code});
    const bump=s=>{r.coverage[s]=(r.coverage[s]||0)+1;};
    const len=e.response.content?.size;
    if(a.inspect&&code>=200&&code<300&&len>=0&&len<=limit&&pending<8){
      const generation=epoch;pending++;bump('requested');
      try{e.getContent((text,encoding)=>{
        if(generation!==epoch||!until||now()>=until)return;
        pending--;
        try{
          if(typeof text!=='string'||text.length>limit*(encoding==='base64'?1.34:1))throw Error();
          const result=ApiReview.shape(JSON.parse(encoding==='base64'?atob(text):text));r.inspected++;
          r.fields=[...new Set([...r.fields,...result.fields])].sort().slice(0,250);r.lastCounts=result.counts;
        }catch{bump('unavailable');}render();
      });}catch{pending--;bump('unavailable');}
    }else bump('metadataOnly');
    if(n>=500)stop('500-call limit reached');else render();
  }
  $('start').onclick=()=>{
    const v=++epoch;
    chrome.devtools.inspectedWindow.eval('location.origin',(origin,err)=>{
      if(v!==epoch||until)return;
      if(err||!ApiReview.origins.has(origin)){note='Open DevTools on an Upwork tab first';render();return;}
      if(n&&!confirm('Replace the previous in-memory capture? Export it first if needed.'))return;
      rows.clear();timeline.length=0;n=0;start=now();end=0;until=start+600000;
      net.onRequestFinished.addListener(record);net.onNavigated.addListener(navigate);timer=setTimeout(()=>stop('Time limit reached'),600000);render();
    });
  };
  $('stop').onclick=()=>stop();
  $('clear').onclick=()=>{if(!confirm('Stop recording and clear this diagnostic session?'))return;stop();rows.clear();timeline.length=0;n=0;note='Cleared';render();};
  $('filter').onchange=render;
  $('save').onclick=()=>{
    const report={format:'upwork-api-review-v1',startedAt:new Date(start).toISOString(),through:new Date(end||now()).toISOString(),calls:n,operations:[...rows.values()],timeline};
    const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');
    a.href=u;a.download='upwork-api-review-'+start+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);
  };
  render();
})();
