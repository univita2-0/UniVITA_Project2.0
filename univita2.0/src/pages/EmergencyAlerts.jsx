import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { useState, useEffect, useCallback, useRef, useLayoutEffect } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { Search, Plus, RefreshCw, Megaphone, AlertTriangle, Clock, CheckCircle, X } from 'lucide-react';
import { API_BASE } from '../api';
import { useFormalConfirm } from '../components/FormalConfirmModal';
import { ROLES, TYPES, roleList, roleLabel, typeLabel, displayTimestamp, dateKey, announcementStatus, expiryEpoch, validateForm, filterRows } from '../utils/announcementWorkspace.mjs';
import './EmergencyAlerts.css';

const PAGE_SIZE = 10;
const blankForm = () => ({ title:'', message:'', severity:'info', roles:ROLES.map(([value])=>value), expiryEnabled:false, date:'', hour:'5', minute:'00', period:'PM' });
const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` } });
const errorText = (error, fallback) => error.response?.status===401 ? 'Session expired. Sign in again.' : error.response?.status===403 ? 'Access denied.' : fallback;

// Styled native dialog provides focus containment without a browser confirm prompt.
function AnnouncementModal({title,children,footer,onClose,busy=false,wide=false}) {
  const ref=useRef(null);
  useLayoutEffect(()=>{ const el=ref.current; if (!el.open) el.showModal(); return ()=>{if(el.open)el.close();}; },[]);
  return <dialog ref={ref} className={`ea-dialog ${wide?'ea-dialog-wide':''}`} aria-labelledby="ea-dialog-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <header className="ea-dialog-header"><h2 id="ea-dialog-title">{title}</h2><button type="button" className="ea-icon-button" aria-label="Close" disabled={busy} onClick={onClose}><X size={19}/></button></header>
    <div className="ea-dialog-content">{children}</div><footer className="ea-dialog-footer">{footer}</footer>
  </dialog>;
}
function Detail({label,children}) { return <div className="ea-detail"><span>{label}</span><strong>{children}</strong></div>; }
function Status({value}) { return <span className={`ea-status ${value.toLowerCase()}`}>{value}</span>; }

export default function EmergencyAlerts() {
  const [rows,setRows]=useState([]), [loading,setLoading]=useState(true), [error,setError]=useState('');
  const [tab,setTab]=useState('active'), [type,setType]=useState('all'), [search,setSearch]=useState(''), [start,setStart]=useState(''), [end,setEnd]=useState(''), [page,setPage]=useState(1);
  const [now,setNow]=useState(Date.now()), [form,setForm]=useState(blankForm), [creating,setCreating]=useState(false), [formError,setFormError]=useState(''), [selectedId,setSelectedId]=useState(null), [busy,setBusy]=useState(false);
  const mutation=useRef(false), fetchVersion=useRef(0);
  const {ask,confirmation}=useFormalConfirm();
  const fetchAlerts=useCallback(async()=>{
    const version=++fetchVersion.current; setLoading(true);setError('');
    try {const res=await axios.get(`${API_BASE}/emergency-alerts`,auth()); if(!Array.isArray(res.data))throw new Error('Invalid response'); if(version===fetchVersion.current){setRows(res.data);setNow(Date.now());}}
    catch(e){if(version===fetchVersion.current){setRows([]);setError(errorText(e,'Unable to load announcements.'));}}
    finally{if(version===fetchVersion.current)setLoading(false);}
  },[]);
  useEffect(()=>{fetchAlerts(); const timer=setInterval(()=>setNow(Date.now()),30000);return()=>{clearInterval(timer);fetchVersion.current++;};},[fetchAlerts]);
  const selected=rows.find(r=>String(r.id)===String(selectedId));
  const active=rows.filter(r=>announcementStatus(r,now)==='Active');
  const expired=rows.filter(r=>announcementStatus(r,now)==='Expired');
  const filtered=filterRows(rows,{tab,type,search,start,end},now);
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)), currentPage=Math.min(page,pages), shown=filtered.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE);
  const dateError=Boolean(start&&end&&start>end);
  const resetFilters=()=>{setType('all');setSearch('');setStart('');setEnd('');setPage(1);};
  const update=(key,value)=>{setForm(f=>({...f,[key]:value}));setFormError('');};
  const openCreate=()=>{setForm(blankForm());setFormError('');setCreating(true);};
  const closeCreate=async()=>{
    if(mutation.current)return;
    const dirty=JSON.stringify(form)!==JSON.stringify(blankForm());
    if(dirty && !await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))return;
    setCreating(false);setForm(blankForm());setFormError('');
  };
  const publish=async e=>{
    e.preventDefault(); if(mutation.current)return;
    const validation=validateForm(form);if(validation){setFormError(validation);return;}
    const payload={title:form.title.trim(),message:form.message.trim(),severity:form.severity,target_roles:form.roles,expires_at_epoch:form.expiryEnabled?expiryEpoch(form.date,form.hour,form.minute,form.period):null};
    if(!await ask({title:form.severity==='critical'?'Publish Emergency':'Publish Announcement',message:form.severity==='critical'?'Send this emergency announcement?':'Publish to the selected recipients?',confirmLabel:'Publish',variant:form.severity==='critical'?'danger':'default'}))return;
    if(mutation.current)return;
    if(form.expiryEnabled && expiryEpoch(form.date,form.hour,form.minute,form.period)===null){setFormError('Expiration must be in the future.');return;}
    mutation.current=true;setBusy(true);setFormError('');
    try{await axios.post(`${API_BASE}/emergency-alerts`,payload,auth());toast.success('Announcement published.');setCreating(false);setForm(blankForm());setTab('active');resetFilters();await fetchAlerts();}
    catch(e){setFormError(errorText(e,'Publication could not be confirmed. Check the list before retrying.'));}
    finally{mutation.current=false;setBusy(false);}
  };
  const withdraw=async()=>{
    if(!selected||mutation.current||announcementStatus(selected)!=='Active')return;
    if(!await ask({title:'Withdraw Announcement',message:'Remove this announcement from active notices?',confirmLabel:'Withdraw',variant:'danger'}))return;
    if(mutation.current)return;mutation.current=true;setBusy(true);
    try{await axios.put(`${API_BASE}/emergency-alerts/${selected.id}/withdraw`,{},auth());toast.success('Announcement withdrawn.');setSelectedId(null);setTab('history');resetFilters();await fetchAlerts();}
    catch(e){toast.error(e.response?.status===409?'Announcement is no longer active.':errorText(e,'Unable to withdraw announcement.'));await fetchAlerts();}
    finally{mutation.current=false;setBusy(false);}
  };
  const stats=[['Total Announcements',rows.length,Megaphone],['Active',active.length,CheckCircle],['Urgent',active.filter(r=>['warning','critical'].includes(r.severity)).length,AlertTriangle],['Expired',expired.length,Clock]];
  const roles=selected?roleList(selected.target_roles):[];
  const receiptCount=selected?.recipient_count==null?null:Number(selected.recipient_count), readCount=selected?.acknowledged_count==null?null:Number(selected.acknowledged_count);
  return <div className="ea-container ea-workspace">
    <div className="ea-header"><p className="ea-subtitle">Manage institutional announcements.</p><div className="ea-actions"><button type="button" className="ea-button" disabled={loading||busy} onClick={fetchAlerts}><RefreshCw size={16}/> Refresh</button><button type="button" className="ea-button ea-primary" disabled={busy} onClick={openCreate}><Plus size={16}/> Create Announcement</button></div></div>
    <section className="ea-stats" aria-label="Announcement summary">{stats.map(([label,value,Icon])=><div className="ea-stat" key={label}><div className="ea-stat-label">{label}<Icon size={17}/></div><strong>{loading||error?'—':value}</strong></div>)}</section>
    <section className="ea-panel">
      <div className="ea-tabs" role="group" aria-label="Announcement views">{[['active','Active'],['history','History']].map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} className={tab===key?'selected':''} onClick={()=>{setTab(key);setPage(1);}}>{label}</button>)}</div>
      <div className="ea-filters">
        <label className="ea-filter ea-search"><span>Search</span><div><Search size={16}/><input className="ea-input-search" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Search announcements"/></div></label>
        <label className="ea-filter"><span>Type</span><select className="ea-select-filter" value={type} onChange={e=>{setType(e.target.value);setPage(1);}}><option value="all">All types</option>{TYPES.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label className="ea-filter"><span>From date</span><input className="ea-date-input" type="date" value={start} max={end||undefined} onChange={e=>{setStart(e.target.value);setPage(1);}}/></label>
        <label className="ea-filter"><span>To date</span><input className="ea-date-input" type="date" value={end} min={start||undefined} onChange={e=>{setEnd(e.target.value);setPage(1);}}/></label>
        <button type="button" className="ea-button" onClick={resetFilters}>Clear filters</button>
      </div>
      <div className="ea-list-heading"><h3>{tab==='active'?'Active Announcements':'Announcement History'}</h3><span>{loading||error?'—':`${dateError?0:filtered.length} records`}</span></div>
      {loading?<LoadingPanel label="Loading announcements"/>:error?<div className="ea-empty" role="alert">{error}<button className="ea-button" onClick={fetchAlerts}>Retry</button></div>:dateError?<div className="ea-empty" role="alert">Invalid date range.</div>:!shown.length?<div className="ea-empty"><Megaphone size={24}/><strong>No announcements found.</strong></div>:<>
      <div className="ea-table-scroll"><table className="ea-table"><colgroup><col style={{width:'36%'}}/><col style={{width:'16%'}}/><col style={{width:'23%'}}/><col style={{width:'13%'}}/><col style={{width:'12%'}}/></colgroup><thead><tr><th>Title</th><th>Type</th><th>Published</th><th>Status</th><th>Action</th></tr></thead><tbody>{shown.map(r=><tr key={r.id}><td className="ea-title-cell">{r.title}</td><td><span className={`ea-severity-badge ${r.severity}`}>{typeLabel(r.severity)}</span></td><td>{displayTimestamp(r.sent_at,r.sent_epoch)}</td><td><Status value={announcementStatus(r,now)}/></td><td><button type="button" className="ea-button" onClick={()=>setSelectedId(r.id)}>View</button></td></tr>)}</tbody></table></div>
      <div className="ea-pagination"><span>Showing {(currentPage-1)*PAGE_SIZE+1}–{Math.min(currentPage*PAGE_SIZE,filtered.length)} of {filtered.length}</span><div className="ea-actions"><button className="ea-button" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>{currentPage} / {pages}</span><button className="ea-button" disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)}>Next</button></div></div></>}
    </section>
    {creating&&<AnnouncementModal title="Create Announcement" busy={busy} onClose={closeCreate} footer={<><button type="button" className="ea-button" disabled={busy} onClick={closeCreate}>Cancel</button><button type="submit" form="ea-create-form" disabled={busy} className={`ea-button ${form.severity==='critical'?'ea-danger':'ea-primary'}`}>{busy?'Publishing…':'Publish'}</button></>}>
      <form id="ea-create-form" className="ea-create-form" onSubmit={publish} noValidate>
        <fieldset disabled={busy}><legend>Announcement Type</legend><div className="ea-type-options">{TYPES.map(([key,label])=><button type="button" key={key} aria-pressed={form.severity===key} className={`ea-type-option ${form.severity===key?'selected':''}`} onClick={()=>update('severity',key)}>{label}</button>)}</div></fieldset>
        {form.severity==='critical'&&<p className="ea-warning"><AlertTriangle size={16}/> For urgent situations only.</p>}
        <label className="ea-field"><span>Title</span><input className="ea-input" value={form.title} maxLength={200} disabled={busy} onChange={e=>update('title',e.target.value)} placeholder="Enter title"/></label>
        <label className="ea-field"><span>Message</span><textarea className="ea-textarea" rows={5} maxLength={2000} disabled={busy} value={form.message} onChange={e=>update('message',e.target.value)} placeholder="Enter message"/><small>{form.message.length} / 2000</small></label>
        <fieldset disabled={busy}><legend>Recipients</legend><label className="ea-check"><input type="checkbox" checked={form.roles.length===ROLES.length} onChange={e=>update('roles',e.target.checked?ROLES.map(([v])=>v):[])}/> All Personnel</label><div className="ea-recipient-options">{ROLES.map(([key,label])=><label className="ea-check" key={key}><input type="checkbox" checked={form.roles.includes(key)} onChange={e=>update('roles',e.target.checked?[...form.roles,key]:form.roles.filter(v=>v!==key))}/>{label}</label>)}</div></fieldset>
        <fieldset disabled={busy}><legend>Expiration</legend><label className="ea-check"><input type="checkbox" checked={form.expiryEnabled} onChange={e=>update('expiryEnabled',e.target.checked)}/> Set expiration</label>{form.expiryEnabled&&<div className="ea-expiration"><label className="ea-field"><span>Date (PHT)</span><input type="date" className="ea-input" value={form.date} min={dateKey(new Date().toISOString())} onChange={e=>update('date',e.target.value)}/></label><label className="ea-field"><span>Hour</span><select className="ea-input" value={form.hour} onChange={e=>update('hour',e.target.value)}>{Array.from({length:12},(_,i)=>i+1).map(h=><option key={h}>{h}</option>)}</select></label><label className="ea-field"><span>Minute</span><select className="ea-input" value={form.minute} onChange={e=>update('minute',e.target.value)}>{Array.from({length:60},(_,i)=>String(i).padStart(2,'0')).map(m=><option key={m}>{m}</option>)}</select></label><label className="ea-field"><span>Period</span><select className="ea-input" value={form.period} onChange={e=>update('period',e.target.value)}><option>AM</option><option>PM</option></select></label></div>}</fieldset>
        {formError&&<p role="alert" className="ea-warning">{formError}</p>}
      </form>
    </AnnouncementModal>}
    {selected&&!creating&&<AnnouncementModal title="Announcement Details" wide busy={busy} onClose={()=>setSelectedId(null)} footer={<>{announcementStatus(selected,now)==='Active'&&<button className="ea-button ea-danger-outline" disabled={busy} onClick={withdraw}>Withdraw</button>}<button className="ea-button" disabled={busy} onClick={()=>setSelectedId(null)}>Close</button></>}>
      <div className="ea-detail-body"><div className="ea-detail-heading"><span className={`ea-severity-badge ${selected.severity}`}>{typeLabel(selected.severity)}</span><Status value={announcementStatus(selected,now)}/></div><h3 className="ea-detail-title">{selected.title}</h3>
      <div className="ea-detail-grid"><Detail label="Published By">{selected.publisher_name||'Not recorded'}{selected.publisher_name&&selected.publisher_employee_id?` · ${selected.publisher_employee_id}`:''}</Detail><Detail label="Published At">{displayTimestamp(selected.sent_at,selected.sent_epoch)}</Detail><Detail label="Recipients">{roles.length?roles.map(roleLabel).join(', '):'Not recorded'}</Detail><Detail label="Expiration">{selected.expires_at||selected.expires_epoch!=null?displayTimestamp(selected.expires_at,selected.expires_epoch):'None'}</Detail></div>
      <h3>Message</h3><div className="ea-message">{selected.message}</div>
      <h3>Recipient Summary</h3>{receiptCount===null||readCount===null?<p className="ea-subtitle">Receipt counts unavailable.</p>:<><div className="ea-receipt-grid"><Detail label="Recorded Recipients">{receiptCount}</Detail><Detail label="Acknowledged">{readCount}</Detail><Detail label="Not Acknowledged">{Math.max(0,receiptCount-readCount)}</Detail></div><p className="ea-subtitle">Based on recorded receipts, not push delivery.</p></>}
      {announcementStatus(selected,now)==='Withdrawn'&&<div className="ea-detail-grid"><Detail label="Withdrawn By">{selected.withdrawn_by_name||'Not recorded'}</Detail><Detail label="Withdrawn At">{displayTimestamp(selected.withdrawn_at,selected.withdrawn_epoch)}</Detail></div>}
      </div>
    </AnnouncementModal>}
    {confirmation}
  </div>;
}
