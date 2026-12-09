import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, Eye, RefreshCw, ShieldCheck } from 'lucide-react';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';
import './IncidentReports.css';
import {flushSync} from 'react-dom';
import {ReportDocument,ReportPreview,ReportSection,ReportFields,reportDate} from './ReportDocument';

const phDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const phTime = (value) => {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(/Z$|[+-]\d\d:\d\d$/.test(String(value)) ? value : `${String(value).replace(' ', 'T')}+08:00`);
  return isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString('en-US', {
    timeZone: 'Asia/Manila', year:'numeric', month:'short', day:'numeric', hour:'numeric', minute:'2-digit', hour12:true
  });
};
const getHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` } });
const typeMeta = {
  instructor: { label:'Instructor Location Events', description:'GPS, geofence and flagged location observations. Review before confirming incidents.' },
  visitor: { label:'Visitor Tracking Incidents', description:'Incident-related visitor observations. Review before confirming incidents.' },
  activity: { label:'Visitor Tracking Activity', description:'Recorded visitor tracking activity for the selected date.' }
};
const IncidentReports = () => {
  const role = getUserRole();
  // A prop must never grant permissions that are absent from the active session.
  const allowed = ['admin', 'hr_admin', 'security'].includes(role);
  const availableTypes = role === 'admin' ? ['instructor', 'visitor', 'activity']
    : role === 'hr_admin' ? ['instructor'] : role === 'security' ? ['visitor', 'activity'] : [];
  const [type, setType] = useState(availableTypes[0] || '');
  const [date, setDate] = useState(phDay);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [revision, setRevision] = useState(0);
  const [lastLoaded, setLastLoaded] = useState(null);
  const printContext=useRef(null);
  printContext.current={role,type,date,revision,preview,records,loading,error};
  useEffect(()=>()=>{printContext.current=null;},[]);

  useEffect(() => {
    if (!availableTypes.includes(type)) setType(availableTypes[0] || '');
  }, [role, type]);

  useEffect(() => {
    if (!allowed || !type || !availableTypes.includes(type)) return;
    const controller = new AbortController();
    const load = async () => {
      setLoading(true); setError(''); setRecords([]); setPreview(null);
      try {
        const options = { ...getHeaders(), signal:controller.signal, params:{ date, type } };
        const response = await axios.get(`${API_BASE}/reports/tracking-evidence`, options);
        if (!response.data?.success || !Array.isArray(response.data.records)) {
          throw new Error('Unable to load report.');
        }
        const result = response.data.records;
        if (!controller.signal.aborted) {
          setRecords(result.sort((a,b) => String(b.date || '').localeCompare(String(a.date || ''))));
          setLastLoaded(new Date());
        }
      } catch (err) {
        if (controller.signal.aborted || axios.isCancel(err)) return;
        const status = err.response?.status;
        setError(status === 403 ? 'Your account is not authorized to view this report source.'
          : status === 401 ? 'Your session has expired. Sign in again.'
          : 'Unable to load report.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [allowed, type, date, revision, role]);

  const selectedType = typeMeta[type];
  const summary = useMemo(() => ({
    count:records.length,
    warnings:records.filter(r => r.severity === 'warning').length,
    reviews:records.filter(r => r.severity === 'requires_review').length
  }), [records]);
  const makeSnapshot = (item) => ({ ...item, period:date, reportType:type, preparedAt:new Date(),
    documentRef:`UNV-${type === 'instructor' ? 'INS' : type === 'visitor' ? 'VIS' : 'ACT'}-${date.replace(/-/g,'')}-${item?.id ?? 'SUMMARY'}` });
  const openPreview = (item) => { setPreview(makeSnapshot(item)); };
  const preparePrint = async () => {
    if (!preview || loading || error || !records.some(r=>r.key===preview.key)) throw new Error('Report unavailable');
    const requested=printContext.current;
    const response=await axios.post(`${API_BASE}/reports/tracking-evidence/print-request`,{type:preview.reportType,date:preview.period,key:preview.key},getHeaders());
    const current=printContext.current;
    if(!response.data?.success||!response.data?.record||!current||current.role!==requested.role||getUserRole()!==requested.role||current.type!==requested.type||current.date!==requested.date||current.revision!==requested.revision||current.preview!==requested.preview)throw new Error('Report unavailable');
    const snapshot={...response.data.record,key:preview.key,period:preview.period,reportType:preview.reportType,preparedAt:new Date(),auditId:response.data.audit_id,documentRef:preview.documentRef};
    flushSync(()=>setPreview(snapshot));
  };

  if (!allowed || !availableTypes.length) return <div className="ir-root" role="alert">Reports access is restricted.</div>;

  return (
    <section className="ir-root">
      <header className="ir-heading">
        <div><h2>Tracking Reports</h2></div>
        <span className="ir-access"><ShieldCheck size={15}/> {role === 'security' ? 'Security' : role === 'hr_admin' ? 'HR Personnel' : 'Administrator'} scope</span>
      </header>
      <div className="ir-panel ir-filters">
        <label>Report Type
          <select value={type} onChange={e => setType(e.target.value)} disabled={loading}>
            {availableTypes.map(key => <option key={key} value={key}>{typeMeta[key].label}</option>)}
          </select>
        </label>
        <label>Date
          <input type="date" value={date} max={phDay()} disabled={loading} onChange={e => setDate(e.target.value)} />
        </label>
        <button type="button" className="ir-button ir-button-subtle" onClick={() => setRevision(v => v + 1)} disabled={loading}><RefreshCw size={15}/> Refresh</button>
      </div>
      <p className="ir-context">{selectedType?.description}</p>
      <div className="ir-stats">
        <div><span>Recorded events</span><strong>{loading || error ? '—' : summary.count}</strong></div>
        <div><span>Warnings</span><strong>{loading || error ? '—' : summary.warnings}</strong></div>
        <div><span>Requires review</span><strong>{loading || error ? '—' : summary.reviews}</strong></div>
      </div>
      <div className="ir-panel ir-records">
        <div className="ir-records-top"><h3>Recorded Events</h3><span>{lastLoaded ? `Last refreshed: ${phTime(lastLoaded)}` : 'Not loaded'}</span></div>
        {error ? <div role="alert" className="ir-error"><AlertTriangle size={16}/>{error}</div>
          : loading ? <LoadingPanel label="Loading report"/>
          : records.length === 0 ? <p className="ir-empty">No records for this date.</p>
          : <div className="ir-table-scroll"><table><thead><tr><th>Date / Time</th><th>Person</th><th>Event Category</th><th>Classification</th><th>Action</th></tr></thead><tbody>
            {records.map(item => <tr key={item.key}>
              <td>{phTime(item.date)}</td><td><b>{item.subject}</b><small>{item.reference}</small></td>
              <td>{item.category}</td>
              <td><span className={`ir-status ${item.severity}`}>{item.severity === 'requires_review' ? 'Requires Review' : item.severity === 'warning' ? 'Warning' : 'Information'}</span></td>
              <td><button type="button" className="ir-button ir-button-subtle" onClick={() => openPreview(item)}><Eye size={14}/> View</button></td>
            </tr>)}
          </tbody></table></div>}
      </div>
      <p className="ir-disclaimer"><AlertTriangle size={14}/> Recorded observations are not confirmed incidents. Review evidence before formal sign-off.</p>

      {preview && <ReportPreview subtitle={preview.documentRef} onClose={()=>setPreview(null)} preparePrint={preparePrint} guard={()=>getUserRole()===role&&availableTypes.includes(preview.reportType)&&!loading&&!error&&records.some(r=>r.key===preview.key)}>
        <ReportDocument title={typeMeta[preview.reportType].label} metadata={[
          ['Reference',preview.documentRef],['Reporting Date',reportDate(preview.period)],['Prepared (PHT)',phTime(preview.preparedAt)],['Classification',preview.severity==='requires_review'?'Requires Review':preview.severity==='warning'?'Warning':'Information'],...(preview.auditId!=null?[['Print Reference',preview.auditId]]:[])
        ]} signatures={['Prepared / Retrieved By','Reviewed By','Acknowledged By']}>
          <ReportSection title="Subject and Event Details"><ReportFields fields={[
            ['Subject',preview.subject],['Record Identifier',preview.reference],['Recorded At (PHT)',phTime(preview.date)],['Event Category',preview.category],['Location / Last Known Position',preview.location],['Evidence Source',preview.origin],['Verification Status','Not independently verified']
          ]}/></ReportSection>
          <ReportSection title="Recorded Observation"><p className="ur-observation">{preview.description||'Not recorded'}</p></ReportSection>
          <ReportSection title="Review Notes"><p className="ur-note">Recorded observations do not establish misconduct or an emergency. Review supporting evidence before confirming any incident. Signature fields are for authorized personnel to complete.</p></ReportSection>
        </ReportDocument>
      </ReportPreview>}
    </section>
  );
};

export default IncidentReports;
