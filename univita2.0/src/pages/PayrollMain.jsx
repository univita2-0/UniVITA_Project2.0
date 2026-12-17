import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { toast } from 'react-toastify';
import { ChevronLeft, ChevronRight, Search, X, RefreshCw, LockKeyhole } from 'lucide-react';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';
import { useFormalConfirm } from '../components/FormalConfirmModal';
import { months, adjustmentFields, blankAdjustments, normalize, canPrepare, allowanceEligible, money, num, phToday, periodFor, dateText, statusLabel, parseAdjustments, deductions, totalsMismatch, totals, matches, csvCell, salaryBasis, timestampText } from '../utils/payrollWorkspace.mjs';
import './PayrollMain.css';
const auth=()=>({headers:{Authorization:`Bearer ${localStorage.getItem('auth_token')}`}});
const payrollAuth=()=>({headers:{Authorization:`Bearer ${localStorage.getItem('payroll_token')}`}});
const payrollReadAuth=()=>({headers:{...auth().headers,'X-Payroll-Token':localStorage.getItem('payroll_token')||''}});
// This is a UI expiry check only. The API must independently validate the token.
const hasLivePayrollToken=()=>{try{const part=(localStorage.getItem('payroll_token')||'').split('.')[1];if(!part)return false;const payload=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/')));return payload.purpose==='payroll-access'&&payload.role==='hr_admin'&&Number.isFinite(payload.exp)&&payload.exp*1000>Date.now();}catch{return false;}};
const adjustmentErrors=(values,person)=>Object.fromEntries(adjustmentFields.flatMap(([key,label])=>{const v=values?.[key];if(v===undefined||v===null||v==='')return [];if(!/^\d+(?:\.\d{1,2})?$/.test(String(v))||!Number.isFinite(Number(v))||Number(v)>1000000)return [[key,`${label} must be a non-negative amount up to ₱1,000,000 with at most two decimal places.`]];if(!allowanceEligible(person)&&['transport_allowance','meal_allowance','housing_allowance'].includes(key)&&Number(v)>0)return [[key,'This employment classification does not permit allowances.']];return [];}));
const apiError=e=>e?.response?.data?.message||e?.response?.data?.error||e.message||'Request failed.';
const REVIEW_CODE='DEDUCTIONS_EXCEED_GROSS_PAY';
const payrollReviewFromError=e=>{
  const payload=e?.response?.data;
  const review=payload?.payroll_review;
  if(payload?.code!==REVIEW_CODE||!review)return null;
  const fields=['gross_pay','total_deductions','shortfall'];
  if(!fields.every(k=>typeof review[k]==='number'&&Number.isFinite(review[k])&&review[k]>=0))return null;
  return review;
};
const failedDraft=(e,values)=>({
  values:{...values},preview:null,source:null,readiness:null,
  error:apiError(e),payrollReview:payrollReviewFromError(e)
});
const clearedDraft=d=>({...d,preview:null,source:null,readiness:null,error:null,payrollReview:null});
const needsReview=d=>Boolean(d?.error||d?.readiness?.blockers?.length||d?.readiness?.reviews?.length);
const PAGE_SIZE=10;
const earnings=[['overtime_pay','Overtime pay'],['transport_allowance','Transport allowance'],['meal_allowance','Meal allowance'],['housing_allowance','Housing allowance'],['bonus','Bonus']];
const deductionRows=[['tax_deduction','Withholding tax'],['sss_deduction','SSS'],['philhealth_deduction','PhilHealth'],['pagibig_deduction','Pag-IBIG'],['mbf_deduction','MBF'],['loan_deduction','Loans / advances'],['other_deduction','Other deductions'],['late_deduction','Late / undertime']];
const Status=({value})=><span className={`pw-status pw-${normalize(value)==='paid'?'paid':normalize(value)==='pending'?'pending':value==='preview'?'preview':'draft'}`}>{value==='preview'?'Preview':statusLabel(value)}</span>;
const readinessValid=r=>Boolean(r&&Array.isArray(r.blockers)&&Array.isArray(r.reviews)&&typeof r.review_key==='string');
const batchAttendanceReady=r=>readinessValid(r)&&r.cutoff_closed&&r.blockers.length===0&&r.reviews.length===0;
const canConfirmReadiness=(r,note)=>readinessValid(r)&&r.cutoff_closed&&r.blockers.length===0&&(!r.reviews.length||(note.trim().length>=5&&note.trim().length<=500));
function ReadinessPanel({state,note,setNote,onRefresh,busy}){
 const r=state?.data;
 return <section className="pw-detail-section pw-readiness"><div className="pw-readiness-heading"><h3>Attendance Readiness</h3><button type="button" className="pw-btn" onClick={onRefresh} disabled={busy||state?.loading}>Refresh</button></div>
 {state?.loading?<p className="pw-note">Checking attendance and requests…</p>:state?.error?<p className="pw-warning" role="alert">{state.error}</p>:readinessValid(r)?<>
 <div className="pw-fields"><Field label="Assigned schedules" value={r.scheduled_count}/><Field label="Assigned hours" value={Number(r.scheduled_hours).toFixed(2)}/><Field label="Completed schedules" value={r.completed_count}/><Field label="Confirmed absences" value={r.confirmed_absent_count}/><Field label="Approved full-day leave shifts" value={r.approved_leave_count}/><Field label="Not yet assessed" value={r.not_ended_count}/></div>
 {!r.cutoff_closed&&<p className="pw-note">The cutoff is still open. Readiness is provisional.</p>}
 {r.blockers.length>0&&<div className="pw-readiness-block" role="alert"><strong>Resolve before proceeding ({r.blockers.length})</strong><ul>{r.blockers.map((i,index)=><li key={index}>{i.date?i.date+' · ':''}{i.schedule_id?'Shift #'+i.schedule_id+' · ':''}{i.request_id?'Request #'+i.request_id+' · ':''}{i.message}</li>)}</ul></div>}
 {r.reviews.length>0&&<div className="pw-readiness-review"><strong>Individual HR review required ({r.reviews.length})</strong><ul>{r.reviews.map((i,index)=><li key={index}>{i.date?i.date+' · ':''}{i.schedule_id?'Shift #'+i.schedule_id+' · ':''}{i.message}</li>)}</ul><label htmlFor="pw-readiness-reason">Review reason</label><textarea id="pw-readiness-reason" rows={3} maxLength={500} value={note} disabled={busy||!r.cutoff_closed||r.blockers.length>0} onChange={e=>setNote(e.target.value)} placeholder="Record the verified absence or reason for no assigned schedules."/><small>5–500 characters. Recorded in the audit log when confirmed.</small></div>}
 {!r.blockers.length&&!r.reviews.length&&r.cutoff_closed&&<p className="pw-note" role="status">No unresolved attendance or request issues.</p>}
 </>:<p className="pw-note">Readiness must be checked before proceeding.</p>}
 </section>;
}
const Amount=({value})=><span className="pw-money">{money(value)}</span>;
const Metric=({label,value})=><div className="pw-metric"><span>{label}</span><strong>{value}</strong></div>;
const Field=({label,value})=><div className="pw-field"><span className="pw-field-label">{label}</span><div className="pw-field-value">{value??'—'}</div></div>;
function Drawer({title,subtitle,onClose,children,footer,busy,notice,onDismissNotice}){const ref=useRef(null);useEffect(()=>{const el=ref.current;el.showModal();return()=>{if(el.open)el.close();};},[]);return createPortal(<dialog ref={ref} className="pw-drawer" onCancel={e=>{e.preventDefault();if(!busy)onClose();}} onKeyDown={e=>e.stopPropagation()} aria-labelledby="pw-drawer-title"><header><div><h2 id="pw-drawer-title">{title}</h2><p>{subtitle}</p></div><button type="button" className="pw-icon" aria-label="Close" onClick={onClose} disabled={busy}><X size={20}/></button></header>{notice&&<div className={`pw-drawer-notice pw-notice-${notice.type}`} role={notice.type==='error'?'alert':'status'}><span>{notice.text}</span><button className="pw-icon" type="button" aria-label="Dismiss notification" onClick={onDismissNotice}><X size={16}/></button></div>}<div className="pw-drawer-body">{children}</div><footer>{footer}</footer></dialog>,document.body);}
function CalculationReview({draft}){
  if(!draft?.error)return null;
  const review=draft.payrollReview;
  return <section className="pw-detail-section pw-calculation-review" aria-labelledby="pw-calculation-review-title">
    <div className="pw-calculation-heading"><h3 id="pw-calculation-review-title">Calculation requires review</h3><span className="pw-status pw-review">Requires Review</span></div>
    <p className="pw-calculation-message">{draft.error}</p>
    {review&&<>
      <div className="pw-fields pw-review-amounts">
        <Field label="Gross pay" value={money(review.gross_pay)}/>
        <Field label="Total deductions" value={money(review.total_deductions)}/>
        <Field label="Deduction shortfall" value={money(review.shortfall)}/>
      </div>
      <details className="pw-review-deductions"><summary>Deduction breakdown</summary>
        <div className="pw-amount-list">{deductionRows.filter(([key])=>typeof review.deductions?.[key]==='number'&&Number.isFinite(review.deductions[key])).map(([key,label])=><div className="pw-line" key={key}><span>{label}</span><Amount value={review.deductions[key]}/></div>)}</div>
      </details>
    </>}
    <p className="pw-note">Review salary, attendance and deductions, then recalculate before finalizing.</p>
  </section>;
}
function Breakdown({calc,source}){return <div className="pw-breakdown"><section className="pw-detail-section"><h3>Attendance Summary</h3><div className="pw-fields pw-attendance-fields"><Field label="Payable hours" value={`${num(calc.total_hours).toFixed(2)} hrs`}/><Field label="Hourly rate" value={money(calc.salary_rate)}/><Field label="Overtime hours" value={`${num(calc.overtime_hours).toFixed(2)} hrs`}/>{source&&<><Field label="Regular hours" value={`${num(source.regular_hours).toFixed(2)} hrs`}/><Field label="Paid leave" value={`${num(source.paid_leave_days)} days`}/><Field label="Late minutes" value={num(source.late_minutes)}/></>}</div></section><section className="pw-detail-section"><h3>Earnings</h3><div className="pw-amount-list">{source&&<div className="pw-line"><span>Base earnings</span><Amount value={Math.round((num(calc.gross_pay)-earnings.reduce((sum,[key])=>sum+num(calc[key]),0))*100)/100}/></div>}{earnings.map(([k,l])=><div className="pw-line" key={k}><span>{l}</span><Amount value={calc[k]}/></div>)}<div className="pw-line pw-total"><strong>Gross pay</strong><Amount value={calc.gross_pay}/></div></div></section><section className="pw-detail-section"><h3>Deductions</h3><div className="pw-amount-list">{deductionRows.map(([k,l])=><div className="pw-line" key={k}><span>{l}</span><Amount value={calc[k]}/></div>)}<div className="pw-line pw-total"><strong>Total deductions</strong><Amount value={deductions(calc)}/></div></div></section><div className="pw-net"><span>Net pay</span><strong>{money(calc.net_pay)}</strong></div>{totalsMismatch(calc)&&<p className="pw-warning" role="status">Stored amounts do not reconcile. Finalization or payment confirmation is blocked until reviewed.</p>}</div>}
const downloadCsv=(name,headers,rows)=>{const blob=new Blob(['\uFEFF', [headers,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const href=URL.createObjectURL(blob);const a=document.createElement('a');a.href=href;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);};
function printPayslip(r,onError=message=>toast.error(message)){const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');const rows=[['Hourly rate',money(r.salary_rate)],['Payable hours',num(r.total_hours).toFixed(2)],['Overtime hours',num(r.overtime_hours).toFixed(2)],...earnings.map(([k,l])=>[l,money(r[k])]),['Gross pay',money(r.gross_pay)],...deductionRows.map(([k,l])=>[l,money(r[k])]),['Total deductions',money(deductions(r))],['Net pay',money(r.net_pay)]];const w=window.open('','_blank','width=800,height=900');if(!w)return onError('Enable pop-ups to print.');w.opener=null;w.document.write(`<html><head><title>UniVITA Payslip</title><style>body{font:14px Arial;max-width:700px;margin:32px auto;color:#142332}h1,p{text-align:center}table{width:100%;border-collapse:collapse}td{padding:8px;border-bottom:1px solid #ddd}td:last-child{text-align:right}tr:last-child{font-weight:bold;border-top:2px solid #333}</style></head><body><h1>HCT Academy — Payslip</h1><p>${esc(r.full_name)} (${esc(r.employee_id)})</p><p>${esc(r.month_year)}${r.period_start&&r.period_end?' · '+esc(dateText(r.period_start))+' – '+esc(dateText(r.period_end)):''}</p><p>Payment status: ${esc(statusLabel(r.status))}</p><table>${rows.map(([l,v])=>`<tr><td>${esc(l)}</td><td>${esc(v)}</td></tr>`).join('')}</table><p>Confidential payroll document.</p></body></html>`);w.document.close();w.focus();w.print();}
export default function PayrollMain({setView,onLock,onChangePin,initialView='processing'}){
  const isHR=getUserRole()==='hr_admin';const today=phToday();const [initialYear,initialMonth,initialDay]=today.split('-').map(Number);
  const [year,setYear]=useState(initialYear),[month,setMonth]=useState(initialMonth),[cutoff,setCutoff]=useState(initialDay<=10?'26-10':'11-25');
  const [workspace,setWorkspace]=useState(initialView),[tab,setTab]=useState('preview'),[historyPeriod,setHistoryPeriod]=useState('all'),[decision,setDecision]=useState('all');
  const [people,setPeople]=useState([]),[history,setHistory]=useState([]),[drafts,setDrafts]=useState({}),[selected,setSelected]=useState(null),[editor,setEditor]=useState('preview');
  const [values,setValues]=useState(blankAdjustments),[baseline,setBaseline]=useState(blankAdjustments),[detailPreview,setDetailPreview]=useState(null),[query,setQuery]=useState(''),[page,setPage]=useState(1),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState('');
  const [drawerNotice,setDrawerNotice]=useState(null);
  const [readinessState,setReadinessState]=useState(null),[readinessNote,setReadinessNote]=useState(''),[readinessRefresh,setReadinessRefresh]=useState(0);
  const lockRef=useRef(false),mounted=useRef(true),loadSeq=useRef(0);const {ask,confirmation}=useFormalConfirm();
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;loadSeq.current++;};},[]);
  const period=useMemo(()=>periodFor(year,month,cutoff),[year,month,cutoff]);const incomplete=period.end>=today;
  const navigationRef=useRef({onLock,setView});navigationRef.current={onLock,setView};
  const lock=useCallback(()=>{localStorage.removeItem('payroll_token');const nav=navigationRef.current;nav.onLock?nav.onLock():nav.setView?.('payroll');},[]);
  const load=useCallback(async()=>{if(!isHR)return;const seq=++loadSeq.current;setLoading(true);setError('');try{const [a,b]=await Promise.all([axios.get(`${API_BASE}/employees`,auth()),axios.get(`${API_BASE}/payroll/history`,payrollReadAuth())]);if(!Array.isArray(a.data)||!Array.isArray(b.data))throw Error('Invalid payroll response.');if(!mounted.current||seq!==loadSeq.current)return;setPeople(a.data.filter(p=>normalize(p.role)==='instructor'));setHistory(b.data);setDrafts(old=>Object.fromEntries(Object.entries(old).map(([k,d])=>[k,clearedDraft(d)])));}catch(e){if(mounted.current&&seq===loadSeq.current){setError(apiError(e));if([401,403].includes(e.response?.status))lock();}}finally{if(mounted.current&&seq===loadSeq.current)setLoading(false);}},[isHR,lock]);
  useEffect(()=>{if(!isHR)return;if(!hasLivePayrollToken()){lock();return;}load();},[isHR,load,lock]);
  useEffect(()=>{if(!isHR)return;const check=()=>{if(!hasLivePayrollToken())lock();};const timer=setInterval(check,1000);window.addEventListener('focus',check);return()=>{clearInterval(timer);window.removeEventListener('focus',check);};},[isHR,lock]);
  useEffect(()=>{setWorkspace(initialView);setSelected(null);setQuery('');},[initialView]);
  useEffect(()=>{setPage(1);},[query,decision,historyPeriod,period.label,workspace,tab]);
  const checkPersonId=selected?.type==='employee'&&editor!=='salary'?selected.person.id:null;
  const checkRecordId=selected?.type==='record'&&normalize(selected.record.status)==='pending'?selected.record.id:null;
  const readinessKey=checkRecordId!=null?`record:${checkRecordId}`:checkPersonId!=null?`person:${period.label}:${checkPersonId}`:null;
  const readiness=readinessState?.key===readinessKey?readinessState.data:null;
  const currentReadinessState=readinessState?.key===readinessKey?readinessState:null;
  const refreshReadiness=()=>{setReadinessState(null);setReadinessNote('');setReadinessRefresh(v=>v+1);};
  useEffect(()=>{
    if(!readinessKey||!isHR)return;
    let cancelled=false;
    setReadinessState({key:readinessKey,loading:true});setReadinessNote('');
    const payload=checkRecordId!=null?{payroll_id:checkRecordId}:{user_id:checkPersonId,month_year:period.label};
    axios.post(`${API_BASE}/payroll/readiness`,payload,payrollAuth()).then(({data})=>{
      if(cancelled)return;
      if(!data?.success||!readinessValid(data.readiness))throw Error(data?.message||'Unable to verify attendance readiness.');
      setReadinessState({key:readinessKey,data:data.readiness});
    }).catch(e=>{
      if(cancelled)return;
      if([401,403].includes(e.response?.status))lock();
      setReadinessState({key:readinessKey,error:apiError(e)});
    });
    return()=>{cancelled=true;};
  },[readinessKey,readinessRefresh,isHR,lock,checkRecordId,checkPersonId,period.label]);
  const readinessPayload=()=>({key:readiness?.review_key,note:readinessNote.trim()});
  const eligible=useMemo(()=>people.filter(canPrepare),[people]);const savedForPeriod=useMemo(()=>history.filter(r=>r.month_year===period.label),[history,period.label]);const savedMap=useMemo(()=>new Map(savedForPeriod.map(r=>[Number(r.user_id),r])),[savedForPeriod]);
  const keyFor=p=>`${period.label}:${p.id}`;const draftFor=p=>drafts[keyFor(p)];const previewFor=p=>draftFor(p)?.preview;
  const processed=eligible.filter(p=>savedMap.has(Number(p.id))||previewFor(p));const failedPeople=eligible.filter(p=>!savedMap.has(Number(p.id))&&Boolean(draftFor(p)?.error));const reviewPeople=eligible.filter(p=>!savedMap.has(Number(p.id))&&Boolean(previewFor(p)||draftFor(p)?.error));const processingAmounts=[...savedForPeriod,...eligible.filter(p=>!savedMap.has(Number(p.id))&&previewFor(p)).map(previewFor)];const processingTotals=totals(processingAmounts);
  const historyPeriods=useMemo(()=>[...new Set(history.map(r=>r.month_year).filter(Boolean))],[history]);
  const periodRecords=history.filter(r=>historyPeriod==='all'||r.month_year===historyPeriod);const recordTotals=totals(periodRecords);const filteredRecords=periodRecords.filter(r=>(decision==='all'||normalize(r.status)===decision)&&matches(r,query));const filteredPeople=eligible.filter(p=>matches(p,query));const rows=workspace==='records'?filteredRecords:filteredPeople;const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));const shownPage=Math.min(page,pages);const visible=rows.slice((shownPage-1)*PAGE_SIZE,shownPage*PAGE_SIZE);
  const notify=(type,message)=>{if(selected)setDrawerNotice({type,text:message});else toast[type](message);};
  const task=async fn=>{
    if(!mounted.current||lockRef.current||loading||error)return;
    if(!hasLivePayrollToken()){lock();return;}
    lockRef.current=true;
    setBusy(true);
    setDrawerNotice(null);
    try{await fn();}
    catch(e){
      if(!mounted.current)return;
      notify('error',apiError(e));
      if([401,403].includes(e.response?.status)){lock();return;}
      // A failed finalization invalidates its own preview, not unrelated instructors.
      if(selected?.person&&(e.response?.status===409||payrollReviewFromError(e))){
        const person=selected.person;
        setDetailPreview(null);
        setDrafts(old=>({...old,[keyFor(person)]:failedDraft(e,values)}));
        refreshReadiness();
      }else if(e.response?.status===409&&selected?.record){
        refreshReadiness();
      }else if(e.response?.status===409&&!selected){
        // Batch finalization is atomic: require renewed previews after a conflict.
        setDrafts(old=>Object.fromEntries(Object.entries(old).map(([k,d])=>[k,clearedDraft(d)])));
      }
    }finally{
      lockRef.current=false;
      if(mounted.current){setBusy(false);setProgress('');}
    }
  };
  const openPerson=(p,mode=tab)=>{setDrawerNotice(null);const d=draftFor(p);const adj=d?.values||blankAdjustments();setSelected({type:'employee',person:p});setValues({...adj});setBaseline({...adj});setDetailPreview(d?.preview?{calc:d.preview,source:d.source}:null);setReadinessState(null);setReadinessNote('');setReadinessRefresh(v=>v+1);setEditor(mode);};
  const openTotals=()=>{setDrawerNotice(null);setSelected({type:'totals'});};
  const openRecord=r=>{setDrawerNotice(null);setSelected({type:'record',record:r});setReadinessState(null);setReadinessNote('');setReadinessRefresh(v=>v+1);setEditor('preview');};
  const dirty=JSON.stringify(values)!==JSON.stringify(baseline);
  const closeDrawer=async()=>{if(busy||lockRef.current)return;if(selected?.type==='employee'&&dirty&&!await ask({title:'Discard Changes',message:'Unsaved adjustments will be lost.',confirmLabel:'Discard',variant:'danger'}))return;setDrawerNotice(null);setSelected(null);};
  const previewOne=async(p,adj)=>{const errors=adjustmentErrors(adj,p);if(Object.keys(errors).length)throw Error(Object.values(errors)[0]);const payload={user_id:p.id,month_year:period.label,...parseAdjustments(adj,p)};const {data}=await axios.post(`${API_BASE}/payroll/preview`,payload,payrollAuth());if(!data?.success||!data.calculated||!readinessValid(data.readiness))throw Error(data?.message||'Unable to calculate payroll and verify readiness.');return {values:{...adj},preview:data.calculated,source:data.source||null,readiness:data.readiness};};
  const calculate=()=>task(async()=>{
    const p=selected?.person;
    if(!p||!canPrepare(p)||savedMap.has(Number(p.id)))return;
    const key=keyFor(p);
    setDetailPreview(null);
    setDrafts(old=>({...old,[key]:{...clearedDraft(old[key]),values:{...values}}}));
    try{
      const d=await previewOne(p,values);
      if(!mounted.current)return;
      setDrafts(old=>({...old,[key]:d}));
      setBaseline({...values});
      setDetailPreview({calc:d.preview,source:d.source});
      refreshReadiness();
      notify(needsReview(d)?'warning':'success',needsReview(d)?'Preview ready. Review attendance and requests before finalizing.':'Preview ready.');
    }catch(e){
      if(!mounted.current)return;
      if([401,403].includes(e.response?.status))throw e;
      setDrafts(old=>({...old,[key]:failedDraft(e,values)}));
      setBaseline({...values});
      notify('error',apiError(e));
    }
  });
  const calculateAll=()=>task(async()=>{
    const candidates=eligible.filter(p=>!savedMap.has(Number(p.id)));
    if(!candidates.length)return toast.info('No payroll to calculate.');
    let ok=0,failed=0,attendanceReview=0;
    setDrafts(old=>({...old,...Object.fromEntries(candidates.map(p=>[keyFor(p),clearedDraft(old[keyFor(p)])]))}));
    for(const p of candidates){
      if(!mounted.current)break;
      setProgress(`${ok+failed+1} / ${candidates.length}`);
      const adj=draftFor(p)?.values||blankAdjustments();
      try{
        const d=await previewOne(p,adj);
        if(!mounted.current)break;
        setDrafts(old=>({...old,[keyFor(p)]:d}));
        ok++;
        if(needsReview(d))attendanceReview++;
      }catch(e){
        if([401,403].includes(e.response?.status))throw e;
        if(!mounted.current)break;
        failed++;
        setDrafts(old=>({...old,[keyFor(p)]:failedDraft(e,adj)}));
      }
    }
    if(mounted.current){
      const summary=`${ok} calculated · ${failed} calculation issue(s)${attendanceReview? ` · ${attendanceReview} attendance review(s)`:''}.`;
      toast[failed||attendanceReview?'warning':'success'](summary);
    }
  });
  const finalize=async()=>{const p=selected?.person;if(!p||dirty||!detailPreview||incomplete||savedMap.has(Number(p.id))||busy||loading||error||lockRef.current||totalsMismatch(detailPreview.calc)||Object.keys(adjustmentErrors(values,p)).length||!canConfirmReadiness(readiness,readinessNote))return;if(!await ask({title:'Finalize Payroll',message:`${p.full_name} · Preview net pay: ${money(detailPreview.calc.net_pay)}. The server will verify the reviewed amounts before saving.`,confirmLabel:'Finalize'}))return;await task(async()=>{const {data}=await axios.post(`${API_BASE}/payroll/finalize`,{user_id:p.id,month_year:period.label,...parseAdjustments(values,p),reviewed_calculated:detailPreview.calc,readiness_review:readinessPayload()},payrollAuth());if(!data?.success)throw Error(data?.message||'Finalization failed.');if(!mounted.current)return;setDrafts(old=>{const next={...old};delete next[keyFor(p)];return next;});setSelected(null);toast.success('Payroll finalized.');await load();});};
  const markPaid=async r=>{if(normalize(r.status)!=='pending'||busy||loading||error||lockRef.current||totalsMismatch(r)||!canConfirmReadiness(readiness,readinessNote))return;if(!await ask({title:'Confirm Payment',message:`Confirm actual payment of ${money(r.net_pay)} to ${r.full_name}. This does not transfer funds.`,confirmLabel:'Mark as Paid'}))return;await task(async()=>{const {data}=await axios.post(`${API_BASE}/payroll/${r.id}/mark-paid`,{confirm_paid:true,readiness_review:readinessPayload()},payrollAuth());if(!data?.success)throw Error(data?.message||'Payment confirmation failed.');if(!mounted.current)return;setSelected(null);toast.success('Payment recorded.');await load();});};
  const runBatch=async()=>{if(incomplete||busy||loading||error||lockRef.current)return;const candidates=eligible.filter(p=>!savedMap.has(Number(p.id)));if(!candidates.length)return toast.info('No remaining payroll to finalize.');if(candidates.some(p=>!previewFor(p)||totalsMismatch(previewFor(p))||!batchAttendanceReady(draftFor(p)?.readiness)))return toast.warning('Calculate all remaining records and resolve or individually review attendance exceptions first.');if(eligible.some(p=>!savedMap.has(Number(p.id))&&Object.values(draftFor(p)?.values||{}).some(v=>num(v)!==0)))return toast.warning('Individual adjustments exist. Finalize those records separately.');if(!await ask({title:'Finalize Cutoff Batch',message:`${dateText(period.start)} – ${dateText(period.end)}. Finalizes reviewed eligible instructors using zero adjustments.`,confirmLabel:'Finalize Batch'}))return;await task(async()=>{const {data}=await axios.post(`${API_BASE}/payroll/run-cutoff`,{month_year:period.label,reviewed_calculated:Object.fromEntries(candidates.map(p=>[String(p.id),previewFor(p)]))},payrollAuth());if(!data?.success)throw Error(data?.message||'Batch failed.');if(!mounted.current)return;toast.success(`${data.processed} finalized · ${data.skipped} skipped.`);await load();});};
  const switchWorkspace=async next=>{if(next===workspace||busy)return;setWorkspace(next);setQuery('');setSelected(null);if(setView)setView(next==='records'?'payroll-history':'payroll-main');};
  const shiftMonth=delta=>{const d=new Date(Date.UTC(year,month-1+delta,1));if(d.getUTCFullYear()<2000||d.getUTCFullYear()>initialYear||(d.getUTCFullYear()===initialYear&&d.getUTCMonth()+1>initialMonth))return;setYear(d.getUTCFullYear());setMonth(d.getUTCMonth()+1);};
  const exportRecords=async(remittance=false)=>{if(disabled||!filteredRecords.length)return; if(!await ask({title:remittance?'Export Remittance':'Export Payroll',message:'The file contains confidential payroll information.',confirmLabel:'Export'}))return; if(!mounted.current)return;if(!hasLivePayrollToken()){lock();return;}const keys=remittance?['employee_id','full_name','month_year','sss_deduction','philhealth_deduction','pagibig_deduction','mbf_deduction','tax_deduction']:['employee_id','full_name','month_year','gross_pay','sss_deduction','philhealth_deduction','pagibig_deduction','mbf_deduction','tax_deduction','loan_deduction','other_deduction','late_deduction','net_pay','status'];downloadCsv(`UniVITA_${remittance?'Remittance':'Payroll'}_${today}.csv`,keys,filteredRecords.map(r=>keys.map(k=>r[k])));};
  if(!isHR)return <div className="pw-root"><p>HR access required.</p></div>;
  const p=selected?.person;const record=selected?.record;const calc=record||detailPreview?.calc;const summary=selected?.type==='totals';const disabled=busy||loading||Boolean(error);const fieldErrors=p?adjustmentErrors(values,p):{};const hasFieldErrors=Object.keys(fieldErrors).length>0;const remaining=eligible.filter(p=>!savedMap.has(Number(p.id)));const batchReady=remaining.length>0&&remaining.every(p=>previewFor(p)&&batchAttendanceReady(draftFor(p)?.readiness)&&!totalsMismatch(previewFor(p))&&!Object.values(draftFor(p)?.values||{}).some(v=>num(v)!==0));
  return <main className="pw-root">
    <header className="pw-header"><div className="pw-workspace-tabs" aria-label="Payroll workspace"><button className={workspace==='processing'?'active':''} aria-pressed={workspace==='processing'} onClick={()=>switchWorkspace('processing')} disabled={busy}>Payroll Processing</button><button className={workspace==='records'?'active':''} aria-pressed={workspace==='records'} onClick={()=>switchWorkspace('records')} disabled={busy}>Payroll Records</button></div><div className="pw-actions"><button className="pw-btn" disabled={disabled} onClick={load}><RefreshCw size={15}/> Refresh</button><button className="pw-btn" disabled={busy} onClick={lock}><LockKeyhole size={15}/> Lock</button></div></header>
    {error&&<div role="alert" className="pw-error">{error} <button className="pw-btn" onClick={load} disabled={busy||loading}>Retry</button></div>}
    {workspace==='processing'?<>
      <section className="pw-card pw-period"><div><label>Payroll month</label><div className="pw-month"><button aria-label="Previous month" className="pw-icon" disabled={busy} onClick={()=>shiftMonth(-1)}><ChevronLeft size={18}/></button><strong>{months[month-1]} {year}</strong><button aria-label="Next month" className="pw-icon" disabled={busy||(year===initialYear&&month===initialMonth)} onClick={()=>shiftMonth(1)}><ChevronRight size={18}/></button></div></div><div><label htmlFor="pw-cutoff">Cutoff</label><select id="pw-cutoff" value={cutoff} disabled={busy} onChange={e=>setCutoff(e.target.value)}><option value="26-10">26th – 10th</option><option value="11-25">11th – 25th</option></select></div><div className="pw-period-text"><label>Payroll period</label><div className="pw-period-range"><strong>{dateText(period.start)} – {dateText(period.end)}</strong><span className={`pw-status ${incomplete?'pw-pending':'pw-preview'}`}>{incomplete?'Open':'Ready for finalization'}</span></div></div></section>
      <div className="pw-metrics"><Metric label="Eligible instructors" value={loading||error?'—':eligible.length}/><Metric label="Not started" value={loading||error?'—':eligible.length-processed.length-failedPeople.length}/><Metric label="For review" value={loading||error?'—':reviewPeople.length}/><Metric label="Finalized" value={loading||error?'—':savedForPeriod.length}/></div>
      <div className="pw-coverage pw-card"><div className="pw-coverage-info"><span>{loading||error?'Payroll data unavailable.':`${processed.length} of ${eligible.length} eligible instructors calculated.${failedPeople.length? ` ${failedPeople.length} require calculation review.`: ''}`}</span><button className="pw-btn" disabled={disabled||!processingAmounts.length} onClick={openTotals}>View Totals</button></div><div className="pw-progress" aria-label="Payroll preparation progress"><span className="active">1 Preparation</span><span className={processed.length?'active':''}>2 Review</span><span className={savedForPeriod.length?'active':''}>3 Finalization</span></div></div>
      <section className="pw-card"><div className="uv-payroll-toolbar"><nav className="pw-tabs" aria-label="Processing sections">{[['preview','Payroll Preview'],['salary','Salary Details'],['adjust','Adjustments']].map(([k,l])=><button key={k} disabled={busy} className={tab===k?'active':''} aria-pressed={tab===k} onClick={()=>setTab(k)}>{l}</button>)}</nav><div className="pw-toolbar pw-processing-toolbar"><label className="pw-search"><Search size={15}/><input aria-label="Search instructors" placeholder="Search name or ID" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="pw-actions">{tab==='preview'&&<><button className="pw-btn" disabled={disabled} onClick={calculateAll}>{progress?`Calculating ${progress}`:'Calculate / Recalculate'}</button><button className="pw-primary" disabled={disabled||incomplete||!batchReady} onClick={runBatch}>Finalize Batch</button></>}</div></div></div>{incomplete&&tab==='preview'&&<p className="pw-note">Finalization is available after the cutoff end date.</p>}{!incomplete&&tab==='preview'&&remaining.length>0&&!batchReady&&!loading&&!error&&<p className="pw-note">Calculate remaining records and resolve issues before batch finalization. Valid records may be finalized individually.</p>}
      <div className="pw-table-scroll"><table className="pw-table"><thead><tr>{(tab==='salary'?['Employee','Position','Status','Action']:tab==='adjust'?['Employee','Position','Adjustment Status','Action']:['Employee','Position','Payroll Status','Action']).map((h,i)=><th key={h} className={i===3?'pw-end':''}>{h}</th>)}</tr></thead><tbody>{loading||error||!visible.length?<tr><td colSpan={4} className="pw-empty">{loading?<LoadingPanel label="Loading payroll"/>:error?'Payroll unavailable.':'No eligible instructors found.'}</td></tr>:visible.map(emp=>{const saved=savedMap.get(Number(emp.id));const d=draftFor(emp);const hasAdjustments=Object.values(d?.values||{}).some(v=>num(v)!==0);return <tr key={emp.id}><td><strong>{emp.full_name}</strong><small>{emp.employee_id}</small></td><td>{emp.position_level||emp.position||'—'}</td><td>{tab==='salary'?<span className="pw-status pw-preview">Active</span>:tab==='adjust'?<span className="pw-status pw-draft">{saved?'Finalized':hasAdjustments?'Prepared':'Not prepared'}</span>:<>{!saved&&needsReview(d)?<span className="pw-status pw-review">Requires Review</span>:<Status value={saved?.status||(d?.preview?'preview':'draft')}/>}</>}</td><td className="pw-end"><button className="pw-btn" disabled={disabled} onClick={()=>tab==='salary'?openPerson(emp,'salary'):saved?openRecord(saved):openPerson(emp)}>View</button></td></tr>;})}</tbody></table></div><Pagination page={shownPage} pages={pages} count={rows.length} setPage={setPage}/></section>
    </>:<>
      <div className="pw-metrics"><Metric label="Finalized records" value={loading||error?'—':periodRecords.length}/><Metric label="Awaiting payment" value={loading||error?'—':periodRecords.filter(r=>normalize(r.status)==='pending').length}/><Metric label="Paid records" value={loading||error?'—':periodRecords.filter(r=>normalize(r.status)==='paid').length}/><Metric label="Payroll periods" value={loading||error?'—':new Set(periodRecords.map(r=>r.month_year)).size}/></div>
      <section className="pw-card"><div className="uv-payroll-toolbar"><nav className="pw-tabs" aria-label="Payment status">{[['all','All Records'],['pending','Awaiting Payment'],['paid','Paid']].map(([k,l])=><button key={k} disabled={busy} className={decision===k?'active':''} aria-pressed={decision===k} onClick={()=>setDecision(k)}>{l}</button>)}</nav><div className="pw-toolbar pw-records-toolbar"><label className="pw-search"><Search size={15}/><input aria-label="Search payroll records" placeholder="Search name or ID" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Payroll period" value={historyPeriod} disabled={busy} onChange={e=>setHistoryPeriod(e.target.value)}><option value="all">All periods</option>{historyPeriods.map(label=><option key={label}>{label}</option>)}</select><div className="pw-actions"><button className="pw-btn" disabled={disabled||!periodRecords.length} onClick={openTotals}>View Totals</button><button className="pw-btn" disabled={disabled||!filteredRecords.length} onClick={()=>exportRecords(false)}>Export CSV</button><button className="pw-btn" disabled={disabled||!filteredRecords.length} onClick={()=>exportRecords(true)}>Remittance CSV</button></div></div></div><div className="pw-table-scroll"><table className="pw-table pw-records"><thead><tr>{['Payroll period','Employee','Finalized','Payment status','Action'].map((h,i)=><th key={h} className={i===4?'pw-end':''}>{h}</th>)}</tr></thead><tbody>{loading||error||!visible.length?<tr><td colSpan={5} className="pw-empty">{loading?'Loading payroll…':error?'Payroll unavailable.':'No payroll records found.'}</td></tr>:visible.map(r=><tr key={r.id}><td><strong>{r.month_year||'—'}</strong>{r.period_start&&r.period_end&&<small>{dateText(r.period_start)} – {dateText(r.period_end)}</small>}</td><td><strong>{r.full_name}</strong><small>{r.employee_id}</small></td><td>{timestampText(r.finalized_at)}</td><td><Status value={r.status}/></td><td className="pw-end"><button className="pw-btn" disabled={disabled} onClick={()=>openRecord(r)}>View</button></td></tr>)}</tbody></table></div><Pagination page={shownPage} pages={pages} count={rows.length} setPage={setPage}/></section>
    </>}
    {summary&&<Drawer title="Payroll Totals" subtitle={workspace==='records'?(historyPeriod==='all'?'All payroll periods':historyPeriod):period.label} busy={busy} onClose={closeDrawer} footer={<button className="pw-btn" onClick={closeDrawer}>Close</button>}><h3>Confidential Summary</h3><div className="pw-fields"><Field label="Records included" value={workspace==='records'?periodRecords.length:processingAmounts.length}/><Field label="Gross pay" value={money((workspace==='records'?recordTotals:processingTotals).gross)}/><Field label="Total deductions" value={money((workspace==='records'?periodRecords:processingAmounts).every(r=>deductions(r)!=null)?(workspace==='records'?recordTotals:processingTotals).ded:null)}/><Field label="Net pay" value={money((workspace==='records'?recordTotals:processingTotals).net)}/></div><p className="pw-note">{workspace==='records'?'All records for the selected period(s).':'Includes calculated previews and finalized records for the selected cutoff.'}</p></Drawer>}
    {selected&&!summary&&<Drawer title={record?'Payroll Details':editor==='salary'?'Salary Details':'Payroll Review'} subtitle={`${(p||record).full_name} · ${(p||record).employee_id} · ${record?.month_year||period.label}`} busy={busy} notice={drawerNotice} onDismissNotice={()=>setDrawerNotice(null)} onClose={closeDrawer} footer={<><button className="pw-btn" disabled={busy} onClick={closeDrawer}>Close</button>{record?<><button className="pw-btn" disabled={disabled} onClick={()=>printPayslip(record,message=>notify('error',message))}>Print Payslip</button>{workspace==='records'&&normalize(record.status)==='pending'&&<button className="pw-primary" disabled={disabled||totalsMismatch(record)||!canConfirmReadiness(readiness,readinessNote)} onClick={()=>markPaid(record)}>Mark as Paid</button>}</>:editor!=='salary'&&<><button className="pw-btn" disabled={disabled||hasFieldErrors} onClick={calculate}>{busy?'Calculating…':detailPreview?'Recalculate':'Calculate'}</button><button className="pw-primary" disabled={disabled||dirty||hasFieldErrors||!detailPreview||totalsMismatch(detailPreview?.calc)||incomplete||savedMap.has(Number(p.id))||!canConfirmReadiness(readiness,readinessNote)} onClick={finalize}>Finalize Payroll</button></>}</>}>
      {record?<><section className="pw-detail-section"><h3>Payroll Information</h3><div className="pw-fields"><Field label="Payment status" value={<Status value={record.status}/>}/><Field label="Period" value={record.period_start?`${dateText(record.period_start)} – ${dateText(record.period_end)}`:record.month_year}/><Field label="Finalized" value={timestampText(record.finalized_at)}/>{normalize(record.status)==='paid'&&<Field label="Payment confirmed" value={timestampText(record.paid_at)}/>}</div></section>{normalize(record.status)==='pending'&&<ReadinessPanel state={currentReadinessState} note={readinessNote} setNote={setReadinessNote} onRefresh={refreshReadiness} busy={busy}/>}<Breakdown calc={record}/></>:<><section className="pw-detail-section"><h3>Salary Information</h3><div className="pw-fields"><Field label="Position" value={p.position_level||p.position||'—'}/><Field label="Compensation basis" value={salaryBasis(p).basis}/><Field label="Monthly salary" value={money(p.monthly_salary)}/><Field label="Working days / month" value={p.work_days_per_month}/>{salaryBasis(p).basis==='Hourly'&&<Field label="Configured hourly rate" value={money(salaryBasis(p).rate)}/>}</div></section>{editor!=='salary'&&<>{!dirty&&<CalculationReview draft={draftFor(p)}/>}<ReadinessPanel state={currentReadinessState} note={readinessNote} setNote={setReadinessNote} onRefresh={refreshReadiness} busy={busy}/><section className="pw-detail-section"><h3>Adjustments</h3>{!allowanceEligible(p)&&<p className="pw-note">Allowances are not available for this classification.</p>}<div className="pw-adjustments">{adjustmentFields.map(([k,l])=><label key={k}>{l}<input inputMode="decimal" aria-invalid={Boolean(fieldErrors[k])} aria-describedby={fieldErrors[k]?`pw-error-${k}`:undefined} value={values[k]??''} disabled={busy||(!allowanceEligible(p)&&['transport_allowance','meal_allowance','housing_allowance'].includes(k))} onChange={e=>{setValues(old=>({...old,[k]:e.target.value}));setDetailPreview(null);setDrawerNotice(null);}}/>{fieldErrors[k]&&<span className="pw-field-error" id={`pw-error-${k}`} role="alert">{fieldErrors[k]}</span>}</label>)}</div></section>{calc?<Breakdown calc={calc} source={detailPreview.source}/>:(!dirty&&draftFor(p)?.error)?null:<p className="pw-note">Calculate to review earnings and deductions.</p>}</>}</>}
    </Drawer>}{confirmation}
  </main>;
}
function Pagination({page,pages,count,setPage}){return <div className="pw-pagination"><span>{count?`Showing ${(page-1)*PAGE_SIZE+1}–${Math.min(page*PAGE_SIZE,count)} of ${count}`:'0 records'}</span><div className="pw-actions"><button className="pw-icon" aria-label="Previous page" disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft size={17}/></button><span>{page} / {pages}</span><button className="pw-icon" aria-label="Next page" disabled={page>=pages} onClick={()=>setPage(page+1)}><ChevronRight size={17}/></button></div></div>}
