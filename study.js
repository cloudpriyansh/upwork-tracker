const $=id=>document.getElementById(id),local=chrome.storage.local;
const time=t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const fields=['total','stageOpened','stageShortlisted','stageArchived','interviews','hires'];
const labels=['Proposals','Opened','Shortlist','Archived','Interviews','Hires'];
let selected=location.hash.slice(1),items=[],filter='all',rev=0,current='',dirty=false;
const due=j=>!j.next||j.next<=Date.now();
function changes(j){
  const list=[];
  fields.forEach((k,i)=>{
    const values=j.history.map(h=>h.counts[k]).filter(Number.isFinite);
    if(values.length>1&&values[0]!==values.at(-1))list.push(labels[i]+' '+values[0]+' → '+values.at(-1));
  });
  return list;
}
function render(){
  const predicates={all:()=>true,due,changed:j=>j.history.length>1&&j.history.some((h,i)=>i&&fields.some(k=>h.counts[k]!=null&&j.history.slice(0,i).some(p=>p.counts[k]!=null&&p.counts[k]!==h.counts[k])))};
  for(const [k,p] of Object.entries(predicates)){
    $(k).textContent=({all:'All',due:'Due for review',changed:'Activity changed'})[k]+' · '+items.filter(p).length;
    $(k).setAttribute('aria-pressed',filter===k);
  }
  const rows=items.filter(j=>predicates[filter](j)&&j.title.toLowerCase().includes($('search').value.trim().toLowerCase()));
  const j=rows.find(x=>x.id===selected)||(dirty&&items.find(x=>x.id===current))||rows[0];
  selected=j?.id||'';
  $('list').replaceChildren();
  if(!rows.length)$('list').textContent=items.length?'No matching jobs.':'Choose ☆ Study later on a job to start.';
  for(const item of rows){
    const b=document.createElement('button'),s=document.createElement('small');
    b.textContent=item.title;b.setAttribute('aria-pressed',selected===item.id);
    s.textContent=(due(item)?'Due now':'Next '+time(item.next))+' · '+item.history.length+' snapshots';
    b.append(s);b.onclick=()=>{if(item.id!==selected&&leave()){selected=item.id;render()}};$('list').append(b);
  }
  $('detail').hidden=!j;$('blank').hidden=!!j;
  if(!j){current='';dirty=false;$('status').textContent='';return}
  if(current!==selected){current=selected;$('notes').value=j.notes||'';$('status').textContent='';dirty=false;}
  $('title').textContent=j.title;
  $('meta').textContent=[j.budget,'Saved '+time(j.saved),j.checked?'Last checked '+time(j.checked):'Open job to check activity'].filter(Boolean).join(' · ');
  $('open').href='https://www.upwork.com/jobs/'+j.id;
  $('brief').textContent=j.description||'Open the job to capture the available brief.';
  $('changes').textContent=changes(j).join(' · ')||(j.history.length?'No net change observed':'No activity captured yet');
  $('history').replaceChildren();
  for(const h of [...j.history].reverse()){
    const row=$('history').insertRow();
    row.insertCell().textContent=time(h.at);
    for(const k of fields)row.insertCell().textContent=h.counts[k]??'—';
  }
}
function leave(){
  if(!dirty)return true;
  if(!confirm('Discard unsaved notes?'))return false;
  current='';dirty=false;return true;
}
async function load(){
  const n=++rev,{studyIds={}}=await local.get('studyIds'),ids=Object.keys(studyIds);
  const data=await local.get(ids.flatMap(id=>['study:'+id,'studyNotes:'+id,'studyNext:'+id]));
  if(n!==rev)return;
  items=ids.filter(id=>data['study:'+id]).map(id=>({...data['study:'+id],notes:data['studyNotes:'+id],next:data['studyNext:'+id]})).sort((a,b)=>b.saved-a.saved);
  render();
}
for(const k of ['all','due','changed'])$(k).onclick=()=>{if(leave()){filter=k;render()}};
$('search').oninput=()=>{if(leave())render();else $('search').value=''};
$('notes').oninput=()=>{dirty=true;$('status').textContent='Unsaved notes'};
window.onbeforeunload=e=>{if(dirty)e.preventDefault()};
async function save(review){
  const id=selected,note=$('notes').value;
  try{
    const data={['studyNotes:'+id]:note};
    if(review)data['studyNext:'+id]=Date.now()+Number($('delay').value)*86400000;
    await local.set(data);
    if(id===selected&&note===$('notes').value){dirty=false;$('status').textContent=review?'Next review scheduled.':'Notes saved locally.'}
    await load();
  }catch{$('status').textContent='Could not save. Please retry.'}
}
$('save').onclick=()=>save(false);$('review').onclick=()=>save(true);
$('remove').onclick=async()=>{
  if(!confirm('Remove this study entry, notes and timeline? The original job archive stays intact.'))return;
  const id=selected;
  const r=await chrome.runtime.sendMessage({type:'study-save',id,remove:true});
  if(!r?.ok)$('status').textContent='Could not remove job.';
};
chrome.storage.onChanged.addListener((c,area)=>{if(area==='local'&&Object.keys(c).some(k=>k==='studyIds'||k.startsWith('study:')))load()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
load();
