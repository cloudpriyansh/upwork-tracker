const save = document.querySelector('#save'), statusLine = document.querySelector('#status');
const result = req => new Promise((ok,no) => {req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
const progress=document.querySelector('#progress'),last=document.querySelector('#last');
const backup=at=>{if(at)last.textContent='Last completed save: '+new Date(at).toLocaleString();};
chrome.storage.local.get('archiveSavedAt').then(v=>backup(v.archiveSavedAt));
save.onclick = async () => {
  save.disabled=true;statusLine.textContent='';
  let writer;
  try {
    const filename='upwork-archive-'+new Date().toISOString().slice(0,10)+'.jsonl', parts=[];
    if (window.showSaveFilePicker) {
      const file=await window.showSaveFilePicker({suggestedName:filename});
      writer=await file.createWritable();
    }
    const emit=rows=>{
      const chunk=rows.map(row=>JSON.stringify(row)+'\n').join('');
      return writer ? writer.write(chunk) : parts.push(chunk);
    };
    await Archive.migrate();
    const db=await Archive.db();
    const events=()=>db.transaction('events').objectStore('events');
    const end=(await result(events().openKeyCursor(null,'prev')))?.key || 0;
    const total=end?await result(events().count(IDBKeyRange.upperBound(end))):0;
    progress.max=total||1;progress.value=0;progress.hidden=false;
    await emit([{record:'manifest',schemaVersion:1,exportedAt:new Date().toISOString(),lastSequence:end}]);
    const seen=new Set();let after=0,count=0;
    while (after<end) {
      const batch=await result(events().getAll(IDBKeyRange.bound(after,end,true,false),50));
      if (!batch.length) throw Error('Archive changed during export');
      const keys=[...new Set(batch.map(e=>e.snapshotKey).filter(k=>k&&!seen.has(k)))];
      const store=db.transaction('snapshots').objectStore('snapshots');
      const snapshots=await Promise.all(keys.map(k=>result(store.get(k))));
      if (snapshots.some(s=>!s)) throw Error('Missing a referenced snapshot');
      keys.forEach(k=>seen.add(k));
      await emit([...snapshots.map(s=>({record:'snapshot',...s})),...batch.map(e=>({record:'event',...e}))]);
      count+=batch.length;after=batch.at(-1).sequence;
      progress.value=count;statusLine.textContent='Exporting '+count+' of '+total+' observations…';
    }
    if (writer) await writer.close();
    else {
      const url=URL.createObjectURL(new Blob(parts,{type:'application/x-ndjson'}));
      const a=document.createElement('a');a.href=url;a.download=filename;a.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    if(writer){const at=Date.now();backup(at);chrome.storage.local.set({archiveSavedAt:at}).catch(()=>{});}
    statusLine.textContent=(writer?'Saved ':'Download requested for ')+count+' observations and '+seen.size+' distinct job snapshots.';
  } catch(e) {
    if (writer) {try{await writer.abort();}catch{}}
    statusLine.textContent=e.name==='AbortError'?'Export canceled.':'Export failed: '+e.message;
  } finally {save.disabled=false;progress.hidden=true;}
};
