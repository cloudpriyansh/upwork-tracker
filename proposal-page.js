// Only read Upwork's own job-activity list and proposal billing sections.
const ProposalPage=(()=>{
  const clean=s=>(s||'').replace(/\s+/g,' ').trim();
  const qty='(\\d{1,3}(?:,\\d{3})+|\\d+)';
  const count=s=>Number(s.replace(/,/g,''));
  const hiring=['invites','interviews','offers','hires'];
  const units={s:1000,m:60000,h:3600000,d:86400000,w:604800000};
  const ago=/^(\d+|an?|one)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|years?)\s+ago$/i;
  const relative=s=>typeof s==='string'&&s.length<=48&&(ago.test(s)||/^(just now|today|yesterday|a few seconds ago|less than (?:a|one) minute ago)$/i.test(s));
  function exact(v){
    if(v==null)return null;
    const s=String(v),t=/^\d{10}$/.test(s)?Number(s)*1000:/^\d{13}$/.test(s)?Number(s):
      /^\d{4}-\d\d-\d\dT\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/i.test(s)?Date.parse(s):NaN;
    return t>=Date.UTC(2000,0,1)&&t<=Date.now()+60000?t:null;
  }
  function viewText(ex,rel,fmt,compact=false){
    if(!rel)return ex?fmt(ex):'Not reported';
    const agoLabel=compact?'At '+fmt(rel.at)+': '+rel.n:rel.n+' (as shown at '+fmt(rel.at)+')';
    if(!ex)return agoLabel;
    // Don't present an old exact event as the time of a newer relative observation.
    const age=rel.at-ex,m=rel.n.match(ago),unit=m&&(/^month/i.test(m[2])?30*units.d:/^year/i.test(m[2])?365*units.d:units[m[2][0].toLowerCase()]);
    const value=m&&(Number.isFinite(+m[1])?+m[1]:1);
    if(age<=0)return fmt(ex);
    const day=new Date(rel.at);if(/^yesterday$/i.test(rel.n))day.setDate(day.getDate()-1);
    const sameDay=/^(today|yesterday)$/i.test(rel.n)&&day.toDateString()===new Date(ex).toDateString();
    if(sameDay||(!m&&/now|seconds|minute/i.test(rel.n)&&age<units.m)||(unit&&Math.abs(age-value*unit)<unit+1000))
      return compact?fmt(ex):fmt(ex)+' · '+agoLabel;
    return agoLabel;
  }
  function viewWindow(p){
    if(!relative(p?.n)||!Number.isSafeInteger(p.at))return null;
    const {n,at}=p,m=n.match(ago);
    if(m){
      const unit=units[m[2][0].toLowerCase()];
      const v=/^\d+$/.test(m[1])?+m[1]:1;
      // Relative labels are rounded. Only compare clearly separated windows.
      if(!unit||!Number.isSafeInteger(v)||v>100000||/^(?:months?|years?)$/i.test(m[2]))return null;
      return {lo:at-(v+1)*unit,hi:at-Math.max(0,v-1)*unit,at,label:n,reportedAt:at};
    }
    if(/^(today|yesterday)$/i.test(n)){
      const d=new Date(at);d.setHours(0,0,0,0);if(/^yesterday$/i.test(n))d.setDate(d.getDate()-1);
      const lo=+d;d.setDate(d.getDate()+1);return {lo,hi:Math.min(at,+d-1),at,label:n,reportedAt:at};
    }
    return {lo:at-units.m,hi:at,at,label:n,reportedAt:at};
  }
  function viewState(state,fmt){
    if(!state)return 'Not recorded';
    if(state.lo===state.hi)return fmt(state.lo);
    if(state.label&&state.reportedAt)return state.label+' (shown '+fmt(state.reportedAt)+')';
    return 'Approx. '+fmt(state.lo)+' to '+fmt(state.hi);
  }
  function read(root){
    const result={};
    const panels=[...root.querySelectorAll('[data-test="proposals-insights-v2-job-activity"],[data-test="proposals-insights-v2-job-activity-upsell"]')];
    const panel=panels.find(p=>p.getClientRects().length&&/Last viewed by client/i.test(p.innerText))||panels.find(p=>p.getClientRects().length)||panels[0];
    if(panel){
      // The time is a sibling span, outside the accordion sections. Ignore the tooltip.
      for(const label of panel.querySelectorAll('span,dt')){
        if(!/^last viewed by client\s*:?$/i.test(clean(label.textContent)))continue;
        const value=label.nextElementSibling,s=clean(value?.textContent);
        if(relative(s))result.viewLabel=s;
        const time=value?.closest('time[datetime]')||value?.querySelector('time[datetime]');
        const t=exact(time?.getAttribute('datetime'))??exact(value?.getAttribute('title'))??exact(s);
        if(t)result.viewExact=t;
        break;
      }
      for(const section of panel.querySelectorAll('[data-test="proposals-insights-v2-job-activity-section"]')){
        const header=clean(section.firstElementChild?.textContent);
        const m=header.match(/^(Invites|Interviews|Offers|Hires)\s*\(([\d,]+)\)/i);
        if(m)result[m[1].toLowerCase()]=count(m[2]);
      }
    }
    for(const ul of root.querySelectorAll('[data-test="proposals-insights-v2-job-activity-section"] ul')){
      const values={};
      for(const li of ul.children){
        const m=clean(li.textContent).match(new RegExp('^'+qty+'\\s*(unopened|opened|shortlisted|archived)$','i'));
        if(m)values[m[2].toLowerCase()]=count(m[1]);
      }
      // Other charts (e.g. invites) also use "opened"; only read the proposals legend.
      if(values.unopened==null&&!(values.shortlisted!=null&&values.archived!=null))continue;
      if(values.opened!=null)result.stageOpened=values.opened;
      if(values.shortlisted!=null)result.stageShortlisted=values.shortlisted;
      if(values.archived!=null)result.stageArchived=values.archived;
      break;
    }
    const billing=root.querySelectorAll('.boost-information-section,[data-test*="connects"],[data-cy*="connects"]');
    for(const section of billing){
      const lines=(section.innerText||'').split(/\n+/).map(clean).filter(Boolean);
      for(let i=0;i<lines.length;i++){
        for(const s of [lines[i],lines.slice(i,i+2).join(' ')]){
          const bid=section.closest('.boost-information-section')&&s.match(new RegExp('^your bid is set to '+qty+' connects?\\.?$','i'));
          if(bid)result.boostBid=count(bid[1]);
          const spend=s.match(new RegExp('^(?:you (?:spent|were charged) '+qty+' connects? (?:on|for) this proposal|(?:total connects (?:spent|charged)(?: on this proposal)?|connects spent on this proposal):? '+qty+'(?: connects?)?)\\.?$','i'));
          if(spend)result.spent=count(spend[1]??spend[2]);
        }
      }
    }
    return result;
  }
  return {read,relative,exact,viewText,viewWindow,viewState,hiring};
})();
