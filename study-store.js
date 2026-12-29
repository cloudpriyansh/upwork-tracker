const StudyStore=(()=>{
  const key=id=>'study:'+id;
  async function save(id,item,entry,data){
    const brief=data?.text?.split(/\nSummary\s*\n/i)[1]?.split(/\n(?:Skills and Expertise|Project Type|Activity on this job|About the client|Less than 30 hrs)/i)[0];
    if(brief?.trim()&&brief.trim().length>=(item.description?.length||0))item.description=brief.trim().slice(0,16000);
    const now=Date.now();
    const counts={};
    for(const field of ['total','stageOpened','stageShortlisted','stageArchived','interviews','hires']){
      const source=[entry?.visible,entry?.activity].filter(x=>Number.isFinite(x?.values[field])).sort((a,b)=>b.at-a.at)[0];
      if(source)counts[field]=source.values[field];
    }
    const history=item.history,prev=history.at(-1);
    if(Object.keys(counts).length&&JSON.stringify(prev?.counts)!==JSON.stringify(counts))
      history.push({at:Math.max(entry?.visible?.at||0,entry?.activity?.at||0)||now,counts});
    if(history.length>100)history.splice(1,history.length-100);
    if(data)item.checked=now;
    else if(!item.checked&&entry?.visible?.at)item.checked=entry.visible.at;
    await chrome.storage.local.set({[key(id)]:item});
  }
  async function observe(id,entry,data){
    const k=key(id),item=(await chrome.storage.local.get(k))[k];
    if(item)await save(id,item,entry,data);
  }
  async function change({id,title,description,remove}){
    const k=key(id),{studyIds={}}=await chrome.storage.local.get('studyIds');
    if(remove){
      delete studyIds[id];await chrome.storage.local.set({studyIds});
      await chrome.storage.local.remove([k,'studyNotes:'+id,'studyNext:'+id]);return;
    }
    if(studyIds[id])return;
    const now=Date.now(),inbox=await readInbox(now),j=inbox.jobs[id];
    const item={id,title:j?.title||title,description:description||j?.description||'',budget:j?.budget,skills:j?.skills,saved:now,history:[]};
    await save(id,item,inbox.insights[id]);
    studyIds[id]=now;await chrome.storage.local.set({studyIds});
  }
  return {observe,change};
})();
