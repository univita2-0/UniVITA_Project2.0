import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import axios from 'axios';
import {toast} from 'react-toastify';
import {ClipboardList, Clock, CheckCircle, XCircle, RefreshCw, Search, ChevronLeft, ChevronRight, X, FileText, ExternalLink} from 'lucide-react';
import {API_BASE, getWebApiErrorMessage} from '../api';
import {useRole} from '../permissions';
import {statusOf, reviewerLabel, decisionRemarks, dateLabel, dateRange, timeLabel, timestampLabel, label, uniqueRows, groupLeave, matchesRange, correctionLabel, durationLabel, overtimeEnded, evidencePath, permissionFor, decisionRequest, requestViews, normalizeRequestView, leaveCostsByYear, leaveBalancePreview} from '../utils/employeeRequests';
import LeaveBalancesManagement from './LeaveBalancesManagement';
import './EmployeeRequests.css';
import { useFormalConfirm } from '../components/FormalConfirmModal';

const TYPES = [ ['leave','Leave Requests'], ['correction','Corrections'], ['appeal','Appeals'], ['overtime','Overtime Requests'] ];
const NAMES = Object.fromEntries(TYPES);
const SIZE = 10;
const EMPTY = {leave:[], correction:[], appeal:[], overtime:[]};
const auth = signal => ({headers:{Authorization:`Bearer ${localStorage.getItem('auth_token')}`}, timeout:20000, ...(signal ? {signal} : {})});
const requestRows = async (path, signal) => uniqueRows((await axios.get(`${API_BASE}${path}`, auth(signal))).data);
const safeError = (e, fallback) => getWebApiErrorMessage(e, fallback);
const statusBadge = value => <span className={`er-status er-status--${statusOf(value)}`}>{label(statusOf(value))}</span>;
const rowKey = (kind,r) => kind === 'leave' ? r.ids.join('-') : String(r.id);
const columns = {
  leave:['Leave Type','Leave Period','Duration'], correction:['Correction Type','Attendance Date','Requested Time'],
  appeal:['Attendance Date','Requested Clock In','Requested Clock Out'], overtime:['Overtime Type','Overtime Date','Duration']
};
const cells = (kind,r) => {
  if(kind==='leave') return [r.type || '—',dateRange(r.start_date,r.end_date),r.entries.every(x=>['Whole Day','1st Half','2nd Half'].includes(x.duration)) ? `${r.days} day(s)` : `${r.entries.length} record(s)`];
  if(kind==='correction') return [correctionLabel(r),dateLabel(r.attendance_date),[r.requested_clock_in && timeLabel(r.requested_clock_in),r.requested_clock_out && timeLabel(r.requested_clock_out)].filter(Boolean).join(' / ') || '—'];
  if(kind==='appeal') return [dateLabel(r.date),timeLabel(r.requested_time_in),timeLabel(r.requested_time_out)];
  return [r.overtime_type || '—',dateLabel(r.date),durationLabel(r.start_time,r.end_time)];
};
const getEvidenceUrl = path => {
  if (!path) return null;
  try {const base = new URL(API_BASE,window.location.origin); const url=new URL(path,base.origin); return url.origin===base.origin && url.pathname.startsWith('/uploads/') ? url.href : null;} catch {return null;}
};

