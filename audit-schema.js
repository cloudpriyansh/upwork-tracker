const ApiReview=(()=>{
  const origins=new Set(['https://www.upwork.com','https://upwork.com','https://api.upwork.com']);
  const segments=new Set('api ab nx graphql gql notifications notification notify events alerts unread count counts list feed feeds recommendations best-matches most-recent find-work job jobs job-details proposals insights activity openings search batch preferences seen read status'.split(' '));
  const keys=new Set(('data errors result results items list records entries nodes edges node response payload metadata meta pageInfo paging pagination total totalCount count unread unreadCount unreadNotificationsCount readCount hasMore hasNextPage cursor nextCursor nextPage offset limit notifications notification notificationId notificationType notificationList notificationsFeed notificationsCount event eventType type category isRead read isSeen seen isUnread archived readAt seenAt createdAt receivedAt updatedAt timestamp deliveryTime id uid ciphertext title subject text body message description link url target action actions attributes params parameters content template templateId renderedText createdOn publishedOn renewedOn proposalReviewedAt bestMatchRecommendationsFeed mostRecentRecommendationsFeed client jobAuthDetails opening job info buyer clientActivity lastBuyerActivity applicantsBidsStats proposalsInsightsV2 proposalsExclusiveStats freelancersToHire numberOfPositionsToHire proposalsCount proposalsOpened proposalsShortlisted proposalsArchived opened unopened shortlisted archived interviewCount invitesSent offersCount hiresCount lastClientViewTs lastDataTs medianBid interviewingMedian shortlistedMedian isPaymentMethodVerified jobs stats feedbackCount score totalAssignments totalJobsWithHires').split(' '));
  const containers=new Set('data result results items list records entries nodes edges node response payload metadata meta pageInfo paging pagination notifications notification notificationList notificationsFeed event bestMatchRecommendationsFeed mostRecentRecommendationsFeed client jobAuthDetails opening job info buyer clientActivity applicantsBidsStats proposalsInsightsV2 proposalsExclusiveStats jobs stats'.split(' '));
  for(const s of ['notification-feed','users','setRead'])segments.add(s);
  for(const k of ['created','readTimestamp','deletedTimestamp','threadId','authorId','userId','locale','notificationText'])keys.add(k);
  const jobs=/recommendationsfeed|job|opening/i,notifications=/notif|alert/i,proposals=/proposal|appl(y|icant)|insight/i;
  function identify(entry){
    let u;try{u=new URL(entry.request.url);}catch{return;}
    if(!origins.has(u.origin))return;
    const path=u.pathname,alias=u.searchParams.get('alias')||u.searchParams.get('operationName')||'';
    const mime=entry.response.content?.mimeType||'',type=entry._resourceType;
    if(!/\/(api|graphql|gql)(\/|$)/i.test(path)&&!(type==='xhr'||type==='fetch'||/\bjson\b/i.test(mime)))return;
    if(/\.(?:js|map|json|css|svg|png|woff2?)$/i.test(path)&&!path.includes('/api/'))return;
    const parts=path.split('/').filter(Boolean);
    const endpoint='/'+parts.slice(0,8).map(p=>segments.has(p)||/^v\d{1,2}$/.test(p)?p:':other').join('/');
    const named=/\/(graphql|gql)(?:\/|$)/i.test(path)&&/^[a-z][a-zA-Z0-9_.-]{0,95}$/.test(alias)&&!/[a-f0-9]{12}|\d{6}/i.test(alias)&&
      /^(?:gql[-.]|get[A-Z]|fetch[A-Z])|job|notification|proposal|feed|insight|invite|invitation|hire/i.test(alias);
    const op=named?alias:'',hint=path+' '+op;
    const category=notifications.test(hint)?'Notifications':proposals.test(hint)?'Proposals':jobs.test(hint)?'Jobs':'Other';
    const privateArea=/message|rooms?|conversations?|payment|billing|wallet|oauth|session|credential|token|password|identity|security|login|finance|profile|auth(?!(?:-job-details))/i.test(hint);
    const name=op||endpoint;
    const method=/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(entry.request.method)?entry.request.method:'OTHER';
    return {category,method,operation:name,endpoint,inspect:category!=='Other'&&!privateArea&&/json/i.test(mime)};
  }
  function shape(json){
    const fields=new Set(),counts=Object.create(null);let remaining=1300;
    const walk=(value,path,depth)=>{
      if(--remaining<0||depth>9||fields.size>=180)return;
      const type=value===null?'null':Array.isArray(value)?'array':typeof value;
      fields.add(path+': '+type);
      if(type==='array'){
        counts[path]=Math.max(counts[path]||0,value.length);
        for(const item of value.slice(0,3))walk(item,path+'[]',depth+1);
      }else if(type==='object'){
        for(const k of Object.keys(value).slice(0,160)){
          if(!keys.has(k)){
            // An unknown wrapper may contain a standard data envelope. Never export dynamic keys.
            if((path==='$.data'||path==='$')&&value[k]&&typeof value[k]==='object')walk(value[k],path+'.*',depth+1);
            continue;
          }
          const v=value[k],p=path+'.'+k;
          if(v===null||typeof v!=='object'||containers.has(k))walk(v,p,depth+1);
          else fields.add(p+': '+(Array.isArray(v)?'array':'object'));
          if((/^(unreadCount|unreadNotificationsCount|readCount|totalCount)$/.test(k)||(path==='$'&&Array.isArray(value.notifications)&&['total','unread'].includes(k)))&&Number.isSafeInteger(v)&&v>=0&&v<1e7)counts[p]=v;
        }
      }
    };
    walk(json,'$',0);return {fields:[...fields].sort(),counts};
  }
  return {origins,identify,shape};
})();
