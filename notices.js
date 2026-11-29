// This is a separate, local inbox. Upwork's readTimestamp is deliberately not an input.
const LocalNotices=(()=>{
  const key='jobInboxNotices',week=7*86400000,idOK=id=>typeof id==='string'&&/^[\w:~.-]{1,128}$/.test(id);
  function timestamp(v){
    const n=typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)?Number(v):v;
    const ms=typeof n==='number'?n*(n<1e11?1000:1):typeof n==='string'&&/^\d{4}-\d\d-\d\dT/i.test(n)?Date.parse(n):NaN;
    return Number.isFinite(ms)&&ms>0&&ms<=8640000000000000?ms:0;
  }
  function plain(v,max){
    if(typeof v!=='string')return '';
    const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
    return v.slice(0,2400).replace(/<\/?[a-z][^>]*>/gi,' ').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi,(_,s)=>{
      const k=s.toLowerCase();if(k[0]!=='#')return entities[k];
      const cp=k[1]==='x'?parseInt(k.slice(2),16):Number(k.slice(1));return cp>0&&cp<=0x10ffff?String.fromCodePoint(cp):' ';
    }).replace(/\s+/g,' ').trim().slice(0,max);
  }
  function jobLink(urls){
    const ids=new Set();
    for(const raw of (Array.isArray(urls)?urls.slice(0,10):[])){
      if(typeof raw!=='string'||raw.length>500)continue;
      try{
        const u=new URL(raw,'https://www.upwork.com');
        if(u.protocol!=='https:'||!['www.upwork.com','upwork.com'].includes(u.hostname)||u.port||u.username||u.password)continue;
        const id=u.pathname.match(/^\/(?:jobs|freelance-jobs\/apply)\/[^/]*?(~[a-z0-9]{1,64})\/?$/i)?.[1];
        if(id)ids.add(id);
      }catch{}
    }
    return ids.size===1?[...ids][0]:'';
  }
  const visible=(state,now)=>Object.values(state||{}).filter(n=>n&&(n.created||n.first)>now-week)
    .sort((a,b)=>(b.created||b.first)-(a.created||a.first)||b.first-a.first||a.id.localeCompare(b.id));
  function update(state,msg,now){
    let changed=false;
    // A compact tombstone prevents a later page or delayed response reviving an old ID.
    for(const [k,n] of Object.entries(state))if(n&&(n.created||n.first)<=now-week){state[k]=null;changed=true;}
    if(msg.type==='notices-capture'){
      for(const r of msg.rows){
        if(!idOK(r?.id))continue;
        const k='n:'+r.id,old=state[k];if(old===null)continue;
        const created=timestamp(r.created)||old?.created||0;
        if(timestamp(r.deleted)||(created&&created<=now-week)){state[k]=null;changed=true;continue;}
        const text=plain(r.text,600)||old?.text||'',kind=plain(r.kind,80)||old?.kind||'';
        const jobId=jobLink(r.urls)||old?.jobId||'';
        if(old&&text===old.text&&kind===old.kind&&created===old.created&&jobId===(old.jobId||''))continue;
        state[k]={id:r.id,created,first:old?.first||now,text,kind,jobId,seen:old?.seen||false};changed=true;
      }
    }else if(msg.type==='notices-seen'){
      for(const id of msg.ids){
        const n=idOK(id)&&state['n:'+id];if(n&&!n.seen){n.seen=true;changed=true;}
      }
    }
    return changed;
  }
  return {key,visible,update};
})();
if(typeof document!=='undefined'){
  document.addEventListener('seven-day:notices',e=>{
    if(typeof e.detail!=='string'||e.detail.length>1400000)return;
    try{
      const rows=JSON.parse(e.detail);
      if(Array.isArray(rows)&&rows.length&&rows.length<=100)
        chrome.runtime.sendMessage({type:'notices-capture',rows}).catch(()=>{});
    }catch{}
  });
}
