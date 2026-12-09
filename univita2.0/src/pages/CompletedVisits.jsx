import { LoadingPanel } from '../components/WorkspaceLoading';
// src/pages/CompletedVisits.jsx
import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { Calendar, Download, ChevronLeft, ChevronRight, Search, X, RefreshCw } from 'lucide-react';
import { API_BASE } from '../api';
import './CompletedVisits.css';
import './VisitorManagement.css';
import FormalModal from '../components/FormalModal';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const formatToManilaTime = (timestamp) => {
  if (!timestamp) return '—';
  let safeStamp = timestamp;
  if (typeof timestamp === 'string' && timestamp.includes(' ') && !timestamp.includes('T')) {
    safeStamp = `${timestamp.replace(' ', 'T')}+08:00`; // The API's naive SQL datetime is Philippine local time.
  }
  const date = new Date(safeStamp);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
};

const formatVisitTime = (timeStr) => {
  if (!timeStr) return '—';
  const [hour, minute] = timeStr.split(':');
  let h = parseInt(hour, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${minute} ${ampm}`;
};

const CompletedVisits = () => {
  const [visitors, setVisitors] = useState([]);
  const [tab,setTab]=useState('all');
  const [search,setSearch]=useState('');
  const [detail,setDetail]=useState(null);
  const [roster,setRoster]=useState([]);
  const [rosterState,setRosterState]=useState('');
  const [detailTab,setDetailTab]=useState('overview');
  const [activity,setActivity]=useState([]);
  const [activityState,setActivityState]=useState('');
  useEffect(()=>{if(!detail)return;let active=true;setActivity([]);setActivityState('Loading...');axios.get(`${API_BASE}/appointments/${detail.id}/activity`,getAuthHeaders()).then(r=>{if(active){setActivity(r.data||[]);setActivityState('');}}).catch(()=>{if(active)setActivityState('Unable to load activity.');});return()=>{active=false;};},[detail]);
  const openDetail=async v=>{setDetail(v);setDetailTab('overview');setRoster([]);setRosterState('');if(Number(v.companion_count)>0){setRosterState('Loading...');try{const r=await axios.get(`${API_BASE}/appointments/${v.id}/group-roster`,getAuthHeaders());setRoster(r.data?.companions||[]);setRosterState('');}catch{setRosterState('Unable to load group members.');}}};
  const statusOf=v=>Number(v.no_show)===1?'No-show':'Completed';
  const filteredVisitors=visitors.filter(v=>(tab==='all'||statusOf(v)===tab)&&`${v.first_name} ${v.last_name} ${v.id}`.toLowerCase().includes(search.trim().toLowerCase()));
  const [fetchError, setFetchError] = useState('');
  const [loading, setLoading] = useState(false);

  const phToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  });
  const [endDate, setEndDate] = useState(() => phToday());

  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  const fetchHistory = useCallback(async () => {
    if (!startDate || !endDate || startDate > endDate) {
      setVisitors([]); setFetchError('Choose a valid date range.');
      return;
    }
    setLoading(true);
    setFetchError('');
    try {
      const res = await axios.get(`${API_BASE}/visitor-requests/history`, {
        params: { startDate, endDate, includeNoShow: "1" },
        ...getAuthHeaders()
      });
      setVisitors(Array.isArray(res.data) ? res.data : []);
      setCurrentPage(1);
    } catch (err) {
      console.error('Failed to fetch visitor history', err);
      setVisitors([]);
      const message = err.response?.data?.error || 'Failed to load history';
      setFetchError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => { fetchHistory(); }, [fetchHistory]);

  const exportToCSV = () => {
    const headers = ['Name', 'Status', 'Visit Date', 'Checked In', 'Checked Out', 'Duration', 'Destination', 'BLE Tag'];
    const rows = filteredVisitors.map(v => [
      `${v.first_name} ${v.last_name}`,
      statusOf(v),
      v.visit_date,
      formatToManilaTime(v.arrived_at),
      formatToManilaTime(v.returned_at),
      v.duration,
      v.destination || '—',
      v.ble_id || '—'
    ]);
    const csvCell = value => {
      const raw = String(value ?? '');
      const safe = /^[\s\uFEFF]*[=+@\-\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csvContent = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `visitor_history_${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('CSV exported successfully');
  };

  const totalPages = Math.ceil(filteredVisitors.length / rowsPerPage) || 1;
  const startIndex = (currentPage - 1) * rowsPerPage;
  const currentVisitors = filteredVisitors.slice(startIndex, startIndex + rowsPerPage);
  useEffect(()=>{setCurrentPage(1);},[tab,search]);

  const handleRowsChange = (e) => {
    setRowsPerPage(Number(e.target.value));
    setCurrentPage(1);
  };

  return (
    <div className="cv-container uv-compact-visitor uv-records-page">
      <div className="cv-header">
        <div>
          
          <p className="cv-subtitle">Browse historical visitor records and export for reporting.</p>
        </div>
      </div>

      <section className="cv-overview" aria-label="Visit record summary">
        <div className="cv-overview-item"><span>Total Records</span><strong>{visitors.length}</strong></div><div className="cv-overview-item"><span>Completed</span><strong>{visitors.filter(v=>statusOf(v)==='Completed').length}</strong></div><div className="cv-overview-item"><span>No-show</span><strong>{visitors.filter(v=>statusOf(v)==='No-show').length}</strong></div>
      </section>
      <div className="uv-workspace-toolbar uv-records-toolbar">
        <div className="uv-toolbar-top">
          <div className="uv-status-tabs" role="group" aria-label="Visit record status">
            {[
              ['all', 'All Records', visitors.length],
              ['Completed', 'Completed', visitors.filter(v => statusOf(v) === 'Completed').length],
              ['No-show', 'No-show', visitors.filter(v => statusOf(v) === 'No-show').length]
            ].map(([id, label, count]) => (
              <button type="button" key={id} aria-pressed={tab === id} className={`uv-status-tab ${tab === id ? 'is-active' : ''}`} onClick={() => setTab(id)}>
                {label}<span className="uv-tab-count">{count}</span>
              </button>
            ))}
          </div>
          <div className="uv-toolbar-actions">
            <button type="button" className="uv-control-btn" onClick={fetchHistory} disabled={loading}><RefreshCw size={14} /> Refresh</button>
            <button type="button" className="uv-control-btn uv-primary-control" onClick={exportToCSV} disabled={loading || Boolean(fetchError) || filteredVisitors.length === 0}><Download size={14} /> Export CSV</button>
          </div>
        </div>
        <div className="uv-toolbar-filters uv-records-filters">
          <div className="uv-field uv-search-field"><label htmlFor="uv-record-search">Search</label>
            <span className="uv-search-control"><Search size={15} aria-hidden="true" /><input id="uv-record-search" type="search" aria-label="Search records" placeholder="Name or reference" value={search} onChange={e => setSearch(e.target.value)} />
              {search && <button type="button" className="uv-clear-input" aria-label="Clear search" onClick={() => setSearch('')}><X size={14}/></button>}
            </span>
          </div>
          <label className="uv-field"><span>Start date</span><input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></label>
          <label className="uv-field"><span>End date</span><input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></label>
          <span className="uv-record-count uv-filter-count" aria-live="polite">{filteredVisitors.length} records</span>
        </div>
      </div>

      {loading ? (
        <LoadingPanel label="Loading visit records"/>
      ) : fetchError ? (
        <div className="cv-empty-state" role="alert"><p>Unable to load visit records: {fetchError}</p></div>
      ) : filteredVisitors.length === 0 ? (
        <div className="cv-empty-state">
          <Calendar size={26} className="empty-icon" />
          <p>No visit records found.</p><span>Try a different date range or adjust the filters.</span>
        </div>
      ) : (
        <div className="cv-table-wrapper">
          <div className="cv-table-scroll">
            <table className="cv-table">
              <thead>
                <tr>
                  <th>Visitor Name</th>
                  <th>Visit Date</th>
                  <th>Checked In</th>
                  <th>Checked Out</th>
                  <th>Duration</th>
                  <th>Destination</th>
                  <th>Status</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {currentVisitors.map(v => (
                  <tr key={v.id}>
                    <td>
                      <div className="cv-name">{v.first_name} {v.last_name}</div>
                      <div className="cv-email">Ref. {v.id}</div>
                    </td>
                    <td>
                      <div className="cv-date-text">{v.visit_date}</div>
                      <div className="cv-time-text">{formatVisitTime(v.visit_time)}</div>
                    </td>
                    <td className="font-medium text-gray-900">{formatToManilaTime(v.arrived_at)}</td>
                    <td className="font-medium text-gray-900">{formatToManilaTime(v.returned_at)}</td>
                    <td>
                      <span className="cv-duration-badge">{v.duration}</span>
                    </td>
                    <td className="cv-destination" title={v.destination}>{v.destination || '—'}</td>
                    <td><span className={`uv-detail-status ${statusOf(v) === 'No-show' ? 'is-neutral' : 'is-positive'}`}>{statusOf(v)}</span></td><td><button className="uv-visit-view" onClick={()=>openDetail(v)}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="cv-pagination-footer">
            <div className="cv-rows-selector">
              <span>Rows per page:</span>
              <select
                className="cv-select"
                value={rowsPerPage}
                onChange={handleRowsChange}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="cv-page-controls">
              <button
                className="cv-page-btn"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              >
                <ChevronLeft size={18} />
              </button>

              <span className="cv-page-info">
                Page {currentPage} of {totalPages}
              </span>

              <button
                className="cv-page-btn"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        </div>
      )}
      <FormalModal show={Boolean(detail)} title="Visit Details" onClose={()=>setDetail(null)} footer={<button className="uv-visit-view" onClick={()=>setDetail(null)}>Close</button>} wide>
        {detail&&<div className="uv-record-detail"><div className="uv-detail-heading"><div><span className="uv-detail-kicker">Visit record · Ref. {detail.id}</span><h4>{detail.first_name} {detail.last_name}</h4></div><span className={`uv-detail-status ${statusOf(detail) === 'No-show' ? 'is-neutral' : 'is-positive'}`}>{statusOf(detail)}</span></div><div className="uv-visit-tabs"><button className={detailTab==='overview'?'active':''} onClick={()=>setDetailTab('overview')}>Overview</button>{Number(detail.companion_count)>0&&<button className={detailTab==='group'?'active':''} onClick={()=>setDetailTab('group')}>Group Members</button>}<button className={detailTab==='activity'?'active':''} onClick={()=>setDetailTab('activity')}>Activity</button></div>
          {detailTab==='overview'?<dl className="uv-visit-details uv-record-detail-grid"><div><dt>Visit date</dt><dd>{detail.visit_date}</dd></div><div><dt>Purpose</dt><dd>{detail.reason||'Not recorded'}</dd></div><div><dt>Destination</dt><dd>{detail.destination||'Not recorded'}</dd></div><div><dt>Registered persons</dt><dd>{detail.companion_count==null?'Not recorded':Number(detail.companion_count)+1}</dd></div><div><dt>Check-in</dt><dd>{formatToManilaTime(detail.arrived_at)}</dd></div><div><dt>Check-out</dt><dd>{formatToManilaTime(detail.returned_at)}</dd></div><div><dt>Duration</dt><dd>{detail.duration||'—'}</dd></div><div><dt>Tag</dt><dd>{detail.ble_id||'Not recorded'}</dd></div><div><dt>Tag return</dt><dd>{Number(detail.returned)===1?'Returned':'Not applicable'}</dd></div></dl>:detailTab==='activity'?<div className="uv-detail-table-scroll">{activityState?<p>{activityState}</p>:activity.length?<table className="cv-table"><thead><tr><th>Action</th><th>Recorded by</th><th>Recorded at (PHT)</th></tr></thead><tbody>{activity.map(a=><tr key={a.id}><td>{String(a.action).toLowerCase().replace(/_/g,' ')}</td><td>{a.actor_name||'Not recorded'}</td><td>{a.recorded_at}</td></tr>)}</tbody></table>:<p>No recorded activity.</p>}</div>:<div className="uv-detail-table-scroll">{rosterState?<p>{rosterState}</p>:<table className="cv-table"><thead><tr><th>Companion</th><th>Recorded status</th></tr></thead><tbody>{roster.map(v=><tr key={v.id}><td>{v.visitor_name}</td><td>{v.status}</td></tr>)}</tbody></table>}</div>}
        </div>}
      </FormalModal>
    </div>
  );
};

export default CompletedVisits;