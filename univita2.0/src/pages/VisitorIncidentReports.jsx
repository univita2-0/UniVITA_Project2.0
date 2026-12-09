import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { API_BASE } from '../api';
import './VisitorIncidentReports.css';
import {ReportDocument,ReportPreview,ReportSection,ReportFields,ReportTable} from './ReportDocument';
import {timestampLabel} from '../utils/employeeRequests';
import {useFormalConfirm} from '../components/FormalConfirmModal';

const STATUSES = [
  ['all', 'All statuses'],
  ['pending_review', 'Pending review'],
  ['under_review', 'Under review'],
  ['dismissed', 'Dismissed'],
  ['confirmed_incident', 'Confirmed incident']
];

const formatStatus = value => ({
  pending_review: 'Pending review',
  under_review: 'Under review',
  dismissed: 'Dismissed',
  confirmed_incident: 'Confirmed incident'
}[value] || 'Pending review');

const safeCSV = value => {
  const raw = String(value ?? '');
  const safe = /^[\s\uFEFF]*[=+@\-\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

const monthRange = month => {
  const [year, number] = month.split('-').map(Number);
  return {
    start: `${month}-01`,
    end: `${month}-${String(new Date(year, number, 0).getDate()).padStart(2, '0')}`
  };
};

const dateText = timestampLabel;

const VisitorIncidentReports = ({ month, canExport = false }) => {
  const [status, setStatus] = useState('all');
  const {ask,confirmation}=useFormalConfirm();
  const [search,setSearch]=useState('');
  const [records, setRecords] = useState([]);
  const [capped, setCapped] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [evidence, setEvidence] = useState(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceError, setEvidenceError] = useState('');
  const requestRef = useRef(0);
  const exportContext=useRef({});exportContext.current={month,status,revision,loading,error,canExport,records};
  useEffect(()=>()=>{exportContext.current={};},[]);
  const evidenceRef = useRef(0);

  const load = useCallback(async (signal, requestId) => {
    setLoading(true);
    setError(''); setRecords([]); setCapped(false);
    try {
      const { start, end } = monthRange(month);
      const { data } = await axios.get(`${API_BASE}/visitor-incident-reports`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` },
        params: { startDate: start, endDate: end, status },
        signal
      });
      if (!data?.success || !Array.isArray(data.records)) throw new Error('Invalid report response.');
      if (requestRef.current !== requestId || signal.aborted) return;
      setRecords(data.records);
      setCapped(Boolean(data.capped));
    } catch (err) {
      if (signal.aborted || requestRef.current !== requestId) return;
      setRecords([]);
      setError('Unable to load report.');
    } finally {
      if (!signal.aborted && requestRef.current === requestId) setLoading(false);
    }
  }, [month, status]);

  useEffect(() => {
    evidenceRef.current++; setEvidence(null); setEvidenceError(''); setEvidenceLoading(false);
    const controller = new AbortController();
    const requestId = ++requestRef.current;
    load(controller.signal, requestId);
    return () => controller.abort();
  }, [load, revision]);

  const totals = useMemo(() => ({
    observations: records.length,
    confirmed: records.filter(r => r.reviewStatus === 'confirmed_incident').length,
    pending: records.filter(r => ['pending_review','under_review'].includes(r.reviewStatus)).length,
    dismissed: records.filter(r => r.reviewStatus === 'dismissed').length
  }), [records]);

  const fetchEvidence = async eventId => {
    const current = ++evidenceRef.current;
    setEvidence(null);
    setEvidenceError('');
    setEvidenceLoading(true);
    try {
      const { data } = await axios.get(`${API_BASE}/visitor-incident-reports/${eventId}/evidence`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
      });
      if (!data?.success || !data.observation || !Array.isArray(data.reviewHistory)) throw new Error('Invalid evidence response.');
      if (current === evidenceRef.current) setEvidence(data);
    } catch (err) {
      if (current === evidenceRef.current) setEvidenceError('Unable to load evidence.');
    } finally {
      if (current === evidenceRef.current) setEvidenceLoading(false);
    }
  };

  const exportCSV = async () => {
    if (!canExport || loading || error || !records.length) return;
    if(!await ask({title:'Export Report',message:'This report may contain confidential information.',confirmLabel:'Export'})) return;
    const current=exportContext.current;if(current.month!==month||current.status!==status||current.revision!==revision||current.records!==records||current.loading||current.error||!current.canExport)return;
    const headers = ['Event ID', 'Observed At (PHT)', 'Visitor', 'BLE Tag', 'Floor', 'Room', 'Observation', 'Review Status', 'Reviewed By', 'Reviewed At (PHT)', 'Review Notes', 'Audit ID'];
    const rows = records.map(r => [r.eventId, dateText(r.observedAt), r.visitorName, r.bleId, r.floor, r.room, r.eventType, formatStatus(r.reviewStatus), r.reviewedBy, dateText(r.reviewedAt), r.reviewNotes, r.auditId]);
    const contents = '\uFEFF' + [headers, ...rows].map(row => row.map(safeCSV).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `Visitor_Incident_Report_${month}_${status}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const visible=records.filter(r=>[r.visitorName,r.bleId,r.eventType,r.reviewStatus].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase()));
  return (
    <section className="vir-root" aria-label="Visitor incident reports">
      <div className="vir-toolbar">
        <div className="vir-toolbar-title">
          <h3>Visitor Incident Reports</h3>
          <p>Reviewed BLE tracking observations for the selected reporting period.</p>
        </div>
        <div className="vir-actions"><label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, tag or event"/></label>
          <label>Review status
            <select value={status} onChange={e => setStatus(e.target.value)} disabled={loading}>
              {STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button type="button" className="vir-button" onClick={() => setRevision(v => v + 1)} disabled={loading}>Refresh</button>
          {canExport && <button type="button" className="vir-button vir-primary" onClick={exportCSV} disabled={loading || Boolean(error) || !records.length}>Export CSV</button>}
        </div>
      </div>

      <div className="vir-stats">
        <div><span>Observations</span><strong>{loading || error ? '—' : totals.observations}</strong></div>
        <div><span>Confirmed incidents</span><strong>{loading || error ? '—' : totals.confirmed}</strong></div>
        <div><span>Awaiting review</span><strong>{loading || error ? '—' : totals.pending}</strong></div>
        <div><span>Dismissed events</span><strong>{loading || error ? '—' : totals.dismissed}</strong></div>
      </div>

      {capped && !loading && !error && <p className="vir-note">Showing up to 1,000 records. Totals and exports may be incomplete.</p>}
      <div className="vir-panel">
        <div className="vir-panel-heading"><h3>Recorded observations</h3><span>{loading ? 'Loading...' : `${visible.length} of ${records.length} records`}</span></div>
        {error ? <p className="vir-error" role="alert">{error}</p> : (
          <div className="vir-table-scroll">
            <table>
              <thead><tr><th>Observed at (PHT)</th><th>Visitor / Tag</th><th>Event</th><th>Review decision</th><th>Action</th></tr></thead>
              <tbody>
                {!visible.length && <tr><td colSpan="5" className="vir-empty">{loading ? 'Loading report records...' : 'No matching observations for the selected period.'}</td></tr>}
                {visible.map(r => <tr key={r.eventId}>
                  <td>{dateText(r.observedAt)}</td>
                  <td><strong>{r.visitorName || 'Unknown visitor'}</strong><small>{r.bleId || 'No tag'}</small></td>
                  
                  <td>{r.eventType === 'signal_lost' ? 'Signal lost' : 'Unexpected room stay'}</td>
                  <td><span className={`vir-status vir-${r.reviewStatus}`}>{formatStatus(r.reviewStatus)}</span></td>
                  
                  <td><button type="button" className="vir-button" onClick={() => fetchEvidence(r.eventId)}>View</button></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="vir-disclaimer">Signal interruptions and unusual room stays are system observations, not verified incidents. Only an authorized review marked “Confirmed incident” is counted as confirmed.</p>

      {(evidence || evidenceLoading || evidenceError) && (
        <ReportPreview title="Event Evidence" canPrint={false} onClose={()=>{evidenceRef.current++;setEvidence(null);setEvidenceError('');setEvidenceLoading(false);}}>
          {evidenceLoading?<p className="vir-empty">Loading evidence…</p>:evidenceError?<p className="vir-error" role="alert">{evidenceError}</p>:evidence&&<ReportDocument title="Visitor Incident Evidence" metadata={[
            ['Event Reference',evidence.observation.id],['Recorded At (PHT)',dateText(evidence.observation.observed_at)]
          ]} signatures={[]}><ReportSection title="Recorded Observation"><ReportFields fields={[
            ['Visitor',evidence.observation.visitor_name||'Unknown visitor'],['BLE Tag',evidence.observation.ble_id],['Observation',evidence.observation.event_type==='signal_lost'?'Signal lost':evidence.observation.event_type==='unexpected_room_stay'?'Unexpected room stay':String(evidence.observation.event_type||'Not recorded').replace(/_/g,' ')],['Location',`Floor ${evidence.observation.floor||'—'} / ${evidence.observation.current_room||'—'}`]
          ]}/></ReportSection><ReportSection title="Review History">{evidence.reviewHistory.length?<ReportTable headers={['Decision','Reviewed By','Reviewed At (PHT)','Remarks']} rows={evidence.reviewHistory.map(entry=>[formatStatus(entry.decision?.status),entry.reviewer,dateText(entry.reviewedAt),entry.decision?.notes||'No remarks recorded.'])}/>:<p className="ur-note">No review decisions recorded.</p>}</ReportSection><p className="ur-note">This record documents a BLE observation and recorded review decisions. It does not independently establish misconduct or an emergency.</p></ReportDocument>}
        </ReportPreview>
      )}{confirmation}
    </section>
  );
};

export default VisitorIncidentReports;
