// Isolated content script. Observe the user's own submission; never submit, click, or fetch.
(()=>{
  const path=()=>location.pathname, pid=()=>path().match(/^\/nx\/proposals\/(\d+)\/?$/)?.[1];
  const list=()=>/^\/nx\/proposals(?:\/(?:active|archived))?\/?$/.test(path());
  const history=()=>/^\/nx\/plans\/connects\/history\/?$/.test(path());
  const apply=()=>path().match(/^\/(?:nx|ab)\/proposals\/job\/(~[\da-z]+)\/apply\/?$/i)?.[1]||path().match(/^\/freelance-jobs\/apply\/[^/]*?(~[\da-z]+)\/?$/i)?.[1];
  const send=(op,data={})=>chrome.runtime.sendMessage({type:'proposal-local',op,...data});
  const silent=(op,data)=>send(op,data).catch(()=>{});
  const el=(tag,txt)=>Object.assign(document.createElement(tag),{textContent:txt||''});
  const fmt=v=>v?new Date(v).toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'}):'Not reported';
  const clock=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  const compactTime=v=>Number.isFinite(v)&&v>0?clock.format(v):'Not reported';
  function activityText(s,format){
    if(s.kind==='view'){
      const states=s.before&&s.after?ProposalPage.viewState(s.before,format)+' → '+ProposalPage.viewState(s.after,format):
        !s.estimated&&s.to?'New view: '+format(s.to):'Previous view time not recorded';
      return [states,s.observedAt?'Detected '+format(s.observedAt):''];
    }
    if(s.kind==='review')return [s.from&&s.to?format(s.from)+' → '+format(s.to):'',s.observedAt?'Detected '+format(s.observedAt):''];
    if(s.kind==='ownView')return ['Unopened → Viewed',s.observedAt||s.at?'First seen '+format(s.observedAt||s.at):''];
    const before=s.beforeAt?format(s.beforeAt):'',after=s.afterAt||s.at?format(s.afterAt||s.at):'';
    return [s.detail,before&&after&&before!==after?'Snapshots '+before+' → '+after:after?'Snapshot '+after:''];
  }
  const currentSignals=r=>(r.activity||[]).filter(x=>x.at>Date.now()-48*3600000);
  const activityLine=(s,format)=>[s.label,...activityText(s,format)].filter(Boolean).join(' · ');
  const paintedActivity=new WeakMap();
  function renderActivity(chip,signals,hire,zero){
    chip.hidden=!hire&&!zero&&!signals.length;
    const signature=JSON.stringify(hire||zero||signals);if(paintedActivity.get(chip)===signature)return;
    paintedActivity.set(chip,signature);
    chip.classList.toggle('seven-day-proposal-hired',!!hire);
    chip.classList.toggle('seven-day-proposal-zero',!hire&&!!zero);
    if(hire){
      const count=hire.n+' '+(hire.n===1?'hire':'hires');
      chip.title='Upwork reported '+count+' on this job. Saved '+fmt(hire.at)+'. This flag does not expire.';
      chip.replaceChildren(el('strong','Hire recorded · '+count+' seen'),el('small',' · Saved '+compactTime(hire.at)));
      return;
    }
    if(zero){
      chip.title='Saved job counts are all zero: opened, shortlisted, archived, invites, interviews, offers and hires.'+
        (zero==='stage'?' Upwork only supplied the current Opened stage, not lifetime opens.':' Upwork reported zero lifetime opens.');
      chip.replaceChildren(el('strong','No proposal activity reported'),
        el('small',zero==='stage'?' · 0 currently in Opened':' · 0 ever opened'));
      return;
    }
    chip.removeAttribute('title');
    if(!signals.length){chip.replaceChildren();return;}
    const lines=signals.map(s=>{
      const row=el('span'),tag=el('strong',s.label),[states,time]=activityText(s,compactTime);
      row.className='seven-day-proposal-delta';
      row.append(tag);
      if(states){const values=el('span',states);values.className='seven-day-proposal-values';row.append(values);}
      if(time){const stamp=el('small',time);stamp.className='seven-day-proposal-time';row.append(stamp);}
      row.title=activityLine(s,fmt);
      return row;
    });
    chip.replaceChildren(el('strong','Client activity'),...lines);
  }
  const jobOf=a=>a?.origin===location.origin?a.pathname.match(/^\/jobs\/[^/]*?(~[\da-z]+)\/?$/i)?.[1]:null;
  const jobLink=()=>[...document.querySelectorAll('a[href*="/jobs/"]')].find(a=>/^view job posting$/i.test(a.textContent.trim()));
  const dateOnly=s=>{
    const d=new Date();if(/^yesterday$/i.test(s))d.setDate(d.getDate()-1);
    else if(!/^today$/i.test(s)){if(!/^[A-Z][a-z]{2,8} \d{1,2}, \d{4}$/.test(s))return;d.setTime(Date.parse(s));}
    if(Number.isFinite(+d))return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  let lastLedger='',lastDates='',host,signature='',route='',record={},loaded='',timer,confirmation='';
  let rowKey='',revision=0,rowData={},lastObservation='',activityHint,checks,resetting=false;
  const badges=new Map();
  const activities=new Map(),requestedDates=new Set();
  const observedRoots=new WeakMap();
  function observeLedger(){
    const rows=[];
    for(const tr of document.querySelectorAll('#connects-history-table tr')){
      const cells=tr.querySelectorAll('td'),job=jobOf(cells[1]?.querySelector('a')),day=dateOnly(cells[0]?.textContent.trim()||'');
      const label=cells[1]?.querySelector('small')?.textContent.trim().toLowerCase();
      const amount=(cells[2]?.querySelector('.sr-only')?.textContent||cells[2]?.innerText||'').match(/\b(spent|added)\s+(\d+)\s+connects?\b/i);
      if(!job||!day||!label||!amount)continue;
      const kind=/added/i.test(amount[1])?'credit':/^applied to job$/.test(label)?'application':/final bid charge/.test(label)?'boost charge':/boost|bid for/.test(label)?'boost bid':'other debit';
      rows.push({job,day,label,kind,amount:Number(amount[2])});
    }
    const sig=JSON.stringify(rows);if(rows.length&&sig!==lastLedger){lastLedger=sig;send('ledger',{rows}).catch(()=>{lastLedger='';});}
  }
  function rememberDates(){
    const rows=[];for(const tr of document.querySelectorAll('tr')){
      const a=tr.querySelector('a[href*="/nx/proposals/"]'),id=a?.pathname.match(/^\/nx\/proposals\/(\d+)\/?$/)?.[1];
      const day=tr.querySelector('[data-cy="time-slot"]')?.textContent.match(/Initiated\s+([A-Z][a-z]{2,8} \d{1,2}, \d{4})/)?.[1];
      const slot=tr.querySelector('[data-cy="proposal-views-slot"],[data-test="proposal-views-slot"]');
      if(id&&(day||slot))rows.push({id,day,...(slot?{viewed:!!slot.querySelector('[data-cy="proposal-views-mark"],[data-test="proposal-views-mark"]')}: {})});
    }
    const sig=JSON.stringify(rows);if(rows.length&&sig!==lastDates){lastDates=sig;silent('dates',{rows});}
  }
  const num=(s,re)=>{const m=s.match(re);return m?Number(m[1]):null;};
  function quote(button){
    const summary=[...document.querySelectorAll('.bidding-box')].find(e=>e.getClientRects().length)?.innerText||'';
    const requirement=[...document.querySelectorAll('.text-body-sm .d-flex')].find(n=>/^this proposal requires\s+\d+\s+connects?\b/i.test(n.textContent.trim()));
    const base=num(summary,/required for proposal:\s*(\d+)\s*connects?/i)??num(requirement?.textContent.trim()||'',/^this proposal requires\s+(\d+)\s+connects?/i);
    const boost=num(summary,/bid to boost:\s*(\d+)\s*connects?/i);
    const total=num(button.innerText||button.value||'',/^(?:send|submit).*?(\d+)\s*connects?/i)??num(summary,/\btotal:\s*(\d+)\s*connects?/i);
    if(base!=null&&boost!=null&&total!=null&&base+boost!==total)return {base:null,boost:null,total};
    return {base,boost:boost??(base!=null&&total===base?0:null),total:total??(base!=null&&boost!=null?base+boost:null)};
  }
  function intent(e){
    if(!e.isTrusted||!apply())return;
    const b=e.submitter||e.target?.closest?.('button,input[type=submit],[role=button]');if(!b||b.disabled)return;
    const label=(b.innerText||b.value||b.getAttribute('aria-label')||'').trim();
    if(!/^(?:send|submit)(?:\s+(?:a|this|my|your))?\s+(?:proposal|application)\b|^(?:send|submit)\s+for\s+\d+\s+connects?\b/i.test(label))return;
    silent('intent',{job:apply(),...quote(b)});
  }
  document.addEventListener('click',intent,true);document.addEventListener('submit',intent,true);
  function confirm(){
    const matched=[...document.querySelectorAll('[role=alert],[role=status],[role=dialog],h1,h2,[data-test*="success"]')]
      .some(e=>e.getClientRects().length&&/^(?:your proposal (?:was|has been|is) (?:successfully )?(?:submitted|sent)|proposal (?:submitted|sent)(?: successfully)?|you(?:’ve|'ve| have) (?:successfully )?(?:submitted|sent) (?:your|a) proposal)\b/i.test(e.innerText?.trim()||''));
    if(matched&&confirmation!==location.href){confirmation=location.href;silent('confirm',{job:apply()||jobOf(jobLink())||null});}
    if(!matched)confirmation='';
  }
  window.addEventListener('message',e=>{
    const d=e.data;if(e.source!==window||e.origin!==location.origin||!pid()||d?.type!=='seven-day/job-insights/v1'||d.kind!=='activity'||!/^\d{1,30}$/.test(d.key))return;
    if(!d.metrics||typeof d.metrics!=='object')return;
    activities.set(d.key,{...d.metrics,observedAt:Date.now()});schedule();
  });
  document.addEventListener('seven-day:proposal-date',e=>{
    try{const rows=JSON.parse(e.detail);if(Array.isArray(rows)&&rows.length<=150)silent('dates',{rows});}catch{}
  });
  document.addEventListener('keydown',e=>{
    if(!e.isTrusted||e.defaultPrevented||e.repeat||e.isComposing||e.code!=='KeyJ'||
      !e.altKey||!e.shiftKey||e.ctrlKey||e.metaKey||!list()||document.hidden||resetting)return;
    const focused=e.composedPath()[0];
    if(focused?.closest?.('input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"]'))return;
    const control=checks;
    if(!control?.next.isConnected||control.next.hidden||!control.next.hasAttribute('href'))return;
    const ids=[...control.page].filter(([id,a])=>a.isConnected&&a.getClientRects().length&&
      a.origin===location.origin&&a.pathname.replace(/\/$/,'')==='/nx/proposals/'+id).map(([id])=>id);
    if(!ids.length)return;
    e.preventDefault();
    send('open-next-background',{ids}).then(r=>{
      if(!r?.ok)throw Error();
      if(control.error.textContent==='Could not open the next bid.')control.error.textContent='';
    }).catch(()=>{if(checks===control)control.error.textContent='Could not open the next bid.';});
  });
  function checkControls(anchors){
    const heading=[...document.querySelectorAll('h2,h3')].find(h=>/^submitted proposals?\b/i.test(h.textContent.trim()));
    const page=new Map();
    for(const [a,id] of anchors){
      if(/^initiated\b/i.test(a.closest('tr')?.querySelector('[data-cy="time-slot"]')?.textContent.trim()||'')&&
        a.getClientRects().length)page.set(id,a);
      if(page.size===10)break;
    }
    const table=page.values().next().value?.closest('table');
    if(!heading||!table){checks?.bar.remove();return;}
    if(!checks?.bar.isConnected){
      const bar=el('div'),progress=el('strong'),next=el('a','Check next bid ↗'),reset=el('button','Start over'),tip=el('small'),error=el('span');
      const shortcut=el('kbd','Alt/Option + Shift + J');
      bar.className='seven-day-proposal-checks';progress.setAttribute('aria-live','polite');
      next.target='_blank';next.rel='noopener noreferrer';reset.type='button';error.setAttribute('role','status');
      next.setAttribute('aria-keyshortcuts','Alt+Shift+J');
      next.addEventListener('click',e=>{if(!e.isTrusted)e.preventDefault();});
      reset.title='Reset only the check marks on this page. Activity highlights are kept.';
      bar.append(progress,next,shortcut,reset,tip,error);checks={bar,progress,next,shortcut,reset,tip,error};
    }
    const {bar,progress,next,shortcut,reset,tip,error}=checks;
    if(table.previousElementSibling!==bar)table.before(bar);
    const ids=[...page.keys()],ready=ids.every(id=>Object.hasOwn(rowData,id)),now=Date.now();
    const done=id=>rowData[id]?.checkedAt>now-86400000;
    const remaining=ids.filter(id=>!done(id)),n=ids.length-remaining.length;
    const label=ready?n+' of '+ids.length+' checked':'Loading check progress…';
    if(progress.textContent!==label)progress.textContent=label;
    const id=ready&&!resetting&&remaining[0],href=id?'/nx/proposals/'+id:null;
    checks.page=page;
    if(href&&next.getAttribute('href')!==href)next.setAttribute('href',href);
    else if(!href&&next.hasAttribute('href'))next.removeAttribute('href');
    next.hidden=!href;
    shortcut.hidden=!href;
    reset.hidden=!ready||!n;
    reset.disabled=resetting;
    const name=id?page.get(id).textContent.trim():null;
    if(name&&next.title!==name)next.title=name;
    const hint=!ready?'':name?'Next: '+name:!remaining.length?'All bids on this page checked.':'';
    if(tip.textContent!==hint)tip.textContent=hint;
    reset.onclick=async e=>{
      if(!e.isTrusted||resetting)return;
      resetting=true;reset.disabled=true;next.hidden=true;error.textContent='';
      try{
        if(!(await send('reset-checks',{ids}))?.ok)throw Error();
        ++revision;rowKey='';rowData={};schedule();
      }catch{error.textContent='Could not reset check progress.';}
      finally{resetting=false;schedule();}
    };
  }
  function listRows(){
    const anchors=new Map();
    for(const a of document.querySelectorAll('a[href]')){
      const id=a.origin===location.origin&&a.pathname.match(/^\/nx\/proposals\/(\d+)\/?$/)?.[1];
      if(id&&a.textContent.trim()&&!a.closest('.seven-day-proposal-checks'))anchors.set(a,id);
    }
    for(const [a,b] of badges)if(!anchors.has(a)){b.remove();badges.delete(a);}
    const ids=[...new Set(anchors.values())].sort(),next=ids.join(',');
    if(next!==rowKey){
      rowKey=next;const rev=++revision;
      if(ids.length)send('summaries',{ids}).then(r=>{
        if(rev===revision&&list()&&r?.rows){rowData=r.rows;schedule();}
      }).catch(()=>{});
    }
    for(const [a,id] of anchors){
      let b=badges.get(a);
      if(!b){
        b=el('span');b.className='seven-day-proposal-stats';
        b.style.cssText='display:block;flex-basis:100%;width:fit-content;max-width:100%;margin-top:3px;color:inherit;opacity:.85;font:500 12px/1.45 system-ui,sans-serif;white-space:normal';
        badges.set(a,b);
      }
      const after=a.parentElement.matches('td.job-info > .cell-content-wrapper')?a.parentElement:a;
      if(after.nextElementSibling!==b)after.after(b);
      const r=rowData[id]||{},o=r.opens,s=r.short,x=r.archived;
      const label='Your proposal: '+(r.connects==null?'spend unknown'+(r.boostBid!=null?' ('+r.boostBid+' bid to boost)':''):r.connects+' Connects'+(r.source==='at send'?' at send':r.source==='receipts'?' net':''))+
        ' · All applicants: '+(o?o.n+(o.stage?' in Opened':' opened'):'opens unknown')+(r.openStage?' ('+r.openStage.n+' in stage)':'')+
        ' · '+(s?s.n+(s.stage?' in Shortlisted':' shortlisted'):'shortlist unknown')+(r.shortStage&&r.shortStage.n!==s?.n?' ('+r.shortStage.n+' in stage)':'')+
        (x?' · '+x.n+(x.stage?' in Archived':' archived'):'');
      if(!b.firstElementChild){
        const view=el('span'),chip=el('span');view.className='seven-day-proposal-view';chip.className='seven-day-proposal-change';
        b.append(el('span'),view,chip);
      }
      const [stats,view,chip]=b.children;
      if(stats.textContent!==label)stats.textContent=label;
      const last='Client last viewed this job: '+ProposalPage.viewText(r.viewExact,r.viewLabel,compactTime,true);
      if(view.textContent!==last)view.textContent=last;
      const viewHelp=ProposalPage.viewText(r.viewExact,r.viewLabel,fmt)+(r.checkedAt?' · Details checked '+fmt(r.checkedAt):'');
      if(view.title!==viewHelp)view.title=viewHelp;
      renderActivity(chip,currentSignals(r),r.hireRecorded,r.zeroActivity);
      const help=[r.source==='receipts'?'Your net spend in saved receipts: '+r.base+' base + '+r.boost+' boost'+(r.other?' + '+r.other+' other':'')+' − '+r.credit+' credited.':
        r.source==='at send'?'Your confirmed submission amount; later charges or refunds may differ.':r.source==='detail'?'Spend explicitly shown on your proposal.':'Your spend has not been captured. A boost bid is not a charge. Opening Connects History can supply receipts.',
        'Counts cover all proposals for this job, not views of your own proposal.',
        o?(o.stage?'Opened stage':'Ever opened')+' as of '+fmt(o.at):'Open count not saved.',
        s?(s.stage?'Shortlisted stage':'Shortlisted')+' as of '+fmt(s.at):'Shortlist count not saved.'].join('\n');
      if(b.title!==help)b.title=help;
    }
    checkControls(anchors);
    const h=document.querySelector('h1');
    if(h&&ids.length){
      if(!activityHint?.isConnected){
        activityHint=el('p');activityHint.className='seven-day-proposal-legend';
        activityHint.title='Green: recent client activity. Amber: zero reported proposal activity. Red: a hire was recorded and does not expire.';
        h.after(activityHint);
      }
      const rows=ids.map(id=>rowData[id]||{}),hired=rows.filter(r=>r.hireRecorded).length;
      const zero=rows.filter(r=>!r.hireRecorded&&r.zeroActivity).length;
      const count=rows.filter(r=>!r.hireRecorded&&!r.zeroActivity&&currentSignals(r).length).length;
      const text=[count&&count+' with new client activity (48h)',zero&&zero+' with zero proposal activity',
        hired&&hired+' with a hire recorded'].filter(Boolean).join(' · ')||'Client activity · highlights after a change is observed';
      if(activityHint.textContent!==text)activityHint.textContent=text;
    }else activityHint?.remove();
  }
  function observeDetail(){
    const id=pid();if(!id)return;
    const root=document.querySelector('[data-test="proposal-details"]'),job=jobOf(jobLink())||null;
    if(!root&&!job)return;
    const a=job&&activities.get(job.replace(/^~02/,''))||{},native={};
    let checkedAt;
    if(root){
      let prev=observedRoots.get(root);
      // A client-side navigation may change the URL before replacing the old proposal.
      if(prev&&prev.id!==id&&(!job||prev.job===job))return;
      if(!prev||prev.id!==id)prev={id,job,fields:{}};
      if(job){prev.job=job;checkedAt=prev.checkedAt??=Date.now();}
      for(const [field,n] of Object.entries(ProposalPage.read(root))){
        if(prev.fields[field]?.n!==n)prev.fields[field]={n,at:Date.now()};
        native[field]=prev.fields[field];
      }
      observedRoots.set(root,prev);
    }
    const activity={dataAt:a.dataAt,lastView:ProposalPage.exact(a.lastView),observedAt:a.observedAt};
    for(const k of ['opened','shortlisted','archived','stageOpened','stageShortlisted','stageArchived',...ProposalPage.hiring])
      if(a[k]!=null&&/^\d+$/.test(String(a[k])))activity[k]=Number(a[k]);
    const obs=JSON.stringify([id,job,activity,native,checkedAt]);
    if((job||Object.keys(native).length)&&lastObservation!==obs){
      lastObservation=obs;
      send('row-observation',{id,job,activity,native,checkedAt}).then(r=>{if(!r?.ok&&lastObservation===obs)lastObservation='';})
        .catch(()=>{if(lastObservation===obs)lastObservation='';});
    }
    return {id,job,a,native};
  }
  function render(){
    const detail=observeDetail(),heading=document.querySelector('h1');if(!detail||!heading)return;
    const {id,job,a,native}=detail;
    if(!requestedDates.has(id)&&document.querySelector('[data-test="proposal-details"]')){requestedDates.add(id);document.dispatchEvent(new Event('seven-day:read-application'));}
    const rk=id+':'+job;if(loaded!==rk){loaded=rk;send('detail',{job}).then(r=>{if(loaded===rk){record=r||{};schedule();}}).catch(()=>{});}
    const q=record.quote,l=record.ledger,d=record.dates||{},r=record.summary||{};
    const ex=Math.max(r.viewExact||0,native.viewExact?.n||0,ProposalPage.exact(a.lastView)||0);
    const rel=native.viewLabel&&(!r.viewLabel||native.viewLabel.at>=r.viewLabel.at)?native.viewLabel:r.viewLabel;
    const changes=currentSignals(r);
    const hiring=Object.fromEntries(ProposalPage.hiring.map(k=>[k,native[k]?.n??r[k]??a[k]??'–']));
    const mine=document.querySelector('[data-test="proposal-viewed-status"]')?.textContent.trim();
    const pairs=[
      ['Applied',d.submitted?fmt(d.submitted):q?'Confirmed locally '+fmt(q.confirmed):d.day?d.day+' · exact time not reported':'Exact time not reported'],
      ['Your proposal',mine||'Open status not reported'],
      ['Connects spent',l?l.net+' net in observed job receipts ('+l.base+' application + '+l.boost+' boost'+(l.other?' + '+l.other+' other':'')+' − '+l.credit+' credited)':r.source==='detail'?r.connects+' shown on this proposal':'No matching receipts saved'],
      ...(r.boostBid!=null?[['Boost bid',r.boostBid+' Connects bid · not confirmed spend']]:[]),
      ...(q?[['At submission',[q.total!=null?q.total+' total':null,q.base!=null?q.base+' base':null,q.boost!=null?q.boost+' boost':null].filter(Boolean).join(' · ')||'Amount not shown']]:[]),
      ...(record.pending?[['At send click (unconfirmed)',(record.pending.total??'Unknown')+' Connects · '+fmt(record.pending.at)+' · not counted as spent']]:[]),
      ['Client last viewed this job',ProposalPage.viewText(ex,rel,fmt)],
      ...(changes.length?[['Recent client changes',changes.map(s=>activityLine(s,fmt)).join('\n')]]:[]),
      ['All applicants · saved counts',(a.opened??(!r.opens?.stage?r.opens?.n:null)??'–')+' ever opened · '+(r.openStage?.n??(r.opens?.stage?r.opens.n:null)??a.stageOpened??'–')+' in Opened · '+(r.short?.n??a.shortlisted??'–')+(r.short?.stage?' in Shortlisted':' shortlisted')+(r.shortStage&&r.shortStage.n!==r.short?.n?' ('+r.shortStage.n+' in stage)':'')+
        (r.archived?' · '+r.archived.n+(r.archived.stage?' in Archived':' archived'):'')],
      ['Hiring activity',ProposalPage.hiring.map(k=>hiring[k]+' '+k).join(' · ')],
      ['Last individual open / shortlist / interview','Event times not reported by these job totals']
    ];
    const next=JSON.stringify(pairs);
    if(host?.isConnected&&signature===next)return;
    const prior=host?.shadowRoot,expanded=prior?.querySelector('details')?.open;
    const focus=prior?.activeElement?.localName;
    signature=next;host?.remove();host=el('section');host.id='seven-day-proposal';const sh=host.attachShadow({mode:'open'});
    sh.append(el('style',':host{display:block;margin:12px 0 20px}section{font:14px/1.5 system-ui;color:#172e27;background:#f4faf6;border:1px solid #bad7c5;border-radius:12px;padding:14px 18px}h2{font-size:16px;margin:0 0 8px}dl{display:grid;grid-template-columns:minmax(10rem,auto) 1fr;gap:5px 16px;margin:0}dt{color:#40594e}dd{margin:0;white-space:pre-line;overflow-wrap:anywhere}a{display:inline-block;margin-top:10px;color:#165e40}@media(max-width:550px){dl{display:block}dd{margin-bottom:6px}}'));
    const box=el('section'),dl=el('dl');box.append(el('h2','Proposal tracker'),dl);
    sh.append(el('style',`
      section{background:light-dark(#f7faf8,#192620);color:light-dark(#172e27,#eef8f2);border-color:light-dark(#c1d9cb,#445e50)}
      dt{color:light-dark(#40594e,#b4cebf)}a,summary{color:light-dark(#165e40,#a7edc5)}
      dl{grid-template-columns:minmax(9rem,13rem) minmax(0,1fr);gap:8px 16px}
      details{border-top:1px solid #80968a66;margin-top:13px;padding-top:10px}
      summary{cursor:pointer;font-weight:600}details[open] summary{margin-bottom:12px}
      @media(max-width:600px){dl{display:block}}
    `));
    const more=el('details'),extra=el('dl');
    more.open=!!expanded;more.append(el('summary','Connects, hiring and observation details'),extra);
    const visible=['Applied','Your proposal','Client last viewed this job','Recent client changes','All applicants · saved counts'];
    for(const [k,v] of pairs)(visible.includes(k)?dl:extra).append(el('dt',k),el('dd',v));
    const timestamps=[['Opened',r.openStage||r.opens],['Shortlisted',r.short],['Archived',r.archived]]
      .filter(([,s])=>s?.at).map(([name,s])=>name+' · '+fmt(s.at));
    if(timestamps.length)extra.append(el('dt','Counts observed'),el('dd',timestamps.join('\n')));
    box.append(more);
    const link=el('a','View Connects receipts on Upwork');link.href='/nx/plans/connects/history';link.target='_blank';link.rel='noopener';more.append(link);sh.append(box);heading.after(host);
    if(focus==='summary'||focus==='a')sh.querySelector(focus)?.focus({preventScroll:true});
  }
  function scan(){
    if(location.href!==route){
      route=location.href;host?.remove();host=null;signature='';record={};loaded='';lastDates='';lastLedger='';lastObservation='';
      activityHint?.remove();
      checks?.bar.remove();checks=null;
      ++revision;rowKey='';rowData={};for(const b of badges.values())b.remove();badges.clear();
    }
    if(history()){observeLedger();return;}
    if(apply()){
      const btn=[...document.querySelectorAll('button')].find(b=>/^send for \d+ connects?$/i.test(b.innerText?.trim()||''));
      if(btn){
        const q=quote(btn),label='Local tracker: '+(q.base??'?')+' base + '+(q.boost??'?')+' boost · '+(q.total??'?')+' Connects if sent';
        let hint=document.getElementById('seven-day-send-preview');
        if(!hint){hint=el('small');hint.id='seven-day-send-preview';hint.style.cssText='display:block;margin:8px 0;color:#476356;font:13px/1.5 system-ui';btn.parentElement.after(hint);}
        if(hint.textContent!==label)hint.textContent=label;
      }
    }else document.getElementById('seven-day-send-preview')?.remove();
    if(list()){rememberDates();document.dispatchEvent(new Event('seven-day:read-application'));listRows();}
    if(pid())render();
    if(apply()||list()||pid()||/^\/nx\/find-work/.test(path()))confirm();
  }
  const relevant=()=>history()||apply()||list()||pid()||/^\/nx\/find-work/.test(path());
  function schedule(){if(!timer&&(relevant()||route!==location.href))timer=setTimeout(()=>{timer=0;scan();},100);}
  const resume=()=>{if(list()){++revision;rowKey='';}schedule();};
  window.addEventListener('pageshow',resume);
  window.addEventListener('popstate',resume);
  window.navigation?.addEventListener('navigatesuccess',resume);
  window.addEventListener('pagehide',observeDetail);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)observeDetail();else resume();});
  chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if(m?.type==='proposal-check-close'&&sender.id===chrome.runtime.id)
      reply(m.id===pid()&&m.job===jobOf(jobLink()));
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return;
    const keys=Object.keys(changes);
    if(list()&&keys.some(k=>k==='inbox'||/^proposal-(?:date|spend|hire):/.test(k))){++revision;rowKey='';schedule();}
    if(pid()&&keys.some(k=>k==='proposal-date:'+pid()||k==='proposal-spend:'+jobOf(jobLink()))){loaded='';schedule();}
  });
  function start(){
    new MutationObserver(changes=>{
      if(route!==location.href||relevant()&&changes.some(c=>!(c.target.parentElement?.closest('#seven-day-proposal,#seven-day-send-preview'))))schedule();
    }).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['href','datetime','title']});
    schedule();
  }
  if(document.body)start();else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
