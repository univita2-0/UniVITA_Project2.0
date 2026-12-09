import React from 'react';

// Keep the API value HH:mm, but always render a 12-hour control.
export default function SchedulingTimeInput({value, onChange, name, label='Time', className='', required=false, disabled=false}) {
  const parsed = /^([01]\d|2[0-3]):([0-5]\d)/.exec(String(value || ''));
  const hour = parsed ? Number(parsed[1]) : 8;
  const minute = parsed ? parsed[2] : '00';
  const period = hour >= 12 ? 'PM' : 'AM';
  const change = (h,m,p) => {
    const hh = Number(h)%12 + (p==='PM'?12:0);
    onChange({target:{name,value:`${String(hh).padStart(2,'0')}:${m}`}});
  };
  return <div className="uv-schedule-time" role="group" aria-label={label}>
    <select className={className} aria-label={`${label} hour`} value={parsed?String(hour%12||12):''} required={required} disabled={disabled} onChange={e=>e.target.value?change(e.target.value,minute,period):onChange({target:{name,value:''}})}>
      <option value="">Hour</option>{Array.from({length:12},(_,i)=>i+1).map(h=><option key={h} value={h}>{h}</option>)}
    </select>
    <select className={className} aria-label={`${label} minute`} value={minute} disabled={disabled||!parsed} onChange={e=>change(hour%12||12,e.target.value,period)}>{Array.from({length:60},(_,i)=>String(i).padStart(2,'0')).map(m=><option key={m}>{m}</option>)}</select>
    <select className={className} aria-label={`${label} period`} value={period} disabled={disabled||!parsed} onChange={e=>change(hour%12||12,minute,e.target.value)}><option>AM</option><option>PM</option></select>
  </div>;
}
