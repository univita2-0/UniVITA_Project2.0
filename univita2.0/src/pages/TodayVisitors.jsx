// src/pages/TodayVisitors.jsx
import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { User, Info, RefreshCw, ChevronLeft, ChevronRight, Users, CheckCircle2 } from 'lucide-react';
import { API_BASE } from '../api';
import FormalModal from '../components/FormalModal';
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
        <span className={`tv-batt-pct ${statusClass}`}>{percentage}%</span>
      </div>
      <div className="tv-batt-bar-bg">
        <div className={`tv-batt-bar-fill ${statusClass}`} style={{ width: `${percentage}%` }}></div>
      </div>
      {percentage <= 20 && <span className="tv-batt-status critical">Replace CR2032</span>}
    </div>
  );
};

const TodayVisitors = () => {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [visitors, setVisitors] = useState([]);
  const [allBleTags, setAllBleTags] = useState([]);
  const [availableBleTags, setAvailableBleTags] = useState([]);
  const [loading, setLoading] = useState(true);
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

  useEffect(() => { setCurrentPage(1); }, [selectedDate]);

  const fetchVisitorsForDate = useCallback(async (date) => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/visitor-requests`, {
        params: { date, status: 'APPROVED' },
        ...getAuthHeaders()
      });
      const data = res.data || [];
      
      const currentActiveVisitors = data.filter(v => v.returned !== 1 && v.no_show !== 1);
      setVisitors(currentActiveVisitors);
      
      setStats({
        total: data.length,
        arrived: data.filter(v => v.arrived == 1 && v.returned != 1).length,
        noShow: data.filter(v => v.no_show == 1).length,
        returned: data.filter(v => v.returned == 1).length,
      });
    } catch (err) {
      toast.error('Could not load visitor list');
    } finally {
      setLoading(false);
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
      toast.error('Could not load BLE tags.');
    } finally {
      setTagsLoading(false);
    }
  }, []);

  useEffect(() => { fetchVisitorsForDate(selectedDate); }, [selectedDate, fetchVisitorsForDate]);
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
      await fetchVisitorsForDate(selectedDate);
      await fetchBleTags();
      toast.success(res.data.message || 'Visitor checked in.');
      return true;
    } catch (err) { toast.error(err.response?.data?.message || 'Error marking arrival.'); return false; }
  };

  const confirmNoShow = (id) => { setNoShowTargetId(id); setShowNoShowModal(true); };
  const markNoShow = async () => {
    if (!noShowTargetId) return;
    try {
      await axios.put(`${API_BASE}/visitor-requests/${noShowTargetId}/no-show`, {}, getAuthHeaders());
      await fetchVisitorsForDate(selectedDate);
      await fetchBleTags();
      toast.info('Visitor marked as no show.');
    } catch (err) { toast.error('Failed to mark as no show.'); } 
    finally { setShowNoShowModal(false); setNoShowTargetId(null); }
  };

  const confirmReturn = (id) => { setReturnTargetId(id); setShowReturnModal(true); };
  const returnBleTag = async () => {
    if (!returnTargetId) return;
    try {
      await axios.put(`${API_BASE}/visitor-requests/${returnTargetId}/return`, {}, getAuthHeaders());
      await fetchVisitorsForDate(selectedDate);
      await fetchBleTags();
      toast.success('BLE tag returned.');
      setGroupVisitor(null);
      setGroupConfirmCheckout(false);
    } catch (err) { toast.error('Failed to return tag.'); } 
    finally { setShowReturnModal(false); setReturnTargetId(null); }
  };

  const formattedDate = new Date(selectedDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const totalPages = Math.ceil(visitors.length / itemsPerPage);
  const currentVisitors = visitors.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  const totalTagsPages = Math.ceil(allBleTags.length / tagsPerPage);
  const currentTags = allBleTags.slice((tagsCurrentPage - 1) * tagsPerPage, tagsCurrentPage * tagsPerPage);

  return (
    <div className="tv-container">
      <div className="tv-header-section">
        <div>
          
          <p className="tv-subtitle">Manage arrivals, assign BLE tags, and track scheduled visitors.</p>
        </div>
        <div className="tv-actions">
          <div className="tv-date-picker-box">
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="tv-date-input" />
          </div>
          <button className="btn-tv-outline" onClick={() => { fetchBleTags(); setShowTagsModal(true); }}>
            <Info size={16} color="#0F172A" /> BLE Tag Inventory
          </button>
        </div>
      </div>

      <div className="tv-stats-grid">
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>Scheduled Today</span></div>
          <div className="tv-stat-value">{stats.total}</div>
        </div>
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>Checked In</span></div>
          <div className="tv-stat-value">{stats.arrived}</div>
        </div>
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>No Show</span></div>
          <div className="tv-stat-value">{stats.noShow}</div>
        </div>
        <div className="tv-stat-card">
          <div className="tv-stat-header"><span>Tags Returned</span></div>
          <div className="tv-stat-value">{stats.returned}</div>
        </div>
      </div>

      <div className="tv-card">
        <div className="tv-card-header">
          <h3>Current Visitors ({formattedDate})</h3>
        </div>

        <div className="tv-table-wrapper">
          {loading ? (
            <div className="tv-state-box">Loading visitor data...</div>
          ) : visitors.length === 0 ? (
            <div className="tv-state-box">
              <User size={32} color="#94A3B8" className="mb-2" />
              <p>No current visitors on campus.</p>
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
                    const visitorAssign = { floor: v.approved_floor || assignments[v.id]?.floor || '', room: v.approved_room || assignments[v.id]?.room || '', bleId: assignments[v.id]?.bleId || '' };
                    return (
                      <tr key={v.id}>
                        <td><div className="tv-guest-name">{v.first_name} {v.last_name}</div><div className="tv-guest-email">{v.email}</div>{Number(v.companion_count) >= 1 && <span className="tv-group-chip"><Users size={12}/> Group · {Number(v.companion_count)+1} registered</span>}</td>
                        <td><span className="tv-time-text">{v.visit_time ? formatTo12Hour(v.visit_time) : '—'}</span></td>
                        <td><span className="tv-purpose-text" title={v.reason}>{v.reason || '—'}</span></td>
                        <td>
                          {v.arrived != 1 && v.no_show != 1 ? (
                            <div className="tv-assignment-controls">
                              <select className="tv-select" value={visitorAssign.floor} disabled={Boolean(v.approved_floor)} onChange={(e) => handleAssignmentChange(v.id, 'floor', e.target.value)}>
                                <option value="">Select Floor</option><option value="3">3rd Floor</option><option value="5">5th Floor</option>
                              </select>
                              <select className="tv-select" value={visitorAssign.room} onChange={(e) => handleAssignmentChange(v.id, 'room', e.target.value)} disabled={!visitorAssign.floor || Boolean(v.approved_room)}>
                                <option value="">Select Room</option>
                                {visitorAssign.floor === '3' && FLOOR_3_ROOMS.map(r => <option key={r} value={r}>{r}</option>)}
                                {visitorAssign.floor === '5' && FLOOR_5_ROOMS.map(r => <option key={r} value={r}>{r}</option>)}
                              </select>
                              {v.approved_room && <div className="tv-approved-note">Approved destination · {v.host_department || 'Host not specified'}</div>}
                              <select className="tv-select" value={visitorAssign.bleId} onChange={(e) => handleAssignmentChange(v.id, 'bleId', e.target.value)}>
                                <option value="">Select BLE Tag</option>
                                {availableBleTags.map(t => <option key={t.ble_id} value={t.ble_id}>{t.ble_id} – {t.label || t.ble_id}</option>)}
                              </select>
                            </div>
                          ) : (
                            <div className="tv-assigned-info"><span className="tv-assigned-room">Room: {v.destination || '—'}</span><span className="tv-assigned-tag">BLE: {displayBleId || '—'}</span></div>
                          )}
                        </td>
                        <td className="text-center">
                          {v.arrived == 1 ? <span className="tv-badge arrived">Checked In</span> : <span className="tv-badge expected">Expected</span>}
                        </td>
                        <td className="text-right">
                          {v.arrived != 1 ? (
                            <div className="tv-action-group">
                              {Number(v.companion_count) >= 1 ? <button className="btn-tv-success" onClick={() => openGroup(v)}>Verify Group</button> : <button className="btn-tv-success" onClick={() => markArrived(v.id, visitorAssign.floor, visitorAssign.room, visitorAssign.bleId)} disabled={availableBleTags.length === 0}>Check In</button>}
                              <button className="btn-tv-danger-outline" onClick={() => confirmNoShow(v.id)}>No Show</button>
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
        Return Tag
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
                  <span className="tv-page-info">Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, visitors.length)}</span>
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

      <FormalModal
        show={Boolean(groupVisitor)}
        onClose={() => { if (!groupSaving) { setGroupVisitor(null); setGroupConfirmCheckout(false); } }}
        title="Group Visitor Attendance"
        wide
        footer={<>
          <button className="btn-tv-cancel" disabled={groupSaving} onClick={() => { setGroupVisitor(null); setGroupConfirmCheckout(false); }}>Close</button>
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
                <p><CheckCircle2 size={15}/> Save the list, then select the floor, destination room and BLE tag from the main visitor row.</p>
                <button className="btn-tv-success" disabled={groupSaving || groupCounts.pending > 0 || !(groupVisitor.approved_floor || assignments[groupVisitor.id]?.floor) || !(groupVisitor.approved_room || assignments[groupVisitor.id]?.room) || !assignments[groupVisitor.id]?.bleId}
                  onClick={async () => { const ok = await saveGroupRoster(); if (ok) { const checkedIn = await markArrived(groupVisitor.id, groupVisitor.approved_floor || assignments[groupVisitor.id]?.floor, groupVisitor.approved_room || assignments[groupVisitor.id]?.room, assignments[groupVisitor.id].bleId); if (checkedIn) setGroupVisitor(null); } }}>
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

      <FormalModal show={showTagsModal} onClose={() => setShowTagsModal(false)} title="BLE Tags Inventory & Battery Health" wide footer={<button className="btn-tv-cancel" onClick={() => setShowTagsModal(false)}>Close</button>}>
        <div className="tv-modal-toolbar">
          <button className="btn-tv-outline-sm" onClick={fetchBleTags} disabled={tagsLoading}>
            <RefreshCw size={14} color="#0F172A" /> {tagsLoading ? 'Refreshing...' : 'Refresh Status'}
          </button>
        </div>
        <div className="tv-table-wrapper" style={{ minHeight: '300px' }}>
          {tagsLoading && allBleTags.length === 0 ? <div className="tv-state-box">Loading tags...</div> : (
            <table className="tv-table">
              <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                <tr><th>HARDWARE LABEL</th><th>MAC ADDRESS</th><th>BATTERY VALIDATION</th><th>LAST USED / ASSIGNED TO</th><th className="text-center">CURRENT STATUS</th></tr>
              </thead>
              <tbody>
                {currentTags.map(tag => (
                  <tr key={tag.id}>
                    <td>{tag.label || '—'}</td>
                    <td><span className="tv-mono-text">{tag.mac_address || '—'}</span></td>
                    <td>{renderBatteryValidation(tag.battery_level)}</td>
                    <td>
                      {tag.inUse ? (
                        <span className="text-red-600 font-medium" style={{ fontSize: '0.85rem' }}>
                          In use by: {tag.active_first} {tag.active_last} <br/>
                          <span style={{ fontSize: '0.75rem', color: '#94A3B8' }}>Checked in: {tag.active_arrived_at || '—'}</span>
                        </span>
                      ) : tag.last_last ? (
                        <span className="text-gray-600" style={{ fontSize: '0.85rem' }}>
                          {tag.last_first} {tag.last_last} <br/>
                          <span style={{ fontSize: '0.75rem', color: '#94A3B8' }}>Returned: {tag.last_returned_at || '—'}</span>
                        </span>
                      ) : <span className="text-gray-400" style={{ fontSize: '0.85rem' }}>Never used</span>}
                    </td>
                    <td className="text-center">{tag.inUse ? <span className="tv-badge noshow">IN USE</span> : <span className="tv-badge arrived">AVAILABLE</span>}</td>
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
      <FormalModal show={showReturnModal} onClose={() => setShowReturnModal(false)} title="Confirm Tag Return" footer={<><button className="btn-tv-cancel" onClick={() => setShowReturnModal(false)}>Cancel</button><button className="btn-tv-warning" onClick={returnBleTag}>Yes, Return Tag</button></>}>
        <p className="tv-modal-text">Confirm the return of the BLE Tag.</p>
      </FormalModal>
    </div>
  );
};

export default TodayVisitors;