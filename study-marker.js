const StudyMarker=(()=>{
  let ids={},version=0;
  const buttons=new Set();
  function paint(b){
    const saved=!!ids[b.dataset.study];
    b.textContent=saved?'★ Studying':'☆ Study later';
    b.title=saved?'Open this job in Study list':'Save locally for review';
    b.style.background=saved?'#ffedb7':'#f5f2ff';
    b.style.color=saved?'#704500':'#51349a';
  }
  function update(next){
    ids=next||{};
    for(const ref of buttons){const b=ref.deref();if(b?.isConnected)paint(b);else buttons.delete(ref);}
    if(typeof feedBadges!=='undefined')feedBadges.refresh();
    for(const label of labels)if(label.isConnected)label.textContent='Study ('+Object.keys(ids).length+')';else labels.delete(label);
  }
  const labels=new Set();
  chrome.storage.onChanged.addListener((c,area)=>{if(area==='local'&&c.studyIds){version++;update(c.studyIds.newValue);}});
  chrome.storage.local.get('studyIds').then(r=>{if(!version)update(r.studyIds);});
  function button(id,title,brief){
    const b=document.createElement('button');b.type='button';b.dataset.study=id;
    b.style.cssText='position:relative;z-index:2;cursor:pointer;border:1px solid #8e7ab65c;border-radius:20px;padding:3px 10px;font:600 12px/1.5 system-ui;white-space:nowrap';
    for(const event of ['mousedown','pointerdown'])b.addEventListener(event,e=>e.stopPropagation());
    b.onclick=async e=>{
      e.stopPropagation();e.preventDefault();if(!e.isTrusted||b.disabled)return;
      b.disabled=true;
      try{
        const reply=await chrome.runtime.sendMessage(ids[id]?{type:'study-open',id}:{type:'study-save',id,title,description:brief?.()});
        if(!reply?.ok)throw Error();
      }catch{b.textContent='Retry study';}finally{b.disabled=false;}
    };
    if(buttons.size>150)for(const old of buttons)if(!old.deref())buttons.delete(old);
    buttons.add(new WeakRef(b));paint(b);return b;
  }
  function link(){
    const b=document.createElement('button');b.type='button';b.textContent='Study ('+Object.keys(ids).length+')';
    labels.add(b);b.onclick=()=>chrome.runtime.sendMessage({type:'study-open'});return b;
  }
  return {button,link};
})();
