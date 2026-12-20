(()=>{
  const $=id=>document.getElementById(id);
  const node=(tag,s)=>Object.assign(document.createElement(tag),{textContent:s});
  const fmt=t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  let inbox,terms=[],onlyMatches=false,limit=20,visibleIds=[],busy=false,dirty=false,rev=0,alertsSince=0,changingAlerts=false,lastDelivery;
  function render(){
    const now=Date.now(),jobs=JobTracking.unread(inbox,now),source=$('feed').value,match=JobTracking.matcher(terms);
    const scoped=jobs.filter(j=>!source||j.sources?.includes(source)),hits=scoped.filter(match);
    const alerted=jobs.filter(j=>JobTracking.alertMatch(j,alertsSince,match)),banner=$('match-banner');
    banner.hidden=!alerted.length;banner.textContent=alerted.length+' new keyword match'+(alerted.length===1?'':'es')+' · View matches';
    const rows=(onlyMatches?hits:scoped).sort((a,b)=>(b.postedAt||0)-(a.postedAt||0)||b.first-a.first||a.id.localeCompare(b.id));
    const page=rows.slice(0,limit);visibleIds=page.map(j=>j.id);
    $('total').textContent=jobs.length;
    $('job-label').textContent=jobs.length===1?'new job':'new jobs';
    $('all').textContent='All new ('+scoped.length+')';$('matches').textContent='Watch matches ('+hits.length+')';
    $('all').setAttribute('aria-pressed',!onlyMatches);$('matches').setAttribute('aria-pressed',onlyMatches);
    $('shown').textContent=page.length+' of '+rows.length+' shown';$('mark').disabled=busy||!page.length;
    $('more').hidden=page.length>=rows.length;
    const list=$('list'),scroll=list.scrollTop,active=document.activeElement;
    const focused=active.closest('article'),index=[...list.children].indexOf(focused);
    list.replaceChildren();
    if(!page.length){const msg=node('p',onlyMatches&&!terms.length?'Add watch keywords above to track matching jobs.':jobs.length?'No new jobs match this filter.':'No new jobs. Open Best Matches or Most Recent to check your feeds.');msg.className='empty';list.append(msg);
      if(!jobs.length&&!onlyMatches){
        msg.textContent='Open a feed to check for new jobs. No automatic refresh.';
        msg.append(node('br',''));
        for(const [key,label] of Object.entries(JobTracking.labels)){
          const link=node('a',label+' ↗');link.href='https://www.upwork.com/nx/find-work/'+key;
          link.target='_blank';link.rel='noopener noreferrer';msg.append(link);
        }
      }}
    for(const j of page){
      const row=node('article',''),info=node('div',''),link=node('a',j.title||'Untitled job');
      if(JobTracking.alertMatch(j,alertsSince,match))row.className='watch-hit';
      if(/^~[a-z0-9]+$/i.test(j.id)){link.href='https://www.upwork.com/jobs/'+j.id;link.target='_blank';link.rel='noopener noreferrer';}
      const feeds=(j.sources||[]).map(v=>JobTracking.labels[v]).filter(Boolean).join(' + ');
      info.append(link,node('p',[feeds,j.postedAt?(j.exactPostedAt?'Posted ':'Posted about ')+fmt(j.postedAt):null,j.verified?'Payment verified':null].filter(Boolean).join(' · ')));
      const b=node('button','Mark seen');b.disabled=busy;b.setAttribute('aria-label','Mark seen: '+(j.title||'job'));b.onclick=()=>mark([j.id],'one');
      row.dataset.id=j.id;row.append(info,b);list.append(row);
    }
    list.scrollTop=scroll;
    if(index>=0){
      const row=[...list.children].find(n=>n.dataset.id===focused.dataset.id)||list.children[Math.min(index,page.length-1)];
      (row?.querySelector(active.tagName==='BUTTON'&&!busy?'button':'a')||$('all')).focus({preventScroll:true});
    }
    $('visits').replaceChildren(...Object.entries(JobTracking.labels).map(([key,label])=>{
      const p=node('p',''),a=node('a',label);a.href='https://www.upwork.com/nx/find-work/'+key;a.target='_blank';a.rel='noopener noreferrer';
      const at=inbox?.feeds?.[key];p.append(a,node('br',''),at&&at>now-JobTracking.week?fmt(at):'No visit in 7 days');return p;
    }));
    if(!dirty)$('terms').value=terms.join(', ');
    if(!changingAlerts){$('alerts').checked=!!alertsSince;$('alerts').disabled=!alertsSince&&!terms.length;}
    $('last-delivery').textContent=lastDelivery?.at?'Last job alert · '+fmt(lastDelivery.at)+': '+(lastDelivery.error||'accepted by Chrome.'):'';
  }
  async function mark(ids,mode){
    if(busy||!ids.length)return;
    busy=true;render();
    try{const r=await chrome.runtime.sendMessage({type:'mark-seen',ids,mode});if(!Array.isArray(r?.acknowledged))throw Error();
      $('status').textContent=r.acknowledged.length+' marked seen.';await refresh();
    }catch{$('status').textContent='Could not mark seen. Please retry.';}
    finally{busy=false;render();}
  }
  async function refresh(){
    const v=++rev,data=await chrome.storage.local.get(['inbox',JobTracking.key,JobTracking.alertsKey,JobTracking.deliveryKey]);if(v!==rev)return;
    inbox=data.inbox;terms=JobTracking.terms(data[JobTracking.key]);alertsSince=data[JobTracking.alertsKey]||0;lastDelivery=data[JobTracking.deliveryKey];render();desktopStatus();
  }
  function reload(){refresh().catch(()=>{$('status').textContent='Could not read local tracking data.';});}
  $('all').onclick=()=>{onlyMatches=false;limit=20;render();};$('matches').onclick=()=>{onlyMatches=true;limit=20;render();};
  $('match-banner').onclick=()=>{$('feed').value='';$('matches').click();};
  $('feed').onchange=()=>{limit=20;render();};$('more').onclick=()=>{limit+=20;render();};$('mark').onclick=()=>mark([...visibleIds],'all');
  $('terms').oninput=()=>{dirty=true;};
  $('form').onsubmit=async e=>{e.preventDefault();
    const raw=$('terms').value.split(',').map(t=>t.trim()).filter(Boolean);
    if(raw.some(t=>t.length>48)||raw.length>20){$('status').textContent='Use up to 20 terms, each 48 characters or fewer.';return;}
    const value=JobTracking.terms(raw);
    try{const cfg={[JobTracking.key]:value};if(alertsSince&&JSON.stringify(terms)!==JSON.stringify(value))cfg[JobTracking.alertsKey]=value.length?Date.now():0;
      await chrome.storage.local.set(cfg);terms=value;dirty=false;onlyMatches=true;limit=20;await refresh();$('status').textContent='Watch keywords saved on this device.';}
    catch{$('status').textContent='Could not save keywords.';}
  };
  async function desktopStatus(){
    const granted=await chrome.permissions.contains({permissions:['notifications']});
    const enabled=(await chrome.storage.local.get('desktopEnabled')).desktopEnabled??granted;
    $('desktop').disabled=!alertsSince;
    $('desktop').checked=!!alertsSince&&enabled&&granted;
    $('permission').textContent=!granted?'Chrome permission off':await chrome.notifications?.getPermissionLevel()==='granted'?'Chrome permission granted':'Chrome notifications blocked';
  }
  $('desktop').onchange=async e=>{
    const b=e.currentTarget;b.disabled=true;
    try{
      const enabled=b.checked&&await chrome.permissions.request({permissions:['notifications']});
      await chrome.storage.local.set({desktopEnabled:enabled});
    }catch(err){$('status').textContent=err.message;}
    finally{desktopStatus();}
  };
  $('alerts').onchange=async e=>{
    const enable=e.target.checked;changingAlerts=true;e.target.disabled=true;
    try{
      const granted=enable&&await chrome.permissions.contains({permissions:['notifications']})&&(await chrome.storage.local.get('desktopEnabled')).desktopEnabled!==false;
      await chrome.storage.local.set({[JobTracking.alertsKey]:enable?Date.now():0});
      $('test-result').textContent=enable?(granted?'Alerts on. Use Test desktop alert to check your laptop.':'Inbox highlights on.'):'Keyword alerts off.';
    }catch(err){$('status').textContent=err.message||'Could not change keyword alerts.';}
    finally{changingAlerts=false;reload();}
  };
  $('test-alert').onclick=async e=>{
    const b=e.currentTarget;b.disabled=true;
    try{
      if(!await chrome.permissions.contains({permissions:['notifications']})&&(await chrome.storage.local.get('desktopEnabled')).desktopEnabled==null)await chrome.storage.local.set({desktopEnabled:false});
      if(!await chrome.permissions.request({permissions:['notifications']}))throw Error('Chrome notification permission was not granted.');
      const r=await chrome.runtime.sendMessage({type:'test-watch-alert'});
      if(!r?.ok)throw Error(r?.error||'The extension could not send the test. Reload it and retry.');
      $('test-result').textContent='Test accepted by Chrome. If nothing appeared on your desktop, check the notification settings below.';
    }catch(err){$('test-result').textContent=err.message||'Test failed.';}
    finally{b.disabled=false;desktopStatus();}
  };
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&('inbox' in changes||JobTracking.key in changes||JobTracking.alertsKey in changes||JobTracking.deliveryKey in changes))reload();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)reload();});
  if(location.hash==='#keywords'){$('settings').open=true;$('terms').focus();}
  chrome.runtime.sendMessage({type:'tracker-open'}).catch(()=>{});reload();
})();
