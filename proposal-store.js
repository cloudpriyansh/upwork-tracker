// No network or account writes. A displayed bid, a submitted quote and a ledger debit are different evidence.
const ProposalStore=(()=>{
  const jobOK=v=>typeof v==='string'&&/^~[\da-z]{1,60}$/i.test(v);
  const idOK=v=>typeof v==='string'&&/^\d{1,30}$/.test(v);
  const integer=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000?v:null;
  const date=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(v)&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
  const applyJob=path=>path.match(/^\/(?:nx|ab)\/proposals\/job\/(~[\da-z]+)\/apply\/?$/i)?.[1]||path.match(/^\/freelance-jobs\/apply\/[^/]*?(~[\da-z]+)\/?$/i)?.[1];
  const key=j=>'proposal-spend:'+j, appKey=id=>'proposal-date:'+id, openingKey=id=>'proposal-opening:'+id;
  const hireKey=j=>'proposal-hire:'+j;
  const get=async(k,area=chrome.storage.local)=>(await area.get(k))[k];
  const checkedAt=(app,now)=>app?.checkedAt>(app?.checkResetAt||0)&&app.checkedAt>now-86400000?app.checkedAt:0;
  const hireEvidence=(n,at)=>integer(n)>0&&Number.isFinite(at)&&at>0?{n,at}:null;
  const savedHire=app=>hireEvidence(app?.counts?.hires?.n,app?.counts?.hires?.at)||
    hireEvidence(app?.native?.hires?.n,app?.native?.hires?.at);
  async function rememberHire(job,n,at){
    const evidence=hireEvidence(n,at);
    if(!jobOK(job)||!evidence)return;
    const k=hireKey(job);
    if(!await get(k))await chrome.storage.local.set({[k]:evidence});
  }
  function completeCheck({activity,native}){
    return ['Opened','Shortlisted','Archived'].every(k=>
      [activity?.[k.toLowerCase()],activity?.['stage'+k],native?.['stage'+k]?.n].some(n=>integer(n)!=null))&&
      (ProposalPage.exact(activity?.lastView)||ProposalPage.exact(native?.viewExact?.n)||ProposalPage.relative(native?.viewLabel?.n));
  }
  async function closeCheckedTab(pid,job,checked,sender){
    const session=chrome.storage.session,k=openingKey(pid),ticket=await get(k,session);
    if(ticket?.tabId!==sender.tab.id||ticket.at>checked)return;
    // Verify the same document and proposal, without requesting access to tab URLs.
    const samePage=await chrome.tabs.sendMessage(ticket.tabId,{type:'proposal-check-close',id:pid,job},
      {documentId:sender.documentId}).catch(()=>false);
    const tab=await chrome.tabs.get(ticket.tabId).catch(()=>null);
    if(samePage===true&&tab&&!tab.active&&!tab.pinned&&(tab.splitViewId??-1)<0)await chrome.tabs.remove(ticket.tabId);
    await session.remove(k);
  }
  const receiptKinds=new Set(['application','boost bid','boost charge','credit','other debit']);
  function totals(records){
    let base=0,boost=0,other=0,credit=0,baseEntries=0;
    for(const {kind,amount,count} of Object.values(records||{})){
      if(kind==='application'){base+=amount*count;baseEntries+=count;}
      else if(kind==='credit')credit+=amount*count;
      else if(kind==='other debit')other+=amount*count;
      else boost+=amount*count;
    }
    return {base,boost,other,credit,baseEntries,net:base+boost+other-credit};
  }
  const latest=(...pairs)=>pairs.filter(p=>Number.isSafeInteger(p?.n)&&p.n>=0&&Number.isFinite(p.at)).sort((a,b)=>b.at-a.at)[0];
  function snapshot(app,entry,reviewAt){
    const a=entry?.activity,v=entry?.visible;
    const part=(g,k)=>({n:g?.values?.[k],at:Date.parse(g?.values?.dataAt)||g?.at});
    const value=(k,stage,stageKey)=>({
      [k]:latest(app?.counts?.[k],part(a,k),...(k==='opened'?[{n:a?.lastOpenCheck?.opened,at:a?.lastOpenCheck?.at}]:[])),
      [stage]:latest(app?.native?.[stage],app?.counts?.[stage],part(a,stage),part(v,stageKey),...(k==='opened'?[a,v].map(g=>({n:g?.lastStageCheck?.count,at:g?.lastStageCheck?.at})):[]))
    });
    const exact=latest(app?.counts?.viewExact,app?.native?.viewExact,{n:ProposalPage.exact(a?.values?.lastView),at:a?.at});
    const views=[exact&&{lo:exact.n,hi:exact.n,at:exact.at},ProposalPage.viewWindow(app?.native?.viewLabel)].filter(Boolean).sort((x,y)=>x.at-y.at);
    return {...value('opened','stageOpened','stageOpened'),...value('shortlisted','stageShortlisted','shortlisted'),
      ...value('archived','stageArchived','archived'),views,ownView:app?.ownView,
      review:reviewAt?{n:reviewAt,at:reviewAt}:null};
  }
  // Prefer a net receipt to a confirmed send quote. A click or outbid badge is not a debit.
  function summary(id,app,rec,entry,view,now=Date.now()){
    const result={},ledger=rec?.receipts&&totals(rec.receipts);
    const sends=rec?.submissions||[],quote=sends.find(s=>s.pid===id)||(sends.length===1&&!sends[0].pid?sends[0]:null);
    if(ledger?.baseEntries===1&&ledger.net>=0)Object.assign(result,{connects:ledger.net,source:'receipts',base:ledger.base,boost:ledger.boost,credit:ledger.credit,other:ledger.other});
    else if(integer(app?.native?.spent?.n)!=null)Object.assign(result,{connects:app.native.spent.n,source:'detail'});
    else if(quote?.confirmed&&integer(quote.total)!=null)Object.assign(result,{connects:quote.total,source:'at send'});
    if(integer(app?.native?.boostBid?.n)!=null)result.boostBid=app.native.boostBid.n;
    const a=entry?.activity,v=entry?.visible;
    const part=(g,k)=>({n:g?.values?.[k],at:Date.parse(g?.values?.dataAt)||g?.at});
    view??=snapshot(app,entry);
    const {opened,stageOpened:stage,shortlisted:shortlist,stageShortlisted:shortStage,archived,stageArchived}=view;
    if(opened||stage)result.opens={...(opened||stage),stage:!opened};
    if(shortlist||shortStage)result.short={...(shortlist||shortStage),stage:!shortlist};
    if(archived||stageArchived)result.archived={...(archived||stageArchived),stage:!archived};
    if(opened&&stage)result.openStage=stage;
    if(shortlist&&shortStage)result.shortStage=shortStage;
    // Last-view timestamps are event times, unlike a snapshot's observation time.
    const savedView=app?.activityState?.values?.view;
    const ex=[app?.counts?.viewExact?.n,app?.native?.viewExact?.n,a?.values?.lastView,
      savedView&&savedView.lo===savedView.hi?savedView.lo:null].map(ProposalPage.exact).filter(Boolean);
    if(ex.length)result.viewExact=Math.max(...ex);
    if(ProposalPage.relative(app?.native?.viewLabel?.n))result.viewLabel=app.native.viewLabel;
    if(ProposalPage.relative(savedView?.label)&&savedView.reportedAt>(result.viewLabel?.at||0))
      result.viewLabel={n:savedView.label,at:savedView.reportedAt};
    for(const k of ProposalPage.hiring){
      const hit=latest(app?.native?.[k],app?.counts?.[k],part(a,k),part(v,k));
      if(hit)result[k]=hit.n;
    }
    // Unknown is not zero. A job page view is not a proposal open or review.
    if(view.ownView?.n!==1&&!view.review?.n&&!app?.activityState?.values?.review?.n&&
      [[opened,stage],[shortlist,shortStage],[archived,stageArchived]].every(pair=>
        pair.some(p=>p?.n===0)&&pair.every(p=>!p||p.n===0))&&
      ProposalPage.hiring.every(k=>result[k]===0))result.zeroActivity=opened?'count':'stage';
    result.activity=ProposalActivity.visible(app?.activityState,now);
    const seen=checkedAt(app,now);if(seen)result.checkedAt=seen;
    return result;
  }
  async function handle(m,sender){
    const {origin,pathname:path}=new URL(sender.url),job=applyJob(path),pid=path.match(/^\/nx\/proposals\/(\d+)\/?$/)?.[1];
    const list=/^\/nx\/proposals(?:\/(?:active|archived))?\/?$/.test(path);
    const pendingKey='proposal-attempt:'+sender.tab.id, now=Date.now();
    if(m.op==='open-next-background'&&list&&origin==='https://www.upwork.com'&&sender.frameId===0&&
      Number.isInteger(sender.tab.windowId)&&Array.isArray(m.ids)&&m.ids.length>0&&m.ids.length<=10&&m.ids.every(idOK)){
      // The store's message queue serializes presses, even while earlier tabs are still loading.
      const ids=[...new Set(m.ids)],session=chrome.storage.session;
      const [apps,opening]=await Promise.all([chrome.storage.local.get(ids.map(appKey)),session.get(ids.map(openingKey))]);
      for(const id of ids){
        const app=apps[appKey(id)],k=openingKey(id),prior=opening[k];
        if(checkedAt(app,now))continue;
        if(prior&&!(app?.checkedAt>=prior.at)&&await chrome.tabs.get(prior.tabId).catch(()=>null))continue;
        const at=Date.now(),tab=await chrome.tabs.create({url:origin+'/nx/proposals/'+id,active:false,windowId:sender.tab.windowId});
        if(!Number.isInteger(tab.id))throw Error('Proposal tab was not created.');
        await session.set({[k]:{tabId:tab.id,at}});
        return {ok:true,opened:true};
      }
      return {ok:true,opened:false};
    }
    if(m.op==='summaries'&&list&&Array.isArray(m.ids)){
      const ids=[...new Set(m.ids.filter(idOK))].slice(0,150);
      if(!ids.length)return {rows:{}};
      const apps=await chrome.storage.local.get(ids.map(appKey));
      const jobs=[...new Set(ids.map(id=>apps[appKey(id)]?.job).filter(jobOK))];
      const data=jobs.length?await chrome.storage.local.get(['inbox',...jobs.flatMap(j=>[key(j),hireKey(j)])]):{};
      const set={},rows={};
      for(const id of ids){
        const k=appKey(id),app=apps[k],j=app?.job,entry=data.inbox?.insights?.[j];
        const reviewAt=Math.max(ProposalPage.exact(data.inbox?.jobs?.[j]?.apiTimes?.proposalReviewedAt)||0,
          ProposalPage.exact(data.inbox?.pendingFeedTimes?.[j]?.times?.proposalReviewedAt)||0);
        const view=snapshot(app,entry,reviewAt);
        const next=app&&ProposalActivity.update(app.activityState||ProposalActivity.update(undefined,snapshot(app),now),view,now);
        const record=next&&(app.activityState||Object.keys(next.values).length)&&next!==app.activityState?
          (set[k]={...app,activityState:next}):app;
        rows[id]=summary(id,record,data[key(j)],entry,view,now);
        if(jobOK(j)){
          const hk=hireKey(j),hire=data[hk]||set[hk]||savedHire(record)||
            hireEvidence(entry?.activity?.values?.hires,entry?.activity?.at)||
            hireEvidence(entry?.visible?.values?.hires,entry?.visible?.at);
          if(hire){
            if(!data[hk])set[hk]=hire;
            rows[id].hireRecorded=hire;
          }
        }
      }
      if(Object.keys(set).length)await chrome.storage.local.set(set);
      return {rows};
    }
    if(m.op==='reset-checks'&&list&&Array.isArray(m.ids)&&m.ids.length<=10){
      const keys=[...new Set(m.ids.filter(idOK).map(appKey))];
      if(!keys.length)return {ok:true};
      const data=await chrome.storage.local.get(keys),set={};
      for(const k of keys)set[k]={...data[k],checkResetAt:now};
      await chrome.storage.local.set(set);
      return {ok:true};
    }
    if(m.op==='row-observation'&&pid&&m.id===pid&&(m.job==null||jobOK(m.job))){
      const k=appKey(pid),old=await get(k)||{};
      if(old.detailLinked&&m.job&&m.job!==old.job)return {};
      const counts=!m.job||!old.job||old.job===m.job?{...old.counts}:{},native={...old.native};
      const at=Math.min(now,ProposalPage.exact(m.activity?.dataAt)||ProposalPage.exact(m.activity?.observedAt)||now);
      for(const field of ['opened','shortlisted','archived','stageOpened','stageShortlisted','stageArchived',...ProposalPage.hiring]){
        const n=m.activity?.[field];
        if(m.job&&Number.isSafeInteger(n)&&n>=0&&(!counts[field]||at>=counts[field].at))counts[field]={n,at};
      }
      const ex=m.job&&ProposalPage.exact(m.activity?.lastView);
      if(ex&&ex>(counts.viewExact?.n||0))counts.viewExact={n:ex,at:Math.min(now,ProposalPage.exact(m.activity?.observedAt)||now)};
      for(const field of ['stageOpened','stageShortlisted','stageArchived','spent','boostBid',...ProposalPage.hiring,'viewLabel','viewExact']){
        const p=m.native?.[field];
        const valid=field==='viewLabel'?ProposalPage.relative(p?.n):field==='viewExact'?ProposalPage.exact(p?.n)&&p.n>=(native.viewExact?.n||0):Number.isSafeInteger(p?.n)&&p.n>=0;
        if(valid&&Number.isSafeInteger(p.at)&&p.at>0&&(!native[field]||p.at>=native[field].at))
          native[field]={n:p.n,at:Math.min(now,p.at)};
      }
      const next={...old,...(m.job?{job:m.job,detailLinked:true}:{}),counts,native};
      const checked=m.job&&ProposalPage.exact(m.checkedAt);
      if(checked>(old.checkedAt||0)&&checked>(old.checkResetAt||0))next.checkedAt=Math.min(checked,now);
      const same=!m.job||!old.job||m.job===old.job;
      const prior=same?old.activityState||ProposalActivity.update(undefined,snapshot(old),now):undefined;
      next.activityState=ProposalActivity.update(prior,snapshot(next),now);
      if(m.job){
        const hire=(old.job===m.job&&savedHire(old))||savedHire(next)||
          hireEvidence(m.activity?.hires,Math.min(now,ProposalPage.exact(m.activity?.observedAt)||now))||
          hireEvidence(m.native?.hires?.n,Math.min(now,m.native?.hires?.at));
        if(hire)await rememberHire(m.job,hire.n,hire.at);
      }
      if(JSON.stringify(old)!==JSON.stringify(next))await chrome.storage.local.set({[k]:next});
      // A mounted page can report checkedAt before Insights arrive. Wait for fresh activity, not cached totals.
      if(checked&&origin==='https://www.upwork.com'&&sender.frameId===0&&sender.documentId&&completeCheck(m))
        await closeCheckedTab(pid,m.job,checked,sender).catch(()=>{});
      return {ok:true};
    }
    if(m.op==='intent'&&job&&job===m.job){
      const pending={job,at:now,base:integer(m.base),boost:integer(m.boost),total:integer(m.total)};
      const k=key(job),rec=await get(k)||{};
      const prev=await get(pendingKey,chrome.storage.session);
      if(prev?.job===job&&now-prev.at<120000){
        if(pending.total===null&&pending.base===null&&pending.boost===null)Object.assign(pending,{base:prev.base,boost:prev.boost,total:prev.total});
        if(now-prev.at<2000&&['base','boost','total'].every(x=>prev[x]===pending[x]))return {ok:true};
      }
      rec.attempt=pending; // Survives tab closure, but is not counted as a debit.
      await chrome.storage.local.set({[k]:rec});await chrome.storage.session.set({[pendingKey]:pending});return {ok:true};
    }
    if(m.op==='confirm'&&(job||pid||list||path.startsWith('/nx/find-work'))){
      const p=await get(pendingKey,chrome.storage.session);
      if(!p||now-p.at>1800000||(job&&p.job!==job)||(m.job&&p.job!==m.job))return {};
      const k=key(p.job),rec=await get(k)||{};
      rec.submissions??=[];if(!rec.submissions.some(s=>s.at===p.at))rec.submissions.push({...p,confirmed:now,pid:pid||null});
      if(rec.attempt?.at===p.at)delete rec.attempt;
      const update={[k]:rec};
      if(pid){const a=await get(appKey(pid))||{};if(!a.detailLinked)update[appKey(pid)]={...a,job:p.job};}
      await chrome.storage.local.set(update);await chrome.storage.session.remove(pendingKey);return {ok:true};
    }
    if(m.op==='dates'&&(pid||list)&&Array.isArray(m.rows)){
      const set={};for(const r of m.rows.slice(0,150)){
        if(!idOK(r?.id)||(pid&&pid!==r.id))continue;
        const k=appKey(r.id),old=await get(k)||{},v={...old};
        if(!v.detailLinked&&jobOK(r.job)){
          if(v.job&&v.job!==r.job){delete v.activityState;delete v.counts;}
          v.job=r.job;
        }
        const submitted=date(r.submitted);if(submitted)v.submitted=submitted;
        if(typeof r.day==='string'&&/^[A-Z][a-z]{2,8} \d{1,2}, \d{4}$/.test(r.day))v.day=r.day;
        if(list&&typeof r.viewed==='boolean'&&v.ownView?.n!==Number(r.viewed)&&v.ownView?.n!==1){
          const prior=v.activityState||ProposalActivity.update(undefined,snapshot(v),now);
          v.ownView={n:Number(r.viewed),at:now};
          v.activityState=ProposalActivity.update(prior,snapshot(v),now);
        }
        if(Object.keys(v).length&&JSON.stringify(old)!==JSON.stringify(v))set[k]=v;
      }if(Object.keys(set).length)await chrome.storage.local.set(set);return {ok:true};
    }
    if(m.op==='ledger'&&/^\/nx\/plans\/connects\/history\/?$/.test(path)&&Array.isArray(m.rows)){
      const groups=new Map();
      for(const r of m.rows.slice(0,4000)){
        if(!jobOK(r?.job)||!receiptKinds.has(r.kind)||integer(r.amount)==null||!/^\d{4}-\d\d-\d\d$/.test(r.day))continue;
        const k=key(r.job),fingerprint=[r.day,r.kind,r.amount,r.label].join('|');
        if(!/^[a-z '.,-]{1,125}$/.test(r.label))continue;
        const g=groups.get(k)||{};groups.set(k,g);
        (g[fingerprint]??={kind:r.kind,amount:r.amount,count:0}).count++;
      }
      const set={};for(const [k,g] of groups){
        const old=await get(k)||{},receipts=old.receipts||{};let changed=false;
        for(const [f,r] of Object.entries(g))if(!receipts[f]||r.count>receipts[f].count){receipts[f]=r;changed=true;}
        if(changed)set[k]={...old,receipts,checked:now};
      }if(Object.keys(set).length)await chrome.storage.local.set(set);return {ok:true};
    }
    if(m.op==='detail'&&pid&&(m.job==null||jobOK(m.job))){
      const dates=await get(appKey(pid)),j=m.job||dates?.job;
      const local=jobOK(j)?await chrome.storage.local.get([key(j),'inbox']):{},rec=local[key(j)];
      const submitted=(rec?.submissions||[]).filter(s=>!s.pid||s.pid===pid);
      const attempt=rec?.attempt,serverAt=Date.parse(dates?.submitted);
      if(attempt&&Number.isFinite(serverAt)&&serverAt>=attempt.at-10000&&serverAt<=attempt.at+1800000){
        const saved={...attempt,confirmed:serverAt,pid};(rec.submissions??=[]).push(saved);delete rec.attempt;
        await chrome.storage.local.set({[key(j)]:rec});submitted.push(saved);
      }
      return {dates:dates||{},summary:summary(pid,dates,rec,local.inbox?.insights?.[j]),quote:submitted.length===1?submitted[0]:null,pending:!rec?.receipts&&!submitted.length?rec?.attempt:null,
        ledger:rec?.receipts?{...totals(rec.receipts),checked:rec.checked}:null};
    }
    return {};
  }
  return {handle,totals,applyJob,rememberHire};
})();
