import { LoadingPanel, LoadError } from '../components/WorkspaceLoading';
import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { Search, X, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import FormalModal from '../components/FormalModal';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';
import './ManageRequest.css';
import './VisitorManagement.css';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila'
  });
};

const formatTime = (timeStr) => {
  if (!timeStr || timeStr === '--:--' || timeStr.includes('--')) return '—';
  const parts = timeStr.substring(0, 5).split(':');
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1] || '00';
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  return `${hours}:${minutes} ${ampm}`;
};


// Display-only status presentation: API status values remain unchanged.
const getDisplayStatus = (value) => {
  const normalized = String(value || 'pending').trim().toLowerCase();
  return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1).replace(/_/g, ' ') : 'Pending';
};

const getStatusTone = (value) => {
  const status = String(value || 'pending').trim().toLowerCase();
  if (['approved', 'completed'].includes(status)) return 'success';
  if (['rejected', 'cancelled'].includes(status)) return 'danger';
  return 'pending';
};

const DESTINATION_ROOMS = {
  '3': ['Classroom', 'AHA Room', 'Private Room', 'Operating Room', 'Delivery Room', 'NICU', 'ICU', 'Library', 'Breakout Room 1', 'Breakout Room 2', 'Breakout Room 3', 'Faculty Room', 'Main Entrance'],
  '5': ['Lounge / IV Drip', 'Operating Room', 'Delivery Room', 'ICU', 'Educ Head', 'Executive', 'Conference', 'Creatives', 'Debrief Room', 'Lobby', 'Entrance', 'AHA Room', 'Classroom 1', 'Classroom 2', 'HR / Admin', 'Pantry', 'Toilet']
};