export default function EmployeeRequests({initialTab='leave', initialView='pending'}) {
  const {can} = useRole();
  const { ask, pendingRef, confirmation } = useFormalConfirm();
  const [kind,setKind] = useState(NAMES[initialTab] ? initialTab : 'leave');
  const [view,setView] = useState(()=>normalizeRequestView(NAMES[initialTab] ? initialTab : 'leave', initialView));
  const isBalances = kind==='leave' && view==='balances';
  const [records,setRecords] = useState(EMPTY);
  const [issues,setIssues] = useState({});
  const [loading,setLoading] = useState(true);
  const [search,setSearch] = useState('');
  const [from,setFrom] = useState(''); const [to,setTo] = useState('');
  const [historyStatus,setHistoryStatus] = useState('all');
  const [subtype,setSubtype] = useState('all');
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState(null);
  const [remarks,setRemarks] = useState('');
  const [verified,setVerified] = useState(false);
  const [saving,setSaving] = useState(false);
  const [actionError,setActionError] = useState('');
  const [shift,setShift] = useState({loading:false,row:null,error:''});
  const [focusIntent,setFocusIntent] = useState(null);
  const [creditPreview,setCreditPreview]=useState({loading:false,rows:[],error:'',requestKey:null});
  const [creditRetry,setCreditRetry]=useState(0);
  const controller = useRef(null), busy=useRef(false), mounted=useRef(true);
  const closeRef = useRef(null), drawerRef=useRef(null), previousFocus=useRef(null);
  const load = useCallback(async()=>{
    controller.current?.abort(); const ctrl=new AbortController(); controller.current=ctrl;
    setLoading(true); setIssues({});
    const sources = [
      ['leave',async()=>groupLeave(await requestRows('/leave-requests/all',ctrl.signal))],
      ['correction',()=>requestRows('/attendance/corrections/all',ctrl.signal)],
      ['appeal',async()=>uniqueRows((await Promise.all([requestRows('/attendance-appeals/pending',ctrl.signal),requestRows('/attendance-appeals/history',ctrl.signal)])).flat())],
      ['overtime',()=>requestRows('/overtime-requests/all',ctrl.signal)]
    ];
    const results=await Promise.allSettled(sources.map(([,fn])=>fn()));
    if(ctrl.signal.aborted || !mounted.current) return;
    const next={}, errors={};
    results.forEach((r,i)=>{const k=sources[i][0]; if(r.status==='fulfilled') next[k]=r.value; else errors[k]=safeError(r.reason,`Could not load ${NAMES[k].toLowerCase()}.`);});
    setRecords(old=>({...old,...next})); setIssues(errors); setLoading(false);
  },[]);
  useEffect(()=>{mounted.current=true; load(); return()=>{mounted.current=false; controller.current?.abort();};},[load]);
  // Existing dashboard notification links store the request kind and ID here.
  useEffect(()=>{
    if(initialView==='balances') return;
    const raw=sessionStorage.getItem('c15_request_focus'); if(!raw)return;
    try {const intent=JSON.parse(raw); if(NAMES[intent.kind] && Number.isSafeInteger(Number(intent.id)) && Number(intent.id)>0){setKind(intent.kind); setFocusIntent({kind:intent.kind,id:Number(intent.id)});sessionStorage.removeItem('c15_request_focus');}}
    catch {sessionStorage.removeItem('c15_request_focus');}
  },[initialView]);
  const openDetails = useCallback((type,row)=>{previousFocus.current=document.activeElement;setCreditPreview({loading:type==='leave'&&statusOf(row.status)==='pending',rows:[],error:'',requestKey:null});setSelected({kind:type,row});setRemarks('');setVerified(false);setActionError('');},[]);
  useEffect(()=>{
    if(loading||!focusIntent||issues[focusIntent.kind])return;
    const row=records[focusIntent.kind].find(r=>focusIntent.kind==='leave'?r.ids.some(id=>Number(id)===focusIntent.id):Number(r.id)===focusIntent.id);
    if(row){setView(statusOf(row.status)==='pending'?'pending':'history');openDetails(focusIntent.kind,row);}
    else toast.info('This request is not in the loaded queue. Check its request history.');
    setFocusIntent(null);
  },[loading,focusIntent,records,issues,openDetails]);
  useEffect(()=>{setPage(1);},[kind,view,search,from,to,historyStatus,subtype]);
  const setType = k=>{setKind(k);setView('pending');setSearch('');setSubtype('all');setHistoryStatus('all');setPage(1);};
  const pendingCounts=Object.fromEntries(TYPES.map(([k])=>[k,issues[k]||loading||(from&&to&&from>to)?null:records[k].filter(r=>statusOf(r.status)==='pending'&&matchesRange(k,r,from,to)).length]));
  const summary = useMemo(()=>TYPES.flatMap(([k])=>records[k].filter(r=>matchesRange(k,r,from,to))),[records,from,to]);
  const complete = !loading && Object.keys(issues).length===0;
  const source=records[kind];
  const filtered=source.filter(r=>{
    const state=statusOf(r.status);
    if(view==='pending'?state!=='pending':state==='pending')return false;
    if(view==='history'&&historyStatus!=='all'&&state!==historyStatus)return false;
    if(!matchesRange(kind,r,from,to))return false;
    if(subtype!=='all'&&(kind==='leave'?r.type:kind==='correction'?correctionLabel(r):r.overtime_type)!==subtype)return false;
    const q=search.trim().toLowerCase(); return !q||[r.full_name,r.employee_id,r.type,r.overtime_type,r.reason].some(v=>String(v??'').toLowerCase().includes(q));
  }).sort((a,b)=>String(b.submitted_at||b.created_at||b.start_date||b.date||b.attendance_date||'').localeCompare(String(a.submitted_at||a.created_at||a.start_date||a.date||a.attendance_date||'')));
  const types=kind==='appeal'?[]:[...new Set(source.map(r=>kind==='leave'?r.type:kind==='correction'?correctionLabel(r):r.overtime_type).filter(Boolean))].sort();
  const pages=Math.max(1,Math.ceil(filtered.length/SIZE)), current=Math.min(page,pages);
  const dateInvalid=from&&to&&from>to;
  const close=useCallback(async()=>{
    if(busy.current||pendingRef.current)return;
    if((remarks!==''||verified)&&!await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))return;
    setSelected(null);setActionError('');requestAnimationFrame(()=>previousFocus.current?.focus?.());
  },[remarks,verified,ask,pendingRef]);
  useEffect(()=>{if(selected)closeRef.current?.focus();},[selected]);
  useEffect(()=>{
    if(!selected)return;
    const onKey=e=>{if(pendingRef.current||e.defaultPrevented)return;if(e.key==='Escape'){e.stopPropagation();close();} if(e.key==='Tab'&&drawerRef.current){const nodes=[...drawerRef.current.querySelectorAll('button:not([disabled]),a[href],textarea:not([disabled]),input:not([disabled])')];if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
    document.addEventListener('keydown',onKey,true);return()=>document.removeEventListener('keydown',onKey,true);
  },[selected,close]);
  useEffect(()=>{
    const r=selected?.row;setShift({loading:false,row:null,error:''});
    if(!r?.schedule_id||!r.employee_id)return;
    if(['correction','appeal'].includes(selected.kind)&&Object.prototype.hasOwnProperty.call(r,'linked_schedule_id')){
      setShift({loading:false,row:r.linked_schedule_id?{date:r.schedule_date,start_time:r.scheduled_start,end_time:r.scheduled_end,place:r.schedule_location,course:r.schedule_course,time_in:r.current_clock_in,time_out:r.current_clock_out,attendance_status:r.current_attendance_status}:null,error:''});return;
    }
    const ctrl=new AbortController();setShift({loading:true,row:null,error:''});
    requestRows(`/schedules/${encodeURIComponent(r.employee_id)}`,ctrl.signal).then(rows=>{if(!ctrl.signal.aborted)setShift({loading:false,row:rows.find(s=>String(s.id)===String(r.schedule_id))||null,error:''});}).catch(e=>{if(!ctrl.signal.aborted)setShift({loading:false,row:null,error:safeError(e,'Schedule details unavailable.')});});
    return()=>ctrl.abort();
  },[selected]);
  useEffect(()=>{
    if(selected?.kind!=='leave'||statusOf(selected.row.status)!=='pending')return;
    const row=selected.row,key=rowKey('leave',row),ctrl=new AbortController();
    setCreditPreview({loading:true,rows:[],error:'',requestKey:key});
    (async()=>{
      try{
        if(!row.employee_id)throw new Error('Employee identifier is unavailable.');
        const costs=leaveCostsByYear(row.entries);
        const results=await Promise.all(costs.map(async cost=>{
          const {data}=await axios.get(`${API_BASE}/leave-credit-details`,{...auth(ctrl.signal),params:{employee_id:row.employee_id,year:cost.year}});
          if(!Array.isArray(data?.balances))throw new Error('Invalid balance response.');
          return leaveBalancePreview(cost,data.balances,row.type);
        }));
        if(!ctrl.signal.aborted)setCreditPreview({loading:false,rows:results,error:'',requestKey:key});
      }catch(e){if(!ctrl.signal.aborted)setCreditPreview({loading:false,rows:[],error:safeError(e,'Unable to verify leave credits.'),requestKey:key});}
    })();return()=>ctrl.abort();
  },[selected,creditRetry]);
  const creditReady=selected?.kind==='leave'&&creditPreview.requestKey===rowKey('leave',selected.row)&&!creditPreview.loading&&!creditPreview.error&&creditPreview.rows.length>0&&creditPreview.rows.every(x=>x.sufficient);
  const permitted=(k,decision)=>can(permissionFor(k,decision))&&(k!=='leave'||can('leaves:batch'));
  const decide=async decision=>{
    if(busy.current||!selected)return;
    const {kind:k,row:r}=selected;
    if(!permitted(k,decision)||statusOf(r.status)!=='pending'){setActionError('Request processing is restricted to authorized HR.');return;}
    const notes=remarks.trim();
    if(notes.length>500||(decision==='rejected'&&notes.length<5)){setActionError('Rejection remarks: 5–500 characters.');return;}
    if(k==='leave'&&decision==='approved'&&!creditReady){setActionError('Verify credits for each leave year.');return;}
    if(k==='overtime'&&decision==='approved'&&(!overtimeEnded(r)||!verified)){setActionError('Overtime must end and evidence must be verified.');return;}
    if(!await ask({title:decision==='approved'?'Approve Request':'Reject Request',message:`${decision==='approved'?'Approve':'Reject'} ${r.full_name?r.full_name+'’s':'this'} ${k} request?`,confirmLabel:decision==='approved'?'Approve':'Reject',variant:decision==='rejected'?'danger':'default'}))return;
    if(!mounted.current||busy.current)return;
    busy.current=true;setSaving(true);setActionError('');
    try{const req=decisionRequest(k,r,decision,notes,verified);await axios.put(`${API_BASE}${req.path}`,req.body,auth());if(!mounted.current)return;toast.success(`Request ${decision}.`);setSelected(null);previousFocus.current?.focus?.();await load();}
    catch(e){if(mounted.current){const msg=safeError(e,'Unable to process request. Refresh its status before retrying.');setActionError(msg);toast.error(msg);if(e?.response?.status===409||!e?.response){setSelected(null);previousFocus.current?.focus?.();await load();}}}
    finally{busy.current=false;if(mounted.current)setSaving(false);}
  };
  const reviewable=r=>statusOf(r.status)==='pending'&&(permitted(kind,'approved')||permitted(kind,'rejected'));
  const activeLoading=loading;
  const activeError=issues[kind];
  const r=selected?.row, k=selected?.kind;
  const attachment=r&&getEvidenceUrl(evidencePath(r));
  const pending=r&&statusOf(r.status)==='pending';
  const canAct=pending&&(permitted(k,'approved')||permitted(k,'rejected'));
  return <div className="er-page">
    <div className="er-heading"><div><p>Manage requests and leave credits.</p></div><button type="button" className="er-button" disabled={loading||saving} onClick={load}><RefreshCw size={16} className={loading?'er-spin':''}/> Refresh</button></div>
    <section className="er-summary" aria-label="Request overview">{[
      ['Total Requests',summary.length,ClipboardList,''],['Pending Review',summary.filter(r=>statusOf(r.status)==='pending').length,Clock,'pending'],['Approved',summary.filter(r=>statusOf(r.status)==='approved').length,CheckCircle,'approved'],['Rejected',summary.filter(r=>statusOf(r.status)==='rejected').length,XCircle,'rejected']
    ].map(([title,value,Icon,tone])=><article className="er-summary-card" key={title}><div><span>{title}</span><Icon size={19} className={`er-icon--${tone}`}/></div><strong>{complete&&!dateInvalid?value:'—'}</strong></article>)}</section>
    <p className="er-summary-note">Totals include cancelled requests.{(from||to)&&<> Date filters apply across request types.</>}</p>
    {Object.keys(issues).length>0&&<div role="alert" className="er-alert">Some requests failed to load. Retry in the affected tab.</div>}
    <section className="er-workspace">
      <nav className="er-type-tabs" aria-label="Request type">{TYPES.map(([id,name])=><button key={id} type="button" disabled={saving} className={kind===id?'active':''} aria-pressed={kind===id} onClick={()=>setType(id)}>{name}{pendingCounts[id]!=null&&<span className="er-count">{pendingCounts[id]}</span>}</button>)}</nav>
      <div className="er-status-row"><div className="er-status-switch" role="group" aria-label="Request workspace view">{requestViews(kind).map(([id,name])=><button type="button" key={id} disabled={saving} className={view===id?'active':''} aria-pressed={view===id} onClick={()=>{setView(id);setSubtype('all');setPage(1);}}>{name}{id==='pending'&&pendingCounts[kind]!=null?` (${pendingCounts[kind]})`:''}</button>)}</div></div>
      {isBalances ? <div className="er-balances-panel"><LeaveBalancesManagement /></div> : <>
      <div className="er-filters"><label className="er-search">Search<span><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or employee ID"/></span></label><label>From Date<input aria-label="From request date" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To Date<input aria-label="To request date" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>{types.length>0&&<label>Request Type<select value={subtype} onChange={e=>setSubtype(e.target.value)}><option value="all">All types</option>{types.map(t=><option key={t}>{t}</option>)}</select></label>}{view==='history'&&<label>Decision<select value={historyStatus} onChange={e=>setHistoryStatus(e.target.value)}>{['all','approved','rejected','cancelled','unknown'].map(s=><option key={s} value={s}>{s==='all'?'All decisions':label(s)}</option>)}</select></label>}<button className="er-button er-clear" type="button" onClick={()=>{setSearch('');setFrom('');setTo('');setSubtype('all');setHistoryStatus('all');}}>Clear Filters</button></div>
      <div className="er-table-title"><strong>{view==='pending'?'Pending requests':'Request history'}</strong><span>{!activeLoading&&!activeError&&!dateInvalid?`${filtered.length} ${filtered.length===1?'record':'records'}`:''}</span></div>
      {dateInvalid?<div className="er-empty" role="alert">End date must follow or equal start date.</div>:activeLoading?<div className="er-empty" role="status"><RefreshCw className="er-spin" size={21}/> Loading requests…</div>:activeError?<div className="er-empty" role="alert"><p>{activeError}</p><button className="er-button" onClick={load}>Retry</button></div>:<>
      <div className="er-table-scroll" tabIndex={0} role="region" aria-label={`${NAMES[kind]} table`}><table className={`er-table er-table--${kind}`}><colgroup><col/><col/><col/><col/><col/><col/></colgroup><thead><tr>{['Employee',...columns[kind],'Status','Action'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{filtered.length===0?<tr><td colSpan={6} className="er-empty">No matching {view==='pending'?'pending requests':'history records'}.</td></tr>:filtered.slice((current-1)*SIZE,current*SIZE).map(row=><tr key={rowKey(kind,row)}><td><strong>{row.full_name||'Employee'}</strong><small>{row.employee_id||'—'}</small></td>{cells(kind,row).map((v,i)=><td key={i}>{v}</td>)}<td>{statusBadge(row.status)}</td><td><button className="er-button er-review" onClick={()=>openDetails(kind,row)}>{reviewable(row)?'Review':'View'}</button></td></tr>)}</tbody></table></div>
      <div className="er-pagination"><span>{filtered.length?`Showing ${(current-1)*SIZE+1}–${Math.min(current*SIZE,filtered.length)} of ${filtered.length}`:'0 records'}</span><div><button type="button" className="er-button" disabled={current===1} onClick={()=>setPage(current-1)} aria-label="Previous page"><ChevronLeft size={16}/></button><span>{current} / {pages}</span><button type="button" className="er-button" disabled={current===pages} onClick={()=>setPage(current+1)} aria-label="Next page"><ChevronRight size={16}/></button></div></div></>}
      </>}
    </section>
    {selected&&<div className="er-drawer-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><aside className="er-drawer" role="dialog" aria-modal="true" aria-labelledby="er-drawer-title" ref={drawerRef}>
      <header><div><h3 id="er-drawer-title">{({leave:'Leave Request',correction:'Correction',appeal:'Appeal',overtime:'Overtime Request'})[k]} Details</h3></div><button ref={closeRef} type="button" className="er-icon-button" aria-label="Close request details" disabled={saving} onClick={close}><X size={18}/></button></header>
      <div className="er-drawer-body"><div className="er-employee"><div className="er-avatar">{String(r.full_name||'E').charAt(0).toUpperCase()}</div><div><strong>{r.full_name||'Employee'}</strong><p>{r.employee_id||'—'}{r.position_level?` · ${r.position_level}`:''}</p></div>{statusBadge(r.status)}</div>
      <h4>Request Information</h4><dl className="er-details">{[...(k==='correction'?[['Request ID',`#${r.id}`],['Correction Type',correctionLabel(r)],['Attendance Date',dateLabel(r.attendance_date)],['Requested Clock In',timeLabel(r.requested_clock_in)],['Requested Clock Out',timeLabel(r.requested_clock_out)]]:k==='appeal'?[['Request ID',`#${r.id}`],['Attendance Date',dateLabel(r.date)],['Requested Clock In',timeLabel(r.requested_time_in)],['Requested Clock Out',timeLabel(r.requested_time_out)]]:columns[k].map((n,i)=>[n,cells(k,r)[i]])),['Submitted',timestampLabel(r.submitted_at||r.created_at)],...(k==='overtime'?[['Requested Time',`${timeLabel(r.start_time)} – ${timeLabel(r.end_time)}`],['Scenario',label(r.scenario_type)]]:[])].map(([n,v])=><div key={n}><dt>{n}</dt><dd>{v}</dd></div>)}</dl>
      {k==='leave'&&<><h4>Requested Days</h4><div className="er-day-list">{r.entries.map(item=><div key={item.id}><span>{dateLabel(item.request_date)}</span><span>{item.duration||'—'}</span></div>)}</div>{pending&&<><h4>Leave Balance Verification</h4>{creditPreview.loading?<p className="er-muted" role="status">Loading available credits…</p>:creditPreview.error?<div className="er-alert er-error" role="alert">{creditPreview.error} <button className="er-button" onClick={()=>setCreditRetry(v=>v+1)}>Retry</button></div>:creditPreview.rows.map(x=><section key={x.year} className="er-credit-preview"><div className="er-credit-top"><strong>{r.type} · {x.year}</strong><span className={x.sufficient?'er-credit-ok':'er-credit-warning'}>{x.sufficient?'Sufficient credits':x.available==null?'Balance not initialized':'Insufficient credits'}</span></div><dl className="er-credit-grid"><div><dt>Available Credits</dt><dd>{x.available==null?'—':`${x.available} days`}</dd></div><div><dt>Requested Leave</dt><dd>{x.requested} days</dd></div><div><dt>Projected Balance</dt><dd className={x.sufficient?'er-credit-ok':'er-credit-warning'}>{x.projected==null?'—':`${x.projected} days`}</dd></div></dl></section>)}<p className="er-muted">Balances are revalidated on approval.</p><button className="er-button" disabled={creditPreview.loading||saving} onClick={()=>setCreditRetry(v=>v+1)}><RefreshCw size={14}/> Refresh credits</button></>}</>}
      {r.schedule_id&&<><h4>Assigned Schedule</h4><dl className="er-details"><div><dt>Schedule ID</dt><dd>#{r.schedule_id}</dd></div>{shift.row&&[['Date',dateLabel(shift.row.date)],['Scheduled Time',`${timeLabel(shift.row.start_time)} – ${timeLabel(shift.row.end_time)}`],['Location',shift.row.place||'—'],['Course',shift.row.course||'—'],['Current Clock In',timeLabel(shift.row.time_in)],['Current Clock Out',timeLabel(shift.row.time_out)],...(['correction','appeal'].includes(k)?[['Current Attendance Status',label(shift.row.attendance_status)]]:[])].map(([n,v])=><div key={n}><dt>{n}</dt><dd>{v}</dd></div>)}</dl>{!shift.row&&<p className="er-muted">{shift.loading?'Loading schedule…':shift.error||'Schedule details unavailable.'}</p>}{['correction','appeal'].includes(k)&&!pending&&shift.row&&<p className="er-muted">Current attendance record.</p>}</>}
      {k==='appeal'&&!r.schedule_id&&<p className="er-muted">No linked schedule recorded.</p>}<h4>Reason</h4><div className="er-text-block">{r.reason||'No reason recorded.'}</div><h4>Supporting Evidence</h4>{attachment?<a className="er-evidence" href={attachment} target="_blank" rel="noopener noreferrer"><FileText size={18}/><span>View Supporting Document<small>Opens in a new tab</small></span><ExternalLink size={16}/></a>:<p className="er-muted">No accessible attachment.</p>}
      {!pending&&<><h4>Decision Details</h4><dl className="er-details"><div><dt>Decision</dt><dd>{label(statusOf(r.status))}</dd></div>{statusOf(r.status)!=='cancelled'&&<div><dt>Reviewed By</dt><dd>{reviewerLabel(r)}</dd></div>}<div><dt>{statusOf(r.status)==='cancelled'?'Cancelled':'Reviewed'}</dt><dd>{timestampLabel(r.reviewed_at)}</dd></div>{k==='correction'&&r.updated_at&&<div><dt>Last Updated</dt><dd>{timestampLabel(r.updated_at)}</dd></div>}</dl><h4>{statusOf(r.status)==='cancelled'?'Cancellation Reason':'Review Remarks'}</h4><div className="er-text-block">{decisionRemarks(r)}</div></>}
      {canAct&&<><h4>HR Review</h4>{k==='overtime'&&<><div className="er-alert">Approval requires completed overtime and verified evidence.</div><label className="er-check"><input type="checkbox" checked={verified} disabled={saving||!attachment} onChange={e=>setVerified(e.target.checked)}/> Evidence verified</label>{!overtimeEnded(r)&&<p className="er-muted">Overtime not yet completed.</p>}</>}<label className="er-remarks">Remarks (required for rejection)<textarea rows={4} value={remarks} maxLength={500} disabled={saving} onChange={e=>setRemarks(e.target.value)} placeholder="Enter remarks"/><small>{remarks.length}/500 characters</small></label></>}
      {pending&&!canAct&&<p className="er-muted">Read-only — awaiting HR review.</p>}{actionError&&<div role="alert" className="er-alert er-error">{actionError}</div>}</div>
      <footer><div className="er-footer-space"/><button className="er-button" type="button" disabled={saving} onClick={close}>Close</button>{canAct&&<>{permitted(k,'rejected')&&<button className="er-button er-danger" disabled={saving||remarks.trim().length<5} onClick={()=>decide('rejected')}>Reject</button>}{permitted(k,'approved')&&<button className="er-button er-primary" disabled={saving||(k==='leave'&&!creditReady)||(k==='overtime'&&(!verified||!overtimeEnded(r)))} onClick={()=>decide('approved')}>{saving?'Processing…':'Approve'}</button>}</>}</footer>
    </aside></div>}
    {confirmation}
  </div>;
}
