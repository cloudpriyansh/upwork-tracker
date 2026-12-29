const JobInbox=(() => {
  const route = () => location.pathname.match(/^\/nx\/find-work\/(best-matches|most-recent)\/?$/)?.[1];
  const inDetails=()=>/^\/(?:jobs|freelance-jobs\/apply)\/.*~[a-z0-9]+\/?$/i.test(location.pathname)||
    /\/details\/~[a-z0-9]+\/?$/i.test(location.pathname)||/^~?\d+$/.test(new URL(location.href).searchParams.get('modal_id')||'');
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const val = (c, k) => clean(c.querySelector('[data-test="'+k+'"]')?.innerText);
  const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text || '', className: cls || '' });
  const amount = s => {
    const m = s.match(/\$\s*([\d,.]+)\s*([kmb])?/i);
    return m ? Number(m[1].replaceAll(',', '')) * ({k:1e3,m:1e6,b:1e9}[m[2]?.toLowerCase()] || 1) : null;
  };
  function read(feed) {
    const scopes = [...document.querySelectorAll('[data-test^="feed-"]')].filter(x=>x.querySelector('[data-test="job-tile-list"]'));
    const visible = scopes.filter(x=>x.getClientRects().length);
    const selected = [...document.querySelectorAll('button[aria-pressed="true"],[role="tab"][aria-selected="true"]')]
      .some(x=>clean(x.innerText).toLowerCase()===feed.replace('-',' '));
    const scope = visible.find(x=>x.dataset.test==='feed-'+feed) || (selected && visible.length===1 && visible[0]);
    if (scopes.length && !scope) return [];
    const out = new Map();
    for (const a of (scope || document).querySelectorAll('h2 a[href*="~"],h3 a[href*="~"],h4 a[href*="~"]')) {
      const c = a.closest('section,article'), id = feedBadges.jobId(a);
      if (!c || !id || !a.getClientRects().length) continue;
      const title=clean(a.innerText).slice(0,250);
      if(!title)continue;
      const cardText=c.innerText;
      const jobType=val(c,'job-type'), fixed=val(c,'budget') || val(c,'is-fixed-price') ||
        cardText.match(/Est\.?\s*Budget:\s*\$[\d,.]+[kKmM]?/i)?.[0] || '';
      const payment=val(c,'payment-verification-status'), spend=val(c,'client-spendings');
      const description=val(c,'job-description-text').slice(0,1200);
      const skills=[...c.querySelectorAll('[data-test="attr-item"]')].map(x=>clean(x.innerText)).join(' · ').slice(0,300);
      const budget=[jobType,fixed].filter(Boolean).join(' · '), proposals=val(c,'proposals-tier');
      const fit=/\bn8n\b|whats\s?app|\brag\b|retrieval.augmented|(?:ai|voice) agents?|api integrations?|workflow automation/i.test([title,skills,description].join(' '));
      const hourly=/hourly/i.test(jobType), rate=amount(hourly?jobType:fixed||jobType);
      const verified=/\bverified\b/i.test(payment)&&!/unverified|not verified/i.test(payment);
      const hire=(cardText.match(/(\d{1,3})%\s*hire rate/i)||[])[1];
      const goodBudget=rate!==null && rate >= (hourly?20:300), lowCompetition=/fewer than 5|less than 5/i.test(proposals);
      const priority=fit && verified && goodBudget && amount(spend)>=1000 && (hire==null || +hire>=50) && lowCompetition;
      out.set(id,{node:c,job:{id,title,description,skills,budget,proposals,payment,spend,verified,priority,fit,hire,
        promising:!priority && fit && verified && goodBudget && amount(spend)===0,
        posted:val(c,'posted-on'),apiTimes:feedTimes.get(feed,id),exactPostedAt:JobPostTime.native(c.querySelector('[data-test="posted-on"]')),url:a.origin+a.pathname}});
    }
    return [...out.values()];
  }
  let active, gen=0, observer, deadline, host, surface, waiting=false,queued=false,inFlight=false,again=false;
  let jobs=[], fresh=new Set(), mode='New', source='', activity='All activity', status='', opened=false;
  let pane='jobs',noticeKind='alerts',notices=[],noticeEpoch=0,noticeError='',alertStatus='';
  let watchMatch=JobTracking.matcher([]),alertsSince=0,watchRev=0;
  function readWatch(){
    const rev=++watchRev;
    chrome.storage.local.get([JobTracking.key,JobTracking.alertsKey]).then(data=>{
      if(rev!==watchRev)return;
      watchMatch=JobTracking.matcher(data[JobTracking.key]);alertsSince=data[JobTracking.alertsKey]||0;show();if(alertsSince)schedule();
    }).catch(()=>{});
  }
  readWatch();
  let syncEpoch=0;
  let beforeLoad=null, loads=0, cleared=false, checked=new Map();
  const signature=j=>[j.title,j.description,j.skills].join('\0');
  const target=()=>active==='best-matches'?3:5;
  const onFeed=()=>!!active&&!cleared&&route()===active&&!inDetails();
  const stop=()=>{observer?.disconnect();clearTimeout(deadline);observer=null;queued=inFlight=again=false;};
  const send=(type,data={})=>chrome.runtime.sendMessage({type,...(active==='job-detail'?{}:{feed:active}),...data});
  async function markSeen(ids,mode){
    if(!ids.length)return;
    const g=gen;
    try{
      const r=await send('mark-seen',{ids,mode});
      if(!Array.isArray(r?.acknowledged))throw Error();
      if(g===gen){status=alertStatus=r.acknowledged.length+' marked seen';loadLocal();}
      return true;
    }catch{if(g===gen){status=alertStatus='Could not mark as seen. Please retry.';show();}return false;}
  }
  feedBadges.onMarkSeen=id=>markSeen([id],'one');
  let bidItems={},bidTimer,bidEpoch=0,bidSignature='';
  const pageSize=40;
  let rowLimit=pageSize,viewKey='';
  function refreshBidSignals(){
    if(!active||active==='job-detail'||cleared)return;
    const epoch=++bidEpoch,g=gen;
    clearTimeout(bidTimer);
    bidTimer=setTimeout(()=>send('local-bid-signals').then(r=>{
      if(g!==gen||epoch!==bidEpoch||!active||cleared||!r?.items)return;
      const signature=JSON.stringify(r.items);
      if(signature===bidSignature)return;
      bidSignature=signature;
      bidItems=r.items;feedBadges.updateBids(bidItems);show();
    }).catch(()=>{}),350);
  }
  feedTimes.onBatch=feed=>{if(feed===active&&!cleared)feedBadges.refresh();};
  function useInbox(inbox){
    const cutoff=Date.now()-7*86400000;
    jobs=Object.values(inbox?.jobs||{}).filter(j=>j.last>cutoff).map(j=>{
      const obs=Object.fromEntries(Object.entries(inbox?.insights?.[j.id]||{}).filter(([,v])=>v.at>cutoff));
      return {...j,signal:JobInsights.view(Object.keys(obs).length?obs:null,j.apiTimes)};
    });
    feedBadges.update(inbox,jobs);
    fresh=new Set(jobs.filter(j=>j.isNew).map(j=>j.id));
    refreshBidSignals();
    show();
  }
  function loadLocal(){
    const g=gen,t=++syncEpoch;
    chrome.storage.local.get('inbox').then(({inbox})=>{
      if(g===gen&&t===syncEpoch)useInbox(inbox);
    }).catch(()=>{if(g===gen){status='Could not read local inbox.';show();}});
  }
  function loadNotices(){
    const rev=++noticeEpoch;
    send('notices-list').then(r=>{
      if(rev!==noticeEpoch)return;
      if(!Array.isArray(r?.items))throw Error();
      notices=r.items;noticeError='';show();
    }).catch(()=>{if(rev===noticeEpoch){noticeError='Could not load local notifications.';show();}});
  }
  async function seeNotices(ids){
    try{if(!(await send('notices-seen',{ids}))?.ok)throw Error();noticeError='';loadNotices();}
    catch{noticeError='Could not mark seen on this device. Please retry.';show();}
  }
  function jobLink(id){
    if(!/^~[a-z0-9]{1,64}$/i.test(id||''))return null;
    const a=el('a','Open job ↗');a.href='https://www.upwork.com/jobs/'+id;a.target='_blank';a.rel='noopener noreferrer';return a;
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&active&&Object.keys(changes).some(k=>/^proposal-(spend|date|hire):/.test(k)))refreshBidSignals();
    if(area==='local'&&(changes[JobTracking.key]||changes[JobTracking.alertsKey]))readWatch();
    if(area==='local'&&changes[LocalNotices.key]){
      noticeEpoch++;notices=LocalNotices.visible(changes[LocalNotices.key].newValue,Date.now());noticeError='';show();
    }
    if(area==='local'&&changes.inbox&&active){
      syncEpoch++;useInbox(changes.inbox.newValue);
    }
  });
  function show(){
    const focus=surface?.activeElement, row=focus?.closest('details,.notice');
    const list=surface?.querySelector('main');
    const index=row?[...list.children].indexOf(row):-1;
    const group=focus?.closest('nav');
    const buttonIndex=group?[...group.children].indexOf(focus):-1;
    renderInbox();
    if(!opened||!focus||focus.isConnected&&!focus.closest('[hidden]'))return;
    const rows=[...list.children], next=rows.find(n=>row?.dataset.jobId&&n.dataset.jobId===row.dataset.jobId)
      ||rows[Math.min(index,rows.length-1)];
    const controls='summary,button,a';
    const pos=row?[...row.querySelectorAll(controls)].indexOf(focus):-1;
    const target=group?.children[buttonIndex]||next?.querySelectorAll(controls)[pos]||next?.querySelector(controls);
    (target||surface.querySelector('.panes [aria-pressed=true]')).focus({preventScroll:true});
  }
  function renderInbox(){
    if(!surface)return;
    const panel=surface.querySelector('section'), launcher=surface.querySelector('.launcher');
    const alert=surface.querySelector('.watch-alert'),hits=jobs.filter(j=>JobTracking.alertMatch(j,alertsSince,watchMatch));
    alert.hidden=!hits.length||opened;
    const text=hits.length+' new keyword match'+(hits.length===1?'':'es')+' · View matches';
    if(alert.textContent!==text)alert.textContent=text;
    alert.title=hits.slice(0,3).map(j=>j.title).join('\n');
    const jobAlerts=JobTracking.alerts(jobs,alertsSince,watchMatch),newAlerts=jobAlerts.filter(({job})=>job.isNew);
    const newNotices=notices.filter(n=>!n.seen),newTotal=newNotices.length+newAlerts.length,onNotices=pane==='notices';
    launcher.textContent=(opened?'Close inbox':'Job inbox')+' · '+fresh.size+' new / '+jobs.length+' total'+
      (newTotal?' · '+newTotal+' new notification'+(newTotal===1?'':'s'):'')+
      (!route()||inDetails()?'':' · '+Math.min(loads,target())+'/'+target()+(loads>target()?'+':'')+' loads');
    launcher.setAttribute('aria-expanded',String(opened));panel.hidden=!opened;
    if(!opened)return;
    surface.querySelector('.note').textContent=onNotices?((noticeKind==='upwork'?noticeError:alertStatus)||'Last 7 days · seen on this device only'):status;
    for(const b of surface.querySelectorAll('.panes button[data-pane]')){
      b.setAttribute('aria-pressed',String(b.dataset.pane===pane));
      b.textContent=b.dataset.pane==='jobs'?'Jobs ('+jobs.length+')':'Notifications ('+newTotal+' new)';
    }
    surface.querySelector('.notice-types').hidden=!onNotices;
    for(const b of surface.querySelectorAll('.notice-types button')){
      b.setAttribute('aria-pressed',String(b.dataset.kind===noticeKind));
      b.textContent=b.dataset.kind==='alerts'?'Job alerts ('+newAlerts.length+' new)':'Upwork ('+newNotices.length+' new)';
    }
    for(const sel of ['.caption','.feeds','.views','.signal-bar','footer'])surface.querySelector(sel).hidden=onNotices;
    surface.querySelector('.filter-toggle').hidden=onNotices;
    surface.querySelector('.filter-toggle').textContent=mode+' · '+(source?JobTracking.labels[source]:'Both feeds')+' · '+activity;
    const all=surface.querySelector('.mark-all');
    all.hidden=onNotices||!fresh.size;all.textContent='Mark all seen ('+fresh.size+') · both feeds';
    const newAtRender=[...fresh];all.onclick=()=>markSeen(newAtRender,'all');
    const feeds=surface.querySelector('.feeds'), nav=surface.querySelector('.views'), list=surface.querySelector('main');
    const key=[pane,noticeKind,source,mode,activity].join('|'),sameView=viewKey===key;
    if(!sameView){viewKey=key;rowLimit=pageSize;}
    const expanded=new Set([...list.querySelectorAll('details[open]')].map(n=>n.dataset.jobId)),scroll=sameView?list.scrollTop:0;
    feeds.replaceChildren();nav.replaceChildren();list.replaceChildren();
    if(onNotices){
      if(noticeKind==='alerts'){
        const bar=el('div','','notice-tools');
        bar.append(el('small',newAlerts.length+' new · '+jobAlerts.length+' total'));
        if(newAlerts.length){
          const btn=el('button','Mark all job alerts seen');btn.type='button';
          btn.onclick=()=>markSeen(newAlerts.map(({job})=>job.id),'all');bar.append(btn);
        }
        list.append(bar);
        if(!jobAlerts.length){
          const blank=el('div','','empty'),edit=el('button','Watch keywords & alerts');edit.type='button';
          blank.append(el('p',alertsSince?'No keyword alerts in the last 7 days. Leave a feed open to catch matches Upwork loads.':'Turn on keyword alerts to save matching jobs here when Upwork loads a feed.'),edit);
          edit.onclick=()=>send('watch-settings').catch(console.warn);list.append(blank);
        }
        for(const {job:j,at} of jobAlerts){
          const row=el('article','',j.isNew?'notice job-alert unread-job-alert':'notice job-alert'),tags=el('div','','tags');
          tags.append(el('span',j.isNew?'New match':'Seen locally',j.isNew?'new-pill':''),el('small',new Date(at).toLocaleString()));
          const title=el('strong',j.title||'Untitled job');
          const info=el('small',[...(j.sources||[]).map(s=>JobTracking.labels[s]),j.budget,j.payment].filter(Boolean).join(' · '));
          const actions=el('div','','actions'),link=jobLink(j.id);
          if(link){link.setAttribute('aria-label','Open job: '+title.textContent);actions.append(link);}
          if(j.isNew){
            const btn=el('button','Mark seen','mark-one');btn.type='button';
            btn.setAttribute('aria-label','Mark seen: '+title.textContent);btn.onclick=()=>markSeen([j.id],'one');actions.append(btn);
          }
          row.append(tags,title,info,actions);list.append(row);
        }
        list.scrollTop=scroll;return;
      }
      const bar=el('div','','notice-tools');
      bar.append(el('small',newNotices.length+' new · '+notices.length+' total'));
      if(newNotices.length){
        const ids=newNotices.map(n=>n.id),btn=el('button','Mark all seen locally');btn.type='button';
        btn.onclick=()=>seeNotices(ids);bar.append(btn);
      }
      list.append(bar);
      if(!notices.length)list.append(el('p','No Upwork notifications captured in the last 7 days. This fills when Upwork itself loads notifications.','empty'));
      for(const n of notices){
        const row=el('article','',n.seen?'notice':'notice highlight-job'),tags=el('div','','tags');
        tags.append(el('span',n.seen?'Seen locally':'New',n.seen?'':'new-pill'));
        const date=new Date(n.created||n.first);tags.append(el('small',(n.created?'':'First observed ')+date.toLocaleString()));
        row.append(tags,el('p',n.text||n.kind||'Upwork notification'));
        const actions=el('div','','actions'),link=jobLink(n.jobId);
        if(link)actions.append(link);
        if(!n.seen){const btn=el('button','Mark seen locally','mark-one');btn.type='button';btn.onclick=()=>seeNotices([n.id]);actions.append(btn);}
        if(actions.childElementCount)row.append(actions);
        list.append(row);
      }
      list.scrollTop=scroll;return;
    }
    const from=(j,s)=>!s||j.sources.includes(s);
    const matches=(j,t)=>t==='New'?fresh.has(j.id):t==='Watching'?fresh.has(j.id)&&watchMatch(j):t==='Priority'?j.priority:t==='Worth bidding'?bidItems[j.id]?.bid:t==='Verified'?j.verified:true;
    const choice=(row,label,count,on,click)=>{
      const b=el('button',label);b.type='button';b.append(el('span',String(count),'count'));
      b.setAttribute('aria-pressed',String(on));b.onclick=click;row.append(b);
    };
    for(const [key,label] of [['','Both feeds'],['best-matches','Best Matches'],['most-recent','Most Recent']]){
      choice(feeds,label,jobs.filter(j=>from(j,key)).length,source===key,()=>{source=key;show();});
    }
    const scoped=jobs.filter(j=>from(j,source));
    for(const tab of ['New','Watching','Priority','Worth bidding','Verified','History']){
      choice(nav,tab,scoped.filter(j=>matches(j,tab)).length,tab===mode,()=>{mode=tab;show();});
    }
    const base=scoped.filter(j=>matches(j,mode)),select=surface.querySelector('.signal-select');
    select.replaceChildren(...Object.entries(InsightUI.filters).map(([label,match])=>{
      const opt=el('option',label+' ('+base.filter(j=>match(j.signal)).length+')');opt.value=label;return opt;
    }));select.value=activity;
    const filtered=base.filter(j=>InsightUI.filters[activity](j.signal))
      .sort((a,b)=>(b.postedAt||0)-(a.postedAt||0));
    surface.querySelector('.coverage').textContent=Math.min(rowLimit,filtered.length)+' of '+filtered.length+' shown · '+base.filter(j=>j.signal.opens.kind==='count').length+' exact counts · '+base.filter(j=>j.signal.opens.kind==='stage').length+' stage only';
    if(mode==='Watching'){
      const edit=el('button','Edit watch keywords');edit.type='button';edit.className='watch-edit';
      edit.onclick=()=>send('watch-settings').then(r=>{if(!r?.ok)throw Error();}).catch(()=>{status='Could not open watch settings.';show();});list.append(edit);
    }
    if(!filtered.length)list.append(el('p',base.length?'No jobs match this activity filter.':mode==='Watching'?'No new jobs match your watch keywords.':mode==='New'?'No new jobs to catch up on.':'No matching jobs.','empty'));
    const batch=document.createDocumentFragment();
    for(const j of filtered.slice(0,rowLimit)){
      const card=el('details'), title=el('summary',j.title), tags=el('div','','tags');
      card.dataset.jobId=j.id;card.open=expanded.has(j.id);
      if(fresh.has(j.id)){
        card.classList.add('highlight-job');tags.append(el('span','New','new-pill'));
        const seen=el('button','Mark seen','mark-one');seen.type='button';seen.setAttribute('aria-label','Mark seen: '+j.title);seen.title='Clear the New highlight for this job';
        seen.onclick=e=>{e.preventDefault();e.stopPropagation();markSeen([j.id],'one');};tags.append(seen);
      }
      for(const t of [j.signal.v.applicationStatus==='applied'?'Applied':j.signal.v.applicationStatus==='can-apply'?'Can apply':null,j.priority?'Priority':j.promising?'New client · review':null,j.reviewed?'Reviewed':null].filter(Boolean))tags.append(el('span',t));
      const bid=bidItems[j.id];
      if(bid?.bid){card.classList.add('bid-worthy');const pill=el('span','Worth bidding','bid-pill');pill.title='Priority fit and recent client review; no saved hire, application or strong repost match.';tags.append(pill);}
      if(bid?.matches.length){
        const pill=el('span',bid.matches.some(m=>m.applied)?'Possible repost · Applied to match':'Possible repost','repost-pill');
        pill.title='Similar saved text across different job IDs; client identity not verified.';tags.append(pill);
      }
      const when=j.postedAt?new Date(j.postedAt).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):null;
      const meta=el('small',[when?(j.exactPostedAt?'Posted ':'Posted about ')+when:'Posting time unknown',j.payment||'Payment unknown',j.budget||'Budget unknown',j.proposals].filter(Boolean).join(' · '));
      if(j.apiTimes?.publishedOn)meta.title='Upwork publication time (UTC): '+j.apiTimes.publishedOn;
      title.append(meta,tags,feedBadges.riskLine(j));
      const signals=InsightUI.signals(j.signal);
      card.append(title);if(signals)card.append(signals);card.append(InsightUI.panel(j.signal));
      card.append(el('p',j.description||'No description shown on the feed.'),
        el('small',[j.signal.c.spent==null?j.spend:null,j.signal.hireRate==null&&j.hire!=null?j.hire+'% hire rate':null,watchMatch(j)?'Matches your watch keywords':null,j.fit?'Built-in automation fit':null].filter(Boolean).join(' · ')),
        el('small',[...j.sources, 'Last seen '+new Date(j.last).toLocaleDateString()].join(' · ')));
      const actions=el('div','','actions'), link=el('a','Open job ↗');link.href=j.url;link.target='_blank';link.rel='noopener noreferrer';
      const review=el('button',j.reviewed?'Remove review mark':'Mark reviewed');
      review.onclick=async()=>{const g=gen;try{const r=await send('review',{id:j.id,value:!j.reviewed});if(r.error)throw Error(r.error);}catch{if(g===gen){status='Could not update review status.';show();}}};
      actions.append(link,StudyMarker.button(j.id,j.title),review);card.append(actions);batch.append(card);
      for(const m of bid?.matches||[]){
        const ref=jobLink(m.id);
        if(ref){const row=el('small');ref.textContent='Similar: '+m.title+(m.applied?' · Applied':'')+(m.hired?' · Hire recorded':'')+' ↗';row.append(ref);actions.before(row);}
      }
    }
    if(filtered.length>rowLimit){
      const more=el('button','Show '+Math.min(pageSize,filtered.length-rowLimit)+' more jobs','watch-edit');
      more.type='button';more.onclick=()=>{rowLimit+=pageSize;show();list.querySelectorAll('details')[rowLimit-pageSize]?.querySelector('summary')?.focus({preventScroll:true});};
      batch.append(more);
    }
    list.append(batch);
    list.scrollTop=scroll;
  }
  function mount(){
    host=el('div');surface=host.attachShadow({mode:'closed'});
    surface.innerHTML='<style>:host{all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483646;color-scheme:light dark;font:14px/1.45 system-ui,sans-serif;color:light-dark(#162722,#eff7f2);--paper:light-dark(#fff,#202724);--line:light-dark(#d6e1da,#46534b);--soft:light-dark(#506359,#b4c7bc);--accent:light-dark(#126947,#95e1b6)}*{box-sizing:border-box}button,a{font:inherit;color:inherit;cursor:pointer}button{background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:5px 9px}button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--accent)}.launcher{display:block;margin-left:auto;background:#164e38;color:#fff;border:0;border-radius:24px;padding:10px 16px;box-shadow:0 3px 12px #0003;font-weight:600}section{width:min(380px,calc(100vw - 36px));margin-bottom:8px;background:var(--paper);border:1px solid var(--line);border-radius:15px;box-shadow:0 8px 34px #0003;overflow:hidden}header,footer,nav{padding:9px 13px}header{font-size:17px;font-weight:650}small,.note{display:block;font-size:12px;font-weight:400;color:var(--soft)}nav,.actions,.tags{display:flex;gap:5px;flex-wrap:wrap}nav button[aria-pressed=true]{background:var(--accent);color:var(--paper)}main{overflow:auto;max-height:min(52vh,490px);overscroll-behavior:contain}details{border-top:1px solid var(--line);padding:11px 13px}summary{cursor:pointer;font-weight:600}p{margin:8px 0;overflow-wrap:anywhere}summary small{margin-top:4px}.tags span{font-size:11px;color:var(--accent)}.actions{align-items:center;justify-content:space-between;margin-top:8px}a{color:var(--accent)}.empty{padding:12px;color:var(--soft)}footer{border-top:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;font-size:12px}section[hidden]{display:none}</style><section hidden aria-label="Job inbox"><header>Job inbox <small class="note" role="status"></small></header><nav></nav><main></main><footer>7 days · only on this device<button class="clear">Clear history</button></footer></section><button class="launcher" aria-live="polite"></button>';
    const views=surface.querySelector('nav'), feeds=el('nav','','feeds');
    surface.append(el('style',feedBadges.riskStyle));
    const alert=el('button','','watch-alert');alert.type='button';alert.hidden=true;
    alert.onclick=()=>{opened=true;pane='notices';noticeKind='alerts';show();surface.querySelector('main').scrollTop=0;surface.querySelector('.notice-types button[aria-pressed=true]')?.focus();};
    surface.querySelector('.launcher').before(alert);
    surface.append(el('style','.watch-alert{display:block;margin:0 0 7px auto;background:#ffedac;color:#402900;border:1px solid #b87300;border-inline-start:6px solid #b87300;border-radius:10px;padding:10px 14px;box-shadow:0 3px 16px #0003;font-weight:750}.watch-alert:focus-visible{outline:3px solid #146346}'));
    const panes=el('nav','','panes');panes.setAttribute('aria-label','Inbox sections');
    for(const id of ['jobs','notices']){
      const b=el('button');b.type='button';b.dataset.pane=id;
      b.onclick=()=>{pane=id;show();surface.querySelector('main').scrollTop=0;if(id==='notices')loadNotices();};panes.append(b);
    }
    panes.append(StudyMarker.link());views.before(panes);
    const types=el('nav','','notice-types');types.setAttribute('aria-label','Notification sources');types.hidden=true;
    for(const id of ['alerts','upwork']){
      const b=el('button');b.type='button';b.dataset.kind=id;
      b.onclick=()=>{noticeKind=id;show();surface.querySelector('main').scrollTop=0;if(id==='upwork')loadNotices();};
      types.append(b);
    }
    panes.after(types);
    surface.append(el('style','[hidden]{display:none!important}.panes{border-bottom:1px solid var(--line)}.panes button{flex:1;font-weight:600}.notice,.notice-tools{padding:10px 14px;border-top:1px solid var(--line);overflow-wrap:anywhere}.notice-tools{display:flex;justify-content:space-between;align-items:center}.notice-tools button{font-size:12px}'));
    surface.append(el('style','.notice-types button{flex:1;font-size:12px}.job-alert strong{display:block;margin:5px 0 2px;font-size:15px}.unread-job-alert{box-shadow:inset 4px 0 #d99000;background:color-mix(in srgb,#d99000 13%,var(--paper))}.notice .actions a{font-weight:650}'));
    views.className='views';views.setAttribute('aria-label','Inbox views');feeds.setAttribute('aria-label','Job feeds');
    views.before(el('small','Feeds · last 7 days','caption'),feeds);
    const bar=el('div','','signal-bar'),label=el('label','Client activity'),select=el('select','','signal-select');
    select.id='activity-filter';label.htmlFor=select.id;select.onchange=()=>{activity=select.value;show();surface.querySelector('main').scrollTop=0;};
    bar.append(label,select,el('small','','coverage'));views.after(bar);
    const all=el('button','','mark-all');all.type='button';surface.querySelector('main').before(all);
    surface.append(el('style','.mark-all{grid-column:1/-1;justify-self:start;font-size:12px;font-weight:600}.mark-one{font-size:12px;padding:1px 7px}.tags{align-items:center}'));
    surface.append(el('style','.signal-bar{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:4px 10px;padding:5px 13px 10px;border-top:1px solid var(--line);font-size:12px}.signal-select{font:inherit;color:inherit;background:var(--paper);border:1px solid var(--line);border-radius:6px;padding:4px}.coverage{grid-column:1/-1;font-size:11px}.pulse{color:var(--accent);font-weight:650}.intel{margin:9px 0;padding:8px 10px;background:color-mix(in srgb,var(--accent) 6%,var(--paper));border-radius:8px}.intel strong{display:block;font-size:12px}.intel dl{display:grid;grid-template-columns:auto 1fr;gap:2px 5px;margin:3px 0 8px;font-size:12px}.intel dt{color:var(--soft)}.intel dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}.intel small{margin:3px 0}'));
    surface.querySelector('header').title='Seven Day Job Inbox v'+chrome.runtime.getManifest().version;
    surface.append(el('style','main .highlight-job{box-shadow:inset 4px 0 var(--accent);background:color-mix(in srgb,var(--accent) 9%,var(--paper))}.tags .new-pill{background:#096345;color:white;border-radius:5px;padding:2px 7px;font-weight:700;letter-spacing:.03em}'));
    surface.append(el('style','section{width:min(450px,calc(100vw - 36px))}main>details{padding:13px 15px}summary{font-size:15px;overflow-wrap:anywhere}.decision{margin-top:7px;padding:8px 10px;border-inline-start:4px solid var(--line);border-radius:6px;background:color-mix(in srgb,var(--soft) 8%,var(--paper));font-size:13px}.decision[data-kind=count]{border-color:var(--accent)}.decision[data-kind=stage]{border-color:light-dark(#5263b7,#a3adff)}.decision[data-kind=review]{border-color:light-dark(#986823,#d9ad67)}.decision-open{font-size:15px}.decision small{margin:1px 0 0}.decision-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:7px}.decision-grid>div{background:var(--paper);border:1px solid var(--line);border-radius:5px;padding:4px 6px}.decision-grid strong{font-variant-numeric:tabular-nums}.decision[data-kind=unknown]:not(:has(.decision-grid)){background:none;padding:1px 6px}.decision[data-kind=unknown] .decision-open{font-size:13px}'));
    surface.append(el('style','section:not([hidden]){display:flex;flex-direction:column;max-height:calc(100dvh - 86px)}section> :not(main){flex-shrink:0}main{min-height:0}.caption{padding:0 13px;font-weight:600}.feeds,.views{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:5px 10px}.views{grid-template-columns:repeat(4,minmax(0,1fr));padding-bottom:9px}.feeds button,.views button{padding:6px 2px;line-height:1.25;font-size:12px}.count{display:block;font-weight:700;font-variant-numeric:tabular-nums}'));
    surface.append(el('style','.views{grid-template-columns:repeat(3,minmax(0,1fr))}.watch-edit{margin:8px 13px;font-size:12px}.bid-worthy{box-shadow:inset 4px 0 #33bd87}.tags .bid-pill{background:#a8f2d2;color:#13442e}.tags .repost-pill{background:#ffdf99;color:#57360c}'));
    const launcher=surface.querySelector('.launcher'),panel=surface.querySelector('section');
    panel.id='job-inbox';launcher.setAttribute('aria-controls',panel.id);
    const toggle=el('button','','filter-toggle');
    toggle.type='button';toggle.setAttribute('aria-expanded','false');
    toggle.onclick=()=>{
      const open=panel.classList.toggle('filters-open');
      toggle.setAttribute('aria-expanded',String(open));
    };
    panes.after(toggle);
    surface.append(el('style',`
      .filter-toggle{margin:9px 13px;text-align:left;font-size:13px;font-weight:600;padding:8px 10px}
      .filter-toggle:after{content:'Filters ▾';float:right;color:var(--accent)}
      .filters-open .filter-toggle:after{content:'Hide ▴'}
      section:not(.filters-open) :is(.caption,.feeds,.views,.signal-bar){display:none}
      section.filters-open{overflow:auto}
      .filters-open main{min-height:min(150px,35vh)}
      .filters-open .filter-toggle{margin-bottom:4px}
      .mark-all{align-self:flex-start;margin:0 13px 8px;color:var(--accent)}
      .tags:not(:empty){margin-top:6px;gap:7px}
      .tags span{font-size:12px}
      .mark-one{margin-left:auto;min-height:26px}
      .panes{padding-top:0}.panes button{font-size:13px;padding:7px 4px;flex:auto}.panes button:last-child{color:var(--accent)}
      footer{flex-wrap:wrap;gap:6px}
      button:focus-visible,summary:focus-visible,a:focus-visible{outline-offset:2px}
    `));
    let firstOpen=true;
    launcher.onclick=()=>{
      opened=!opened;
      if(opened&&pane==='notices')loadNotices();
      if(opened&&firstOpen){mode=fresh.size?'New':'History';firstOpen=false;}
      if(opened)queueMicrotask(()=>panes.querySelector('[aria-pressed=true]')?.focus());
      show();
    };
    const reset=surface.querySelector('.clear'), backup=el('button','Export archive');
    reset.parentElement.firstChild.textContent='7-day view · archive kept locally';reset.textContent='Reset view';reset.before(backup);
    backup.onclick=async()=>{try{if(!(await send('export'))?.ok)throw Error();}catch{status='Could not open the local export.';show();}};
    reset.onclick=async()=>{if(!confirm('Reset the seven-day inbox? Your lifetime archive will be kept.'))return;const g=gen;try{const r=await send('clear');if(g!==gen)return;if(r.error)throw Error();stop();waiting=false;cleared=true;beforeLoad=null;loads=0;checked.clear();jobs=[];fresh.clear();feedBadges.update(null);status='Inbox reset. Archive kept.';}catch{if(g===gen)status='Could not reset inbox.';}if(g===gen)show();};
    host.addEventListener('keydown',e=>{if(e.key==='Escape'){opened=false;show();surface.querySelector('.launcher').focus();}});
    document.body.append(host);show();
  }
  function capture(){
    if(!onFeed()||document.hidden&&!alertsSince&&!waiting)return;
    if(inFlight){again=true;return;}
    const batch=read(active);if(!batch.length)return;
    const more=beforeLoad!==null,delta=batch.filter(({job})=>checked.get(job.id)!==signature(job)&&(!more||!beforeLoad.has(job.id)));
    if(!delta.length)return;
    inFlight=true;const g=gen,loadRequest=beforeLoad;
    send('capture',{cards:delta.map(x=>x.job)}).then(r=>{
      if(g!==gen||cleared)return;if(!r||r.error)throw Error(r?.error);
      for(const {job} of delta)checked.set(job.id,signature(job));
      if(loadRequest===beforeLoad){beforeLoad=null;waiting=false;clearTimeout(deadline);}
      if(more)loads++;else if(!opened)mode=r.baseline?'History':'New';
      status=r.baseline?'Baseline saved · '+batch.length+' jobs':checked.size+' jobs checked';
      show();
    }).catch(()=>{if(g===gen&&!cleared){status='Local storage unavailable. Reopen the feed to retry.';show();}})
      .finally(()=>{if(g===gen&&!cleared){inFlight=false;if(again){again=false;schedule();}}});
  }
  function schedule(){
    if(queued||!onFeed())return;
    queued=true;const g=gen;
    setTimeout(()=>{if(g!==gen)return;queued=false;capture();},0);
  }
  function wait(){
    if(!onFeed())return;
    const link='h2 a[href*="~"],h3 a[href*="~"],h4 a[href*="~"]';
    if(!observer){
      observer=new MutationObserver(changes=>{
        const match=link+',[data-test="job-description-text"],[data-test="attr-item"]';
        if(changes.some(c=>c.target.parentElement?.closest(match)||c.target.closest?.(match)||
          [...c.addedNodes].some(n=>n.nodeType===1&&(n.matches(match)||n.querySelector(match)))))schedule();
      });
      observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['href']});
    }
    schedule();clearTimeout(deadline);
    if(waiting)deadline=setTimeout(()=>{
      if(waiting&&!inFlight&&onFeed()){waiting=false;status=beforeLoad?'No additional jobs appeared.':'Waiting for Upwork to load jobs…';beforeLoad=null;show();}
    },20000);
  }
  document.addEventListener('click',e=>{
    if(!e.isTrusted||!active||active!==route()||document.hidden||cleared)return;
    const b=e.target.closest?.('button,a,[role="button"]');
    if(!b||!/^load more jobs$/i.test(clean(b.innerText||b.getAttribute('aria-label'))))return;
    if(beforeLoad!==null)return;
    beforeLoad=new Set(read(active).map(x=>x.job.id));waiting=true;
    status='Waiting for the next batch…';show();wait();
  },true);
  function navigate(){
    // The live feed opens a job at /<feed>/details/~id and then navigates back.
    // Do not start a second feed visit (or lose this visit's New count) on return.
    const underlying=location.pathname.match(/^\/nx\/find-work\/(best-matches|most-recent)\/details\/~[a-z0-9]+\/?$/i)?.[1];
    const onJob=inDetails(),feed=onJob?null:route();
    // Upwork can switch routes without loading a new document. Outside the two
    // supported feeds, discovery pages only display the locally saved inbox.
    const discovery=/^\/nx\/(?:find-work|search\/jobs|save-jobs)(?:\/|$)/.test(location.pathname);
    const view=feed||(onJob?'job-detail':/^\/ab\/notifications\/?$/.test(location.pathname)?'notifications':discovery?'saved':null);
    if(host&&host.parentElement!==document.body&&!host.closest('dialog:modal'))document.body.append(host);
    feedBadges.setFeed(feed);
    if(active&&host&&((onJob&&(underlying||route())===active)||view===active)){
      if(feed){schedule();feedBadges.updateBids(bidItems);refreshBidSignals();}
      show();return;
    }
    gen++;stop();host?.remove();host=surface=null;active=view;waiting=!!feed;if(!view)return;
    jobs=[];bidItems={};bidSignature='';viewKey='';fresh=new Set();checked=new Map();beforeLoad=null;loads=0;cleared=false;mode='New';opened=false;status=onJob?'Saved jobs · last 7 days':'Waiting for job cards…';
    pane=view==='notifications'?'notices':'jobs';
    noticeKind=view==='notifications'?'upwork':'alerts';
    source='';activity='All activity';alertStatus='';
    if(!feed)status='Saved jobs · last 7 days';
    mount();loadLocal();loadNotices();if(feed)wait();
  }
  window.navigation?.addEventListener('navigatesuccess',navigate);
  window.addEventListener('popstate',navigate);
  window.addEventListener('pageshow',e=>{if(e.persisted){active=null;navigate();}});
  document.addEventListener('visibilitychange',schedule);
  navigate();
  return {open(){
    if(!host)navigate();
    if(!host)return;
    const modal=document.querySelector('dialog[open]:modal');
    if(modal&&!modal.contains(host))modal.append(host);
    if(!opened)surface.querySelector('.launcher').click();
    surface.querySelector('.panes [aria-pressed=true]')?.focus({preventScroll:true});
  }};
})();
