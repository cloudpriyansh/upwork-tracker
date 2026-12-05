// Shared by the isolated content scripts and worker, not exposed to the page.
const JobInsights=(()=>{
  const fields={
    activity:'total opened shortlisted archived stageOpened stageUnopened stageShortlisted stageArchived interviews invites offers hires median interviewMedian shortlistMedian low high lastView dataAt bidType',
    client:'verified posted openJobs withHires contracts active hours rating reviews spent spendCurrency avgHourly hourlyCurrency bidCurrency lastView positions publishedOn',
    visible:'total interviews invites offers hires shortlisted archived stageOpened stageUnopened connects hireRate applicationStatus'
  };
  function clean(kind,raw){
    const out={};
    for(const k of (fields[kind]||'').split(' ')){
      const v=raw?.[k];if(v==null||v==='')continue;
      if(k==='applicationStatus'){if(v==='applied'||v==='can-apply')out[k]=v;}
      else if(k==='verified'){if(typeof v==='boolean')out[k]=v;}
      else if(k==='bidType'){if(['HOURLY','FIXED_PRICE','FIXED','FIXED_BUDGET'].includes(v))out[k]=v;}
      else if(k.endsWith('Currency')){if(typeof v==='string'&&/^[A-Z]{3}$/.test(v))out[k]=v;}
      else if(k==='lastView'||k==='dataAt'||k==='publishedOn'){
        if(typeof v==='string'&&v.length<=35&&/^\d{4}-\d\d-\d\dT/.test(v)&&/(Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)))out[k]=new Date(v).toISOString();
      }else{
        const n=typeof v==='number'?v:typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)?Number(v):NaN;
        const fractional=['median','interviewMedian','shortlistMedian','low','high','spent','avgHourly','rating','hours'].includes(k);
        if(Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER&&(fractional||Number.isInteger(n))&&
          (k!=='rating'||n<=5)&&(k!=='hireRate'||n<=100)&&(k!=='positions'||n>0))out[k]=n;
      }
    }
    return out;
  }
  function visible(d){
    const c=d.counts||{},p=d.breakdowns?.proposals||{},a=d.activityFields||{};
    return clean('visible',{applicationStatus:d.applicationStatus,total:c.proposals,interviews:c.interviews??a.Interviewing,invites:c.invites??a['Invites sent'],
      offers:c.offers,hires:c.hires??a.Hires,shortlisted:p.shortlisted,archived:p.archived,
      stageOpened:p.opened,stageUnopened:p.unopened,connects:d.text?.match(/send a proposal for:\s*(\d+)\s*connects/i)?.[1],
      hireRate:d.client?.match(/\b(\d{1,3})%\s*hire rate/i)?.[1]});
  }
  function history(d){
    const text=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
    const rows=(Array.isArray(d.contracts)?d.contracts:[]).slice(0,5).map(r=>({
      title:text(r?.title,160),period:text(r?.period,90),billing:text(r?.billing,120),state:r?.state==='in-progress'?'In progress':r?.state==='completed'?'Completed':''
    })).filter(r=>r.title);
    const total=Number.isSafeInteger(d.historyTotal)&&d.historyTotal>=0?d.historyTotal:null;
    return rows.length||total===0?{rows,total}:{};
  }
  // Each API group is one observation. Never build an open rate from two snapshots.
  function view(entry,feedMeta){
    const a=entry?.activity?.values||{},c=entry?.client?.values||{},v=entry?.visible?.values||{};
    const signal=openSignal(entry,feedMeta?.proposalReviewedAt);
    const hireRate=c.posted>0&&c.withHires!=null&&c.withHires<=c.posted?Math.round(100*c.withHires/c.posted):v.hireRate;
    return {a,c,v,entry,opens:signal,total:a.total??v.total,opened:signal.kind==='count'?signal.opened:null,
      positions:c.positions??feedMeta?.positions,hireRate,
      interviews:a.interviews??v.interviews,hires:a.hires??v.hires};
  }
  function savedOpens(activity,now=Date.now()){
    const a=activity?.values,at=activity?.at,cutoff=now-7*86400000;
    if(at>cutoff&&at<=now&&Number.isSafeInteger(a?.opened)&&a.opened>=0&&
      (a.total==null||(Number.isSafeInteger(a.total)&&a.total>=a.opened)))return {opened:a.opened,total:a.total??null,at};
    const prev=activity?.lastOpenCheck;
    return prev?.at>cutoff&&prev.at<=now?prev:null;
  }
  function savedStage(group,now){
    const cutoff=now-7*86400000,n=group?.values?.stageOpened;
    if(group?.at>cutoff&&group.at<=now&&Number.isSafeInteger(n)&&n>=0)return {count:n,at:group.at};
    const prev=group?.lastStageCheck;
    return prev?.at>cutoff&&prev.at<=now?prev:null;
  }
  function openSignal(entry,review,now=Date.now()){
    const seen=savedOpens(entry?.activity,now);
    if(seen){
      const pct=seen.total>0?100*seen.opened/seen.total:null,rounded=Math.round(pct);
      const rate=pct==null?null:rounded===0&&seen.opened>0?'<1%':rounded===100&&seen.opened<seen.total?'>99%':rounded+'%';
      const tally=seen.opened.toLocaleString()+(seen.total!=null?' of '+seen.total.toLocaleString():'');
      return {...seen,kind:'count',label:tally+' ever opened'+(rate?' · '+rate:''),rate};
    }
    const stage=[savedStage(entry?.activity,now),savedStage(entry?.visible,now)].filter(Boolean).sort((x,y)=>y.at-x.at)[0];
    if(stage)return {...stage,kind:'stage',label:stage.count.toLocaleString()+' currently in Opened'};
    const r=Date.parse(review);
    return Number.isFinite(r)?{kind:'review',at:r,label:'Last proposal review'}:{kind:'unknown',label:'Open count unknown'};
  }
  return {clean,visible,history,view,savedOpens,savedStage,openSignal};
})();
