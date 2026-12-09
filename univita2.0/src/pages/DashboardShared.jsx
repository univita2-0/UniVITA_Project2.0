import { LoadingPanel, LoadError } from '../components/WorkspaceLoading';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { RefreshCw, ChevronLeft, ChevronRight, AlertCircle } from 'lucide-react';
import { API_BASE, fetchRecentActivity, fetchC12WebRecovery } from '../api';
import { groupLeave, uniqueRows, statusOf } from '../utils/employeeRequests';
import './RoleDashboard.css';

export const norm = value => String(value ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ');
export const flag = value => value === true || value === 1 || value === '1';
export const show = value => value == null ? '—' : value;
// Bare SQL date/time strings are Philippine wall times in the reviewed sources.
export function parseStamp(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const s = String(value).trim();
  const bare = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/);
  const d = new Date(bare ? `${bare[1]}T${bare[2]}+08:00` : s);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function phDate(value = new Date()) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = parseStamp(value);
  return d ? new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(d) : '';
}
export const shiftDate = (day, amount) => new Date(Date.parse(`${day}T00:00:00Z`) + amount*86400000).toISOString().slice(0,10);
export function timeLabel(value) {
  const d = parseStamp(value);
  return d ? d.toLocaleTimeString('en-US',{timeZone:'Asia/Manila',hour:'numeric',minute:'2-digit',hour12:true}) : '—';
}
export const sumKnown = values => values.some(v => v == null) ? null : values.reduce((a,b)=>a+b,0);
export const lengthOf = rows => rows == null ? null : rows.length;
export const count = (rows, predicate) => rows == null ? null : rows.filter(predicate).length;
export const auth = () => ({headers:{Authorization:`Bearer ${localStorage.getItem('auth_token')}`},timeout:20000});
export async function getRows(path, params) {
  const {data} = await axios.get(`${API_BASE}${path}`, {...auth(),params});
  if (!Array.isArray(data)) throw new Error('Unexpected response');
  return data;
}
export async function collect(sources) {
  const keys = Object.keys(sources);
  const result = await Promise.allSettled(keys.map(k => Promise.resolve().then(sources[k])));
  return Object.fromEntries(keys.map((k,i)=>[k,result[i].status === 'fulfilled' ? result[i].value : null]));
}
export async function activityRows() {
  const result = await fetchRecentActivity(100);
  if (!result?.success || !Array.isArray(result.data)) throw new Error('Activity unavailable');
  return result.data;
}
export const attendanceRows = day => getRows('/attendance-report',{date:day});
export async function requestSummary() {
  const data = await collect({
    leave:async()=>groupLeave(await getRows('/leave-requests/all')),
    correction:async()=>uniqueRows(await getRows('/attendance/corrections/all')),
    appeal:async()=>uniqueRows((await Promise.all([getRows('/attendance-appeals/pending'),getRows('/attendance-appeals/history')])).flat()),
    overtime:async()=>uniqueRows(await getRows('/overtime-requests/all'))
  });
  const definitions = [['leave','Leave Requests','leave-management'],['correction','Corrections','attendance-correction'],['appeal','Appeals','attendance-appeals'],['overtime','Overtime Requests','overtime-requests']];
  return {leaves:data.leave, tasks:definitions.map(([key,label,route])=>({label,route,value:count(data[key],r=>statusOf(r.status)==='pending')}))};
}
export const employmentActive = r => norm(r.employment_status)==='active' && !['deleted','archived'].includes(norm(r.account_status ?? r.status));
export function leaveToday(grouped, day, employees) {
  if (grouped == null || employees == null) return null;
  const ids = new Map();
  employees.filter(employmentActive).forEach(r=>{if(r.id!=null)ids.set(String(r.id),String(r.employee_id??r.id));if(r.employee_id!=null)ids.set(String(r.employee_id),String(r.employee_id));});
  const people = new Set();
  grouped.filter(r=>statusOf(r.status)==='approved' && r.start_date<=day && r.end_date>=day).forEach(r=>{
    const id=ids.get(String(r.employee_id||r.user_id||'')); if(id)people.add(id);
  });
  return people.size;
}
export function attendanceSummary(rows) {
  if (rows == null) return null;
  const seen = new Set(); const result={present:0,late:0,absent:0,other:0,total:0};
  rows.forEach(r=>{
    const key = r.schedule_id == null ? null : String(r.schedule_id);
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    const s=norm(r.status);result.total++;
    if(['present','completed'].includes(s))result.present++;
    else if(s==='late')result.late++;
    else if(['absent','missed','missed schedule'].includes(s))result.absent++;
    else result.other++;
  });
  const classified=result.present+result.late+result.absent;
  return {...result,classified,rate:classified?Math.round((result.present+result.late)/classified*100):null};
}
export async function recoveryCount(day) {
  const r=await fetchC12WebRecovery(shiftDate(day,-6),day);
  if(!r?.success || !Array.isArray(r.data))throw new Error('Recovery unavailable');
  return r.data.filter(x=>norm(x.status)==='missing clock out').length;
}
export function visitSummary(rows) {
  if(rows==null)return null;
  const unique=[...new Map(rows.map((r,i)=>[r.id==null?`row-${i}`:String(r.id),r])).values()];
  const result={approved:0,awaiting:0,active:[],completed:0,noShow:0,pending:0,rejected:0,other:0,total:unique.length};
  unique.forEach(r=>{
    const s=norm(r.status);
    if(s==='approved')result.approved++;
    if(s==='rejected')result.rejected++;
    else if(flag(r.no_show))result.noShow++;
    else if(flag(r.returned))result.completed++;
    else if(flag(r.arrived))result.active.push(r);
    else if(s==='approved')result.awaiting++;
    else if(s==='pending')result.pending++;
    else result.other++;
  });
  return result;
}
export function equipmentSummary(tags,scanners,now=Date.now()) {
  const distinct=(rows,key)=>rows==null?null:[...new Map(rows.map((r,i)=>[String(r[key]??r.id??`row-${i}`),r])).values()];
  const ts=distinct(tags,'ble_id'),ss=distinct(scanners,'scanner_id');
  const alerts=[];
  ts?.forEach(t=>{const battery=Number(t.battery_level);if(Number.isFinite(battery)&&battery>0&&battery<2600)alerts.push({label:'Low Tag Battery',detail:t.label||'Unlabelled tag',route:'manage-ble'});});
  const states=ss?.map(s=>{
    const last=parseStamp(s.last_ping),age=last?(now-last.getTime())/60000:null;
    const state=norm(s.status)==='offline'||(age!=null&&age>5)?'offline':age!=null&&age>=0&&norm(s.status)==='online'?'online':'unknown';
    if(state==='offline')alerts.push({label:'Scanner Offline',detail:s.assigned_room||'Unassigned location',route:'manage-scanners'});
    return state;
  });
  return {available:count(ts,t=>norm(t.current_status)==='available'),inUse:count(ts,t=>norm(t.current_status)==='in use'),online:states?states.filter(x=>x==='online').length:null,offline:states?states.filter(x=>x==='offline').length:null,unknown:states?states.filter(x=>x==='unknown').length:null,alerts,complete:ts!==null&&ss!==null};
}
// Use existing authorized recruitment endpoints, limiting parallel calls.
async function batchMap(items,fn) {
  const result=[];
  for(let i=0;i<items.length;i+=5)result.push(...await Promise.allSettled(items.slice(i,i+5).map(fn)));
  return result;
}
export async function recruitmentSummary(day) {
  const jobs=uniqueRows(await getRows('/jobs'));
  const applications=await batchMap(jobs,j=>getRows(`/jobs/${encodeURIComponent(j.id)}/applicants`));
  if(applications.some(r=>r.status==='rejected'))return {newApplications:null,interviews:null};
  const applicants=uniqueRows(applications.flatMap(r=>r.value));
  const shortlisted=applicants.filter(a=>norm(a.status)==='shortlisted');
  const interviews=await batchMap(shortlisted,async a=>{
    const {data}=await axios.get(`${API_BASE}/recruitment/interviews/applicant/${encodeURIComponent(a.id)}`,auth());
    if(!data?.success)throw new Error('Interview unavailable');return data.interview;
  });
  return {newApplications:applicants.filter(a=>norm(a.status)==='new').length,interviews:interviews.some(r=>r.status==='rejected')?null:interviews.filter(r=>r.value&&norm(r.value.status)==='scheduled'&&r.value.interview_date>=day&&r.value.interview_date<=shiftDate(day,6)).length};
}
export function useOverview(loader,autoRefresh=false) {
  const [data,setData]=useState(null),[busy,setBusy]=useState(true),[updated,setUpdated]=useState(null),[failed,setFailed]=useState(false);
  const mounted=useRef(false),running=useRef(false);
  const refresh=useCallback(async()=>{
    if(running.current)return;running.current=true;setBusy(true);
    try{const next=await loader(phDate());if(mounted.current){setData(next);setUpdated(new Date());setFailed(false);}}
    catch(e){console.error('Overview refresh failed:',e);if(mounted.current){setFailed(true);}}
    finally{running.current=false;if(mounted.current)setBusy(false);}
  },[loader]);
  useEffect(()=>{mounted.current=true;refresh();const timer=autoRefresh?setInterval(()=>{if(document.visibilityState!=='hidden')refresh();},30000):null;return()=>{mounted.current=false;if(timer)clearInterval(timer);};},[refresh,autoRefresh]);
  return {data,busy,updated,failed,refresh};
}
export function Shell({state,role,description,children,warning=false,auto=false}) {
  const {data,busy,updated,refresh,failed}=state;
  return <main className="uv-dash" aria-label={`${role} overview`}>
    <header className="uv-dash-toolbar"><p>{description}</p><div><span className="uv-dash-muted">{auto?'Auto refresh · ':''}Updated {timeLabel(updated)}</span><button type="button" className="uv-dash-button" disabled={busy} onClick={refresh}><RefreshCw size={15} className={busy?'uv-dash-spin':''}/>{busy?'Refreshing…':'Refresh'}</button></div></header>
    {!data?(failed?<LoadError message="Unable to load overview." onRetry={refresh}/>:<LoadingPanel label="Loading overview"/>):<>{failed&&<div className="uv-dash-warning" role="alert">Refresh failed. Showing previously loaded data.</div>}{warning&&<div className="uv-dash-warning" role="status"><AlertCircle size={15}/>Some information is unavailable.</div>}{children}</>}
  </main>;
}
export function Metrics({items,navigate}) {
  return <section className="uv-dash-metrics" aria-label="Summary">{items.map(({label,value,route,icon:Icon})=><div className="uv-dash-metric" key={label}><div className="uv-dash-metric-label"><span>{label}</span>{Icon&&<Icon size={16} aria-hidden="true"/>}</div><strong title={value==null?'Not available':undefined}>{show(value)}</strong>{route&&<button type="button" className="uv-dash-link" onClick={()=>navigate(route)}>View <ChevronRight size={13}/></button>}</div>)}</section>;
}
export function Panel({title,aside,children,action}) {
  return <section className="uv-dash-card"><header className="uv-dash-panel-header"><h2>{title}</h2>{aside!=null&&<span className="uv-dash-muted">{aside}</span>}</header>{children}{action&&<footer className="uv-dash-panel-footer">{action}</footer>}</section>;
}
export function LinkButton({children,onClick}) {return <button type="button" className="uv-dash-link" onClick={onClick}>{children}<ChevronRight size={14}/></button>;}
export function Rows({items,navigate}) {
  return <div className="uv-dash-rows">{items.map((r,i)=><div className="uv-dash-row" key={`${r.label}-${i}`}><div className="uv-dash-row-label"><strong>{r.label}</strong>{r.detail&&<small>{r.detail}</small>}</div>{r.value!==undefined&&<span className="uv-dash-number" title={r.value==null?'Not available':undefined}>{show(r.value)}</span>}{r.route&&<button type="button" className="uv-dash-button uv-dash-small" onClick={()=>navigate(r.route)}>View <ChevronRight size={13}/></button>}</div>)}</div>;
}
export function Distribution({items,total}) {
  return <div className="uv-dash-distribution">{total>0?<div className="uv-dash-track" role="img" aria-label={items.map(r=>`${r.label}: ${r.value}`).join(', ')}>{items.filter(r=>r.value>0).map(r=><span key={r.label} style={{width:`${r.value/total*100}%`,background:r.color}}/>)}</div>:<p className="uv-dash-note">{total==null?'Information unavailable.':'No records for today.'}</p>}{items.map(r=><div className="uv-dash-legend" key={r.label}><i style={{background:r.color}}/><span>{r.label}</span><strong>{show(r.value)}</strong></div>)}</div>;
}
export function AttendancePanel({summary,navigate}) {
  const items=[['Present','present','#0D9488'],['Late','late','#D97706'],['Absent / Missed','absent','#C65B60'],['Other Statuses','other','#94A3B8']].map(([label,k,color])=>({label,value:summary?.[k],color}));
  return <Panel title="Attendance Today" action={<LinkButton onClick={()=>navigate('attendance')}>View Attendance Log</LinkButton>}><div className="uv-dash-att-summary"><div><strong>{summary?.rate==null?'—':`${summary.rate}%`}</strong><span>Classified Attendance Rate</span></div><div><strong>{show(summary?.total)}</strong><span>Shift Records</span></div></div><Distribution items={items} total={summary?.total}/>{summary?.total>0&&<p className="uv-dash-note uv-dash-inset">Rate excludes unclassified records.</p>}</Panel>;
}
const actionLabels={APPROVE_LEAVE:'Leave approved',REJECT_LEAVE:'Leave rejected',APPROVE_APPEAL:'Appeal approved',REJECT_APPEAL:'Appeal rejected',APPROVE_CORRECTION:'Correction approved',REJECT_CORRECTION:'Correction rejected',PROVISION_ACCOUNT:'Account provisioned',ASSIGN_ROLE:'Role assigned',UPDATE_ROLE:'Role updated',APPROVE_APPOINTMENT:'Appointment approved',REJECT_APPOINTMENT:'Appointment rejected',VISITOR_RETURN:'Visit completed',VISITOR_CHECK_IN:'Visitor checked in',VISITOR_NO_SHOW:'Visitor marked no-show',NEW_APPLICANT:'Application submitted',CLOCK_IN:'Clock-in recorded',CLOCK_OUT:'Clock-out recorded',UPDATE_SCHEDULE:'Schedule updated',CREATE_SCHEDULE:'Schedule created'};
export function activityLabel(a) {
  const code=String(a.type||a.action||'').toUpperCase();if(actionLabels[code])return actionLabels[code];
  const title=String(a.title||'').trim();
  // Only use short, human-readable activity titles; avoid raw audit codes or payloads.
  if(title && title.length<=90 && /^[A-Za-z][A-Za-z /-]*$/.test(title))return title.charAt(0).toUpperCase()+title.slice(1).toLowerCase();
  return 'Activity recorded';
}
export function ActivityTable({records,title,day,navigate,audit=false,scope}) {
  const [page,setPage]=useState(1);
  const filtered=(records||[]).filter(a=>{const key=`${a.type||''} ${a.action||''} ${a.target||''} ${a.title||''}`.toUpperCase();return phDate(a.occurred_at||a.created_at||a.timestamp)===day && scope(key);}).sort((a,b)=>(parseStamp(b.occurred_at||b.created_at||b.timestamp)?.getTime()||0)-(parseStamp(a.occurred_at||a.created_at||a.timestamp)?.getTime()||0));
  const pages=Math.max(1,Math.ceil(filtered.length/5)),current=Math.min(page,pages),visible=filtered.slice((current-1)*5,current*5);
  useEffect(()=>{if(page>pages)setPage(pages);},[page,pages]);
  useEffect(()=>{setPage(1);},[day]);
  return <Panel title={title} aside="Today" action={audit?<LinkButton onClick={()=>navigate('audit-logs')}>View Audit Logs</LinkButton>:null}>{records==null?<div className="uv-dash-empty">Activity unavailable.</div>:!visible.length?<div className="uv-dash-empty">No activity recorded today.</div>:<><div className="uv-dash-table-wrap"><table className="uv-dash-table"><thead><tr><th>Activity</th><th>Recorded Person</th><th>Time (PHT)</th></tr></thead><tbody>{visible.map((a,i)=>{const actor=a.actor||a.user_name||a.employee_name;return <tr key={a.id??i}><td>{activityLabel(a)}</td><td>{actor&&!/^user\s*#/i.test(actor)?actor:'Not recorded'}</td><td>{timeLabel(a.occurred_at||a.created_at||a.timestamp)}</td></tr>;})}</tbody></table></div><div className="uv-dash-pagination"><span>Showing {(current-1)*5+1}–{Math.min(current*5,filtered.length)} of {filtered.length} loaded records</span><div><button type="button" aria-label="Previous page" className="uv-dash-button uv-dash-small" disabled={current<=1} onClick={()=>setPage(current-1)}><ChevronLeft size={15}/></button><span>{current} / {pages}</span><button type="button" aria-label="Next page" className="uv-dash-button uv-dash-small" disabled={current>=pages} onClick={()=>setPage(current+1)}><ChevronRight size={15}/></button></div></div></>}</Panel>;
}