const ManageRequest = () => {
  const currentUserRole = getUserRole();
  const isAdmin = currentUserRole === 'admin';
  const isSecurity = currentUserRole === 'security';
  const canWrite = isAdmin || isSecurity; 

  const [historyData, setHistoryData] = useState([]);
  const [historySearch, setHistorySearch] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError,setHistoryError] = useState('');
  const [pendingError,setPendingError] = useState('');
  const [activeHistoryTab, setActiveHistoryTab] = useState('pending');
  const [visitDateFilter, setVisitDateFilter] = useState('');
  const [visitTypeFilter, setVisitTypeFilter] = useState('all');

  const [pendingData, setPendingData] = useState([]);
  const [loadingPending, setLoadingPending] = useState(true);

  const [selectedRequest, setSelectedRequest] = useState(null);
  const [decision,setDecision]=useState(null);
  useEffect(()=>{if(!selectedRequest)return;let active=true;setDecision(null);axios.get(`${API_BASE}/appointments/${selectedRequest.id}/activity`,getAuthHeaders()).then(r=>{if(active)setDecision((r.data||[]).find(a=>['APPROVE_APPOINTMENT','REJECT_APPOINTMENT','RESCHEDULE_APPOINTMENT'].includes(a.action))||null);}).catch(()=>{});return()=>{active=false;};},[selectedRequest]);
  const [approvedFloor, setApprovedFloor] = useState('');
  const [approvedRoom, setApprovedRoom] = useState('');
  const [hostDepartment, setHostDepartment] = useState('');
  const [approving, setApproving] = useState(false);
  const [showDestinationEdit, setShowDestinationEdit] = useState(false);
  const [destinationEditReason, setDestinationEditReason] = useState('');
  const [destinationSaving, setDestinationSaving] = useState(false);
  const [additionalVisitors, setAdditionalVisitors] = useState([]);
  const [companionFile, setCompanionFile] = useState(null);
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [showPendingDetailsModal, setShowPendingDetailsModal] = useState(false);
  const [showHistoryDetailsModal, setShowHistoryDetailsModal] = useState(false);
  const [showEditScheduleModal, setShowEditScheduleModal] = useState(false);

  const [rejectionReason, setRejectionReason] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [isPastAppointment, setIsPastAppointment] = useState(false);

  const [historyPage, setHistoryPage] = useState(1);
  const itemsPerPage = 20;

  useEffect(() => { setHistoryPage(1); }, [historySearch, activeHistoryTab, visitDateFilter, visitTypeFilter]);

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true); setHistoryError('');
    try {
      const res = await axios.get(`${API_BASE}/appointments/history`, getAuthHeaders());
      if (!Array.isArray(res.data)) throw new Error('Invalid appointment history');
      const sorted = [...res.data].sort((a, b) => new Date(b.visit_date) - new Date(a.visit_date));
      setHistoryData(sorted);
    } catch (err) {
      console.error(err);
      setHistoryError('Unable to load appointment history.');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const fetchPending = useCallback(async () => {
    setLoadingPending(true); setPendingError('');
    try {
      const res = await axios.get(`${API_BASE}/appointments/pending`, getAuthHeaders());
      if (!Array.isArray(res.data)) throw new Error('Invalid pending appointments');
      const sorted = [...res.data].sort((a, b) => new Date(b.visit_date) - new Date(a.visit_date));
      setPendingData(sorted);
    } catch (err) {
      console.error(err);
      setPendingError('Unable to load pending appointments.');
    } finally {
      setLoadingPending(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
    fetchPending();
  }, [fetchHistory, fetchPending]);

  const fetchAdditionalVisitors = async (appointmentId) => {
    try {
      const res = await axios.get(`${API_BASE}/appointments/${appointmentId}/visitors`, getAuthHeaders());
      return res.data || [];
    } catch (err) {
      console.error('Error fetching visitors:', err);
      return [];
    }
  };

  const fetchCompanionFile = async (appointmentId) => {
    setCompanionFile(null);
    try {
      const response = await axios.get(
        `${API_BASE}/appointments/${appointmentId}/companion-file`, getAuthHeaders()
      );
      setCompanionFile(response.data?.file || null);
    } catch (error) {
      console.error('Could not load companion CSV metadata', error);
      toast.error('Unable to load companion attachment details.');
    }
  };

  const downloadCompanionFile = async () => {
    if (!selectedRequest?.id || !companionFile || downloadingCsv) return;
    setDownloadingCsv(true);
    try {
      const response = await axios.get(
        `${API_BASE}/appointments/${selectedRequest.id}/companion-file/download`,
        { ...getAuthHeaders(), responseType: 'blob' }
      );
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = companionFile.original_filename || 'Companion_Template.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error('Failed companion CSV download', error);
      toast.error('Unable to download companion CSV.');
    } finally {
      setDownloadingCsv(false);
    }
  };

  const openPendingDetails = async (request) => {
    setSelectedRequest(request);
    setApprovedFloor(request.approved_floor || '');
    setApprovedRoom(request.approved_room || '');
    setHostDepartment(request.host_department || '');
    const [visitors] = await Promise.all([
      fetchAdditionalVisitors(request.id),
      fetchCompanionFile(request.id)
    ]);
    setAdditionalVisitors(visitors);
    setShowPendingDetailsModal(true);
  };

  const openRejectModal = (request) => {
    if (!isAdmin) {
      toast.error('Only System Administrators can reject visit requests.');
      return;
    }
    setSelectedRequest(request);
    setRejectionReason('');
    setShowRejectModal(true);
  };

  const handleApprove = async (req) => {
    if (!isAdmin) {
      toast.error('Only System Administrators can approve visit requests.');
      return;
    }
    if (!approvedFloor || !DESTINATION_ROOMS[approvedFloor]?.includes(approvedRoom)) {
      toast.warning('Select an approved floor and room before approving the appointment.');
      return;
    }
    if (approving) return;
    const currentAdminId = localStorage.getItem('user_id');
    if (!currentAdminId) return toast.error("Session Error: Please logout and login again.");

    setApproving(true);

    try {
      await axios.put(`${API_BASE}/appointments/${req.id}/status`, {
        status: 'APPROVED',
        approvedFloor,
        approvedRoom,
        hostDepartment: hostDepartment.trim(),
        adminNotes: '',
        visitorEmail: req.email,
        visitorName: `${req.first_name || ''} ${req.last_name || ''}`,
        adminId: currentAdminId
      }, getAuthHeaders());

      setPendingData(prev => prev.filter(item => item.id !== req.id));
      setShowPendingDetailsModal(false);
      toast.success('Visit approved with an assigned destination.');
      fetchHistory();
    } catch (err) {
      console.error(err);
      toast.error('Failed to approve request.');
      fetchPending();
    } finally {
      setApproving(false);
    }
  };

  const handleRejectConfirm = async () => {
    if (!isAdmin) return;
    if (!rejectionReason.trim()) return toast.warning('Please provide a reason for rejection.');
    const currentAdminId = localStorage.getItem('user_id');
    if (!currentAdminId) return toast.error("Session Error: Please logout and login again.");

    const targetReq = selectedRequest;
    const currentReason = rejectionReason;

    setPendingData(prev => prev.filter(item => item.id !== targetReq.id));
    setShowRejectModal(false);
    setShowPendingDetailsModal(false);
    setSelectedRequest(null);
    setRejectionReason('');
    toast.info('Processing rejection and notifying visitor...', { autoClose: 2500 });

    try {
      await axios.put(`${API_BASE}/appointments/${targetReq.id}/status`, {
        status: 'REJECTED',
        adminNotes: currentReason,
        visitorEmail: targetReq.email,
        visitorName: `${targetReq.first_name || ''} ${targetReq.last_name || ''}`,
        adminId: currentAdminId
      }, getAuthHeaders());

      toast.success('Visit request rejected successfully.');
      fetchHistory();
    } catch (err) {
      console.error(err);
      toast.error('Failed to reject request.');
      fetchPending();
    }
  };

  const openHistoryDetails = async (appointment) => {
    setSelectedRequest(appointment);
    const [visitors] = await Promise.all([
      fetchAdditionalVisitors(appointment.id),
      fetchCompanionFile(appointment.id)
    ]);
    setAdditionalVisitors(visitors);
    setShowHistoryDetailsModal(true);
  };

  const openDestinationEdit = (appointment) => {
    setSelectedRequest(appointment);
    setApprovedFloor(appointment.approved_floor || '');
    setApprovedRoom(appointment.approved_room || '');
    setHostDepartment(appointment.host_department || '');
    setDestinationEditReason('');
    setShowDestinationEdit(true);
  };

  const saveDestinationEdit = async () => {
    if (!selectedRequest?.id || destinationSaving || !approvedFloor ||
        !DESTINATION_ROOMS[approvedFloor]?.includes(approvedRoom) ||
        destinationEditReason.trim().length < 5) {
      toast.warning('Select the approved destination and provide a reason (at least 5 characters).');
      return;
    }
    setDestinationSaving(true);
    try {
      await axios.put(`${API_BASE}/appointments/${selectedRequest.id}/destination-assignment`, {
        floor:approvedFloor, room:approvedRoom,
        hostDepartment:hostDepartment.trim(), reason:destinationEditReason.trim()
      }, getAuthHeaders());
      toast.success('Approved destination reassigned.');
      setShowDestinationEdit(false);
      fetchHistory();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to reassign destination.');
    } finally { setDestinationSaving(false); }
  };

  const openEditScheduleModal = async (appointment) => {
    if (!isAdmin) {
      toast.error('Only Administrators can reschedule appointments.');
      return;
    }
    setSelectedRequest(appointment);
    const visitDate = appointment.visit_date?.split('T')[0] || '';
    setEditDate(visitDate);
    setEditTime(appointment.visit_time?.substring(0, 5) || '');
    setRescheduleReason('');

    const today = new Date().toISOString().split('T')[0];
    setIsPastAppointment(visitDate < today);

    const visitors = await fetchAdditionalVisitors(appointment.id);
    setAdditionalVisitors(visitors);
    setShowEditScheduleModal(true);
  };

  const handleHistoryUpdate = async () => {
    if (!isAdmin) return toast.error('Only Administrators can reschedule appointments.');
    if (!editDate || !editTime) return toast.warning('Please provide both date and time.');
    const [year, month, day] = editDate.split('-').map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const mins = Number(editTime.slice(0, 2)) * 60 + Number(editTime.slice(3, 5));
    if (weekday === 0 || mins < 480 || (weekday === 6 ? mins >= 720 : mins >= 1020)) {
      return toast.warning(weekday === 0 ? 'Appointments are unavailable on Sundays.' : 'Select a time within HCT Academy visiting hours.');
    }

    const targetReq = selectedRequest;
    toast.info('Updating schedule and notifying visitor...', { autoClose: 2500 });

    try {
      await axios.put(`${API_BASE}/appointments/${targetReq.id}`, {
        visit_date: editDate,
        visit_time: editTime,
        admin_notes: rescheduleReason
      }, getAuthHeaders());

      toast.success('Appointment schedule updated!');
      setShowEditScheduleModal(false);
      fetchHistory();
      fetchPending();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || err.response?.data?.error || 'Failed to update schedule.');
    }
  };

  const approvedCount = historyData.filter(item => ['approved', 'completed', 'rescheduled'].includes(item.status?.toLowerCase())).length;
  const rejectedCount = historyData.filter(item => ['rejected', 'cancelled'].includes(item.status?.toLowerCase())).length;
  const allAppointments = [...new Map([...historyData, ...pendingData].map(item => [item.id, item])).values()];
  const totalRequests = allAppointments.length;
  const filteredHistory = allAppointments.filter(item => {
    const status = String(item.status || '').toLowerCase();
    const searchString = `${item.first_name} ${item.last_name} ${item.id} ${item.reason}`.toLowerCase();
    const matchesTab = activeHistoryTab === 'all' || (activeHistoryTab === 'pending' && status === 'pending') || (activeHistoryTab === 'approved' && ['approved','completed','rescheduled'].includes(status)) || (activeHistoryTab === 'rejected' && ['rejected','cancelled'].includes(status));
    const group = Number(item.companion_count) > 0;
    return matchesTab && searchString.includes(historySearch.trim().toLowerCase()) && (!visitDateFilter || (item.visit_date_iso || String(item.visit_date).slice(0,10)) === visitDateFilter) && (visitTypeFilter === 'all' || (item.companion_count != null && (visitTypeFilter === 'group' ? group : !group)));
  });
  const historyTotalPages = Math.max(1, Math.ceil(filteredHistory.length / itemsPerPage));
  const currentHistory = filteredHistory.slice((Math.min(historyPage, historyTotalPages) - 1) * itemsPerPage, Math.min(historyPage, historyTotalPages) * itemsPerPage);
  useEffect(() => { setHistoryPage(p => Math.min(p, historyTotalPages)); }, [historyTotalPages]);

  return (
    <div className="vm-container uv-compact-visitor uv-appointment-page">
      <header className="vm-header">
        <div className="vm-title-group">
          
          <p className="vm-subtitle">Manage appointment submissions, monitor decisions, and maintain accurate visitor schedules.</p>
        </div>
      </header>

      <section className="vm-metric-grid" aria-label="Visitor request summary">
        <div className="vm-metric"><div className="vm-metric-top"><span>Total Appointments</span></div><strong>{loadingHistory || loadingPending || historyError || pendingError ? '—' : totalRequests}</strong><small>Pending and processed</small></div>
        <div className="vm-metric"><div className="vm-metric-top"><span>Pending Review</span></div><strong>{loadingHistory || loadingPending || historyError || pendingError ? '—' : pendingData.length}</strong><small>Awaiting decision</small></div>
        <div className="vm-metric"><div className="vm-metric-top"><span>Approved</span></div><strong>{loadingHistory || loadingPending || historyError || pendingError ? '—' : approvedCount}</strong><small>Accepted appointments</small></div>
        <div className="vm-metric"><div className="vm-metric-top"><span>Rejected</span></div><strong>{loadingHistory || loadingPending || historyError || pendingError ? '—' : rejectedCount}</strong><small>Declined or cancelled</small></div>
      </section>


      {!canWrite && (
        <p className="vm-readonly-banner" role="note">View-only access</p>
      )}

      <div className="vm-search-card uv-workspace-toolbar">
        <div className="uv-toolbar-top">
          <div className="uv-status-tabs" role="group" aria-label="Appointment status">
            {[
              ['pending', 'Pending', pendingData.length],
              ['all', 'All Appointments', totalRequests],
              ['approved', 'Approved', approvedCount],
              ['rejected', 'Rejected', rejectedCount]
            ].map(([id, label, count]) => (
              <button type="button" key={id} aria-pressed={activeHistoryTab === id}
                className={`uv-status-tab ${activeHistoryTab === id ? 'is-active' : ''}`}
                onClick={() => setActiveHistoryTab(id)}>
                {label}<span className="uv-tab-count">{loadingHistory || loadingPending || historyError || pendingError ? '—' : count}</span>
              </button>
            ))}
          </div>
          <div className="uv-toolbar-actions">
            <span className="uv-record-count" aria-live="polite">{loadingHistory || loadingPending ? 'Loading…' : historyError || pendingError ? 'Unavailable' : `${filteredHistory.length} records`}</span>
            <button type="button" className="uv-control-btn" onClick={() => { fetchHistory(); fetchPending(); }} disabled={loadingHistory || loadingPending}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>
        <div className="uv-toolbar-filters uv-appointment-filters">
          <div className="uv-field uv-search-field">
            <label htmlFor="uv-appointment-search">Search</label>
            <span className="uv-search-control">
              <Search size={15} aria-hidden="true" />
              <input id="uv-appointment-search" type="search" aria-label="Search appointments" placeholder="Name, reference or purpose" value={historySearch} onChange={e => setHistorySearch(e.target.value)} />
              {historySearch && <button type="button" className="uv-clear-input" aria-label="Clear visitor search" onClick={() => setHistorySearch('')}><X size={14} /></button>}
            </span>
          </div>
          <label className="uv-field">
            <span>Visit date</span>
            <input type="date" value={visitDateFilter} onChange={e => setVisitDateFilter(e.target.value)} />
          </label>
          <label className="uv-field">
            <span>Visit type</span>
            <select value={visitTypeFilter} onChange={e => setVisitTypeFilter(e.target.value)}>
              <option value="all">All types</option><option value="individual">Individual</option><option value="group">Group</option>
            </select>
          </label>
          <button type="button" className="uv-control-btn uv-clear-filters" disabled={!historySearch && !visitDateFilter && visitTypeFilter === 'all'} onClick={() => { setHistorySearch(''); setVisitDateFilter(''); setVisitTypeFilter('all'); }}>Clear filters</button>
        </div>
      </div>

      <div className="vm-card">
        {(loadingHistory || loadingPending) ? (
          <LoadingPanel label="Loading appointments"/>
        ) : historyError || pendingError ? <LoadError message={historyError || pendingError} onRetry={()=>{fetchHistory();fetchPending();}}/> : filteredHistory.length === 0 ? (
          <div className="vm-empty">No appointments found.</div>
        ) : (
          <>
            <div className="vm-table-wrapper">
              <table className="vm-table">
                <thead>
                  <tr>
                    <th>Visitor</th><th>Visit Type</th>
                    <th>Purpose of Visit</th>
                    <th>Schedule</th>
                    <th className="text-center">Status</th>
                    {canWrite && <th className="text-right">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {currentHistory.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="font-semibold text-dark">{item.first_name} {item.last_name}</div>
                        <div className="text-xs text-muted">Ref. {item.id}</div>
                      </td>
                      <td>{item.companion_count == null ? "Not recorded" : Number(item.companion_count)>0 ? "Group" : "Individual"}</td>
                      <td className="max-w-xs truncate" title={item.reason}>{item.reason || '—'}</td>
                      <td>
                        <div className="font-medium text-dark">{formatDate(item.visit_date_iso || item.visit_date)}</div>
                        <div className="text-xs text-muted">{formatTime(item.visit_time)}</div>
                      </td>
                      <td className="text-center">
                        <span className={`vm-chip ${getStatusTone(item.status)}`}>
                          {getDisplayStatus(item.status)}
                        </span>
                      </td>
                      {canWrite && (
                        <td>
                          <div className="vm-action-group right">
                            <button className="vm-btn-icon" onClick={() => item.status === "PENDING" ? openPendingDetails(item) : openHistoryDetails(item)} title="View Details">
                              {item.status === "PENDING" ? "Review" : "View"}
                            </button>
                            {isAdmin && item.status === 'APPROVED' && !item.arrived && !item.returned && !item.no_show && (
                              <button className="vm-btn-icon" onClick={() => openDestinationEdit(item)} title="Change Approved Destination">Destination</button>
                            )}
                            {isAdmin && ['PENDING', 'APPROVED', 'RESCHEDULED'].includes(item.status) && !item.arrived && !item.returned && !item.no_show && (
                              <button className="vm-btn-icon" onClick={() => openEditScheduleModal(item)} title="Edit Schedule">
                                Edit
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {historyTotalPages > 1 && (
              <div className="vm-pagination">
                <span className="vm-page-info">
                  Showing {(historyPage - 1) * itemsPerPage + 1} to {Math.min(historyPage * itemsPerPage, filteredHistory.length)} of {filteredHistory.length} entries
                </span>
                <div className="vm-page-controls">
                  <button onClick={() => setHistoryPage(p => Math.max(1, p - 1))} disabled={historyPage === 1} className="vm-page-btn">
                    <ChevronLeft size={16} /> Prev
                  </button>
                  <span className="vm-page-current">{historyPage} / {historyTotalPages}</span>
                  <button onClick={() => setHistoryPage(p => Math.min(historyTotalPages, p + 1))} disabled={historyPage === historyTotalPages} className="vm-page-btn">
                    Next <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* FORMAL PENDING DETAILS MODAL */}
      <FormalModal
        show={showPendingDetailsModal}
        onClose={() => setShowPendingDetailsModal(false)}
        title="Appointment Details"
        footer={
          <>
            <button className="vm-btn-secondary" onClick={() => setShowPendingDetailsModal(false)}>Close</button>
            {canWrite && isAdmin && (
              <>
                <button className="vm-btn-primary bg-red" onClick={() => { setShowPendingDetailsModal(false); openRejectModal(selectedRequest); }}>Reject</button>
                <button className="vm-btn-primary" onClick={() => handleApprove(selectedRequest)} disabled={approving || !approvedFloor || !approvedRoom}>{approving ? 'Approving...' : 'Approve with Destination'}</button>
              </>
            )}
          </>
        }
      >
        {selectedRequest && (
          <div className="uv-appointment-detail">
            <div className="uv-detail-heading">
              <div><span className="uv-detail-kicker">Appointment · Ref. {selectedRequest.id}</span><h4>{selectedRequest.first_name} {selectedRequest.last_name}</h4></div>
              <span className={`vm-chip ${getStatusTone(selectedRequest.status)}`}>{getDisplayStatus(selectedRequest.status)}</span>
            </div>
            <section className="uv-detail-section">
              <h5>Visitor and schedule information</h5>
              <dl className="uv-detail-grid">
                <div><dt>Email address</dt><dd>{selectedRequest.email || '—'}</dd></div>
                <div><dt>Phone number</dt><dd>{selectedRequest.phone || '—'}</dd></div>
                <div><dt>Visit date</dt><dd>{formatDate(selectedRequest.visit_date_iso || selectedRequest.visit_date)}</dd></div>
                <div><dt>Visit time</dt><dd>{formatTime(selectedRequest.visit_time)}</dd></div>
              </dl>
            </section>
            <div className="uv-detail-section">
              <div className="uv-detail-section-label">Purpose of Visit</div>
              <div className="uv-detail-text uv-preserve-text">{selectedRequest.reason || '—'}</div>
            </div>
            <div className="uv-detail-section">
              <div className="uv-detail-section-label">Approved Destination *</div>
              <div className="vm-destination-controls">
                <label>Floor
                  <select value={approvedFloor} disabled={!isAdmin || approving}
                    onChange={e => { setApprovedFloor(e.target.value); setApprovedRoom(''); }}>
                    <option value="">Select floor</option>
                    <option value="3">3rd Floor</option><option value="5">5th Floor</option>
                  </select>
                </label>
                <label>Room
                  <select value={approvedRoom} disabled={!isAdmin || !approvedFloor || approving} onChange={e => setApprovedRoom(e.target.value)}>
                    <option value="">Select room</option>
                    {(DESTINATION_ROOMS[approvedFloor] || []).map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </label>
                <label className="vm-destination-host">Host / Department (optional)
                  <input maxLength={120} disabled={!isAdmin || approving} value={hostDepartment}
                    onChange={e => setHostDepartment(e.target.value)} placeholder="Confirmed receiving department"/>
                </label>
              </div>
              <small>Confirm the room with the receiving department before approving. Security will see this assignment at check-in.</small>
            </div>
            {additionalVisitors.length > 0 && (
              <div className="uv-detail-section">
                <div className="uv-detail-section-label">{additionalVisitors.length >= 6 ? `Group Companions (${additionalVisitors.length})` : 'Additional Visitors'}</div>
                <div className="uv-detail-text">
                  <ul className="cf-list">
                    {additionalVisitors.map((v, idx) => (
                      <li key={idx}>{v.visitor_name}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {companionFile && (
              <div className="uv-detail-section">
                <div className="uv-detail-section-label">Companion CSV Attachment</div>
                <div className="uv-detail-text vm-companion-download">
                  <span>{companionFile.original_filename} · {companionFile.companion_count} companions</span>
                  <button type="button" className="vm-btn-secondary" onClick={downloadCompanionFile} disabled={downloadingCsv}>
                    {downloadingCsv ? 'Downloading...' : 'Download CSV'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </FormalModal>

      {/* FORMAL HISTORY FINAL DETAILS MODAL */}
      <FormalModal
        show={showHistoryDetailsModal}
        onClose={() => setShowHistoryDetailsModal(false)}
        title="Appointment Details"
        footer={<button className="vm-btn-secondary" onClick={() => setShowHistoryDetailsModal(false)}>Close</button>}
      >
        {selectedRequest && (
          <div className="uv-appointment-detail">
            <div className="uv-detail-heading">
              <div><span className="uv-detail-kicker">Appointment · Ref. {selectedRequest.id}</span><h4>{selectedRequest.first_name} {selectedRequest.last_name}</h4></div>
              <span className={`vm-chip ${getStatusTone(selectedRequest.status)}`}>{getDisplayStatus(selectedRequest.status)}</span>
            </div>
            <section className="uv-detail-section">
              <h5>Visitor and schedule information</h5>
              <dl className="uv-detail-grid">
                <div><dt>Email address</dt><dd>{selectedRequest.email || '—'}</dd></div>
                <div><dt>Phone number</dt><dd>{selectedRequest.phone || '—'}</dd></div>
                <div><dt>Visit date</dt><dd>{formatDate(selectedRequest.visit_date_iso || selectedRequest.visit_date)}</dd></div>
                <div><dt>Visit time</dt><dd>{formatTime(selectedRequest.visit_time)}</dd></div>
              </dl>
            </section>
            <div className="uv-detail-section">
              <div className="uv-detail-section-label">Purpose of Visit</div>
              <div className="uv-detail-text uv-preserve-text">{selectedRequest.reason || '—'}</div>
            </div>
            {selectedRequest.approved_floor && selectedRequest.approved_room && (
              <div className="uv-detail-section"><div className="uv-detail-section-label">Approved Destination</div>
                <div className="uv-detail-text">{selectedRequest.approved_floor === '3' ? '3rd' : '5th'} Floor — {selectedRequest.approved_room}
                  {selectedRequest.host_department && <div>Host: {selectedRequest.host_department}</div>}
                </div>
              </div>
            )}
            {additionalVisitors.length > 0 && (
              <div className="uv-detail-section">
                <div className="uv-detail-section-label">{additionalVisitors.length >= 6 ? `Group Companions (${additionalVisitors.length})` : 'Additional Visitors'}</div>
                <div className="uv-detail-text">
                  <ul className="cf-list">
                    {additionalVisitors.map((v, idx) => (
                      <li key={idx}>{v.visitor_name}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {companionFile && (
              <div className="uv-detail-section">
                <div className="uv-detail-section-label">Companion CSV Attachment</div>
                <div className="uv-detail-text vm-companion-download">
                  <span>{companionFile.original_filename} · {companionFile.companion_count} companions</span>
                  <button type="button" className="vm-btn-secondary" onClick={downloadCompanionFile} disabled={downloadingCsv}>
                    {downloadingCsv ? 'Downloading...' : 'Download CSV'}
                  </button>
                </div>
              </div>
            )}
            <div className="uv-detail-section"><div className="uv-detail-section-label">Decision Details</div><div className="uv-detail-text">{decision ? <><div>{String(decision.action).replace(/_/g,' ')}</div><div>Recorded by: {decision.actor_name||'Not recorded'}</div><div>{decision.recorded_at} (PHT)</div></>: 'Not recorded'}</div></div>
            {selectedRequest.admin_notes && (
              <div className="uv-detail-section">
                <div className="uv-detail-section-label">Administrator Notes / Reschedule Reason</div>
                <div className="uv-detail-text uv-preserve-text">{selectedRequest.admin_notes}</div>
              </div>
            )}
          </div>
        )}
      </FormalModal>

      {/* APPROVED DESTINATION REASSIGNMENT */}
      <FormalModal show={showDestinationEdit} title="Change Approved Destination"
        onClose={() => !destinationSaving && setShowDestinationEdit(false)}
        footer={<><button className="vm-btn-secondary" disabled={destinationSaving} onClick={() => setShowDestinationEdit(false)}>Cancel</button>
          <button className="vm-btn-primary" disabled={destinationSaving || !approvedFloor || !approvedRoom || destinationEditReason.trim().length < 5} onClick={saveDestinationEdit}>
            {destinationSaving ? 'Saving...' : 'Save Destination'}
          </button></>}>
        <div className="vm-destination-controls">
          <label>Floor<select value={approvedFloor} onChange={e=>{setApprovedFloor(e.target.value);setApprovedRoom('');}}>
            <option value="">Select floor</option><option value="3">3rd Floor</option><option value="5">5th Floor</option>
          </select></label>
          <label>Room<select value={approvedRoom} onChange={e=>setApprovedRoom(e.target.value)} disabled={!approvedFloor}>
            <option value="">Select room</option>{(DESTINATION_ROOMS[approvedFloor]||[]).map(r=><option key={r} value={r}>{r}</option>)}
          </select></label>
          <label className="vm-destination-host">Host / Department<input value={hostDepartment} maxLength={120} onChange={e=>setHostDepartment(e.target.value)} /></label>
          <label className="vm-destination-host">Reason for reassignment<textarea maxLength={500} rows={3} value={destinationEditReason} onChange={e=>setDestinationEditReason(e.target.value)} placeholder="Why was the approved destination changed?" /></label>
        </div>
      </FormalModal>

      {/* EDIT SCHEDULE MODAL */}
      <FormalModal
        show={showEditScheduleModal}
        onClose={() => setShowEditScheduleModal(false)}
        title="Update Appointment Schedule"
        footer={
          <>
            <button className="vm-btn-secondary" onClick={() => setShowEditScheduleModal(false)}>Cancel</button>
            {!isPastAppointment && isAdmin && (
              <button className="vm-btn-primary" onClick={handleHistoryUpdate}>
                Save & Notify Visitor
              </button>
            )}
          </>
        }
      >
        {selectedRequest && (
          <div className="vm-details-container">
            <div className="uv-modal-description">
              Rescheduling appointment for: <strong>{selectedRequest.first_name} {selectedRequest.last_name}</strong>
            </div>

            {isPastAppointment ? (
              <div className="vm-alert-box">
                <span>This appointment is in the past and its schedule cannot be modified.</span>
              </div>
            ) : (
              <>
                <div className="vm-section-box edit">
                  <label>New Schedule Details</label>
                  <div className="vm-form-row">
                    <div className="vm-form-group">
                      <span className="vm-form-label">Date</span>
                      <input
                        type="date"
                        className="vm-clean-input border"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        min={new Date().toISOString().split('T')[0]}
                      />
                    </div>
                    <div className="vm-form-group">
                      <span className="vm-form-label">Time</span>
                      <input
                        type="time"
                        className="vm-clean-input border"
                        value={editTime}
                        onChange={(e) => setEditTime(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="vm-section-box edit">
                  <label>Reason for Rescheduling (Included in Email)</label>
                  <textarea
                    rows="3"
                    placeholder="Enter reason why this appointment is being rescheduled..."
                    value={rescheduleReason}
                    onChange={(e) => setRescheduleReason(e.target.value)}
                    className="vm-clean-input border"
                    style={{ resize: 'vertical' }}
                  />
                </div>
              </>
            )}
          </div>
        )}
      </FormalModal>

      {/* REJECT CONFIRMATION MODAL */}
      <FormalModal
        show={showRejectModal}
        onClose={() => setShowRejectModal(false)}
        title="Reject Visit Request"
        footer={
          <>
            <button className="vm-btn-secondary" onClick={() => setShowRejectModal(false)}>Cancel</button>
            <button className="vm-btn-primary bg-red" onClick={handleRejectConfirm}>
              Confirm Rejection
            </button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <p className="uv-modal-description">
            Are you sure you want to reject <strong>{selectedRequest?.first_name} {selectedRequest?.last_name}</strong>'s request?
          </p>
          <label style={{ fontSize: '0.75rem', fontWeight: '600', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Reason for Rejection *
          </label>
          <textarea
            rows="3"
            placeholder="Provide a clear explanation..."
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            className="vm-clean-input border"
            style={{ resize: 'vertical' }}
          />
        </div>
      </FormalModal>
    </div>
  );
};

export default ManageRequest;