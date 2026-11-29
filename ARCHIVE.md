# Job archive: collect now, analyze later

Reload **Seven Day Job Inbox** (v1.8.0 or later) in `chrome://extensions`, then refresh any open Upwork tabs. Keep using the same extension folder and Chrome profile.

## What gets saved

- **Inbox:** jobs seen on either feed in the last seven days, based on when you last saw the card, not the job's posting date. Counts and filters still use this window.
- **Posting time:** when Upwork itself loads either recommendation feed, the extension matches returned publication dates to observed cards by job ID. The sort uses `publishedOn`, not `createdOn` or `renewedOn`. Hover over the posting time to see the exact API value in UTC. If the initial HTML or a cached visit has no matching response, the tracker uses a previously observed publication time, an exact page timestamp, or labels a relative estimate “Posted about.” It never requests a missing timestamp.
- **New:** opening a job or the inbox never clears a highlight. Use **Mark seen** beside a job, or **Mark all seen (N) · both feeds** to clear the current inbox's N new jobs regardless of filters. Jobs arriving after the click stay new. **Mark reviewed** is separate. Old cards still leave the seven-day view; their pending or manually cleared marker is remembered if they return. Reset inbox is an explicit reset. Upgrading keeps existing markers; it does not resurrect markers cleared by older versions.
- **Lifetime archive:** no automatic expiry. Every captured feed batch is timestamped. Opening a job records a visit; when the detail view renders, the extension saves its visible text and available metadata. Reopening the same job creates another visit, even if nothing changed. Changes within a visit, such as expanding older contracts, also produce observations.
- **Job details:** title, description, terms, skills, screening questions if displayed, job activity (proposals, interviews, invites, hires, last-viewed label), about the client, and visible client work history and feedback. The full captured text is kept alongside parsed fields so future analysis can recover details the parser didn't recognize.
- **Limits:** this watches the page or job drawer you open. It does not refresh, call private APIs, unhide fields, click through history pages, or read private messages. To include more client history, expand it while the job is open. A page that never rendered readable details can have an open event but no snapshot. Missing information means **unknown**, not zero.
- **Upgrade:** records still in the old inbox are copied once. Earlier deleted records, earlier versions, and visits from before the upgrade cannot be reconstructed.

## Reading the inbox

Best Matches and Most Recent show **ever opened** with a percentage if the same snapshot has a positive proposal total; otherwise they show the **Opened** stage or last proposal review time if available. Without any of these signals, no badge is shown. New jobs have a tinted card, a green stripe, and a **NEW** label, independent of proposal activity.

