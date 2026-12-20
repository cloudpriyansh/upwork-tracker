// Local archive only. A text match is not proof of common client ownership.
const JobReposts=(()=>{
  const norm=s=>typeof s==='string'?s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim():'';
  const grams=s=>{const w=s.split(' ');return new Set(w.slice(2).map((x,i)=>w[i]+' '+w[i+1]+' '+x));};
  const overlap=(a,b)=>{let n=0;for(const x of a)if(b.has(x))n++;return n/(a.size+b.size-n||1);};
  const idOK=id=>/^~[a-z0-9]{1,64}$/i.test(id||'');
  let cached,expires=0;
  function addCandidate(buckets,id,x){
    x.t=norm(x.title);x.words=new Set(x.t.split(' '));
    if(!x.t||x.d?.length<100||!x.d)return;
    for(const word of x.words){
      if(!buckets.has(word))buckets.set(word,new Set());
      buckets.get(word).add(id);
    }
  }
  const walk=(db,name,fn)=>new Promise((resolve,reject)=>{
    const tx=db.transaction(name),req=tx.objectStore(name).openCursor();
    tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);
    req.onsuccess=()=>{const c=req.result;if(c){fn(c.value);c.continue();}};
  });
  async function build(){
    const db=await Archive.db(),index=new Map();
    function merge(j){
      if(!idOK(j.id))return;
      const x=index.get(j.id)||{};
      if(j.title)x.title=j.title;
      const d=norm(j.description);
      if(d.length>(x.d?.length||0))x.d=d;
      x.applied ||= !!j.applied;
      x.hired ||= j.hires>0;
      index.set(j.id,x);
    }
    await walk(db,'events',r=>{
      if(r.type==='feed'||r.type==='legacy-feed')for(const j of r.jobs||[r.job].filter(Boolean))merge(j);
      if(r.type==='job-insights'&&r.kind==='activity'&&r.values?.hires>0)merge({id:r.jobId,hires:r.values.hires});
    });
    await walk(db,'snapshots',r=>{
      const d=r.data;if(!d)return;
      const summary=d.text?.match(/(?:^|\n)Summary\s*\n([\s\S]+?)(?=\n(?:Skills and Expertise|About the client|Activity on this job|Featured Job|Project Type:|You will be asked|Contract-to-hire opportunity|Hourly|Fixed-price)\b|$)/i)?.[1];
      merge({id:r.jobId,title:d.title,description:index.get(r.jobId)?.d?null:summary?.slice(0,1200),
        applied:d.applicationStatus==='applied',hires:d.counts?.hires});
    });
    const buckets=new Map();
    for(const [id,x] of index)addCandidate(buckets,id,x);
    return {index,buckets,memo:new Map(),liveSignature:null};
  }
  async function list(inbox){
    if(!cached||Date.now()>=expires){
      expires=Date.now()+120000;
      cached=build().catch(e=>{cached=null;throw e;});
    }
    const state=await cached,{index,buckets,memo}=state,jobs=Object.values(inbox.jobs),now=Date.now(),out={};
    // Include recently captured cards immediately, without rescanning IndexedDB.
    const live=new Map(),liveBuckets=new Map();
    for(const j of jobs){
      const x=index.get(j.id),d=norm(j.description);
      if(x?.t===norm(j.title)&&x.d===d)continue;
      const entry={...x,title:j.title||x?.title,d:d.length>=(x?.d?.length||0)?d:x.d,g:null};
      addCandidate(liveBuckets,j.id,entry);live.set(j.id,entry);
    }
    const liveSignature=JSON.stringify([...live].map(([id,x])=>[id,x.t,x.d]));
    if(state.liveSignature!==liveSignature){memo.clear();state.liveSignature=liveSignature;}
    for(const id of memo.keys())if(!Object.hasOwn(inbox.jobs,id))memo.delete(id);
    const storage=chrome.storage.local;
    const records=storage.getKeys?await storage.get((await storage.getKeys()).filter(k=>/^proposal-(spend|date|hire):/.test(k))):await storage.get(null);
    const appliedJobs=new Set();
    for(const [k,r] of Object.entries(records)){
      if(k.startsWith('proposal-date:')&&idOK(r?.job)&&(r.detailLinked||r.submitted))appliedJobs.add(r.job);
      if(k.startsWith('proposal-spend:')&&r?.submissions?.some(s=>s.confirmed))appliedJobs.add(k.slice(15));
    }
    const applied=(id,x)=>x?.applied||appliedJobs.has(id);
    const hired=(id,x)=>x?.hired||!!records['proposal-hire:'+id];
    for(const j of jobs){
      const d=norm(j.description),t=norm(j.title),words=new Set(t.split(' ')),x=index.get(j.id);
      const prior=memo.get(j.id);
      let hits=prior?.t===t&&prior.d===d?prior.hits:null;
      if(!hits){
        hits=[];
        if(t&&d.length>=100){
        // A title meeting the overlap threshold must share at least one word.
        const candidates=new Map();
        for(const word of words){
          for(const id of buckets.get(word)||[])if(!live.has(id))candidates.set(id,(candidates.get(id)||0)+1);
          for(const id of liveBuckets.get(word)||[])candidates.set(id,(candidates.get(id)||0)+1);
        }
        let g;
        for(const [id,shared] of candidates){
          const y=live.get(id)||index.get(id);
          if(j.id===id||!(y?.d?.length>=100)||!y.t||t!==y.t&&shared/(words.size+y.words.size-shared)<.55)continue;
          const same=t===y.t,score=d===y.d?1:overlap(g??=grams(d),y.g??=grams(y.d));
          if(score>=(same ? .77 : .86))hits.push({id,title:y.title,score});
        }
        }
        memo.set(j.id,{t,d,hits});
      }
      const matches=hits.map(m=>({...m,applied:!!applied(m.id,index.get(m.id)),hired:hired(m.id,index.get(m.id))}));
      matches.sort((a,b)=>Number(b.applied)-Number(a.applied)||b.score-a.score);
      const obs=inbox.insights?.[j.id],activity=obs?.activity?.values,visible=obs?.visible?.values,client=obs?.client?.values;
      const viewed=Math.max(...[j.apiTimes?.proposalReviewedAt,activity?.lastView,client?.lastView].map(t=>Date.parse(t)||0));
      const recent=viewed>0&&viewed<=now&&now-viewed<=48*3600000;
      const hires=Math.max(activity?.hires||0,visible?.hires||0);
      const already=applied(j.id,x)||visible?.applicationStatus==='applied';
      const rate=j.hire??JobInsights.view(obs,j.apiTimes).hireRate;
      const bid=!!(j.priority&&recent&&!already&&!hires&&!hired(j.id,x)&&!matches.length&&
        (rate==null||Number(rate)>=50));
      if(matches.length||bid)out[j.id]={matches:matches.slice(0,3),bid};
    }
    return out;
  }
  return {list};
})();
