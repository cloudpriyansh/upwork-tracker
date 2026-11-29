// Isolated world: retain only permitted feed metadata until its card is observed.
const feedTimes=(() => {
  const caches=new Map([['best-matches',new Map()],['most-recent',new Map()]]);
  const api={get:(feed,id)=>caches.get(feed)?.get(id),onBatch:null};
  document.addEventListener('seven-day:feed-times',e=>{
    if(typeof e.detail!=='string'||e.detail.length>160000)return;
    let data;try{data=JSON.parse(e.detail);}catch{return;}
    const {feed,rows}=data||{}, cache=caches.get(feed);
    if(!cache||!Array.isArray(rows)||rows.length>200)return;
    const updated=[];
    for(const row of rows){
      if(typeof row?.id!=='string'||!/^~[a-z0-9]{1,64}$/i.test(row.id))continue;
      const value={};
      for(const k of ['publishedOn','createdOn','renewedOn','proposalReviewedAt']){
        const s=row[k];
        if(typeof s==='string'&&s.length<=35&&/^\d{4}-\d\d-\d\dT/.test(s)&&/(?:Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s)))value[k]=new Date(s).toISOString();
      }
      if(Number.isSafeInteger(row.positions)&&row.positions>0)value.positions=row.positions;
      if(!Object.keys(value).length)continue;
      const previous=cache.get(row.id);
      if(value.positions==null&&previous?.positions)value.positions=previous.positions;
      if(previous?.proposalReviewedAt&&!(value.proposalReviewedAt>previous.proposalReviewedAt))value.proposalReviewedAt=previous.proposalReviewedAt;
      if(previous?.publishedOn&&!value.publishedOn)value.publishedOn=previous.publishedOn;
      if(previous&&Object.keys(value).every(k=>value[k]===previous[k]))continue;
      cache.delete(row.id);cache.set(row.id,{...previous,...value});updated.push(row.id);
    }
    while(cache.size>2000)cache.delete(cache.keys().next().value);
    if(updated.length){
      // Persist before the idle scripts, first DOM scan, or SPA navigation.
      const batch=updated.map(id=>({id,...cache.get(id)}));
      chrome.runtime.sendMessage({type:'feed-times',feed,rows:batch}).catch(()=>{});
      api.onBatch?.(feed,updated);
    }
  });
  return api;
})();

document.addEventListener('seven-day:inactive-feed',e=>{
  if(!document.hidden||typeof e.detail!=='string'||e.detail.length>450000)return;
  try{
    const {feed,cards}=JSON.parse(e.detail);
    if(!['best-matches','most-recent'].includes(feed)||location.pathname.replace(/\/$/,'')!=='/nx/find-work/'+feed||
      new URL(location.href).searchParams.has('modal_id')||!Array.isArray(cards)||!cards.length||cards.length>200)return;
    chrome.runtime.sendMessage({type:'inactive-feed',feed,cards}).catch(()=>{});
  }catch{}
});

// The response may beat SPA navigation. Only release it for the actual open job.
const detailWire=(()=>{
  const pending=new Map();let current=null;
  function matches(id,kind,key){
    return kind==='client'?id===key:/^~02\d+$/.test(id)&&id.slice(3)===key;
  }
  function flush(){
    if(!current||document.hidden)return;
    const {id,visitId}=current;
    const url=new URL(location.href),modal=url.searchParams.get('modal_id');
    const routeId=url.pathname.match(/(~[a-z0-9]+)\/?$/i)?.[1]||(/^~?\d+$/.test(modal||'')?'~'+modal.replace(/^~/,''):null);
    if(routeId!==id)return;
    for(const [k,p] of pending){
      if(Date.now()-p.at>60000){pending.delete(k);continue;}
      if(!matches(id,p.kind,p.key)||p.sending)continue;
      p.sending=true;
      chrome.runtime.sendMessage({type:'job-insights',jobId:id,visitId,kind:p.kind,values:p.values,at:p.at})
        .then(r=>{if(r?.saved&&pending.get(k)===p)pending.delete(k);}).catch(()=>{}).finally(()=>{p.sending=false;});
    }
  }
  window.addEventListener('message',e=>{
    const d=e.data;
    if(e.source!==window||e.origin!==location.origin||d?.type!=='seven-day/job-insights/v1'||
      !['client','activity'].includes(d.kind)||typeof d.key!=='string'||
      !(d.kind==='client'?/^~[a-z0-9]{1,64}$/i:/^\d{1,30}$/).test(d.key))return;
    const values=JobInsights.clean(d.kind,d.metrics);if(!Object.keys(values).length)return;
    const k=d.kind+':'+d.key;pending.delete(k);pending.set(k,{kind:d.kind,key:d.key,values,at:Date.now()});
    while(pending.size>24)pending.delete(pending.keys().next().value);
    flush();
  });
  return {visit(id,visitId){current={id,visitId};flush();}};
})();
