// Observe allowlisted fields from responses the page already receives. Never issue requests.
(() => {
  const names = new Map([
    ['mostRecentRecommendationsFeed',['most-recent','mostRecentRecommendationsFeed']],
    ['bestMatchRecommendationsFeed.retrieve',['best-matches','bestMatchRecommendationsFeed']],
    ['gql-query-get-auth-job-details-v2',['client','jobAuthDetails']],
    ['proposals-insights-v2',['activity','proposalsInsightsV2']]
  ]);
  const onFeed = () => /^\/nx\/find-work(?:\/(?:best-matches|most-recent))?\/?$/.test(location.pathname);
  const notificationList=['notices'];
  const noticePath='/api/v3/notification-feed/notifications/users';
  const jobPage=()=>/^\/(?:nx\/(?:find-work|search\/jobs|save-jobs)|jobs\/|freelance-jobs\/apply\/)/.test(location.pathname);
  function target(method, url) {
    const u=new URL(url,document.baseURI);
    if(u.origin!==location.origin)return;
    if(u.pathname===noticePath||u.pathname===noticePath+'/')return String(method).toUpperCase()==='GET'?notificationList:undefined;
    if(String(method).toUpperCase()!=='POST'||!/^\/api\/graphql\/v1\/?$/.test(u.pathname))return;
    const pair=names.get(u.searchParams.get('alias'));
    if(/^\/nx\/proposals\/\d+\/?$/.test(location.pathname)&&pair?.[0]==='activity')return pair;
    if(!jobPage())return;
    if(pair&&(onFeed()||pair[0]==='activity'||pair[0]==='client'))return pair;
  }
  function jobMetrics(kind,d){
    if(!d)return;
    let key,metrics;
    if(kind==='client'){
      const j=d.opening?.job,b=d.buyer,i=b?.info,s=i?.stats;
      key=j?.info?.ciphertext;
      if(typeof key!=='string'||!/^~[a-z0-9]{1,64}$/i.test(key))return;
      const publishedOn=[j,j.info,d.opening].flatMap(o=>['publishedOn','postedOn','publishTime','publishedAt','datePosted','publishDate'].map(k=>o?.[k]))
        .find(v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(v)&&Number.isFinite(Date.parse(v)));
      metrics={publishedOn,verified:b?.isPaymentMethodVerified,posted:i?.jobs?.postedCount,openJobs:i?.jobs?.openCount,
        withHires:s?.totalJobsWithHires,contracts:s?.totalAssignments,active:s?.activeAssignmentsCount,
        hours:s?.hoursCount,rating:s?.score,reviews:s?.feedbackCount,spent:s?.totalCharges?.amount,
        spendCurrency:s?.totalCharges?.currencyCode,avgHourly:i?.avgHourlyJobsRate?.amount,
        hourlyCurrency:i?.avgHourlyJobsRate?.currencyCode,bidCurrency:d.applicantsBidsStats?.avgRateBid?.currencyCode,
        positions:j?.clientActivity?.numberOfPositionsToHire,lastView:j?.clientActivity?.lastBuyerActivity};
    }else{
      key=d.openingUid;
      if(typeof key!=='string'||!/^\d{1,30}$/.test(key))return;
      const x=d.proposalsExclusiveStats;
      metrics={total:d.proposalsCount,opened:d.proposalsOpened,shortlisted:d.proposalsShortlisted,
        archived:d.proposalsArchived,stageOpened:x?.opened,stageUnopened:x?.unopened,stageShortlisted:x?.shortlisted,stageArchived:x?.archived,
        interviews:d.interviewCount,invites:d.invitesSent,offers:d.offersCount,hires:d.hiresCount,
        lastView:d.lastClientViewTs,dataAt:d.lastDataTs,bidType:d.openingType,median:d.medianBid,
        interviewMedian:d.interviewingMedian,shortlistMedian:d.shortlistedMedian,
        low:d.lowBidRangeMin,high:d.highBidRangeMax};
    }
    const safe={};
    for(const [k,v] of Object.entries(metrics))if(['number','boolean'].includes(typeof v)||(typeof v==='string'&&v.length<=40))safe[k]=v;
    if(Object.keys(safe).length)window.postMessage({type:'seven-day/job-insights/v1',kind,key,metrics:safe},location.origin);
  }
  function publish(feed,results) {
    if(!Array.isArray(results))return;
    const rows=[];
    for(const job of results.slice(0,200)){
      if(typeof job?.ciphertext!=='string'||!/^~[a-z0-9]{1,64}$/i.test(job.ciphertext))continue;
      const row={id:job.ciphertext};
      if(Number.isSafeInteger(job.freelancersToHire)&&job.freelancersToHire>0)row.positions=job.freelancersToHire;
      for(const k of ['publishedOn','createdOn','renewedOn','proposalReviewedAt']){
        const v=k==='proposalReviewedAt'?job.client?.proposalReviewedAt:job[k];
        if(typeof v==='string' && v.length<=35 && /^\d{4}-\d\d-\d\dT/.test(v) && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)))row[k]=v;
      }
      if(row.publishedOn||row.proposalReviewedAt||row.positions)rows.push(row);
    }
    if(rows.length)document.dispatchEvent(new CustomEvent('seven-day:feed-times',{detail:JSON.stringify({feed,rows})}));
  }
  function emit(pair,payload) {
    if(pair===notificationList){
      const list=payload?.notifications;if(!Array.isArray(list))return;
      for(let i=0;i<list.length;i+=100){
        const rows=[];
        for(const n of list.slice(i,i+100)){
          const id=n?.notificationId;
          if(!(typeof id==='string'&&/^[\w:~.-]{1,128}$/.test(id))&&!Number.isSafeInteger(id))continue;
          const msg=n.notificationText,body=typeof msg==='string'?msg:(msg?.text||msg?.plainText||msg?.html);
          const date=v=>['number','string'].includes(typeof v)?String(v).slice(0,48):'';
          const html=typeof msg?.html==='string'?msg.html:typeof body==='string'?body:'';
          const urls=[n.url,n.link,n.link?.url,n.actionUrl,n.targetUrl,n.action?.url,msg?.url,
            ...Array.from(html.slice(0,2400).matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi),m=>m[1])]
            .filter(u=>typeof u==='string'&&u.length<=500).slice(0,10);
          rows.push({id:String(id),text:typeof body==='string'?body.slice(0,1800):'',kind:typeof n.type==='string'?n.type.slice(0,80):'',urls,
            created:date(n.created),deleted:date(n.deletedTimestamp)});
        }
        if(rows.length)document.dispatchEvent(new CustomEvent('seven-day:notices',{detail:JSON.stringify(rows)}));
      }
      return;
    }
    if(pair[0]==='client'||pair[0]==='activity'){jobMetrics(pair[0],payload?.data?.[pair[1]]);return;}
    const feed=pair[0],results=payload?.data?.[pair[1]]?.results;
    publish(feed,results);
    // The page may receive its own feed response while Chrome isn't painting tiles.
    if(!document.hidden||!Array.isArray(results)||location.pathname.replace(/\/$/,'')!=='/nx/find-work/'+feed||
      new URL(location.href).searchParams.has('modal_id'))return;
    const text=(v,max)=>typeof v==='string'?v.slice(0,max*2).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
    const cards=[];
    for(const job of results.slice(0,200)){
      const id=job?.ciphertext,title=text(job?.title,250);
      if(!/^~[a-z0-9]{1,64}$/i.test(id||'')||!title)continue;
      const skills=[...(Array.isArray(job.skills)?job.skills.slice(0,20):[]),...(Array.isArray(job.attrs)?job.attrs.slice(0,20):[])]
        .map(s=>text(s?.prefLabel||s?.prettyName||s?.freeText,80)).filter(Boolean).join(' · ').slice(0,300);
      cards.push({id,title,skills,description:text(job.description,1200)});
    }
    if(cards.length)document.dispatchEvent(new CustomEvent('seven-day:inactive-feed',{detail:JSON.stringify({feed,cards})}));
  }
  // A hard navigation can deliver jobs with the HTML; the feed virtualizes tiles.
  // Read only the selected feed's list inputs or its matching tile's job prop.
  document.addEventListener('seven-day:read-tiles',()=>{
    const feed=location.pathname.match(/^\/nx\/find-work\/(best-matches|most-recent)\/?$/)?.[1];
    if(!feed||document.hidden)return;
    const rows=new Map(),scope=document.querySelector('[data-test="feed-'+feed+'"]');
    if(scope&&!scope.getClientRects().length)return;
    const list=scope?.querySelector('[data-test="job-tile-list"]');
    if(list)for(let el=list;el;el=el.parentElement){
      const vm=el.__vue__||el.__vueParentComponent;
      for(const obj of Object.values(vm?.$props||vm?.props||{})){
        const jobs=Array.isArray(obj)?obj:obj?.results;
        if(!Array.isArray(jobs))continue;
        for(const j of jobs.slice(0,200))if(typeof j?.ciphertext==='string'&&j.publishedOn)rows.set(j.ciphertext,j);
      }
      if(el===scope)break;
    }
    for(const a of (scope||document).querySelectorAll('h2 a[href*="~"],h3 a[href*="~"],h4 a[href*="~"]')){
      const tile=a.closest('article,section'),id=a.pathname.match(/(~[a-z0-9]+)\/?$/i)?.[1];
      if(!tile||!id||rows.has(id)||a.origin!==location.origin||!a.getClientRects().length)continue;
      for(let el=a;el;el=el.parentElement){
        let vm=el.__vue__||el.__vueParentComponent;
        for(let i=0;vm&&i<5&&!rows.has(id);i++,vm=vm.$parent||vm.parent){
          const props=vm.$props||vm.props;
          for(const obj of Object.values(props||{})){
            if(!obj||typeof obj!=='object'||Array.isArray(obj))continue;
            if(obj.ciphertext===id&&obj.publishedOn){rows.set(id,obj);break;}
          }
        }
        if(rows.has(id)||el===tile)break;
      }
    }
    publish(feed,[...rows.values()]);
  });
  const fetchPage=window.fetch,seenResponses=new WeakSet();
  // Hard-loaded proposal lists are rendered with their initial HTML. Only inspect
  // props of the matching application row, never cover letters, profiles or global state.
  let lastProposalDates='';
  document.addEventListener('seven-day:read-application',()=>{
    if(!/^\/nx\/proposals(?:\/(?:active|archived|\d+))?\/?$/.test(location.pathname))return;
    const detail=location.pathname.match(/\/(\d+)\/?$/)?.[1],rows=new Map();
    const iso=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(v)&&Number.isFinite(Date.parse(v));
    const targets=detail?[[document.querySelector('[data-test="proposal-details"]'),detail,false]]:
      [...document.querySelectorAll('a[href]')].filter(a=>a.origin===location.origin&&/^\/nx\/proposals\/\d+\/?$/.test(a.pathname))
        .map(a=>[a,a.pathname.match(/\/(\d+)\/?$/)[1],/^Initiated\b/i.test(a.closest('tr')?.querySelector('td')?.textContent.trim()||'')]);
    for(const [el,id,initiated] of targets){
      if(!el||!id)continue;
      const row=rows.get(id)||{id},jobs=new Set();
      const addJob=v=>{if(typeof v==='string'&&/^~[\da-z]{1,60}$/i.test(v))jobs.add(v);else if(typeof v==='string'&&/^\d{18,19}$/.test(v))jobs.add('~02'+v);};
      if(!detail)for(const a of el.closest('tr')?.querySelectorAll('a[href*="/jobs/"]')||[])
        if(a.origin===location.origin)addJob(a.pathname.match(/^\/jobs\/[^/]*?(~[\da-z]+)\/?$/i)?.[1]);
      for(let n=el,depth=0;n&&depth<8;n=n.parentElement,depth++){
        let vm=n.__vueParentComponent||n.__vue__;
        for(let i=0;vm&&i<5;i++,vm=vm.parent||vm.$parent){
          const props=vm.props||vm.$props||{};
          for(const o of [props,props.proposal,props.application,props.jobApplication,props.item,props.row,props.entity]){
            if(!o||![o.id,o.uid,o.applicationId,o.applicationUid,o.proposalId,o.proposalUid,o.jobApplicationUid].includes(id))continue;
            const submitted=[o.submittedAt,o.submittedOn,o.initiatedAt,o.initiatedOn,...(initiated?[o.createdOn,o.createdAt,o.createdDateTime,o.created]:[])].find(iso);
            if(submitted)row.submitted=submitted;
            for(const v of [o.jobCiphertext,o.jobUid,o.openingUid,o.jobPostingUid,o.jobPostUid,o.job?.ciphertext,o.job?.uid,o.job?.info?.ciphertext,
              o.jobPosting?.uid,o.jobPosting?.ciphertext,o.opening?.uid,o.opening?.job?.info?.ciphertext])addJob(v);
          }
        }
        if(!detail&&n.tagName==='TR')break;
      }
      if(jobs.size===1)row.job=[...jobs][0];
      if(row.submitted||row.job)rows.set(id,row);
    }
    const json=JSON.stringify([...rows.values()]);if(rows.size&&json!==lastProposalDates){lastProposalDates=json;document.dispatchEvent(new CustomEvent('seven-day:proposal-date',{detail:json}));}
  });
  window.fetch=function(input,init){
    const promise=Reflect.apply(fetchPage,this,arguments);
    try {
      const pair=target(init?.method??input?.method??'GET',input?.url??input);
      if(pair)promise.then(res=>{
        if(res.ok && !res.redirected&&!seenResponses.has(res)){
          const copy=res.clone();seenResponses.add(res);
          return readJSON.call(copy).then(json=>emit(pair,json));
        }
      }).catch(()=>{});
    }catch{}
    return promise;
  };
  // Some clients retain their own fetch reference. Observe the body they already
  // consume as well, without consuming, cloning or requesting it a second time.
  const readJSON=Response.prototype.json;
  for(const format of ['json','text']){
    const original=Response.prototype[format];
    Response.prototype[format]=function(){
      const result=Reflect.apply(original,this,arguments);
      try{
        const pair=this.ok&&!this.redirected&&!seenResponses.has(this)&&(this.url.includes(noticePath)?target('GET',this.url):this.url.includes('/api/graphql/v1')&&target('POST',this.url));
        if(pair){seenResponses.add(this);result.then(body=>emit(pair,format==='json'?body:JSON.parse(body))).catch(()=>{});}
      }catch{}
      return result;
    };
  }
  const open=XMLHttpRequest.prototype.open, metadata=new WeakMap(), observed=new WeakSet();
  XMLHttpRequest.prototype.open=function(method,url){
    const result=Reflect.apply(open,this,arguments);
    try {
      metadata.delete(this);
      const pair=target(method,url);
      if(pair){
        metadata.set(this,pair);
        if(!observed.has(this)){
          observed.add(this);
          this.addEventListener('load',function(){
            try{
              const p=metadata.get(this);
              if(!p || this.status<200 || this.status>=300 || target(p===notificationList?'GET':'POST',this.responseURL)!==p)return;
              if(this.responseType==='json')emit(p,this.response);
              else if(!this.responseType||this.responseType==='text')emit(p,JSON.parse(this.responseText));
            }catch{}
          });
        }
      }
    }catch{}
    return result;
  };
})();
