const InsightUI=(()=>{
  const el=(tag,text,cls)=>Object.assign(document.createElement(tag),{textContent:text??'',className:cls||''});
  const fmt=n=>typeof n==='number'?n.toLocaleString(undefined,{maximumFractionDigits:2}):n;
  const time=t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const money=(n,code)=>n==null?null:fmt(n)+(code?' '+code:'');
  const filters={
    'All activity':()=>true,'Opened proposals':s=>s.opened>0||(s.opens.kind==='stage'&&s.opens.count>0),'No opens observed':s=>s.opened===0&&s.opens.total>0,
    'Has interviews':s=>s.interviews>0,'Has hires':s=>s.hires>0,'Client hire rate ≥50%':s=>s.hireRate>=50,'Open data unavailable':s=>s.opened==null
  };
  function interviewed(s){
    const n=s.a.interviewMedian;
    if(s.interviews===0)return 'No interviews yet';
    if(!(n>0))return 'Not available';
    return money(n,s.c.bidCurrency)+(s.a.bidType==='HOURLY'?' / hr':/^FIXED/.test(s.a.bidType||'')?' fixed':'');
  }
  function signals(s){
    const {kind,label,at}=s.opens;
    if(kind==='unknown'&&s.hires==null&&s.positions==null&&s.interviews==null&&!(s.a.interviewMedian>0))return null;
    const box=el('div','','decision');
    box.dataset.kind=kind;
    const sub=[kind==='stage'?'Lifetime total unknown':null,at?(kind==='review'?'':'Checked ')+time(at):null,s.interviews==null?null:fmt(s.interviews)+' interviews'].filter(Boolean);
    if(kind!=='unknown')box.append(el('strong',label,'decision-open'));
    if(sub.length)box.append(el('small',sub.join(' · ')));
    if(!s.entry&&s.positions==null)return box;
    const grid=el('div','','decision-grid');
    const hiring=s.hires!=null&&s.positions!=null?fmt(s.hires)+' / '+fmt(s.positions):
      s.hires!=null?fmt(s.hires)+' hired · target unknown':s.positions!=null?fmt(s.positions)+' requested · hires unknown':'Not available';
    for(const [caption,value,hint] of [
      ['Hires / requested',hiring,'Contracts on this job / positions requested. Missing data is not zero.'],
      ['Interviewed median bid',interviewed(s),'Median bid among interviewed applicants, not their final contract price.']]){
      const tile=el('div');tile.title=hint;tile.append(el('small',caption),el('strong',value));grid.append(tile);
    }
    box.append(grid);return box;
  }
  function panel(s){
    const {a,c,v,entry}=s,box=el('div','','intel');
    const group=(title,pairs)=>{
      const rows=pairs.filter(([,v])=>v!=null);if(!rows.length)return;
      const grid=el('dl');for(const [k,v] of rows)grid.append(el('dt',k),el('dd',fmt(v)));
      box.append(el('strong',title),grid);
    };
    if(!entry){box.append(el('small','Open this job to capture available client and proposal insights.'));return box;}
    const viewDates=[a.lastView,c.lastView].filter(Boolean).sort();
    group('Activity on this job',[
      ['Proposals received',s.total],['Ever opened',s.opens.kind==='count'?s.opens.label:null],
      ['Shortlisted',a.shortlisted??v.shortlisted],['Archived',a.archived??v.archived],['Interviews',s.interviews],
      ['Invites sent',a.invites??v.invites],['Offers',a.offers??v.offers],['Hires on this job',s.hires],
      ['Last client view',viewDates.length?time(viewDates.at(-1)):null],['Connects to apply',v.connects]]);
    if(s.opened==null)box.append(el('small','Total opens unavailable. Stage counts alone do not show how many proposals the client read.'));
    const prev=entry.activity?.previous;
    if(prev&&prev.at>Date.now()-7*86400000&&a.opened!=null&&a.total!=null&&s.opens.at===entry.activity.at){
      const delta=n=>(n>0?'+':'')+fmt(n);
      box.append(el('small','Since '+time(prev.at)+': '+delta(a.opened-prev.opened)+' opens, '+delta(a.total-prev.total)+' proposals.'));
    }
    group('Client track record',[
      ['Payment',c.verified==null?null:c.verified?'Verified':'Not verified'],
      ['Jobs with a hire',c.withHires!=null&&c.posted!=null?fmt(c.withHires)+' of '+fmt(c.posted):null],
      ['Hire rate',s.hireRate==null?null:s.hireRate+'%'],['Open jobs',c.openJobs],
      ['Total spent',money(c.spent,c.spendCurrency)],['Average hourly paid',money(c.avgHourly,c.hourlyCurrency)],
      ['Contracts / active',c.contracts!=null&&c.active!=null?fmt(c.contracts)+' / '+fmt(c.active):c.contracts],
      ['Hours billed',c.hours],['Rating',c.rating!=null&&c.reviews>0?fmt(c.rating)+' / 5 ('+fmt(c.reviews)+' reviews)':null]]);
    const unit=a.bidType==='HOURLY'?' / hr':'';
    const bid=n=>n==null?null:money(n,c.bidCurrency)+unit;
    group('Bid benchmarks',[['Median bid',bid(a.median)],['Median interviewed',a.interviewMedian>0&&s.interviews!==0?interviewed(s):null],
      ['Median shortlisted',a.shortlisted===0?null:bid(a.shortlistMedian)],['Observed range',a.low!=null&&a.high!=null?bid(a.low)+' – '+bid(a.high):null]]);
    const stage=a.stageOpened??v.stageOpened,unopened=a.stageUnopened??v.stageUnopened;
    if(stage!=null||unopened!=null)box.append(el('small','Current stages: '+[stage!=null?fmt(stage)+' opened':null,unopened!=null?fmt(unopened)+' unopened':null].filter(Boolean).join(' · ')+'. Not cumulative.'));
    const h=entry.history?.values;
    if(h){
      box.append(el('strong',h.total===0?'No client work history listed':'Client work history'+(h.total!=null?' ('+fmt(h.total)+')':'')));
      for(const r of h.rows){const row=el('div',r.title,'contract');row.append(el('small',[r.state,r.period,r.billing].filter(Boolean).join(' · ')));box.append(row);}
      if(h.rows.length)box.append(el('small','Showing '+h.rows.length+' captured contract'+(h.rows.length===1?'':'s')+' · '+time(entry.history.at)));
    }
    const stamps=[a.dataAt?'Upwork activity updated '+time(a.dataAt):entry.activity?'Activity observed '+time(entry.activity.at):null,
      entry.client?'Client observed '+time(entry.client.at):null,entry.visible&&!entry.activity?'Page observed '+time(entry.visible.at):null];
    if(stamps.some(Boolean))box.append(el('small',stamps.filter(Boolean).join(' · ')));
    return box;
  }
  return {filters,signals,panel};
})();
