// Render from local observations only; never visit or fetch a job to fill a badge.
const feedBadges=(()=>{
  const links='h2 a[href*="~"],h3 a[href*="~"],h4 a[href*="~"]',attr='data-seven-day-proposal';
  // The title link can end in either /~id or /job-title_~id/.
  const jobId=link=>link.origin===location.origin?link.pathname.match(/(~[a-z0-9]+)\/?$/i)?.[1]:null;
  const date=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const postedSel='[data-test="posted-on"]', clocks=new Map();
  function postClock(node,label,ms){
    const time=JobPostTime.render(clocks.get(node),label,ms);
    if(time)clocks.set(node,time);else clocks.delete(node);
  }
  let feed,inbox,observer,frame;const badges=new Map(),marked=new Map();
  function unmark(node){
    const old=marked.get(node);
    if(old?.button===document.activeElement&&old.link.isConnected)old.link.focus({preventScroll:true});
    old?.group.remove();marked.delete(node);node.classList.remove('seven-day-job-new');
  }
  function marker(node,link,id){
    let row=marked.get(node);
    if(row&&(row.link!==link||row.id!==id)){unmark(node);row=null;}
    if(!row){
      const group=document.createElement('span'),pill=document.createElement('span'),button=document.createElement('button');
      group.className='seven-day-marker';pill.textContent='NEW';button.type='button';button.textContent='Mark as seen';
      group.append(pill,button);
      row={group,button,link,id};marked.set(node,row);
      button.onclick=async e=>{
        e.preventDefault();e.stopPropagation();
        if(!e.isTrusted||button.disabled||marked.get(node)!==row||!node.contains(link)||jobId(link)!==id||
          location.pathname.replace(/\/$/,'')!=='/nx/find-work/'+feed)return;
        button.disabled=true;
        if(!await feedBadges.onMarkSeen(id)){button.disabled=false;button.textContent='Retry mark as seen';}
      };
    }
    if(row.group.nextElementSibling!==link)link.before(row.group);
    node.classList.add('seven-day-job-new');
  }
  function draw(){
    frame=0;if(!feed||document.hidden||location.pathname.replace(/\/$/,'')!=='/nx/find-work/'+feed)return;
    document.dispatchEvent(new Event('seven-day:read-tiles'));
    const present=new Set(),now=Date.now();
    for(const a of document.querySelectorAll(links)){
      const node=a.closest('section,article'),id=jobId(a);
      if(!id||!node||!a.getClientRects().length||present.has(node))continue;
      present.add(node);
      const job=inbox?.jobs?.[id];
      const live=feedTimes.get(feed,id),labelNode=node.querySelector(postedSel);
      postClock(node,labelNode,JobPostTime.parse(live?.publishedOn)??JobPostTime.parse(job?.apiTimes?.publishedOn)??JobPostTime.native(labelNode)??job?.exactPostedAt);
      const isNew=!!job?.isNew&&job.last>now-7*86400000;
      if(isNew)marker(node,a,id);else if(marked.has(node))unmark(node);
      const reviewed=Math.max(...[job?.last>now-7*86400000?job.apiTimes?.proposalReviewedAt:null,
        live?.proposalReviewedAt].map(t=>Date.parse(t)||0));
      const {kind,label,at}=JobInsights.openSignal(inbox?.insights?.[id],reviewed?new Date(reviewed).toISOString():null,now);
      if(kind==='unknown'){badges.get(node)?.remove();badges.delete(node);continue;}
      const note=kind==='stage'?'Lifetime total unknown · checked '+date.format(at):kind==='count'?'Checked '+date.format(at):
        date.format(at);
      let badge=badges.get(node);
      if(!badge){badge=document.createElement('div');badge.append(document.createElement('strong'),document.createElement('span'));badges.set(node,badge);}
      if(badge.getAttribute(attr)!==kind)badge.setAttribute(attr,kind);
      if(badge.firstChild.textContent!==label)badge.firstChild.textContent=label;
      if(badge.lastChild.textContent!==note)badge.lastChild.textContent=note;
      const hint=kind==='stage'?'Current proposal stage, not the total ever opened.':kind==='review'?'A review time does not tell you how many proposals were opened.':'From saved observations on this device.';
      if(badge.title!==hint)badge.title=hint;
      if(badge.parentElement!==node){
        let before=node.querySelector('[data-test="job-description-text"]');
        while(before&&before.parentElement!==node)before=before.parentElement;
        node.insertBefore(badge,before&&!before.contains(a)?before:null);
      }
    }
    for(const [node,badge] of badges)if(!present.has(node)){badge.remove();badges.delete(node);}
    for(const [node,time] of clocks)if(!present.has(node)){time.remove();clocks.delete(node);}
    for(const node of marked.keys())if(!present.has(node))unmark(node);
  }
  function refresh(){if(feed&&!document.hidden&&!frame)frame=requestAnimationFrame(draw);}
  function setFeed(next){
    if(feed===next)return;
    observer?.disconnect();cancelAnimationFrame(frame);frame=0;feed=next;
    for(const badge of badges.values())badge.remove();badges.clear();
    for(const time of clocks.values())time.remove();clocks.clear();
    for(const node of marked.keys())unmark(node);
    if(!feed)return;
    observer=new MutationObserver(changes=>{
      const watch=links+','+postedSel;
      if(changes.some(c=>c.type==='attributes'?c.target.matches(links)||!!c.target.closest(postedSel):
        [...c.addedNodes,...c.removedNodes].some(n=>n.nodeType===1&&(n.hasAttribute(attr)||n.matches('.seven-day-marker,.seven-day-post-time')||n.matches(watch)||n.querySelector(watch)))||!!c.target.closest?.(postedSel)))refresh();
    });
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['href','datetime','data-test']});
    refresh();
  }
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('load',refresh);
  window.addEventListener('pageshow',refresh);
  return {jobId,setFeed,refresh,update(data){inbox=data;refresh();}};
})();
