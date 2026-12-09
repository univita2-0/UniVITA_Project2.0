import { LoadingPanel, LoadError } from '../components/WorkspaceLoading';
import RegisterGroupVisit from './RegisterGroupVisit';
// src/pages/TodayVisitors.jsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { User, Info, RefreshCw, ChevronLeft, ChevronRight, Users, CheckCircle2, Search } from 'lucide-react';
import { API_BASE } from '../api';
import FormalModal from '../components/FormalModal';
import './VisitorManagement.css';
import './TodayVisitors.css';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

export const FLOOR_3_ROOMS = ['Classroom', 'AHA Room', 'Private Room', 'Operating Room', 'Delivery Room', 'NICU', 'ICU', 'Library', 'Breakout Room 1', 'Breakout Room 2', 'Breakout Room 3', 'Faculty Room', 'Main Entrance'];
export const FLOOR_5_ROOMS = ['Lounge / IV Drip', 'Operating Room', 'Delivery Room', 'ICU', 'Educ Head', 'Executive', 'Conference', 'Creatives', 'Debrief Room', 'Lobby', 'Entrance', 'AHA Room', 'Classroom 1', 'Classroom 2', 'HR / Admin', 'Pantry', 'Toilet'];

const formatTo12Hour = (timeStr) => {
  if (!timeStr) return '—';
  const [hour, minute] = timeStr.split(':');
  let h = parseInt(hour, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${minute} ${ampm}`;
};

const renderBatteryValidation = (mV) => {
  if (!mV || isNaN(mV) || mV <= 0) {
    return <span className="tv-mono-text" style={{ color: '#94A3B8' }}>Awaiting Telemetry...</span>;
  }

  if (mV > 3600 || mV < 2000) {
    return (
      <div className="tv-batt-alert">
        <span className="tv-batt-val error">{mV} mV</span>
        <span className="tv-batt-status error">Data Anomaly</span>
      </div>
    );
  }

  const minVoltage = 2000;
  const maxVoltage = 3000;
  const percentage = Math.min(100, Math.max(0, Math.round(((mV - minVoltage) / (maxVoltage - minVoltage)) * 100)));
  
  let statusClass = 'good';
  if (percentage <= 20) statusClass = 'critical';
  else if (percentage <= 50) statusClass = 'warning';

  return (
    <div className="tv-batt-container">
      <div className="tv-batt-header">
        <span className={`tv-batt-val ${statusClass}`}>{mV} mV</span>
        <span className={`tv-batt-pct ${statusClass}`}>{percentage <= 20 ? "Low" : percentage <= 50 ? "Warning" : "Normal"}</span>
      </div>
      {percentage <= 20 && <span className="tv-batt-status critical">Replace CR2032</span>}
    </div>
  );
};

const TodayVisitors = () => {
  const [selectedDate, setSelectedDate] = useState(() => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
  const [visitors, setVisitors] = useState([]);
  const [visitTab,setVisitTab] = useState('awaiting');
  const [search,setSearch] = useState('');
  const [visitType,setVisitType] = useState('all');
  const [arrivalTarget,setArrivalTarget] = useState(null);
  const [checkingIn,setCheckingIn] = useState(false);
  const [record,setRecord] = useState(null);
  const [allBleTags, setAllBleTags] = useState([]);
  const [availableBleTags, setAvailableBleTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [visitError, setVisitError] = useState('');
  const [loadedDate, setLoadedDate] = useState('');
  const visitRequest = useRef(null);
  const currentDate = useRef(selectedDate);
  currentDate.current = selectedDate;
  const [stats, setStats] = useState({ total: 0, arrived: 0, noShow: 0, returned: 0 });
  const [assignments, setAssignments] = useState({});
  const [groupVisitor, setGroupVisitor] = useState(null);
  const [groupRoster, setGroupRoster] = useState([]);
  const [groupLoading, setGroupLoading] = useState(false);
  const [groupSaving, setGroupSaving] = useState(false);
  const [groupError, setGroupError] = useState('');
  const [groupConfirmCheckout, setGroupConfirmCheckout] = useState(false);

  const [showNoShowModal, setShowNoShowModal] = useState(false);
  const [noShowTargetId, setNoShowTargetId] = useState(null);
  const [showTagsModal, setShowTagsModal] = useState(false);
  const [tagsLoading, setTagsLoading] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnTargetId, setReturnTargetId] = useState(null);

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const [tagsCurrentPage, setTagsCurrentPage] = useState(1);
  const tagsPerPage = 10;

  useEffect(() => { setCurrentPage(1); }, [selectedDate, visitTab, search, visitType]);

  const fetchVisitorsForDate = useCallback(async (date) => {
    if (date !== currentDate.current) return;
    visitRequest.current?.abort();
    const controller = new AbortController();
    visitRequest.current = controller;
    setLoading(true); setVisitError('');
    try {
      const res = await axios.get(`${API_BASE}/visitor-requests`, {
        signal: controller.signal,
        params: { date, status: 'APPROVED' },
        ...getAuthHeaders()
      });
      if (controller.signal.aborted || date !== currentDate.current) return;
      if (!Array.isArray(res.data)) throw new Error('Invalid visit response');
      const data = res.data;
      setLoadedDate(date);
      
      setVisitors(data);
      
      setStats({
        total: data.length,
        arrived: data.filter(v => v.arrived == 1 && v.returned != 1).length,
        noShow: data.filter(v => v.no_show == 1).length,
        returned: data.filter(v => v.returned == 1).length,
      });
    } catch (err) {
      if (!controller.signal.aborted && date === currentDate.current) setVisitError('Unable to load visits.');
    } finally {
      if (!controller.signal.aborted && date === currentDate.current) setLoading(false);
    }
  }, []);

  const fetchBleTags = useCallback(async () => {
    setTagsLoading(true);
    try {
      const [tagsRes, inUseRes] = await Promise.all([
        axios.get(`${API_BASE}/ble-tags`, getAuthHeaders()),
        axios.get(`${API_BASE}/ble-tags/in-use`, getAuthHeaders())
      ]);
      setTagsCurrentPage(1);
      const allTags = tagsRes.data.map(tag => ({
        ...tag,
        inUse: inUseRes.data.includes(tag.ble_id) || tag.current_status === 'IN USE'
      }));
      setAllBleTags(allTags);
      setAvailableBleTags(allTags.filter(tag => !tag.inUse));
      setTagsCurrentPage(1);
    } catch (err) {
      setAllBleTags([]);setAvailableBleTags([]);toast.error('Unable to load tracking devices.');
    } finally {
      setTagsLoading(false);
    }
  }, []);

  useEffect(() => { fetchVisitorsForDate(selectedDate); return () => visitRequest.current?.abort(); }, [selectedDate, fetchVisitorsForDate]);
  useEffect(() => { fetchBleTags(); }, [fetchBleTags]);

  const handleAssignmentChange = (visitorId, field, value) => {
    setAssignments(prev => {
      const current = prev[visitorId] || { floor: '', room: '', bleId: '' };
      const updated = { ...current, [field]: value };
      if (field === 'floor') updated.room = '';
      return { ...prev, [visitorId]: updated };
    });
  };

  const openGroup = async (visitor) => {
    setGroupVisitor(visitor);
    setGroupRoster([]);
    setGroupError('');
    setGroupConfirmCheckout(false);
    setGroupLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/appointments/${visitor.id}/group-roster`, getAuthHeaders());
      setGroupRoster(res.data?.companions || []);
    } catch (err) {
      setGroupError(err.response?.data?.message || 'Unable to load the companion list.');
    } finally { setGroupLoading(false); }
  };

  const updateGroupEntry = (id, status) => {
  setGroupRoster(prev =>
    prev.map(visitor =>
      visitor.id === id
        ? { ...visitor, status }
        : visitor
    )
  );

  setGroupError('');
};
  const saveGroupRoster = async () => {
    if (!groupVisitor || groupSaving || groupLoading) return false;
    const arrived = Number(groupVisitor.arrived) === 1;
    if (!arrived && groupRoster.some(v => v.status === 'pending')) {
      setGroupError('Verify every companion as Present or Absent before checking in the representative.');
      return false;
    }
    if (arrived && groupRoster.some(v => v.status === 'pending')) {
      setGroupError('Companion verification is incomplete.');
      return false;
    }
    setGroupSaving(true);
    setGroupError('');
    try {
      const res = await axios.put(
        `${API_BASE}/appointments/${groupVisitor.id}/group-roster`,
        { companions: groupRoster.map(v => ({ id: v.id, status: v.status })) },
        getAuthHeaders()
      );
      setGroupRoster(res.data?.companions || groupRoster);
      toast.success('Group attendance saved successfully.');
      return true;
    } catch (err) {
      setGroupError(err.response?.data?.message || 'Unable to save group attendance.');
      return false;
    } finally { setGroupSaving(false); }
  };

  const groupCounts = {
    present: groupRoster.filter(v => v.status === 'present').length,
    absent: groupRoster.filter(v => v.status === 'absent').length,
    departed: groupRoster.filter(v => v.status === 'departed').length,
    pending: groupRoster.filter(v => v.status === 'pending').length
  };

  const markArrived = async (id, floor, room, bleId) => {
    if (!floor || !room || !bleId) { toast.warning('Select floor, room, and BLE tag.'); return false; }
    try {
      const res = await axios.put(`${API_BASE}/visitor-requests/${id}/arrive`, { floor, destination: room, ble_id: bleId }, getAuthHeaders());
      setAssignments(prev => { const newAssigns = { ...prev }; delete newAssigns[id]; return newAssigns; });
      await Promise.all([fetchVisitorsForDate(selectedDate), fetchBleTags()]);
      toast.success(res.data.message || 'Visitor checked in.');
      return true;
    } catch (err) { toast.error(err.response?.data?.message || 'Error marking arrival.'); return false; }
  };

  const confirmNoShow = (id) => { setNoShowTargetId(id); setShowNoShowModal(true); };
  const markNoShow = async () => {
    if (!noShowTargetId) return;
    try {
      await axios.put(`${API_BASE}/visitor-requests/${noShowTargetId}/no-show`, {}, getAuthHeaders());
      await Promise.all([fetchVisitorsForDate(selectedDate), fetchBleTags()]);
      toast.info('Visitor marked as no show.');
    } catch (err) { toast.error('Failed to mark as no show.'); } 
    finally { setShowNoShowModal(false); setNoShowTargetId(null); }
  };

  const confirmReturn = (id) => { setReturnTargetId(id); setShowReturnModal(true); };
  const returnBleTag = async () => {
    if (!returnTargetId) return;
    try {
      await axios.put(`${API_BASE}/visitor-requests/${returnTargetId}/return`, {}, getAuthHeaders());
      await Promise.all([fetchVisitorsForDate(selectedDate), fetchBleTags()]);
      toast.success('Visit completed.');
      setGroupVisitor(null);
      setGroupConfirmCheckout(false);
    } catch (err) { toast.error('Failed to return tag.'); } 
    finally { setShowReturnModal(false); setReturnTargetId(null); }
  };

  const assignmentFor = v => ({ floor: v.approved_floor || assignments[v.id]?.floor || "", room: v.approved_room || assignments[v.id]?.room || "", bleId: assignments[v.id]?.bleId || "" });
  const renderAssignments = v => (<div className="tv-assignment-controls">
                              <label className="tv-field"><span>Floor</span><select className="tv-select" value={assignmentFor(v).floor} disabled={Boolean(v.approved_floor)} onChange={(e) => handleAssignmentChange(v.id, 'floor', e.target.value)}>
                                <option value="">Select Floor</option><option value="3">3rd Floor</option><option value="5">5th Floor</option>
                              </select></label>
                              <label className="tv-field"><span>Room</span><select className="tv-select" value={assignmentFor(v).room} onChange={(e) => handleAssignmentChange(v.id, 'room', e.target.value)} disabled={!assignmentFor(v).floor || Boolean(v.approved_room)}>
                                <option value="">Select Room</option>
                                {assignmentFor(v).floor === '3' && FLOOR_3_ROOMS.map(r => <option key={r} value={r}>{r}</option>)}
                                {assignmentFor(v).floor === '5' && FLOOR_5_ROOMS.map(r => <option key={r} value={r}>{r}</option>)}
                              </select></label>
                              {v.approved_room && <div className="tv-approved-note">Approved destination · {v.host_department || 'Host not specified'}</div>}
                              <label className="tv-field tv-detail-full"><span>BLE tag</span><select className="tv-select" value={assignmentFor(v).bleId} onChange={(e) => handleAssignmentChange(v.id, 'bleId', e.target.value)}>
                                <option value="">Select BLE Tag</option>
                                {availableBleTags.map(t => <option key={t.ble_id} value={t.ble_id}>{t.ble_id} – {t.label || t.ble_id}</option>)}
                              </select></label>
                            </div>);
  const formattedDate = new Date(`${selectedDate}T00:00:00+08:00`).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
  const statusOf = v => Number(v.no_show) === 1 ? 'no-show' : Number(v.returned) === 1 ? 'completed' : Number(v.arrived) === 1 ? 'active' : 'awaiting';
  const filteredVisitors = visitors.filter(v => statusOf(v) === visitTab && `${v.first_name} ${v.last_name} ${v.id}`.toLowerCase().includes(search.trim().toLowerCase()) && (visitType === 'all' || (visitType === 'group' ? Number(v.companion_count)>0 : Number(v.companion_count)===0)));
  const totalPages = Math.max(1,Math.ceil(filteredVisitors.length / itemsPerPage));
  const currentVisitors = filteredVisitors.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  useEffect(()=>{setCurrentPage(p=>Math.min(p,totalPages));},[totalPages]);
  const totalTagsPages = Math.ceil(allBleTags.length / tagsPerPage);
  const currentTags = allBleTags.slice((tagsCurrentPage - 1) * tagsPerPage, tagsCurrentPage * tagsPerPage);

  return (
    <div className="tv-container tv-refined">
      <div className="tv-header-section">
        <p className="tv-subtitle">Manage approved visits, arrivals, and BLE tag assignments.</p>
        <div className="tv-actions">
          <button type="button" className="btn-tv-outline" onClick={() => { fetchBleTags(); setShowTagsModal(true); }}>
            <Info size={14} aria-hidden="true" /> BLE Tag Inventory
          </button>
          <div className="tv-group-entry" title="Register on behalf of a group that has not already submitted an appointment. Approval is required.">
            <RegisterGroupVisit onRegistered={() => fetchVisitorsForDate(selectedDate)} />
          </div>
        </div>
      </div>

      <div className="tv-stats-grid">
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>Approved Visits</span></div>
          <div className="tv-stat-value">{loading || visitError || loadedDate !== selectedDate ? '—' : stats.total}</div>
        </div>
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>Active Visits</span></div>
          <div className="tv-stat-value">{loading || visitError || loadedDate !== selectedDate ? '—' : stats.arrived}</div>
        </div>
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>Awaiting Arrival</span></div>
          <div className="tv-stat-value">{loading || visitError || loadedDate !== selectedDate ? '—' : visitors.filter(v=>statusOf(v)==="awaiting").length}</div>
        </div>
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>Completed</span></div>
          <div className="tv-stat-value">{loading || visitError || loadedDate !== selectedDate ? '—' : stats.returned}</div>
        </div>
      </div>

      <div className="tv-card">
        <div className="tv-card-header">
          <h3>Visits <span className="tv-date-caption">· {formattedDate}</span></h3>
          <button type="button" className="btn-tv-outline" disabled={loading || tagsLoading} onClick={() => { fetchVisitorsForDate(selectedDate); fetchBleTags(); }}>
            <RefreshCw size={14} aria-hidden="true" /> {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
        <div className="tv-tabs-row">
          <div className="tv-visit-tabs" role="group" aria-label="Visit status">
            {[['awaiting', 'Awaiting Arrival'], ['active', 'Active Visits'], ['completed', 'Completed'], ['no-show', 'No-show']].map(([id, label]) => (
              <button type="button" key={id} className={visitTab === id ? 'active' : ''} aria-pressed={visitTab === id} onClick={() => setVisitTab(id)}>
                {label} <span>{loading || visitError || loadedDate !== selectedDate ? '—' : visitors.filter(v => statusOf(v) === id).length}</span>
              </button>
            ))}
          </div>
          <span className="tv-result-count" aria-live="polite">{loading ? 'Loading…' : visitError || loadedDate !== selectedDate ? 'Unavailable' : `${filteredVisitors.length} record${filteredVisitors.length === 1 ? '' : 's'}`}</span>
        </div>
        <div className="tv-visit-filters">
          <label className="tv-field tv-search-field">
            <span>Search</span>
            <div className="tv-search-control"><Search size={15} aria-hidden="true" /><input type="search" placeholder="Name or reference" value={search} onChange={e => setSearch(e.target.value)} /></div>
          </label>
          <label className="tv-field"><span>Visit date</span><input type="date" value={selectedDate} onChange={e => { if (e.target.value) setSelectedDate(e.target.value); }} /></label>
          <label className="tv-field"><span>Visit type</span><select value={visitType} onChange={e => setVisitType(e.target.value)}><option value="all">All visit types</option><option value="individual">Individual</option><option value="group">Group</option></select></label>
          <button type="button" className="btn-tv-outline" disabled={!search && visitType === 'all'} onClick={() => { setSearch(''); setVisitType('all'); }}>Clear filters</button>
        </div>
        <div className="tv-table-wrapper">
          {loading || loadedDate !== selectedDate && !visitError ? (
            <LoadingPanel label="Loading visits" />
          ) : visitError ? <LoadError message={visitError} onRetry={() => fetchVisitorsForDate(selectedDate)} /> : filteredVisitors.length === 0 ? (
            <div className="tv-state-box">
              <User size={26} color="#94A3B8" aria-hidden="true" />
              <p>No visits found</p><span>{search || visitType !== 'all' ? 'Try adjusting the search or visit type.' : 'No matching visits for the selected date and status.'}</span>
            </div>
          ) : (
            <>
              <table className="tv-table">
                <thead>
                  <tr>
                    <th>Visitor Details</th><th>Schedule</th><th>Purpose</th><th>Floor, Room & Tag</th><th className="text-center">Status</th><th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {currentVisitors.map(v => {
                    const displayBleId = v.used_ble_id || v.ble_id;
                    return (
                      <tr key={v.id}>
                        <td><div className="tv-guest-name">{v.first_name} {v.last_name}</div><div className="tv-guest-email">Ref. {v.id}</div>{Number(v.companion_count) >= 1 && <span className="tv-group-chip"><Users size={12}/> Group · {Number(v.companion_count)+1} registered</span>}</td>
                        <td><span className="tv-time-text">{v.visit_time ? formatTo12Hour(v.visit_time) : '—'}</span></td>
                        <td><span className="tv-purpose-text" title={v.reason}>{v.reason || '—'}</span></td>
                        <td>
                          {statusOf(v) === "awaiting" ? (
                            <div className="tv-assigned-info"><span>{v.approved_room || "Assign at check-in"}</span><span>One tag per visit</span></div>
                          ) : (
                            <div className="tv-assigned-info"><span className="tv-assigned-room">Room: {v.destination || '—'}</span><span className="tv-assigned-tag">BLE: {displayBleId || '—'}</span></div>
                          )}
                        </td>
                        <td className="text-center">
                          {<span className={`tv-badge ${({active:"arrived", completed:"returned", "no-show":"noshow", awaiting:"expected"})[statusOf(v)]}`}>{{awaiting:"Awaiting Arrival",active:"Active",completed:"Completed","no-show":"No-show"}[statusOf(v)]}</span>}
                        </td>
                        <td className="text-right">
                          {["completed","no-show"].includes(statusOf(v)) ? <button className="btn-tv-outline" onClick={()=>setRecord(v)}>View</button> : v.arrived != 1 ? (
                            <div className="tv-action-group">
                              {Number(v.companion_count) >= 1 ? <button className="btn-tv-success" onClick={() => openGroup(v)}>Verify Group</button> : <button className="btn-tv-success" onClick={() => setArrivalTarget(v)} disabled={availableBleTags.length === 0}>Check In</button>}
                              <button className="btn-tv-danger-outline" onClick={() => confirmNoShow(v.id)}>No-show</button>
                            </div>
                          ) : (
                            
Number(v.companion_count) >= 1
  ? (
      <button
        className="btn-tv-warning"
        onClick={() => openGroup(v)}
      >
        Manage Group
      </button>
    )
  : (
      <button
        className="btn-tv-warning"
        onClick={() => confirmReturn(v.id)}
      >
        Check Out
      </button>
    )

                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {totalPages > 1 && (
                <div className="tv-pagination">
                  <span className="tv-page-info">Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredVisitors.length)}</span>
                  <div className="tv-page-controls">
                    <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="tv-page-btn"><ChevronLeft size={16} /> Prev</button>
                    <span className="tv-page-current">{currentPage} / {totalPages}</span>
                    <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="tv-page-btn">Next <ChevronRight size={16} /></button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <FormalModal show={Boolean(arrivalTarget)} title="Confirm Check-in" onClose={()=>!checkingIn&&setArrivalTarget(null)} footer={<><button className="btn-tv-outline" disabled={checkingIn} onClick={()=>setArrivalTarget(null)}>Cancel</button><button className="btn-tv-success" disabled={checkingIn || !arrivalTarget || !assignmentFor(arrivalTarget).floor || !assignmentFor(arrivalTarget).room || !availableBleTags.some(t=>t.ble_id===assignmentFor(arrivalTarget).bleId)} onClick={async()=>{setCheckingIn(true);const a=assignmentFor(arrivalTarget);try{if(await markArrived(arrivalTarget.id,a.floor,a.room,a.bleId))setArrivalTarget(null);}finally{setCheckingIn(false);}}}>Confirm Check-in</button></>}>
        {arrivalTarget && <><div className="tv-modal-stack"><div className="tv-detail-heading"><span>Visitor · Ref. {arrivalTarget.id}</span><strong>{arrivalTarget.first_name} {arrivalTarget.last_name}</strong><p>Confirm physical arrival before assigning the tracking device.</p></div><section className="tv-detail-section"><h4>Destination and tracking device</h4>{renderAssignments(arrivalTarget)}</section></div></>}
      </FormalModal>
      <FormalModal show={Boolean(record)} title="Visit Details" onClose={()=>setRecord(null)} footer={<button className="btn-tv-outline" onClick={()=>setRecord(null)}>Close</button>}>{record&&<><div className="tv-modal-stack"><div className="tv-detail-heading"><span>Reference {record.id}</span><strong>{record.first_name} {record.last_name}</strong></div><dl className="tv-detail-grid"><div><dt>Status</dt><dd><span className={`tv-badge ${statusOf(record)==='completed'?'returned':'noshow'}`}>{statusOf(record)==='completed'?'Completed':'No-show'}</span></dd></div><div><dt>Scheduled time</dt><dd>{formatTo12Hour(record.visit_time)}</dd></div><div><dt>Destination</dt><dd>{record.destination||'Not recorded'}</dd></div><div><dt>BLE tag</dt><dd>{record.used_ble_id || record.ble_id || 'Not recorded'}</dd></div><div className="tv-detail-full"><dt>Purpose of visit</dt><dd>{record.reason||'Not recorded'}</dd></div></dl></div></>}</FormalModal>
      <FormalModal
        show={Boolean(groupVisitor)}
        onClose={() => { if (!groupSaving && !checkingIn) { setGroupVisitor(null); setGroupConfirmCheckout(false); } }}
        title="Group Arrival and Departure"
        wide
        footer={<>
          <button className="btn-tv-cancel" disabled={groupSaving || checkingIn} onClick={() => { setGroupVisitor(null); setGroupConfirmCheckout(false); }}>Close</button>
          {groupVisitor && !groupLoading && groupRoster.length >= 1 && (
            <button className="btn-tv-success" disabled={groupSaving} onClick={saveGroupRoster}>
              {groupSaving ? 'Saving...' : 'Save Attendance'}
            </button>
          )}
        </>}
      >
        {groupVisitor && <div className="tv-group-workspace">
          <div className="tv-group-summary">
            <strong>{groupVisitor.first_name} {groupVisitor.last_name}</strong>
            <span>Group representative · {groupRoster.length + 1} registered persons including representative</span>
          </div>
          {groupLoading ? <p>Loading registered companions...</p> : groupError && groupRoster.length === 0
            ? <p className="tv-group-error" role="alert">{groupError}</p>
            : <>
              <div className="tv-group-metrics">
                <span>Present <b>{groupCounts.present}</b></span>
                <span>Departed <b>{groupCounts.departed}</b></span>
                <span>Absent <b>{groupCounts.absent}</b></span>
                <span>Unverified <b>{groupCounts.pending}</b></span>
              </div>
              <p className="tv-group-instruction">{Number(groupVisitor.arrived) === 1
                ? 'Confirm each present companion has departed before returning the representative’s BLE tag. An absent companion must remain marked Absent.'
                : 'Verify each companion as Present or Absent, then save before checking in the group representative.'}</p>
              <div className="tv-group-roster">
                {groupRoster.map((v,i) => <label className="tv-group-person" key={v.id}>
                  <span><small>{i+1}.</small> {v.visitor_name}</span>
                  <select value={v.status} disabled={groupSaving || (Number(groupVisitor.arrived) === 1 && v.status === 'departed')}
                    onChange={e => updateGroupEntry(v.id,e.target.value)}>
                    <option value="pending">Not verified</option>
                    <option value="present">Present</option>
                    <option value="absent">Absent</option>
                    {Number(groupVisitor.arrived) === 1 && <option value="departed">Departed</option>}
                  </select>
                </label>)}
              </div>
              {groupError && <p className="tv-group-error" role="alert">{groupError}</p>}
              {Number(groupVisitor.arrived) !== 1 ? <div className="tv-group-next">
                <p><CheckCircle2 size={15}/> Verify each companion, assign the destination and one BLE tag to the representative.</p>{renderAssignments(groupVisitor)}
                <button className="btn-tv-success" disabled={groupSaving || checkingIn || groupCounts.pending > 0 || !(groupVisitor.approved_floor || assignments[groupVisitor.id]?.floor) || !(groupVisitor.approved_room || assignments[groupVisitor.id]?.room) || !assignments[groupVisitor.id]?.bleId}
                  onClick={async () => { setCheckingIn(true); try { const a=assignmentFor(groupVisitor); const ok = await saveGroupRoster(); if (ok && await markArrived(groupVisitor.id,a.floor,a.room,a.bleId)) setGroupVisitor(null); } finally {setCheckingIn(false);} }}>
                  Save & Check In Representative
                </button>
              </div> : <div className="tv-group-next">
                <p>Only the tagged representative is tracked by BLE. The other companions are tracked through attendance records, not floor-map dots.</p>
                <label className="tv-group-confirm"><input type="checkbox" checked={groupConfirmCheckout} onChange={e => setGroupConfirmCheckout(e.target.checked)}/> I physically verified the group departure and collected the representative's tag.</label>
                <button className="btn-tv-warning" disabled={groupSaving || !groupConfirmCheckout || groupRoster.some(v => v.status === 'present' || v.status === 'pending')}
                  onClick={async () => { const ok = await saveGroupRoster(); if (ok) { setGroupVisitor(null); confirmReturn(groupVisitor.id); } }}>
                  Reconcile & Return Representative Tag
                </button>
              </div>}
            </>}
        </div>}
      </FormalModal>

      <FormalModal show={showTagsModal} onClose={() => setShowTagsModal(false)} title="BLE Tag Inventory" wide footer={<button className="btn-tv-cancel" onClick={() => setShowTagsModal(false)}>Close</button>}>
        <div className="tv-modal-toolbar">
          <span>{allBleTags.length} registered · {availableBleTags.length} available</span>
          <button className="btn-tv-outline-sm" onClick={fetchBleTags} disabled={tagsLoading}>
            <RefreshCw size={14} color="#0F172A" /> {tagsLoading ? 'Refreshing...' : 'Refresh Status'}
          </button>
        </div>
        <div className="tv-table-wrapper tv-inventory-wrapper">
          {tagsLoading && allBleTags.length === 0 ? <div className="tv-state-box">Loading tags...</div> : (
            <table className="tv-table tv-inventory-table">
              <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                <tr><th>Hardware label</th><th>MAC address</th><th>Battery status</th><th>Last used / assigned to</th><th className="text-center">Status</th></tr>
              </thead>
              <tbody>
                {currentTags.map(tag => (
                  <tr key={tag.id}>
                    <td>{tag.label || '—'}</td>
                    <td><span className="tv-mono-text">{tag.mac_address || '—'}</span></td>
                    <td>{renderBatteryValidation(tag.battery_level)}</td>
                    <td>
                      {tag.inUse ? (
                        <span className="tv-inventory-person is-in-use">
                          In use by: {tag.active_first} {tag.active_last} <br/>
                          <span className="tv-inventory-meta">Checked in: {tag.active_arrived_at || '—'}</span>
                        </span>
                      ) : tag.last_last ? (
                        <span className="tv-inventory-person">
                          {tag.last_first} {tag.last_last} <br/>
                          <span className="tv-inventory-meta">Returned: {tag.last_returned_at || '—'}</span>
                        </span>
                      ) : <span className="tv-inventory-meta">Never used</span>}
                    </td>
                    <td className="text-center">{tag.inUse ? <span className="tv-badge noshow">In use</span> : <span className="tv-badge arrived">Available</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {totalTagsPages > 1 && (
          <div className="tv-pagination" aria-label="BLE inventory pagination">
            <span className="tv-page-info">Showing {(tagsCurrentPage - 1) * tagsPerPage + 1}–{Math.min(tagsCurrentPage * tagsPerPage, allBleTags.length)} of {allBleTags.length} tags</span>
            <div className="tv-page-controls">
              <button type="button" className="tv-page-btn" disabled={tagsCurrentPage === 1} onClick={() => setTagsCurrentPage(p => Math.max(1, p - 1))}><ChevronLeft size={15} /> Previous</button>
              <span className="tv-page-current">{tagsCurrentPage} / {totalTagsPages}</span>
              <button type="button" className="tv-page-btn" disabled={tagsCurrentPage === totalTagsPages} onClick={() => setTagsCurrentPage(p => Math.min(totalTagsPages, p + 1))}>Next <ChevronRight size={15} /></button>
            </div>
          </div>
        )}
      </FormalModal>
      
      <FormalModal show={showNoShowModal} onClose={() => setShowNoShowModal(false)} title="Confirm No Show" footer={<><button className="btn-tv-cancel" onClick={() => setShowNoShowModal(false)}>Cancel</button><button className="btn-tv-danger" onClick={markNoShow}>Yes, Mark No Show</button></>}>
        <p className="tv-modal-text">Are you sure you want to mark this visitor as <strong>No Show</strong>?</p>
      </FormalModal>
      <FormalModal show={showReturnModal} onClose={() => setShowReturnModal(false)} title="Confirm Check-out" footer={<><button className="btn-tv-cancel" onClick={() => setShowReturnModal(false)}>Cancel</button><button className="btn-tv-warning" onClick={returnBleTag}>Confirm Check-out</button></>}>
        <p className="tv-modal-text">Confirm the visitor has departed and the assigned BLE tag has been physically returned.</p>
      </FormalModal>
    </div>
  );
};

export default TodayVisitors;