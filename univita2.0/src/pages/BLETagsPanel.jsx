import { LoadingPanel, LoadError } from '../components/WorkspaceLoading';
import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { Search, X, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';
import FormalModal from '../components/FormalModal';
import './ManageBLETags.css';
import './VisitorManagement.css';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const BLETagsPanel = () => {
  const currentUserRole = getUserRole();
  const isAdmin = currentUserRole === 'admin';
  const isSecurity = currentUserRole === 'security';
  const canWrite = isAdmin || isSecurity;

  const [bleTags, setBleTags] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter,setStatusFilter]=useState('all');
  const [detail,setDetail]=useState(null);
  const [loading, setLoading] = useState(false);
  const [initialLoad, setInitialLoad] = useState(true);
  const [tagError,setTagError] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const [showAddModal, setShowAddModal] = useState(false);
  const [newBleId, setNewBleId] = useState('');
  const [newBleLabel, setNewBleLabel] = useState('');
  const [newBleMac, setNewBleMac] = useState('');

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [tagToDelete, setTagToDelete] = useState(null);

  const [showEditModal, setShowEditModal] = useState(false);
  const [editTagId, setEditTagId] = useState(null);
  const [editBleId, setEditBleId] = useState('');
  const [editBleLabel, setEditBleLabel] = useState('');
  const [editBleMac, setEditBleMac] = useState('');

  const triggerEdit = (tag) => {
    if (!canWrite) return;
    setEditTagId(tag.id);
    setEditBleId(tag.ble_id);
    setEditBleLabel(tag.label || '');
    setEditBleMac(tag.mac_address);
    setShowEditModal(true);
  };

  const handleEdit = async (e) => {
    e.preventDefault();
    if (!canWrite) return toast.error('Permission denied.');

    const macRegex = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;
    if (!macRegex.test(editBleMac.trim())) return toast.warning('Invalid MAC Address format. Please use the format XX:XX:XX:XX:XX:XX');
    if (!editBleId.trim() || !editBleLabel.trim()) return toast.warning('BLE ID and Label are required fields.');

    setLoading(true);
    try {
      await axios.put(`${API_BASE}/ble-tags/${editTagId}`, {
        ble_id: editBleId.trim(),
        label: editBleLabel.trim(),
        mac_address: editBleMac.trim().toUpperCase()
      }, getAuthHeaders());

      toast.success('BLE Tag successfully updated.');
      setShowEditModal(false);
      fetchBleTags();
    } catch (err) {
      const serverMessage = err.response?.data?.message || err.response?.data?.error;
      toast.error(serverMessage ? `Failed to update BLE tag: ${serverMessage}` : 'Failed to update BLE tag.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { setCurrentPage(1); }, [searchQuery]);

  const fetchBleTags = async () => {
    setInitialLoad(true); setTagError('');
    try {
      const res = await axios.get(`${API_BASE}/ble-tags`, getAuthHeaders());
      if (!Array.isArray(res.data)) throw new Error('Invalid BLE tag response');
      const sorted = [...res.data].sort((a, b) => b.id - a.id);
      setBleTags(sorted);
    } catch (err) {
      setTagError('Unable to load BLE tags.');
    } finally {
      setInitialLoad(false);
    }
  };

  useEffect(() => { fetchBleTags(); }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!canWrite) return toast.error('Permission denied.');

    const macRegex = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;
    if (!macRegex.test(newBleMac.trim())) return toast.warning('Invalid MAC Address format. Please use the format XX:XX:XX:XX:XX:XX');
    if (!newBleId.trim() || !newBleLabel.trim()) return toast.warning('BLE ID and Label are required fields.');

    setLoading(true);
    try {
      await axios.post(`${API_BASE}/ble-tags`, {
        ble_id: newBleId.trim(),
        label: newBleLabel.trim(),
        mac_address: newBleMac.trim().toUpperCase()
      }, getAuthHeaders());

      toast.success('BLE Tag successfully registered.');
      setNewBleId('');
      setNewBleLabel('');
      setNewBleMac('');
      setShowAddModal(false);
      fetchBleTags();
    } catch (err) {
      const serverMessage = err.response?.data?.message || err.response?.data?.error;
      const errorMsg = serverMessage ? `Failed to register BLE tag: ${serverMessage}` : 'Failed to register BLE tag.';
      toast.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  const confirmDelete = async () => {
    if (!canWrite) return toast.error('Permission denied.');
    if (!tagToDelete) return;
    
    setLoading(true);
    try {
      await axios.delete(`${API_BASE}/ble-tags/${tagToDelete.id}`, getAuthHeaders());
      toast.success(`BLE Tag deleted successfully.`);
      fetchBleTags();
    } catch (err) {
      toast.error('Failed to delete the BLE tag. It may be currently in use.');
    } finally {
      setLoading(false);
      setShowDeleteModal(false);
      setTagToDelete(null);
    }
  };

  const triggerDelete = (tag) => {
    if (!canWrite) return;
    setTagToDelete(tag);
    setShowDeleteModal(true);
  };

  const filteredTags = bleTags.filter(tag => {
    const searchString = `${tag.ble_id} ${tag.label} ${tag.mac_address}`.toLowerCase();
    return (!searchQuery || searchString.includes(searchQuery.toLowerCase())) && (statusFilter==='all' || String(tag.current_status).toUpperCase()===statusFilter);
  });

  const totalPages = Math.ceil(filteredTags.length / itemsPerPage);
  useEffect(() => { setCurrentPage(page => Math.min(page, Math.max(1, totalPages))); }, [totalPages]);
  const currentTags = filteredTags.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  return (
    <div className="expert-container univita-ble-page uv-compact-visitor uv-device-page">
      <div className="expert-header">
        <div className="expert-title-group">
          <div>
            
            <p className="expert-subtitle">Register and manage hardware BLE tags for tracking.</p>
          </div>
        </div>
        <div className="uv-hardware-header-actions">
        {canWrite && (
          <button className="expert-btn-primary" onClick={() => setShowAddModal(true)}>
            Register New Tag
          </button>
        )}
        </div>
      </div>

      {!canWrite && (
        <p className="expert-readonly-banner" role="note">View-only access</p>
      )}

      <section className="uv-hardware-metrics" aria-label="BLE tag inventory summary">
        <div className="uv-hardware-metric"><span>Registered tags</span><strong>{bleTags.length}</strong><small>All hardware records</small></div>
        <div className="uv-hardware-metric"><span>In use</span><strong>{bleTags.filter(tag => String(tag.current_status || '').toUpperCase() === 'IN USE').length}</strong><small>Currently assigned</small></div>
        <div className="uv-hardware-metric"><span>Available</span><strong>{bleTags.filter(tag => String(tag.current_status || '').toUpperCase() === 'AVAILABLE').length}</strong><small>Ready for assignment</small></div>
      </section>

      <div className="expert-search-card uv-workspace-toolbar uv-device-toolbar">
        <div className="uv-toolbar-filters uv-device-filters">
          <div className="uv-field uv-search-field"><label htmlFor="uv-tag-search">Search</label>
            <span className="uv-search-control"><Search size={15} aria-hidden="true" />
              <input id="uv-tag-search" type="search" aria-label="Search devices" placeholder="BLE ID, label or MAC address" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
              {searchQuery && <button type="button" className="uv-clear-input" aria-label="Clear search" onClick={() => setSearchQuery('')}><X size={14} /></button>}
            </span>
          </div>
          <label className="uv-field"><span>Availability</span><select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setCurrentPage(1); }}><option value="all">All statuses</option><option value="AVAILABLE">Available</option><option value="IN USE">In use</option></select></label>
          <button type="button" className="uv-control-btn" onClick={fetchBleTags} disabled={initialLoad}><RefreshCw size={14} /> Refresh</button>
          <span className="uv-record-count uv-filter-count" aria-live="polite">Showing {filteredTags.length} of {bleTags.length}</span>
        </div>
      </div>

      <div className="expert-card">
        {initialLoad ? (
          <LoadingPanel label="Loading BLE tags"/>
        ) : tagError ? <LoadError message={tagError} onRetry={fetchBleTags}/> : filteredTags.length === 0 ? (
          <div className="expert-empty">
            <p>No BLE Tags Found</p>
            {searchQuery ? <span>Try adjusting your search criteria.</span> : canWrite && <span>Click "Register New Tag" to add hardware.</span>}
          </div>
        ) : (
          <>
            <div className="expert-table-wrapper">
              <table className="expert-table">
                <thead>
                  <tr>
                    <th>BLE ID Code</th>
                    <th>Assigned Label</th>
                    <th>Availability</th><th>Battery</th>
                    {canWrite && <th className="text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {currentTags.map(tag => (
                    <tr key={tag.id}>
                      <td><strong className="text-dark">{tag.ble_id}</strong></td>
                      <td>{tag.label || '—'}</td>
                      <td>{tag.current_status==='IN USE'?'In Use':tag.current_status==='AVAILABLE'?'Available':'Unknown'}</td><td>{Number(tag.battery_level)>=2000 && Number(tag.battery_level)<=3600 ? (Number(tag.battery_level)<=2200?'Low':'Normal') : 'Unknown'}</td>
                      {canWrite && (
                        <td>
                          <div className="expert-action-group right">
                            <button type="button" className="expert-btn-icon" onClick={()=>setDetail(tag)}>View</button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="expert-pagination">
                <span className="expert-page-info">
                  Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredTags.length)} of {filteredTags.length} entries
                </span>
                <div className="expert-page-controls">
                  <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="expert-page-btn"><ChevronLeft size={16} /> Prev</button>
                  <span className="expert-page-current">{currentPage} / {totalPages}</span>
                  <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="expert-page-btn">Next <ChevronRight size={16} /></button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <FormalModal show={Boolean(detail)} title="BLE Tag Details" onClose={()=>setDetail(null)} footer={<><button className="expert-btn-secondary" onClick={()=>setDetail(null)}>Close</button>{canWrite&&detail&&<><button className="expert-btn-primary" onClick={()=>{triggerEdit(detail);setDetail(null);}}>Edit</button><button className="expert-btn-secondary uv-danger-control" disabled={detail.current_status!=="AVAILABLE"} onClick={()=>{triggerDelete(detail);setDetail(null);}}>Remove</button></>}</>}>
        {detail && <div className="uv-device-detail">
          <div className="uv-detail-heading"><div><span className="uv-detail-kicker">BLE tracking device</span><h4>{detail.label || detail.ble_id}</h4></div><span className={`uv-detail-status ${detail.current_status === 'AVAILABLE' ? 'is-positive' : 'is-neutral'}`}>{detail.current_status === 'AVAILABLE' ? 'Available' : detail.current_status === 'IN USE' ? 'In use' : 'Unknown'}</span></div>
          <section className="uv-detail-section"><h5>Device information</h5><dl className="uv-detail-grid">
            <div><dt>Tag ID</dt><dd>{detail.ble_id}</dd></div><div><dt>Device address</dt><dd className="uv-mono">{detail.mac_address || 'Not recorded'}</dd></div>
            <div><dt>Reported battery voltage</dt><dd>{detail.battery_level ? `${detail.battery_level} mV` : 'Not recorded'}</dd></div><div><dt>Assigned visitor</dt><dd>{detail.active_first ? `${detail.active_first} ${detail.active_last || ''}`.trim() : 'None recorded'}</dd></div>
          </dl></section>
        </div>}
      </FormalModal>
      {canWrite && (
        <>
          <FormalModal
            show={showAddModal}
            onClose={() => setShowAddModal(false)}
            title="Register BLE Hardware Tag"
            footer={
              <>
                <button className="expert-btn-secondary" onClick={() => setShowAddModal(false)} disabled={loading}>Cancel</button>
                <button className="expert-btn-primary" onClick={handleAdd} disabled={loading}>
                  {loading ? 'Registering...' : 'Register Tag'}
                </button>
              </>
            }
          >
            <div className="expert-form-stack">
              <div className="expert-form-group">
                <label>Hardware BLE ID <span className="text-danger">*</span></label>
                <input
                  type="text"
                  placeholder="e.g. BLE-3F-01"
                  value={newBleId}
                  onChange={e => setNewBleId(e.target.value)}
                  disabled={loading}
                  className="expert-clean-input border"
                  autoFocus
                />
              </div>
              <div className="expert-form-group">
                <label>Assigned Label / Name <span className="text-danger">*</span></label>
                <input
                  type="text"
                  placeholder="e.g. Visitor Badge 1"
                  value={newBleLabel}
                  onChange={e => setNewBleLabel(e.target.value)}
                  disabled={loading}
                  className="expert-clean-input border"
                />
              </div>
              <div className="expert-form-group">
                <label>MAC Address <span className="text-danger">*</span></label>
                <input
                  type="text"
                  placeholder="00:1A:2B:3C:4D:5E"
                  value={newBleMac}
                  onChange={e => setNewBleMac(e.target.value)}
                  disabled={loading}
                  className="expert-clean-input border font-mono"
                />
              </div>
            </div>
          </FormalModal>

          <FormalModal
            show={showEditModal}
            onClose={() => setShowEditModal(false)}
            title="Edit BLE Hardware Tag"
            footer={
              <>
                <button className="expert-btn-secondary" onClick={() => setShowEditModal(false)} disabled={loading}>Cancel</button>
                <button className="expert-btn-primary" onClick={handleEdit} disabled={loading}>
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </>
            }
          >
            <div className="expert-form-stack">
              <div className="expert-form-group">
                <label>Hardware BLE ID <span className="text-danger">*</span></label>
                <input
                  type="text"
                  value={editBleId}
                  onChange={e => setEditBleId(e.target.value)}
                  disabled={loading}
                  className="expert-clean-input border"
                />
              </div>
              <div className="expert-form-group">
                <label>Assigned Label / Name <span className="text-danger">*</span></label>
                <input
                  type="text"
                  value={editBleLabel}
                  onChange={e => setEditBleLabel(e.target.value)}
                  disabled={loading}
                  className="expert-clean-input border"
                />
              </div>
              <div className="expert-form-group">
                <label>MAC Address <span className="text-danger">*</span></label>
                <input
                  type="text"
                  value={editBleMac}
                  onChange={e => setEditBleMac(e.target.value)}
                  disabled={loading}
                  className="expert-clean-input border font-mono"
                />
              </div>
            </div>
          </FormalModal>

          <FormalModal
            show={showDeleteModal}
            onClose={() => setShowDeleteModal(false)}
            title="Delete Hardware Tag"
            footer={
              <>
                <button className="expert-btn-secondary" onClick={() => setShowDeleteModal(false)} disabled={loading}>Cancel</button>
                <button className="expert-btn-primary bg-red" onClick={confirmDelete} disabled={loading}>
                  {loading ? 'Processing...' : 'Yes, Remove Tag'}
                </button>
              </>
            }
          >
            <div className="expert-confirm-body">
              <p className="expert-confirm-title">
                Are you sure you want to permanently delete the BLE tag <strong>{tagToDelete?.ble_id}</strong>?
              </p>
              <div className="expert-confirm-note">
                <p>
                  Removing this hardware tag will unassign it from any active visitors
                  and prevent it from being tracked by the campus receivers.
                </p>
              </div>
            </div>
          </FormalModal>
        </>
      )}
    </div>
  );
};

export default BLETagsPanel;