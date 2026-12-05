// Compare like with like. Missing values and first observations never count as activity.
const ProposalActivity=(()=>{
  const windowMs=48*3600000;
  const labels={opened:'ever opened',stageOpened:'in Opened',shortlisted:'shortlisted',stageShortlisted:'in Shortlisted',archived:'archived',stageArchived:'in Archived'};
  function update(old={},snapshot,now){
    const values={...old.values},changes={...old.changes};
    for(const k of [...Object.keys(labels),'review','ownView']){
      const p=snapshot[k],prev=values[k];
      if(!p||!Number.isSafeInteger(p.n)||p.n<0||p.at<=0||p.at>now+60000||!Number.isFinite(p.at)||
        (prev&&p.at<=prev.at))continue;
      values[k]=p;
      if(prev&&p.n>prev.n)changes[k]={at:k==='review'?p.n:p.at,from:prev.n,to:p.n,beforeAt:prev.at,afterAt:p.at,observedAt:now};
    }
    let view=values.view;
    for(const next of snapshot.views||[]){
      if(!view){view=next;continue;}
      if(next.lo>view.hi&&next.at>=view.at){
        changes.view={at:next.hi,from:view.hi,to:next.hi,before:view,after:next,observedAt:now,estimated:next.lo!==next.hi};
        view=next;
      }else if(next.lo<=view.hi&&next.hi>=view.lo){
        const lo=Math.max(next.lo,view.lo),hi=Math.min(next.hi,view.hi),reported=next.at>=view.at?next:view;
        view={lo,hi,at:Math.max(next.at,view.at),...(lo!==hi&&reported.label?{label:reported.label,reportedAt:reported.reportedAt}: {})};
      }
    }
    if(view)values.view=view;
    for(const k of Object.keys(changes))if(changes[k].at<=now-windowMs)delete changes[k];
    const result={values,changes};
    return JSON.stringify(result)===JSON.stringify(old)?old:result;
  }
  function visible(state,now){
    const changes=state?.changes||{},out=[];
    for(const [k,v] of Object.entries(changes)){
      if(!(v.at>now-windowMs&&v.at<=now+60000))continue;
      const total=k.startsWith('stage')&&changes[k[5].toLowerCase()+k.slice(6)];
      if(total&&Math.abs(total.at-v.at)<30000&&total.to-total.from===v.to-v.from&&total.at>now-windowMs)continue;
      const label=labels[k]?'+'+(v.to-v.from)+' '+labels[k]:
        k==='view'?(v.estimated?'Newer client view (approx.)':'Newer client view'):
        k==='review'?'Newer proposal review':k==='ownView'?'Your proposal viewed':null;
      if(label)out.push({kind:k,label,at:v.at,from:v.from,to:v.to,before:v.before,after:v.after,beforeAt:v.beforeAt,afterAt:v.afterAt,
        observedAt:v.observedAt,detail:labels[k]?v.from+' → '+v.to:null,estimated:!!v.estimated});
    }
    return out.sort((a,b)=>b.at-a.at);
  }
  return {update,visible};
})();
