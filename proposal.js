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
  const jobOf=a=>a?.origin===location.origin?a.pathname.match(/^\/jobs\/[^/]*?(~[\da-z]+)\/?$/i)?.[1]:null;
  const jobLink=()=>[...document.querySelectorAll('a[href*="/jobs/"]')].find(a=>/^view job posting$/i.test(a.textContent.trim()));
  const dateOnly=s=>{
    const d=new Date();if(/^yesterday$/i.test(s))d.setDate(d.getDate()-1);
    else if(!/^today$/i.test(s)){if(!/^[A-Z][a-z]{2,8} \d{1,2}, \d{4}$/.test(s))return;d.setTime(Date.parse(s));}
    if(Number.isFinite(+d))return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  let lastLedger='',lastDates='',host,signature='',route='',record={},loaded='',timer,confirmation='';
  let rowKey='',revision=0,rowData={},lastObservation='';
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
      if(id&&day)rows.push({id,day});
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
  function listRows(){
    const anchors=new Map();
    for(const a of document.querySelectorAll('a[href]')){
      const id=a.origin===location.origin&&a.pathname.match(/^\/nx\/proposals\/(\d+)\/?$/)?.[1];
      if(id&&a.textContent.trim())anchors.set(a,id);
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
      const r=rowData[id]||{},o=r.opens,s=r.short;
      const label=(r.connects??'–')+' Connects'+(r.source==='at send'?' at send':r.connects==null&&r.boostBid!=null?' spent ('+r.boostBid+' bid to boost)':'')+
        ' · Job: '+(o?.n??'–')+(o?.stage?' in Opened':' opened')+(r.openStage?' ('+r.openStage.n+' in stage)':'')+
        ' · '+(s?.n??'–')+(s?.stage?' in Shortlisted':' shortlisted')+(r.shortStage&&r.shortStage.n!==s?.n?' ('+r.shortStage.n+' in stage)':'');
      if(b.textContent!==label)b.textContent=label;
      const help=[r.source==='receipts'?'Your net spend in saved receipts: '+r.base+' base + '+r.boost+' boost'+(r.other?' + '+r.other+' other':'')+' − '+r.credit+' credited.':
        r.source==='at send'?'Your confirmed submission amount; later charges or refunds may differ.':r.source==='detail'?'Spend explicitly shown on your proposal.':'Your spend has not been captured. A boost bid is not a charge. Opening Connects History can supply receipts.',
        'Counts cover all proposals for this job, not views of your own proposal.',
        o?(o.stage?'Opened stage':'Ever opened')+' as of '+fmt(o.at):'Open count not saved.',
        s?(s.stage?'Shortlisted stage':'Shortlisted')+' as of '+fmt(s.at):'Shortlist count not saved.'].join('\n');
      if(b.title!==help)b.title=help;
    }
  }
  function observeDetail(){
    const id=pid();if(!id)return;
    const root=document.querySelector('[data-test="proposal-details"]'),job=jobOf(jobLink())||null;
    if(!root&&!job)return;
    const a=job&&activities.get(job.replace(/^~02/,''))||{},native={};
    if(root){
      let prev=observedRoots.get(root);
      // A client-side navigation may change the URL before replacing the old proposal.
      if(prev&&prev.id!==id&&(!job||prev.job===job))return;
      if(!prev||prev.id!==id)prev={id,job,fields:{}};
      if(job)prev.job=job;
      for(const [field,n] of Object.entries(ProposalPage.read(root))){
        if(prev.fields[field]?.n!==n)prev.fields[field]={n,at:Date.now()};
        native[field]=prev.fields[field];
      }
      observedRoots.set(root,prev);
    }
    const activity={opened:a.opened,shortlisted:a.shortlisted,stageOpened:a.stageOpened,dataAt:a.dataAt,
      lastView:ProposalPage.exact(a.lastView),observedAt:a.observedAt};
    for(const k of ProposalPage.hiring)if(a[k]!=null&&/^\d+$/.test(String(a[k])))activity[k]=Number(a[k]);
    const obs=JSON.stringify([id,job,activity,native]);
    if((job||Object.keys(native).length)&&lastObservation!==obs){
      lastObservation=obs;
      send('row-observation',{id,job,activity,native}).then(r=>{if(!r?.ok&&lastObservation===obs)lastObservation='';})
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
    const hiring=Object.fromEntries(ProposalPage.hiring.map(k=>[k,r[k]??native[k]?.n??a[k]??'–']));
    const mine=document.querySelector('[data-test="proposal-viewed-status"]')?.textContent.trim();
    const pairs=[
      ['Applied',d.submitted?fmt(d.submitted):q?'Confirmed locally '+fmt(q.confirmed):d.day?d.day+' · exact time not reported':'Exact time not reported'],
      ['Your proposal',mine||'Open status not reported'],
      ['Connects spent',l?l.net+' net in observed job receipts ('+l.base+' application + '+l.boost+' boost'+(l.other?' + '+l.other+' other':'')+' − '+l.credit+' credited)':r.source==='detail'?r.connects+' shown on this proposal':'No matching receipts saved'],
      ...(r.boostBid!=null?[['Boost bid',r.boostBid+' Connects bid · not confirmed spend']]:[]),
      ...(q?[['At submission',[q.total!=null?q.total+' total':null,q.base!=null?q.base+' base':null,q.boost!=null?q.boost+' boost':null].filter(Boolean).join(' · ')||'Amount not shown']]:[]),
      ...(record.pending?[['At send click (unconfirmed)',(record.pending.total??'Unknown')+' Connects · '+fmt(record.pending.at)+' · not counted as spent']]:[]),
      ['Client last viewed this job',ProposalPage.viewText(ex,rel,fmt)],
      ['Job activity',(a.opened??(!r.opens?.stage?r.opens?.n:null)??'–')+' ever opened · '+(r.openStage?.n??(r.opens?.stage?r.opens.n:null)??a.stageOpened??'–')+' in Opened now · '+(r.short?.n??a.shortlisted??'–')+(r.short?.stage?' in Shortlisted now':' shortlisted')+(r.shortStage&&r.shortStage.n!==r.short?.n?' ('+r.shortStage.n+' in stage)':'')],
      ['Hiring activity',ProposalPage.hiring.map(k=>hiring[k]+' '+k).join(' · ')],
      ['Last individual open / shortlist / interview','Event times not reported by these job totals']
    ];
    const next=JSON.stringify(pairs);
    if(host?.isConnected&&signature===next)return;
    signature=next;host?.remove();host=el('section');host.id='seven-day-proposal';const sh=host.attachShadow({mode:'open'});
    sh.append(el('style',':host{display:block;margin:12px 0 20px}section{font:14px/1.5 system-ui;color:#172e27;background:#f4faf6;border:1px solid #bad7c5;border-radius:12px;padding:14px 18px}h2{font-size:16px;margin:0 0 8px}dl{display:grid;grid-template-columns:minmax(10rem,auto) 1fr;gap:5px 16px;margin:0}dt{color:#40594e}dd{margin:0}a{display:inline-block;margin-top:10px;color:#165e40}@media(max-width:550px){dl{display:block}dd{margin-bottom:6px}}'));
    const box=el('section'),dl=el('dl');box.append(el('h2','Proposal tracker'),dl);
    for(const [k,v] of pairs)dl.append(el('dt',k),el('dd',v));
    const link=el('a','View Connects receipts on Upwork');link.href='/nx/plans/connects/history';link.target='_blank';link.rel='noopener';box.append(link);sh.append(box);heading.after(host);
  }
  function scan(){
    if(location.href!==route){
      route=location.href;host?.remove();host=null;signature='';record={};loaded='';lastDates='';lastLedger='';lastObservation='';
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
  function schedule(){if(!timer)timer=setTimeout(()=>{timer=0;scan();},100);}
  const resume=()=>{if(list()){++revision;rowKey='';}schedule();};
  window.addEventListener('pageshow',resume);
  window.addEventListener('popstate',resume);
  window.addEventListener('pagehide',observeDetail);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)observeDetail();else resume();});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return;
    const keys=Object.keys(changes);
    if(list()&&keys.some(k=>k==='inbox'||/^proposal-(?:date|spend):/.test(k))){++revision;rowKey='';schedule();}
    if(pid()&&keys.some(k=>k==='proposal-date:'+pid()||k==='proposal-spend:'+jobOf(jobLink()))){loaded='';schedule();}
  });
  function start(){new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['href','datetime','title']});schedule();}
  if(document.body)start();else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
