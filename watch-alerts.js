// Real alerts run in the serial capture queue. A manual test never touches job receipts.
const WatchAlerts=(()=>{
  const prefix='watch-match:',icon='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAV0lEQVR4nO3WsQ0AIAgFUXZwIwdx/y10AhKEb4zmLqGFV1hobfR5cwwAAABPAryOA6L9CdhNCsgGAAAAADJABhHd6wLUASi/gQgusyv9JVMcLwFUAwDAAkYD+5UDLP7CAAAAAElFTkSuQmCC';
  const idPattern=/^~[a-z0-9]{1,64}$/i;
  function clicked(key){
    if(!key.startsWith(prefix)||!idPattern.test(key.slice(prefix.length)))return;
    chrome.tabs.create({url:'https://www.upwork.com/jobs/'+key.slice(prefix.length)}).catch(console.warn);
  }
  function listen(){
    const evt=chrome.notifications?.onClicked;
    if(evt&&!evt.hasListener(clicked))evt.addListener(clicked);
  }
  listen();
  chrome.permissions.onAdded.addListener(listen);
  async function desktop(key,title,message){
    if(!await chrome.permissions.contains({permissions:['notifications']})||!chrome.notifications)
      throw Error('Chrome notification permission is off. Use Test desktop alert to grant it.');
    if(await chrome.notifications.getPermissionLevel()!=='granted')
      throw Error('Chrome reports notifications are blocked. Check your notification settings.');
    const id=await chrome.notifications.create(key,{type:'basic',iconUrl:icon,title,message,priority:2,requireInteraction:true,silent:false});
    if(!id)throw Error('Chrome did not accept the notification.');
  }
  const record=error=>chrome.storage.local.set({[JobTracking.deliveryKey]:{at:Date.now(),error}});
  async function prepare(jobs,now){
    if(!jobs.length)return null;
    const cfg=await chrome.storage.local.get([JobTracking.alertsKey,JobTracking.key]),since=cfg[JobTracking.alertsKey];
    if(!(since>0))return null;
    const matches=JobTracking.matcher(cfg[JobTracking.key]);
    const fresh=[...new Map(jobs.filter(j=>idPattern.test(j.id)&&JobTracking.alertMatch(j,since,matches)).map(j=>[j.id,j])).values()];
    if(!fresh.length)return null;
    // Record the alert before requesting desktop delivery so the inbox works without OS permission.
    for(const j of fresh)j.watchAlertAt??=now;
    return {since,fresh};
  }
  return {prepare,test:()=>desktop('job-inbox:test','Job Inbox · Test alert','If you can see this on your desktop, job-match banners can reach your laptop.'),async notify(plan){
    if(!plan||(await chrome.storage.local.get('desktopEnabled')).desktopEnabled===false||!await chrome.permissions.contains({permissions:['notifications']}))return;
    const {since,fresh}=plan;
    const sent=await chrome.storage.local.get(fresh.map(j=>prefix+j.id));
    for(const j of fresh){
      const key=prefix+j.id;
      if(sent[key]||(await chrome.storage.local.get(JobTracking.alertsKey))[JobTracking.alertsKey]!==since)continue;
      // Reserve before delivery: a restart must not send the same alert twice.
      await chrome.storage.local.set({[key]:true});
      try{await desktop(key,'Job Inbox · New keyword match',j.title||'Open this job on Upwork.');}
      catch(e){await chrome.storage.local.remove(key);await record(e.message||'Desktop alert failed.');break;}
      await record('');
    }
  }};
})();