Inbox cards compare hires on this job with positions requested (not the client's lifetime hires or a count of remaining vacancies). The interviewed median is the median bid among interviewed applicants, not the overall median or the final contract price. Both use data already observed on the page or in its own responses. No missing value triggers a new request.

Open a job yourself, then return to **Job inbox → History** on either feed. The client activity selector shows counts for the current feed and inbox view. “No opens observed” requires at least one proposal and an explicit zero total opens. “Open data unavailable” includes jobs you have not inspected and jobs where Upwork did not return that metric. Both filters keep newest postings first.

Cards show the number and percentage of proposals ever opened. The expanded card separates activity on this job from the client's history across jobs, bid benchmarks, and the timestamps of the observations. For example, 95 ever opened out of 136 is about 70%, even if only 3 proposals are currently in the “opened” stage. Shortlisted and archived counts are not added to total opens. Hire rate uses **jobs with at least one hire / jobs posted**, not number of contracts. None of these numbers tells you whether the client opened *your* proposal or predicts that they will.

On a manual visit, the extension reads allowlisted metrics from the job-details and proposal-insights responses already returned to your browser. It never requests missing data. Available page counts are a fallback; old snapshots remain exportable, but pre-upgrade visits do not retrospectively acquire total-open counts. When observed counts change on a later visit, the card shows the net change versus the previous observation within seven days.

## Backup

The **Applied** badge requires an existing-proposal notice and a View Proposal link; **Can apply** requires a visible enabled Apply now control. No badge means the page did not establish either state. Proposal insights were observed on both an already-applied hourly job and an unapplied fixed-price job; availability on other listings may vary.

The expanded inbox card also previews up to five contracts captured from the client's visible history, with their status, period and billing when shown. The export keeps the full captured history, not just the preview.

On an open job, click **Expand for archive** under its title. This opens the available read-only activity panels, Jobs in progress, and shortened contract feedback currently loaded. It does not apply, save, click through pagination, or visit freelancer profiles. If Upwork has a button for another page of history, open that page yourself. **Archived locally** appears only after a successful write.

For analysis, `data.counts` contains exact displayed totals in the newer layout. `data.breakdowns.proposals` distinguishes opened, unopened, shortlisted and archived when expanded; invite and offer breakdowns are stored separately. These are aggregate counts, not whether the client opened *your* proposal. `data.bidBands`, `applicantStats` and `clientFields` contain displayed values; `contracts` contains one record per visible contract with status, period, billing and text. `historyTotal` is the number in Upwork's heading, not necessarily the number loaded. Older or simpler layouts may supply only `activityFields`/text; never convert missing counts into zero. Collapsing a section does not invalidate an earlier expanded observation; use the most recent **observed** value and its timestamp.

Open either feed → **Job inbox → Export archive → Save lifetime archive (.jsonl)**. This exports the entire archive, not just seven days. Back up periodically, especially before reinstalling Chrome or moving machines. Keep the file private: job descriptions, names, contract values, and feedback may be present.

Storage is local to this extension in this Chrome profile, not synced or backed up. **Reset inbox** only resets the visible shortlist. Uninstalling the extension, deleting its storage/profile, or losing the disk can erase the archive. A full disk can prevent new writes.

## How to analyze the export

JSONL has one JSON object per line. The first line is a manifest with the export time, schema version and final event sequence. For a new analysis, use the latest complete export; weekly exports overlap.

| Record | Meaning |
| --- | --- |
| event / legacy-feed | A surviving pre-upgrade feed card, with its original first/last seen times. Not a reconstructed visit. |
| event / feed | A timestamped batch. Expand the jobs array; use jobs[].id as the stable job ID and feed for its source. |
| event / feed-times | Publication metadata arrived after a feed card. Join by jobs[].id. This corrects posting time, not first-seen time, last-seen time or unread status. |
| event / open | One visit to a job. Count distinct visitId, not snapshots. |
| event / job-insights | Numeric/boolean/date summary from a first-party response for the open job. Join by jobId and visitId. kind is activity or client; values.opened is cumulative, values.stageOpened is the current stage and values.dataAt is Upwork's activity timestamp when available. at is the local observation time. No raw response, headers, or credentials. |
| event / mark-seen | The user explicitly cleared the listed jobIds, either one at a time or across both feeds (mode: one/all). |
| event / tracker-open | Legacy automatic acknowledgements before v1.8.0. These are not manual marks or visits to each job. |
| event / detail | An observation during that visit. Join snapshotKey to a snapshot record's key for the actual content. |
| snapshot | One distinct version per job and content hash. data.text is the fallback; data.activityFields, data.client, data.clientHistory and data.links are easier to inspect. |
| event / review or inbox-clear | Manual shortlist actions. Neither erases archive history. |

Event **at** values are Unix milliseconds; **sequence** breaks timestamp ties. For each **jobId**, compare its earliest and latest detail observations, including the dates you actually observed them. Treat proposal bands as ranges. Distinguish the client's other contracts from hires on this job. A changed “last viewed” label is not proof that the client opened your proposal.

Good first report after 1–2 months: group by feed, budget, payment verification and client hiring history; compare subsequent interviews/hires **only for jobs revisited**. Report how many jobs had follow-up observations and how long elapsed. Unopened or never-revisited jobs have unknown outcomes.
