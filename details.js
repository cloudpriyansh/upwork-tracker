(() => {
  const clean = s => (s || '').replace(/\s+/g,' ').trim();
  const idFrom = path => /^\/(?:jobs|freelance-jobs\/apply)\//.test(path) && path.match(/(~[a-z0-9]+)\/?$/i)?.[1];
  const listing = () => /^\/(?:nx\/(?:find-work|search\/jobs|save-jobs)|jobs\/search)(?:\/|$)/.test(location.pathname);
  const modalId = () => {
    const pathId=listing() && location.pathname.match(/\/details\/(~[a-z0-9]+)\/?$/i)?.[1];
    if (pathId) return pathId;
    const id = new URL(location.href).searchParams.get('modal_id');
    return /^~?[0-9]+$/.test(id || '') ? '~'+id.replace(/^~/,'') : null;
  };
  const drawerSel = '[role="dialog"],[aria-modal="true"],.air3-slider,.air3-slider-content,[data-test="job-details-slider"],[data-test="job-details-drawer"],[data-test="slider"],[data-test="job-details"]';
  const titleSel = '[data-test="job-title"],[data-qa="job-title"],h1,h2,h3,h4,.h1,.h2,.h3,.h4';
  const visible = n => n && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
  const jobEvidence = /Activity on this job|About the client|Skills and Expertise|Client.s recent history|Job Type:|Contract.to.hire opportunity/i;
  const notTitle = /^(job details|job description|summary|about the client|activity on this job|loading[.…]*|job not found|page not found)$/i;
  const norm = s => clean(s).toLowerCase();
  const exclude = 'script,style,noscript,template,svg,nav,header[role="banner"],footer[role="contentinfo"],aside[role="navigation"],form,input,textarea,select,button,[contenteditable="true"],[hidden],[inert],[aria-hidden="true"],[data-test*="recommended-job"],[data-test*="similar-job"],[data-test*="chat-widget"]';
  const sectionSel = '[data-test="client-activity"],[data-test="about-client-container"],[data-test="client-history"],[data-test="job-details"],[data-test="job-description"]';
  function jobRoot() {
    const content=[...document.querySelectorAll('main .job-details-content')].find(n=>visible(n)&&jobEvidence.test(n.innerText));
    if(content)return content;
    const parts = [...document.querySelectorAll(sectionSel)].filter(visible);
    let root = [...document.querySelectorAll('main,[role="main"],#main,[data-test="job-details-page"]')]
      .find(n=>visible(n) && jobEvidence.test(n.innerText));
    root ||= parts[0]?.closest('main,article,[role="main"],.container') || parts[0];
    if (!root) return;
    // Some layouts put the client sidebar beside main, not inside it.
    for (const part of parts) {
      let shared=root; while (shared && !shared.contains(part)) shared=shared.parentElement;
      if (shared && shared!==document.body && shared!==document.documentElement) root=shared;
    }
    return root;
  }
  const rowSel='[data-test="proposals-insights-v2-job-activity-section"]';
  const toggleSel='button[data-test="proposals-insights-v2-job-activity-section-toggle"]';
  const shown=(root,sel)=>[...root.querySelectorAll(sel)].filter(visible);
  const labels=['Bid range','Proposals','Invites','Interviews','Offers','Hires'];
  function modernFields(root){
    const insights={}, counts={}, breakdowns={}, bidBands={}, applicantStats={};
    for(const row of shown(root,rowSel)){
      const header=row.firstElementChild?.innerText||'',label=labels.find(k=>new RegExp('^'+k+'\\b','i').test(header.trim()));
      if(!label)continue;
      const content=row.innerText.trim();insights[label]=content;
      const total=header.match(/\(([\d,]+)\)/);
      if(total)counts[label.toLowerCase()]=Number(total[1].replaceAll(',',''));
      const values={};
      if(label==='Proposals'){
        for(const li of shown(row,'li')){
          const m=clean(li.innerText).match(/^([\d,]+)\s+(unopened|opened|shortlisted|archived)$/i);
          if(m)values[m[2].toLowerCase()]=Number(m[1].replaceAll(',',''));
        }
        for(const m of content.matchAll(/^([^\n]+)\n(JSS|Completed jobs|Total hours|Total earned)$/gmi))applicantStats[m[2]]=m[1].trim();
      }else if(label==='Invites'||label==='Offers'){
        for(const m of content.matchAll(/\b(Sent|Pending|Accepted|Declined):\s*([\d,]+)/gi))values[m[1].toLowerCase()]=Number(m[2].replaceAll(',',''));
      }else if(label==='Bid range'){
        for(const m of content.matchAll(/\b(Median|Low|Mid|High):\s*([^\n]+)/gi))bidBands[m[1].toLowerCase()]=m[2].trim();
      }
      if(Object.keys(values).length)breakdowns[label.toLowerCase()]=values;
    }
    const clientNode=shown(root,'[data-test="about-client-container"]')[0],clientFields={};
    if(clientNode)for(const n of shown(clientNode,'[data-qa^="client-"]')){
      const val=n.innerText.trim();if(val)clientFields[n.getAttribute('data-qa').slice(7)]=val;
    }
    const contracts=shown(root,'[data-cy="jobs"] [data-cy="job"],[data-cy="jobs-in-progress"] [data-cy="job"]').map(n=>{
      const title=n.querySelector('[data-cy="job-title"]'),date=n.querySelector('[data-cy="date"]'),stats=n.querySelector('[data-cy="stats"]');
      return {state:n.closest('[data-cy="jobs-in-progress"]')?'in-progress':'completed',title:clean(title?.innerText)||null,
        period:date?.innerText.trim().split('\n')[0]||null,billing:stats?.innerText.trim()||null,text:n.innerText.trim()};
    });
    const historyLabel=shown(root,'[data-cy="work-history-title"]')[0]?.innerText||'';
    const historyTotal=historyLabel.match(/\(([\d,]+)\)/);
    return {counts,breakdowns,bidBands,applicantStats,insights,clientFields,contracts,
      historyTotal:historyTotal?Number(historyTotal[1].replaceAll(',','')):null};
  }
  // Only inspect the rendered job surface. Do not serialize HTML, forms, cookies or query strings.
  function extract(root, title, id) {
    let text = '';
    const headings = [], links = [], attributes = [], skills = new Set();
    function walk(n) {
      if (n.nodeType === 3) { text += n.data.replace(/\s+/g,' '); return; }
      if (n.nodeType !== 1 || n.matches(exclude) || n.hasAttribute('data-local-job-archive') || n.classList.contains('seven-day-post-time')) return;
      const css = getComputedStyle(n);
      if (css.display === 'none' || css.visibility === 'hidden' || css.contentVisibility === 'hidden') return;
      if (n.matches('time[datetime],[role="img"][aria-label],img[alt],[itemprop="ratingValue"],[aria-label*="rating" i],[title*="star" i]')) {
        const value=n.getAttribute('datetime')||n.getAttribute('aria-label')||n.getAttribute('alt')||n.getAttribute('title')||n.getAttribute('content');
        if (value) {
          attributes.push({kind:n.tagName==='TIME'?'time':'label', value});
          if (n.tagName!=='TIME' && /(?:rating|stars?|\bout of\b)/i.test(value) && !n.textContent.trim()) text+=' '+value+' ';
        }
      }
      const block = n.tagName === 'BR' || !/^(inline|inline-block|contents|inline-flex)$/.test(css.display);
      if (block) text += '\n';
      const start = text.length;
      for (const child of n.childNodes) walk(child);
      const isHeading = n.matches('h1,h2,h3,h4,h5,h6,[role="heading"]');
      const isSkill = n.matches('[data-test="attr-item"],[data-test="skill"],.air3-token,[data-test="proposals-insights-v2-skill-chip"],a[href*="ontology_skill_uid="]');
      if (isHeading || isSkill || n.tagName === 'A') {
        const label = clean(text.slice(start));
        if (label && isHeading) headings.push(label);
        if (label && isSkill) skills.add(label);
        if (label && n.tagName === 'A' && n.hasAttribute('href')) {
          try {
            const u = new URL(n.getAttribute('href'),location.href);
            if (/^https?:$/.test(u.protocol)) links.push({ label, url:u.origin+u.pathname });
          } catch {}
        }
      }
      if (block) text += '\n';
    }
    walk(root);
    const lines = text.split('\n').map(clean).filter(Boolean);
    const section = (start, end) => {
      const i = lines.findIndex(l => start.test(l));
      if (i < 0) return null;
      let j=i+1; while (j<lines.length && !end.test(lines[j])) j++;
      return lines.slice(i,j).join('\n');
    };
    const activity = section(/^activity on this job\b/i,/^(?:about the client|client.s (?:recent |work )?history|other open jobs|similar jobs|link to this job|apply now|send a proposal|about the customer)\b/i);
    const client = section(/^about the client\b/i,/^(?:client.s (?:recent |work )?history|other open jobs|activity on this job|link to this job|similar jobs)\b/i);
    const history = section(/^(?:client.s (?:recent |work )?history|client (?:work |contract )?history|recent client history)\b/i,/^(?:other open jobs|similar jobs|activity on this job|about the client|link to this job|jobs you might like)\b/i);
    const metrics = {};
    for (const label of ['Proposals','Last viewed by client','Interviewing','Invites sent','Unanswered invites','Hires','Bid range']) {
      const m = activity?.match(new RegExp('(?:^|\\n)'+label+'(?:\\s*:\\s*|\\s*\\n\\s*)([^\\n]+)','i'));
      if (m) metrics[label] = clean(m[1]);
    }
    return { title, url:'https://www.upwork.com/jobs/'+id, text:lines.join('\n'), headings,
      activity, activityFields:metrics, client, clientHistory:history, skills:[...skills], links, attributes,
      ...modernFields(root) };
  }
  let toolsBox,receipt,expandButton,renderMarker,markerRevision=0;
  let detailClock,missingClock,savedPostTime;
  function paintPostTime(root,id){
    if(visit?.id!==id||!root.isConnected||!toolsBox?.isConnected)return;
    const header=toolsBox.closest('section,header')||toolsBox.parentElement;
    const line=header.querySelector('.posted-on-line')||root.querySelector('.posted-on-line');
    const scope=line||header;
    let label=scope.querySelector('[data-test="posted-on"],[data-test="job-posted-on"]');
    if(!label){
      const posted=[scope,...scope.querySelectorAll('div,span,p,small,time')].find(n=>
        n.firstChild?.nodeType===3&&/^\s*Posted(?:\s|$)/i.test(n.firstChild.data)&&
        (line||/^(?:Posted\s+)(?:yesterday|today|just now|.*?\bago)\b/i.test(clean(n.textContent))));
      label=posted?.querySelector('time:not(.seven-day-post-time),span')||posted;
    }
    const meta=scope.querySelector('[itemprop="datePosted"]')||header.querySelector('[itemprop="datePosted"]');
    const feedTime=typeof feedTimes==='undefined'?null:
      JobPostTime.parse(feedTimes.get('best-matches',id)?.publishedOn)??JobPostTime.parse(feedTimes.get('most-recent',id)?.publishedOn);
    const ms=JobPostTime.native(label)??JobPostTime.parse(meta?.getAttribute('content')||meta?.getAttribute('datetime'))??savedPostTime??feedTime;
    detailClock=JobPostTime.render(detailClock,label,ms);
    if(detailClock||!label){missingClock?.remove();missingClock=null;return;}
    if(!missingClock){
      missingClock=document.createElement('small');missingClock.dataset.localJobArchive='posting-time-status';
      missingClock.textContent=' · Exact time unavailable';
      missingClock.title='No exact publication timestamp has been observed for this job. “Yesterday” is not converted to a guessed time.';
    }
    if(label.nextElementSibling!==missingClock)label.after(missingClock);
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.inbox){markerRevision++;renderMarker?.(changes.inbox.newValue);}
  });
  function clearBox(){detailClock?.remove();missingClock?.remove();toolsBox?.remove();detailClock=missingClock=savedPostTime=toolsBox=receipt=expandButton=renderMarker=null;}
  function expand(root){
    for(const row of shown(root,rowSel)){
      const header=row.firstElementChild?.innerText.trim()||'';
      if(!labels.some(l=>new RegExp('^'+l+'\\b','i').test(header)))continue;
      const open=[...row.children].slice(1).some(n=>visible(n)&&clean(n.innerText));
      const btn=row.querySelector(toggleSel);
      if(!open && visible(btn)&&!btn.disabled)btn.click();
    }
    const progress=shown(root,'button[data-cy="jobs-in-progress-button"]')[0];
    if(progress && !shown(root,'[data-cy="jobs-in-progress"]').length)progress.click();
    for(const btn of shown(root,'[data-cy="job"] .air3-truncation-labels button[aria-expanded="false"]'))
      if(/^more$/i.test(clean(btn.innerText)))btn.click();
    schedule();
  }
  function box(root,id){
    if(toolsBox?.isConnected&&toolsBox.dataset.localJobArchive===id&&root.contains(toolsBox))return;
    clearBox();
    const heading=shown(root,titleSel).find(n=>!notTitle.test(clean(n.innerText))&&clean(n.innerText));if(!heading)return;
    toolsBox=document.createElement('div');toolsBox.dataset.localJobArchive=id;
    const shadow=toolsBox.attachShadow({mode:'closed'});
    shadow.innerHTML='<style>:host{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:.35rem 0;font:12px/1.4 system-ui;color:inherit}button{font:inherit;color:inherit;background:transparent;border:1px solid #879c90;border-radius:20px;padding:3px 9px;cursor:pointer}.mark-detail-seen{background:#e6f6ed;color:#154b32;font-weight:600}.mark-detail-seen:disabled{cursor:default}button:focus-visible{outline:2px solid currentColor;outline-offset:2px}</style><button type="button">Expand sections &amp; save locally</button><button type="button" class="mark-detail-seen" hidden>Mark as seen</button><span role="status">Saving locally…</span>';
    expandButton=shadow.querySelector('button');receipt=shadow.querySelector('span');
    if(typeof JobInbox!=='undefined'){
      const tracker=document.createElement('button');tracker.type='button';tracker.textContent='Open Job Inbox';
      tracker.onclick=e=>{if(e.isTrusted)JobInbox.open();};
      expandButton.before(tracker);
    }
    shadow.insertBefore(StudyMarker.button(id,heading.innerText,()=>root.querySelector('[data-test="Description"],[data-test="job-description"],[data-test="description"]')?.innerText||root.innerText.split(/\nSummary\s*\n/i)[1]?.slice(0,12000)),receipt);
    expandButton.onclick=e=>{if(e.isTrusted&&visit?.id===id&&root.isConnected)expand(root);};
    heading.after(toolsBox);
    const button=shadow.querySelector('.mark-detail-seen'),host=toolsBox;
    let marker,busy=false,failed=false;
    function paint(){
      button.hidden=marker==null;button.disabled=busy||marker!==true;
      button.textContent=marker===false?'Seen':busy?'Marking…':failed?'Retry mark as seen':'Mark as seen';
    }
    const render=renderMarker=inbox=>{
      const job=inbox?.jobs?.[id],memory=inbox?.markerMemory?.[id];
      savedPostTime=JobPostTime.parse(job?.apiTimes?.publishedOn)??JobPostTime.parse(inbox?.pendingFeedTimes?.[id]?.times?.publishedOn)??JobPostTime.parse(inbox?.insights?.[id]?.client?.values?.publishedOn)??job?.exactPostedAt;
      paintPostTime(root,id);
      marker=job?.isNew===true||(!job&&memory===true)?true:memory===false?false:null;
      paint();
    };
    async function sync(){
      const revision=markerRevision,{inbox}=await chrome.storage.local.get('inbox');
      if(render===renderMarker&&revision===markerRevision)render(inbox);
    }
    sync().catch(e=>console.warn('Job marker:',e.message));
    button.onclick=async e=>{
      const routeId=modalId()||idFrom(location.pathname);
      if(!e.isTrusted||!host.isConnected||visit?.id!==id||(routeId&&routeId!==id)||!marker||busy)return;
      busy=true;failed=false;paint();
      try{
        const res=await chrome.runtime.sendMessage({type:'mark-seen',mode:'one',ids:[id]});
        if(!Array.isArray(res?.acknowledged))throw Error('Not saved');
        await sync();
      }catch{failed=true;}
      finally{busy=false;if(render===renderMarker)paint();}
    };
  }
  let visit, pending, timer, maxTimer, observer, active = false;
  function send(msg) {
    return chrome.runtime.sendMessage(msg).then(r => { if (!r?.saved) throw Error(r?.error || 'No acknowledgment'); });
  }
  function start(id) {
    if (visit?.id !== id) visit = {id, token:crypto.randomUUID(), last:null, opened:false};
    const v = visit;
    if (!v.opened) {
      v.opened = true;
      send({type:'open',jobId:id,visitId:v.token}).catch(e => {v.opened=false;console.warn('Job archive:',e.message);});
    }
    if(typeof detailWire!=='undefined')detailWire.visit(id,v.token);
    return v;
  }
  function update() {
    if (!active || document.hidden) return;
    const page = idFrom(location.pathname), explicit = modalId();
    let root, id;
    if (page && !explicit) {
      id=page; start(id);
      root = jobRoot();
    } else {
      const drawers = [...document.querySelectorAll(drawerSel)].filter(visible);
      root = drawers.find(n => jobEvidence.test(n.innerText));
      if (!root) { if (!explicit && !drawers.length){visit=null;clearBox();} return; }
      const permalink = [...root.querySelectorAll('a[href]')].find(a => a.origin===location.origin &&
        idFrom(a.pathname) && /(?:view|open|link to|see) (?:the |full |original )?job|open in (?:a )?new/i.test([a.innerText,a.title,a.getAttribute('aria-label')].join(' ')));
      const linked = permalink && idFrom(permalink.pathname);
      if (explicit && linked && explicit !== linked) return;
      id = explicit || linked || pending?.id;
      root=shown(root,'.job-details-content')[0]||root;
    }
    const rootText=root?.innerText;
    if (!id || !rootText || !jobEvidence.test(rootText)) return;
    const candidates = [...root.querySelectorAll(titleSel)].filter(visible).map(n=>clean(n.innerText)).filter(t=>t && !notTitle.test(t));
    const title = candidates.find(t=>pending?.id===id && norm(t)===norm(pending.title)) || candidates[0];
    if (!title || (pending?.id===id && pending.title && !candidates.some(t=>norm(t)===norm(pending.title)))) return;
    // A router can update the URL before replacing the previous job's DOM.
    if (lastSurface && lastSurface.id!==id && lastSurface.root===root && lastSurface.title===title && lastSurface.body===rootText && !(pending?.id===id && norm(pending.title)===norm(title))) return;
    lastSurface = {id,root,title,body:rootText};
    const v=start(id);box(root,id);paintPostTime(root,id);
    const data=extract(root,title,id);
    const scope=root.closest('[role="dialog"],[aria-modal="true"],.air3-slider')||root.closest('main')||root;
    const appButtons=shown(scope,'button,a').filter(n=>/^apply now$/i.test(clean(n.innerText)));
    if(/you have already submitted a proposal\b/i.test(scope.innerText)&&shown(scope,'a[href*="/proposals/"]').some(n=>/^view proposal$/i.test(clean(n.innerText))))data.applicationStatus='applied';
    else if(appButtons.some(n=>!n.disabled&&n.getAttribute('aria-disabled')!=='true'))data.applicationStatus='can-apply';
    const serial=JSON.stringify(data);
    if (serial===v.last || !data.text) return;
    v.last=serial;
    send({type:'detail',jobId:id,visitId:v.token,data}).then(()=>{
      if(receipt&&visit===v&&v.last===serial){
        const opened=data.breakdowns.proposals?.opened;
        receipt.textContent=['Archived locally',opened==null?null:opened+' in opened stage',data.historyTotal!=null||data.contracts.length?data.contracts.length+' contracts visible':null].filter(Boolean).join(' · ');
      }
    }).catch(e=>{
      if (v.last===serial) v.last=null;
      if(receipt&&visit===v)receipt.textContent='Not saved · reopen to retry';
      console.warn('Job archive:',e.message);
    });
  }
  let lastSurface;
  function flush() { clearTimeout(timer);clearTimeout(maxTimer);maxTimer=null;update(); }
  function schedule() {
    if (document.hidden) return;
    clearTimeout(timer);timer=setTimeout(flush,220);
    maxTimer ??= setTimeout(flush,1200);
  }
  const ownUI='[data-local-job-archive],.seven-day-post-time,.seven-day-marker,.seven-day-bid-pill,[data-seven-day-proposal]';
  function detailChanged(changes){
    const known=idFrom(location.pathname)||modalId()||pending||visit;
    return changes.some(c=>{
      const target=c.target.nodeType===1?c.target:c.target.parentElement;
      if(target?.closest(ownUI))return false;
      const nodes=[...c.addedNodes,...c.removedNodes];
      if(nodes.length&&nodes.every(n=>n.nodeType===1&&n.matches(ownUI)))return false;
      if(!known)return !!target?.closest(drawerSel)||nodes.some(n=>n.nodeType===1&&(n.matches(drawerSel)||n.querySelector(drawerSel)));
      if(lastSurface?.root.isConnected&&target&&lastSurface.root.contains(target))return true;
      return !!target?.closest(drawerSel+',main,[role="main"],'+sectionSel)||nodes.some(n=>n.nodeType===1&&(n.matches(drawerSel+',main,'+sectionSel)||n.querySelector(drawerSel+',main,'+sectionSel)));
    });
  }
  function route() {
    active=!!(idFrom(location.pathname)||listing()||modalId());
    if (!active) { observer?.disconnect();observer=null;visit=pending=lastSurface=null;clearBox();return; }
    if (!observer) {
      observer=new MutationObserver(changes=>{if(detailChanged(changes))schedule();});
      observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-hidden','aria-expanded','open','class','datetime']});
    }
    const opening=idFrom(location.pathname) || (listing() && modalId());
    if (opening) start(opening);
    else if (!modalId() && !pending && !document.querySelector(drawerSel)) visit=null;
    schedule();
  }
  document.addEventListener('click',e=>{
    if (!active || !e.isTrusted || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a=e.target.closest?.('a[href]');
    if (a && a.origin===location.origin && idFrom(a.pathname) && a.target!=='_blank') {
      const isTitle = a.closest('h1,h2,h3,h4,[data-test="job-title"]');
      pending={id:idFrom(a.pathname),title:isTitle ? clean(a.innerText) : ''};
      schedule();
    }
  },true);
  window.navigation?.addEventListener('navigatesuccess',route);
  window.addEventListener('popstate',route);
  window.addEventListener('pageshow',e=>{if(e.persisted){visit=pending=lastSurface=null;route();}});
  document.addEventListener('visibilitychange',()=>{if(active && !document.hidden) route();});
  route();
})();
