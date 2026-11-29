// Shared by the extension worker and the local export page.
const Archive = (() => {
  let opening, migration;
  function db() {
    if (!opening) opening = new Promise((resolve, reject) => {
      const req = indexedDB.open('upwork-local-archive', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('events', { keyPath: 'sequence', autoIncrement: true });
        req.result.createObjectStore('snapshots', { keyPath: 'key' });
        req.result.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch(e => { opening = null; throw e; });
    return opening;
  }
  async function write(stores, run) {
    const tx = (await db()).transaction(stores, 'readwrite');
    return new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('Archive write aborted'));
      try { run(tx); } catch (e) { tx.abort(); reject(e); }
    });
  }
  function migrate() {
    if (!migration) migration = (async () => {
      const { inbox } = await chrome.storage.local.get('inbox');
      await write(['meta','events'], tx => {
        const meta = tx.objectStore('meta'), check = meta.get('inbox-v1');
        check.onsuccess = () => {
          if (check.result) return;
          const events = tx.objectStore('events');
          for (const job of Object.values(inbox?.jobs || {}))
            events.add({ type:'legacy-feed', at:job.last, jobId:job.id, job });
          meta.put(true,'inbox-v1');
        };
      });
    })().catch(e => { migration = null; throw e; });
    return migration;
  }
  const log = event => write(['events'], tx => tx.objectStore('events').add(event));
  async function detail(jobId, visitId, data) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)));
    const key = jobId + ':' + Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
    const at = Date.now();
    await write(['events','snapshots'], tx => {
      const store = tx.objectStore('snapshots'), req = store.getKey(key);
      req.onsuccess = () => {
        if (req.result === undefined) store.add({ key, jobId, firstCapturedAt:at, data });
      };
      tx.objectStore('events').add({ type:'detail', at, jobId, visitId, snapshotKey:key });
    });
  }
  return { db, migrate, log, detail };
})();
