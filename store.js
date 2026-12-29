importScripts('study-store.js','archive.js','insights.js','notices.js','proposal-page.js','proposal-activity.js','proposal-store.js','tracking.js','watch-alerts.js','reposts.js');
const week = 7 * 86400000;
function mergeDates(previous,incoming){
  const dates={...(previous||{})};
  for(const k of ['publishedOn','createdOn','renewedOn','proposalReviewedAt']){
    const v=incoming?.[k];
    if(typeof v==='string'&&v.length<=35&&/^\d{4}-\d\d-\d\dT/.test(v)&&/(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v))){
      const iso=new Date(v).toISOString();
      if(k!=='proposalReviewedAt'||!dates[k]||iso>dates[k])dates[k]=iso;
    }
  }
  if(Number.isSafeInteger(incoming?.positions)&&incoming.positions>0)dates.positions=incoming.positions;
  return dates.publishedOn||dates.proposalReviewedAt||dates.positions?dates:null;
}
function postingTime(label, seen) {
  const s=(label||'').replace(/^posted\s*/i,'').trim();
  if (/^(just now|moments? ago|a few seconds ago|now)$/i.test(s)) return seen;
  if (/^yesterday$/i.test(s)) return seen-86400000;
  const m=s.match(/^(\d+|an?|one)\s*(second|sec|s|minute|min|m|hour|hr|h|day|d|week|wk|w|month|mo)s?\s+ago$/i);
  if(m) return seen-(/^\d+$/.test(m[1])?Number(m[1]):1)*({second:1000,sec:1000,s:1000,minute:60000,min:60000,m:60000,hour:3600000,hr:3600000,h:3600000,day:86400000,d:86400000,week,wk:week,w:week,month:30*86400000,mo:30*86400000}[m[2].toLowerCase()]);
  return /\b\d{4}\b/.test(s)?Date.parse(s)||null:null;
}
let queue = Promise.resolve();
function recent(inbox,now) {
  inbox.openedJobs ??= {};
  inbox.markerMemory ??= {};
  inbox.pendingFeedTimes ??= {};
  for(const [id,p] of Object.entries(inbox.pendingFeedTimes))if(p.at<=now-week)delete inbox.pendingFeedTimes[id];
  inbox.insights ??= {};
  for(const [id,entry] of Object.entries(inbox.insights)){
    for(const kind of ['activity','client','visible','history'])if(entry[kind]?.at<=now-week)delete entry[kind];
    if(!Object.keys(entry).length)delete inbox.insights[id];
  }
  for (const [id,j] of Object.entries(inbox.jobs)) {
    if (j.last <= now-week) {
      if(j.isNew)inbox.markerMemory[id]=true;
      delete inbox.jobs[id];
    }
    else j.postedAt ??= postingTime(j.posted,j.last);
  }
  for (const map of [inbox.feeds,inbox.openedJobs])
    for (const [k,t] of Object.entries(map)) if(t<=now-week) delete map[k];
  return inbox;
}
const readInbox=async now=>recent((await chrome.storage.local.get('inbox')).inbox || {jobs:{},feeds:{}},now);
async function indexDetail(m,kind,values,at){
  if(!Object.keys(values).length)return;
  if(values.hires>0)await ProposalStore.rememberHire(m.jobId,values.hires,at);
  const inbox=await readInbox(Date.now()),entry=inbox.insights[m.jobId]??={},prior=entry[kind];
  if(prior?.visitId===m.visitId&&JSON.stringify(prior.values)===JSON.stringify(values))return;
  if(kind==='client'||kind==='activity')await Archive.log({type:'job-insights',at,jobId:m.jobId,visitId:m.visitId,kind,values});
  if(prior&&(at<prior.at||(kind==='activity'&&Date.parse(values.dataAt)<Date.parse(prior.values.dataAt))))return;
  const obs={at,visitId:m.visitId,values};
  if(prior&&(kind==='activity'||kind==='visible')&&values.stageOpened==null){
    const stage=JobInsights.savedStage(prior,at);if(stage)obs.lastStageCheck=stage;
  }
  if(kind==='activity'&&prior){
    const saved=JobInsights.savedOpens(prior,at);
    if(saved&&!JobInsights.savedOpens(obs,at))obs.lastOpenCheck=saved;
    const prev=prior.values,changed=values.opened!=null&&prev.opened!=null&&values.total!=null&&prev.total!=null&&
      (prev.opened!==values.opened||prev.total!==values.total);
    const compare=changed?{at:prior.at,total:prev.total,opened:prev.opened}:prior.previous;
    if(compare&&compare.at>Date.now()-week)obs.previous=compare;
  }
  entry[kind]=obs;
  await chrome.storage.local.set({inbox});
  if(kind==='activity'||kind==='visible')await StudyStore.observe(m.jobId,entry,m.data).catch(console.warn);
}
chrome.runtime.onInstalled.addListener(() => Archive.migrate().catch(console.error));
let badgeQueue=Promise.resolve();
function paintBadge(inbox){
  badgeQueue=badgeQueue.catch(()=>{}).then(async()=>{
    const cfg=await chrome.storage.local.get([JobTracking.key,JobTracking.alertsKey,...(inbox===undefined?['inbox']:[])]);
    const jobs=JobTracking.unread(inbox===undefined?cfg.inbox:inbox),n=jobs.length,match=JobTracking.matcher(cfg[JobTracking.key]);
    const hits=jobs.filter(j=>JobTracking.alertMatch(j,cfg[JobTracking.alertsKey],match)).length;
    await Promise.all([chrome.action.setBadgeText({text:hits?'M'+(hits>99?'99+':hits):n?String(n>999?'999+':n):''}),
      chrome.action.setBadgeBackgroundColor({color:hits?'#FFD25C':'#155C43'}),
      chrome.action.setBadgeTextColor({color:hits?'#302000':'#FFFFFF'}),
      chrome.action.setTitle({title:'Job tracker · '+(hits?hits+' new keyword match'+(hits===1?'':'es')+' · ':'')+n+' new at last check (7 days)'})]);
  });return badgeQueue;
}
chrome.runtime.onStartup.addListener(()=>paintBadge());
chrome.runtime.onInstalled.addListener(()=>paintBadge());
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.inbox||changes[JobTracking.key]||changes[JobTracking.alertsKey]))paintBadge(changes.inbox?changes.inbox.newValue||null:undefined);});
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  const popup=sender.id===chrome.runtime.id&&sender.url?.split('#')[0]===chrome.runtime.getURL('tracker.html');
  const studyPage=sender.url?.split('#')[0]===chrome.runtime.getURL('study.html');
  if(sender.id===chrome.runtime.id&&(studyPage||sender.url?.startsWith('https://www.upwork.com/'))&&['study-open','study-save'].includes(m?.type)){
    if(m.id!=null&&!/^~[a-z0-9]{1,64}$/i.test(m.id))return;
    if(m.type==='study-open'){
      chrome.tabs.create({url:chrome.runtime.getURL('study.html')+(m.id?'#'+m.id:'')}).then(()=>reply({ok:true}),()=>reply({ok:false}));
    }else{
      if(!m.id||!!m.remove!==studyPage)return;
      queue=queue.then(()=>StudyStore.change(m)).then(()=>reply({ok:true}),()=>reply({ok:false}));
    }
    return true;
  }
  if(popup){
    if(m?.type==='test-watch-alert'){WatchAlerts.test().then(()=>reply({ok:true}),e=>reply({error:e.message||'Could not send desktop alert.'}));return true;}
    if(m?.type==='tracker-open'){paintBadge().then(()=>reply({ok:true}),()=>reply({error:true}));return true;}
    if(m?.type!=='mark-seen')return;
  }else if (!sender.tab || !sender.url?.startsWith('https://www.upwork.com/')) return;
  if(m?.type==='local-bid-signals'){
    const path=new URL(sender.url).pathname.replace(/\/$/,'');
    if(!['/nx/find-work/best-matches','/nx/find-work/most-recent'].includes(path))return;
    readInbox(Date.now()).then(JobReposts.list).then(items=>reply({items}),()=>reply({error:true}));
    return true;
  }
  if(!popup&&m?.type==='watch-settings'){
    chrome.tabs.create({url:chrome.runtime.getURL('tracker.html#keywords')}).then(()=>reply({ok:true}),()=>reply({error:true}));return true;
  }
  if(m?.type==='proposal-local'){
    queue=queue.then(()=>ProposalStore.handle(m,sender)).then(reply).catch(()=>reply({error:'Could not access local proposal history.'}));
    return true;
  }
  if(['notices-capture','notices-seen','notices-list'].includes(m?.type)){
    if(m.type==='notices-capture'&&(!Array.isArray(m.rows)||m.rows.length>100)||
       m.type==='notices-seen'&&!Array.isArray(m.ids))return;
    queue=queue.then(async()=>{
      const k=LocalNotices.key,state=(await chrome.storage.local.get(k))[k]||{},now=Date.now();
      if(LocalNotices.update(state,m,now))await chrome.storage.local.set({[k]:state});
      reply(m.type==='notices-list'?{items:LocalNotices.visible(state,now)}:{ok:true});
    }).catch(()=>reply({error:'Could not access local notifications.'}));
    return true;
  }
  const detail = ['detail','open','job-insights'].includes(m?.type);
  const inactive=m?.type==='inactive-feed';
  if(inactive&&(!sender.url.match(/^https:\/\/www\.upwork\.com\/nx\/find-work\/(best-matches|most-recent)\/?(?:[?#].*)?$/)?.[1]||
      new URL(sender.url).pathname.replace(/\/$/,'')!=='/nx/find-work/'+m.feed||new URL(sender.url).searchParams.has('modal_id')||
      !Array.isArray(m.cards)||m.cards.length>200))return;
  if (detail) {
    if (!/^~[a-z0-9]+$/i.test(m.jobId) || !m.visitId ||
        (m.type === 'detail' && (!m.data?.title || !m.data?.text))||
        (m.type==='job-insights'&&!['activity','client'].includes(m.kind))) return;
  } else if (m?.type==='mark-seen') {
    if(!Array.isArray(m.ids)||(m.mode==='one'?m.ids.length!==1:m.mode!=='all'))return;
  } else if (!['review','clear','list','export'].includes(m?.type)&&
      !(['capture','feed-times','inactive-feed'].includes(m?.type)&&['best-matches','most-recent'].includes(m.feed))) return;
  queue = queue.then(async () => {
    await Archive.migrate();
    if (detail) {
      if (m.type === 'open') {
        const now=Date.now(), inbox=await readInbox(now);
        await Archive.log({type:'open',at:now,jobId:m.jobId,visitId:m.visitId});
        inbox.openedJobs[m.jobId]=now;
        await chrome.storage.local.set({inbox});
      }
      else if(m.type==='detail'){
        await Archive.detail(m.jobId,m.visitId,m.data);
        await indexDetail(m,'visible',JobInsights.visible(m.data),Date.now());
        await indexDetail(m,'history',JobInsights.history(m.data),Date.now());
      }else{
        const now=Date.now(),at=Number.isFinite(m.at)&&m.at<=now&&m.at>=now-60000?m.at:now;
        await indexDetail(m,m.kind,JobInsights.clean(m.kind,m.values),at);
      }
      reply({saved:true}); return;
    }
    if (m.type === 'export') {
      await chrome.tabs.create({url:chrome.runtime.getURL('export.html')}); reply({ok:true}); return;
    }
    const now = Date.now();
    if(m.type==='list'){
      reply({jobs:Object.values((await readInbox(now)).jobs)});return;
    }
    if (m.type === 'clear') {
      await Archive.log({type:'inbox-clear',at:now});
      await chrome.storage.local.remove('inbox');
      reply({ok:true,baseline:true});return;
    }
    const inbox=await readInbox(now);
    const { jobs, feeds } = inbox, acknowledged = [], watchCandidates=[];
    const baseline = !feeds[m.feed];
    if (inactive||m.type === 'capture' && Array.isArray(m.cards) && m.cards.length) {
      if(inactive&&!(await chrome.storage.local.get(JobTracking.alertsKey))[JobTracking.alertsKey]){reply({skipped:true});return;}
      const observed = [];
      for (const card of m.cards) {
        if(typeof card?.id!=='string'||!/^~[a-z0-9]{1,64}$/i.test(card.id))continue;
        const j=inactive?{id:card.id,...Object.fromEntries(Object.entries({title:250,description:1200,skills:300})
          .filter(([k])=>typeof card[k]==='string'&&card[k].trim()).map(([k,n])=>[k,card[k].trim().slice(0,n)]))}:card;
        let item = jobs[j.id];
        if(inactive){
          if(!j.title)continue;
          if(item?.sources.includes(m.feed)&&Object.keys(j).every(k=>item[k]))continue;
          // Keep richer card fields. This preview only adds a source or fills missing text.
          for(const k of ['title','description','skills'])if(item?.[k])delete j[k];
        }
        if (!item) {
          item = jobs[j.id] = { first: now, sources: [], reviewed: baseline, isNew:inbox.markerMemory[j.id]??!baseline };
          if(!baseline&&!Object.hasOwn(inbox.markerMemory,j.id))item.watchCandidateAt=now;
        }
        const apiTimes=mergeDates(mergeDates(item.apiTimes,inbox.pendingFeedTimes[j.id]?.times),j.apiTimes);
        delete inbox.pendingFeedTimes[j.id];
        const exactPostedAt=(apiTimes&&Date.parse(apiTimes.publishedOn)) || j.exactPostedAt || item.exactPostedAt || null;
        const postedAt=exactPostedAt || item.postedAt || postingTime(j.posted,now);
        Object.assign(item, j, { last: now, postedAt, exactPostedAt, apiTimes, isNew:item.isNew });
        if(inactive&&!item.url)item.url='https://www.upwork.com/jobs/'+j.id;
        if (!item.sources.includes(m.feed)) item.sources.push(m.feed);
        if(item.watchCandidateAt&&item.isNew)watchCandidates.push(item);
        observed.push({...j, postedAt, exactPostedAt, apiTimes});
      }
      if(observed.length)await Archive.log({type:'feed',at:now,feed:m.feed,...(inactive?{partial:true}:{}),jobs:observed});
      if(!observed.length){reply({saved:true,baseline});return;}
      feeds[m.feed] = now;
    } else if(m.type==='feed-times'){
      const changed=[];
      for(const row of (Array.isArray(m.rows)?m.rows.slice(0,200):[])){
        if(!/^~[a-z0-9]{1,64}$/i.test(row?.id))continue;
        const j=jobs[row.id];
        const previous=j?.apiTimes||inbox.pendingFeedTimes[row.id]?.times;
        const times=mergeDates(previous,row);
        if(!times || JSON.stringify(times)===JSON.stringify(previous))continue;
        if(j){
          j.apiTimes=times;
          if(times.publishedOn)j.exactPostedAt=j.postedAt=Date.parse(times.publishedOn);
        }else inbox.pendingFeedTimes[row.id]={at:now,times};
        changed.push({id:row.id,...times});
      }
      if(changed.length){
        await Archive.log({type:'feed-times',at:now,feed:m.feed,jobs:changed});
        await chrome.storage.local.set({inbox});
      }
      reply({saved:true});return;
    } else if (m.type === 'mark-seen') {
      // Only the IDs shown when the user clicked, never a later arrival.
      for(const id of new Set(m.ids)){
        if(typeof id!=='string'||!/^~[a-z0-9]+$/i.test(id)||!(jobs[id]?.isNew??inbox.markerMemory[id]))continue;
        if(jobs[id])jobs[id].isNew=false;
        inbox.markerMemory[id]=false;acknowledged.push(id);
      }
      if(acknowledged.length){
        await Archive.log({type:'mark-seen',mode:m.mode,at:now,jobIds:acknowledged});
        await chrome.storage.local.set({inbox});
      }
      reply({acknowledged});return;
    } else if (m.type === 'review' && jobs[m.id]) {
      if(jobs[m.id].reviewed===!!m.value){reply({ok:true});return;}
      jobs[m.id].reviewed = !!m.value;
      await Archive.log({type:'review',at:now,jobId:m.id,reviewed:!!m.value});
    }else{reply({ok:true,baseline});return;}
    const alertPlan=await WatchAlerts.prepare(watchCandidates,now).catch(console.warn);
    await chrome.storage.local.set({ inbox });
    if(alertPlan)await WatchAlerts.notify(alertPlan).catch(console.warn);
    reply({ok:true,baseline});
  }).catch(() => reply({ error: 'Could not save the inbox locally.' }));
  return true;
});
