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
  let feed,inbox,observer,frame,bids={};const badges=new Map(),marked=new Map(),bidBadges=new Map();
  const risks=new Map(),riskNodes=new Map();
  const riskStyle=`
    .seven-day-risk{display:block;margin:6px 0;font:400 12px/1.6 system-ui;color:inherit}
    .seven-day-risk strong{display:inline-block;font-weight:650;padding:1px 7px;border-radius:6px;background:#e4e9ef;color:#364657}
    .seven-day-risk.High strong{background:#ffe2df;color:#98251d}
    .seven-day-risk.Low strong{background:#cff5df;color:#125836}
    .seven-day-risk.Review strong{background:#fff0c2;color:#744400}`;
  const riskSheet=document.createElement('style');riskSheet.textContent=riskStyle;
  function riskFor(j){
    if(risks.has(j.id))return risks.get(j.id);
    const {c,hireRate}=j.signal;
    const verified=/unverified|not verified/i.test(j.payment)?false:/\bverified\b/i.test(j.payment)?true:c.verified??(j.verified===true?true:null);
    const m=j.spend?.match(/\$\s*([\d,.]+)\s*([kmb])?/i);
    const spent=m?Number(m[1].replaceAll(',',''))*({k:1e3,m:1e6,b:1e9}[m[2]?.toLowerCase()]||1):
      (!c.spendCurrency||c.spendCurrency==='USD'?c.spent:null);
    const rate=hireRate??(j.hire!=null&&j.hire!==''?Number(j.hire):null);
    const reasons=[];
    if(verified!=null)reasons.push(verified?'Payment verified':'Payment unverified');
    if(Number.isFinite(spent))reasons.push(m?j.spend:'$'+spent.toLocaleString()+' spent');
    if(Number.isFinite(rate))reasons.push(rate+'% hired'+(c.posted?' across '+c.posted+' posts':''));
    const poorHistory=c.posted>=5&&c.withHires===0;
    const high=poorHistory;
    if(high)reasons.push('0 of '+c.posted+' posts had a hire');
    const low=verified===true&&spent!=null&&spent>=1000&&rate>=50;
    const level=high?'High':low?'Low':spent>0||c.posted>=5?'Review':'Unknown';
    if(level==='Unknown'&&!reasons.length)reasons.push('No client data saved');
    if(level==='Review'&&rate==null)reasons.push('Hire rate unknown');
    const result={level,label:level==='Review'?'Review client':level==='Unknown'?'Limited history':level+' inactivity risk',why:reasons.join(' · ')};
    risks.set(j.id,result);return result;
  }
  function riskLine(j,line=document.createElement('span')){
    const r=riskFor(j),value=r.label+' · '+r.why;
    if(line.textContent!==value){
      line.className='seven-day-risk '+r.level;
      const pill=document.createElement('strong');pill.textContent=r.label;
      line.replaceChildren(pill,' · '+r.why);
      line.title='Client engagement estimate based on saved history, not a prediction of proposal opens.';
    }
    return line;
  }
  let byId=new Map();
  function bidBadge(node,link,id){
    const j=byId.get(id);
    if(j){
      const line=riskLine(j,riskNodes.get(node));
      riskNodes.set(node,line);
      const heading=link.closest('h2,h3,h4')||link;
      if(line.previousElementSibling!==heading)heading.after(line);
    }else{riskNodes.get(node)?.remove();riskNodes.delete(node);}
    const data=bids[id],match=data?.matches[0],label=match?(match.applied?'Possible repost · Applied to match':'Possible repost'):data?.bid?'Worth bidding':'';
    let badge=bidBadges.get(node);
    node.classList.toggle('seven-day-bid-worthy',!!data?.bid);
    if(!label){badge?.remove();bidBadges.delete(node);return;}
    if(!badge){badge=document.createElement('span');bidBadges.set(node,badge);}
    badge.className='seven-day-bid-pill '+(match?'repost':'worth');
    if(badge.textContent!==label)badge.textContent=label;
    badge.title=match?'Similar saved brief: '+match.title+' (client not verified)':'Priority fit and recent client review; no saved hire, application or strong repost match.';
    if(badge.parentNode!==link.parentNode||badge.previousElementSibling!==link)link.after(badge);
  }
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
      bidBadge(node,a,id);
      const prior=node.querySelector('button[data-study]');
      if(prior?.dataset.study!==id){
        prior?.remove();
        const study=StudyMarker.button(id,a.textContent.trim());
        study.style.margin='5px 8px 5px 0';
        (a.closest('h2,h3,h4')||a).before(study);
      }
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
    for(const [node,line] of riskNodes)if(!present.has(node)){line.remove();riskNodes.delete(node);}
    for(const [node,badge] of bidBadges)if(!present.has(node)){badge.remove();node.classList.remove('seven-day-bid-worthy');bidBadges.delete(node);}
    for(const [node,time] of clocks)if(!present.has(node)){time.remove();clocks.delete(node);}
    for(const node of marked.keys())if(!present.has(node))unmark(node);
  }
  function refresh(){if(feed&&!document.hidden&&!frame)frame=requestAnimationFrame(draw);}
  function setFeed(next){
    if(feed===next)return;
    document.querySelectorAll('button[data-study]').forEach(b=>b.remove());
    observer?.disconnect();cancelAnimationFrame(frame);frame=0;feed=next;
    for(const badge of badges.values())badge.remove();badges.clear();
    for(const line of riskNodes.values())line.remove();riskNodes.clear();
    if(feed)document.head.append(riskSheet);else riskSheet.remove();
    for(const [node,badge] of bidBadges){badge.remove();node.classList.remove('seven-day-bid-worthy');}bidBadges.clear();bids={};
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
  return {jobId,setFeed,refresh,riskLine,riskStyle,update(data,jobs=[]){inbox=data;risks.clear();byId=new Map(jobs.map(j=>[j.id,j]));if(!data)bids={};refresh();},updateBids(data){bids=data;refresh();}};
})();
