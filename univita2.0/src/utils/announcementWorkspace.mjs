export const ROLES = [ ['instructor','Clinical Instructors'], ['admin','System Administrators'], ['hr_admin','HR Personnel'], ['security','Security Personnel'] ];
export const TYPES = [['info','General'],['warning','Warning'],['critical','Emergency']];
export const typeLabel = value => TYPES.find(([key])=>key===value)?.[1] || 'Unknown';
export const roleList = value => {
  try { const parsed = typeof value === 'string' ? JSON.parse(value) : value; return Array.isArray(parsed) ? parsed : []; } catch { return []; }
};
export const roleLabel = value => ROLES.find(([key])=>key===value)?.[1] || String(value);
const zone = 'Asia/Manila';
export function dateValue(raw, epoch) {
  if (epoch != null && epoch !== '' && Number.isFinite(Number(epoch))) return new Date(Number(epoch)*1000);
  if (!raw) return null;
  const value = String(raw);
  const d = new Date(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value) ? value.replace(' ','T')+'+08:00' : value);
  return Number.isFinite(d.getTime()) ? d : null;
}
export function displayTimestamp(raw, epoch) {
  const d = dateValue(raw, epoch); if (!d) return 'Not recorded';
  return new Intl.DateTimeFormat('en-US',{timeZone:zone,month:'short',day:'numeric',year:'numeric'}).format(d)+' · '+new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit',hour12:true}).format(d);
}
export function dateKey(raw, epoch) {
  const d = dateValue(raw,epoch); if(!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function announcementStatus(row, now=Date.now()) {
  if (Number(row.is_active)!==1) return row.withdrawn_at || row.withdrawn_epoch != null ? 'Withdrawn' : 'Inactive';
  const expiry = dateValue(row.expires_at,row.expires_epoch);
  return expiry && expiry.getTime()<=now ? 'Expired' : 'Active';
}
export function expiryEpoch(date,hour,minute,period,now=Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)|| !['AM','PM'].includes(period) || !/^\d{1,2}$/.test(String(hour)) || !/^\d{1,2}$/.test(String(minute)) || +hour<1 || +hour>12 || +minute<0 || +minute>59) return null;
  const h = (+hour%12)+(period==='PM'?12:0);
  const d = new Date(`${date}T${String(h).padStart(2,'0')}:${String(minute).padStart(2,'0')}:00+08:00`);
  if (!Number.isFinite(d.getTime()) || dateKey(d.toISOString())!==date || d.getTime()<=now || d.getTime()/1000>2147483647) return null;
  return d.getTime()/1000;
}
export function validateForm({title,message,severity,roles,expiryEnabled,date,hour,minute,period},now=Date.now()) {
  if (title.trim().length<3 || title.trim().length>200) return 'Title must contain 3–200 characters.';
  if (message.trim().length<10 || message.trim().length>2000) return 'Message must contain 10–2,000 characters.';
  if (!TYPES.some(([v])=>v===severity)) return 'Select an announcement type.';
  if (!roles.length || roles.some(r=>!ROLES.some(([v])=>v===r))) return 'Select at least one recipient role.';
  if (expiryEnabled && expiryEpoch(date,hour,minute,period,now)===null) return 'Enter a valid future expiration date and time.';
  return '';
}
export function filterRows(rows,{tab,type,search,start,end},now=Date.now()) {
  const q=search.trim().toLowerCase();
  return rows.filter(row=>{
    const status=announcementStatus(row,now), d=dateKey(row.sent_at,row.sent_epoch);
    return (tab==='active'?status==='Active':status!=='Active') && (type==='all'||row.severity===type) && (!q||`${row.title||''} ${row.message||''}`.toLowerCase().includes(q)) && (!start||d&&d>=start) && (!end||d&&d<=end);
  });
}
