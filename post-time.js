// Same local clock for feed cards, the preview drawer, and standalone jobs.
const JobPostTime=(()=>{
  const clock=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'});
  const parse=value=>/^\d{4}-\d\d-\d\dT\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/i.test(value)&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
  function native(label){
    const n=label?.matches('[datetime]')?label:label?.querySelector('[datetime]:not(.seven-day-post-time)');
    return parse(n?.getAttribute('datetime'));
  }
  function render(time,label,ms){
    if(!label||!Number.isFinite(ms)){time?.remove();return null;}
    if(!time){
      time=document.createElement('time');time.className='seven-day-post-time';
      time.title='Posted in your local time zone: '+clock.resolvedOptions().timeZone;
    }
    const iso=new Date(ms).toISOString();
    if(time.dateTime!==iso){time.dateTime=iso;time.textContent=' · '+clock.format(ms);}
    if(label.nextElementSibling!==time)label.after(time);
    return time;
  }
  return {parse,native,render};
})();
