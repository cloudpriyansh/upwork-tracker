// One local seven-day window and one unread flag per Upwork job, across both feeds.
const JobTracking=(()=>{
  const key='job-watch-terms',week=7*86400000,labels={'best-matches':'Best Matches','most-recent':'Most Recent'};
  const clean=s=>s.normalize('NFKC').replace(/\s+/gu,' ').trim().toLowerCase();
  function terms(arr){
    return [...new Set((Array.isArray(arr)?arr:[]).filter(v=>typeof v==='string').map(clean).filter(v=>v&&v.length<=48))].slice(0,20);
  }
  function matcher(arr){
    const patterns=terms(arr).map(t=>new RegExp('(?:^|[^\\p{L}\\p{N}])'+t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=$|[^\\p{L}\\p{N}])','u'));
    return j=>{const text=clean([j.title,j.skills,j.description].filter(Boolean).join(' · '));return patterns.some(rx=>rx.test(text));};
  }
  function unread(inbox,now=Date.now()){
    return Object.values(inbox?.jobs||{}).filter(j=>j.isNew&&j.last>now-week);
  }
  const alertMatch=(j,since,match)=>since>0&&j.isNew&&j.watchCandidateAt>=since&&match(j);
  function alerts(jobs,since,match,now=Date.now()){
    return jobs.map(j=>{
      const at=j.watchAlertAt||(since>0&&j.watchCandidateAt>=since&&match(j)?j.watchCandidateAt:0);
      return at>now-week&&/^~[a-z0-9]{1,64}$/i.test(j.id)?{job:j,at}:null;
    }).filter(Boolean).sort((a,b)=>b.at-a.at||b.job.postedAt-a.job.postedAt);
  }
  return {key,alertsKey:'job-watch-alerts-since',deliveryKey:'job-watch-last-delivery',labels,week,terms,matcher,unread,alertMatch,alerts};
})();
