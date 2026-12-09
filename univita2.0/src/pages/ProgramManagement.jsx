import { LoadingPanel } from '../components/WorkspaceLoading';
// src/pages/ProgramManagement.jsx
import { useFormalConfirm } from '../components/FormalConfirmModal';
import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { Plus, Edit3, Trash2, Search, X, AlertCircle, Layers, ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'react-toastify';
import FormalModal from '../components/FormalModal';
import { API_BASE } from '../api';
import { useRole } from '../permissions';
import './CoursesManagement.css';
import './AcademicResourceManagement.css'; 

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const ProgramManagement = () => {
  const { ask, confirmation } = useFormalConfirm();
  const [detail,setDetail] = useState(null);
  const [linkedCourses,setLinkedCourses]=useState(null);
  useEffect(()=>{if(!detail)return;let current=true;setLinkedCourses(null);axios.get(`${API_BASE}/courses`,getAuthHeaders()).then(r=>{if(current)setLinkedCourses(r.data.filter(c=>String(c.program_id)===String(detail.id)));}).catch(()=>{if(current)setLinkedCourses(false);});return()=>{current=false;};},[detail]);
  const [baseline,setBaseline] = useState(null);
  const { can, isAdmin } = useRole();
  const canWrite = can('programs:write');

  const [programs, setPrograms] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter,setStatusFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  useEffect(() => { setCurrentPage(1); }, [searchQuery]);
  const [loading, setLoading] = useState(true);
  const [loadError,setLoadError]=useState(false);
  const [processing, setProcessing] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [editingProgram, setEditingProgram] = useState(null);
  
  // Form State
  const [programName, setProgramName] = useState('');
  const [badge, setBadge] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');

  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [deleteTargetName, setDeleteTargetName] = useState('');

  const loadPrograms = useCallback(async () => {
    setLoading(true);setLoadError(false);
    try {
      const res = await axios.get(`${API_BASE}/programs`, getAuthHeaders());
      setPrograms(res.data || []);
    } catch (err) {
      setLoadError(true);
      console.error("Failed to load programs", err);
      toast.error("Failed to load programs");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadPrograms(); }, [loadPrograms]);

  const resetForm = () => {
    setProgramName(''); setBadge(''); setSubtitle(''); setDescription('');
    setEditingProgram(null);
  };

  const handleEdit = (program) => {
    // FIX 10.7 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to edit programs.');
      return;
    }
    setEditingProgram(program);
    setProgramName(program.program_name);
    setBadge(program.badge || '');
    setSubtitle(program.subtitle || '');
    setDescription(program.description || '');
    setShowModal(true);
  };

  const handleDeleteClick = (id, name) => {
    // FIX 10.7 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to delete programs.');
      return;
    }
    setDeleteTargetId(id);
    setDeleteTargetName(name);
    setShowConfirm(true);
  };

  const confirmDelete = async () => {
    // FIX 10.7 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to delete programs.');
      return;
    }
    if (!deleteTargetId) return;
    setProcessing(true);
    try {
      await axios.delete(`${API_BASE}/programs/${deleteTargetId}`, getAuthHeaders());
      toast.success("Program deleted successfully");
      loadPrograms();
      window.dispatchEvent(new Event("univita:resources-changed"));
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete program");
    } finally {
      setProcessing(false); setShowConfirm(false);
    }
  };

  const snapshot = JSON.stringify({programName,badge,subtitle,description});
  useEffect(()=>{if(showModal)setBaseline(snapshot);else setBaseline(null);},[showModal]);
  const closeForm = async () => {
    if (processing) return;
    if (baseline !== null && baseline !== snapshot && !(await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))) return;
    setShowModal(false);resetForm();
  };
  const handleSave = async () => {
    if(processing)return;
    // FIX 10.7 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to save programs.');
      return;
    }
    if (!programName.trim()) return toast.warning("Program name required");
    
    if (!(await ask({title:'Save Program',message:'Confirm resource details.',confirmLabel:'Save'}))) return;
    setProcessing(true);
    const payload = { 
      program_name: programName.trim(), 
      badge: badge.trim(), 
      subtitle: subtitle.trim(), 
      description: description.trim(),
      status: editingProgram?.status || 'active'
    };

    try {
      if (editingProgram) {
        await axios.put(`${API_BASE}/programs/${editingProgram.id}`, payload, getAuthHeaders());
        toast.success("Program updated successfully");
      } else {
        await axios.post(`${API_BASE}/programs`, payload, getAuthHeaders());
        toast.success("Program added successfully");
      }
      setShowModal(false);
      resetForm();
      loadPrograms();
      window.dispatchEvent(new Event("univita:resources-changed"));
    } catch (err) {
      toast.error(err.response?.data?.message || "Error saving program");
    } finally {
      setProcessing(false);
    }
  };

  const filteredPrograms = programs.filter(p =>
    (statusFilter==='all'||p.status===statusFilter) && (!searchQuery || p.program_name.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const totalPages = Math.max(1, Math.ceil(filteredPrograms.length / itemsPerPage));
  useEffect(()=>setCurrentPage(p=>Math.min(p,totalPages)),[totalPages]);
  const currentPrograms = filteredPrograms.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  return (
    <div className="cm-container facility-programs">
      {isAdmin && (
        <p className="facility-view-only" role="note">View-only access</p>
      )}

     
      <section className="facility-stat-strip" aria-label="Program summary">
        <div className="facility-stat-card">
          <span>Total programs</span>
          <strong>{programs.length}</strong>
        </div>
        <div className="facility-stat-card">
          <span>Matching programs</span>
          <strong>{filteredPrograms.length}</strong>
        </div>
        <div className="facility-stat-card">
          <span>Programs with badges</span>
          <strong>{programs.filter(p => Boolean(p.badge)).length}</strong>
        </div>
      </section>
      {/* Header Area */}


      {/* Main Content Card */}
      <div className="cm-content-card">
        
        {/* Toolbar */}
        <div className="cm-toolbar arm-resource-toolbar">
          <div className="cm-search-input-group">
            <Search size={18} className="cm-search-icon" />
            <input
              type="text"
              placeholder="Search programs..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="cm-clean-input"
            />
            {searchQuery && (
              <button className="cm-clear-search" onClick={() => setSearchQuery('')}>
                <X size={14} />
              </button>
            )}
          </div>
          <div className="arm-status-filter"><label><span>Status</span><select aria-label="Program status" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setCurrentPage(1);}}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label></div>
          <div className="arm-toolbar-actions">
          <div className="cm-total-count">
            Showing <span>{filteredPrograms.length} of {programs.length}</span>
          </div>
            {canWrite && (<button className="cm-btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>
            <Plus size={16} aria-hidden="true" />
            Add Program
          </button>)}
          </div>
        </div>

        {/* Content Area */}
        {loading ? (
          <LoadingPanel label="Loading programs"/>
        ) : loadError ? (<div role="alert" className="arm-load-error">Unable to load programs. <button onClick={loadPrograms}>Retry</button></div>) : filteredPrograms.length === 0 ? (
          <div className="cm-empty">
            <h3>No programs found</h3>
            <p>
              {searchQuery || statusFilter!=='all'
                ? "No matching programs."
                : (canWrite ? "Get started by adding your first program." : "No programs configured yet.")}
            </p>
          </div>
        ) : (
          <>
          <div className="cm-table-wrapper">
            <table className="cm-table">
              <thead>
                <tr>
                  <th>Program Name</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {currentPrograms.map(program => (
                  <tr key={program.id}>
                    <td><span className="cm-course-name">{program.program_name}</span></td>
                    <td><span className={`arm-program-status ${program.status==='active'?'is-active':program.status==='inactive'?'is-inactive':''}`}>{program.status==='active'?'Active':program.status==='inactive'?'Inactive':'Not recorded'}</span></td>
<td className="text-right"><button className="cm-action-btn edit" onClick={()=>{setLinkedCourses(null);setDetail(program);}}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="cm-pagination">
              <span className="cm-page-info">Showing {(currentPage - 1) * itemsPerPage + 1}–{Math.min(currentPage * itemsPerPage, filteredPrograms.length)} of {filteredPrograms.length} programs</span>
              <div className="cm-page-controls">
                <button type="button" className="cm-page-btn" aria-label="Previous programs page" disabled={currentPage === 1} onClick={() => setCurrentPage(p => Math.max(1, p - 1))}><ChevronLeft size={16} /></button>
                <span className="cm-page-current">Page {currentPage} of {totalPages}</span>
                <button type="button" className="cm-page-btn" aria-label="Next programs page" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}><ChevronRight size={16} /></button>
              </div>
            </div>
          )}
          </>
        )}
      </div>

      {/* Add/Edit Modal — reachable only via HR-gated openers */}
      {showModal && (
        <div className="cm-custom-modal-backdrop" onClick={closeForm}>
          <div className="cm-custom-modal small" onClick={e => e.stopPropagation()}>
            <div className="cm-custom-modal-header">
              <h3>{editingProgram ? 'Edit Program' : 'Add Program'}</h3>
              <button className="cm-custom-close-btn" onClick={closeForm}><X size={20} /></button>
            </div>
            <div className="cm-custom-modal-body">
              
              <div className="cm-form-group" style={{ marginBottom: '1rem' }}>
                <label>Program Name <span className="text-danger">*</span></label>
                <input type="text" className="cm-clean-input border" value={programName} onChange={e => setProgramName(e.target.value)} placeholder="e.g. BS Nursing" disabled={processing} autoFocus />
              </div>
              
              <div className="cm-form-group" style={{ marginBottom: '1rem' }}>
                <label>Badge (Optional)</label>
                <select 
                  className="cm-clean-input border" 
                  value={badge} 
                  onChange={e => setBadge(e.target.value)} 
                  disabled={processing}
                >
                  <option value="">None</option>
                  <option value="NEW">NEW</option>
                  <option value="POPULAR">POPULAR</option>
                  <option value="FEATURED">FEATURED</option>
                  <option value="TESDA">TESDA</option>
                  <option value="HOT">HOT</option>
                </select>
              </div>
              
              <div className="cm-form-group" style={{ marginBottom: '1rem' }}>
                <label>Subtitle (Optional)</label>
                <input type="text" className="cm-clean-input border" value={subtitle} onChange={e => setSubtitle(e.target.value)} placeholder="e.g. 4-Year Course" disabled={processing} />
              </div>
              
              <div className="cm-form-group">
                <label>Description (Optional)</label>
                <textarea 
                  className="cm-clean-input border" 
                  style={{ paddingTop: '10px', paddingBottom: '10px', height: 'auto', minHeight: '80px' }} 
                  value={description} 
                  onChange={e => setDescription(e.target.value)} 
                  placeholder="Short description..." 
                  disabled={processing} 
                  rows={3} 
                />
              </div>

            </div>
            <div className="cm-custom-modal-footer">
              <button className="cm-btn-outline" onClick={closeForm} disabled={processing}>Cancel</button>
              <button className="cm-btn-primary" onClick={handleSave} disabled={processing}>
                {processing ? 'Saving...' : 'Save Program'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showConfirm && (
        <div className="cm-custom-modal-backdrop" onClick={() => setShowConfirm(false)}>
          <div className="cm-custom-modal small" onClick={e => e.stopPropagation()}>
            <div className="cm-custom-modal-header">
              <h3>Delete Program</h3>
              <button className="cm-custom-close-btn" onClick={() => setShowConfirm(false)}><X size={20} /></button>
            </div>
            <div className="cm-custom-modal-body">
              <p className="cm-delete-text">Remove <strong>{deleteTargetName}</strong>?</p>
              <div className="cm-alert-box danger">
                <span>Programs with linked courses cannot be removed.</span>
              </div>
            </div>
            <div className="cm-custom-modal-footer">
              <button className="cm-btn-outline" onClick={() => setShowConfirm(false)} disabled={processing}>Cancel</button>
              <button className="cm-btn-primary bg-red" onClick={confirmDelete} disabled={processing}>
                {processing ? 'Processing...' : 'Delete Program'}
              </button>
            </div>
          </div>
        </div>
      )}
      {detail && (
        <FormalModal show={true} onClose={() => setDetail(null)} title="Program Details" wide
          footer={<>
            {canWrite && <button type="button" className="uv-program-remove" onClick={() => {handleDeleteClick(detail.id, detail.program_name);setDetail(null);}}>Remove</button>}
            <button type="button" className="btn-modal-cancel" onClick={() => setDetail(null)}>Close</button>
            {canWrite && <button type="button" className="btn-modal-submit" onClick={() => {handleEdit(detail);setDetail(null);}}>Edit</button>}
          </>}>
          <div className="uv-program-dialog">
            <section aria-labelledby="program-information-heading">
              <h4 id="program-information-heading" className="uv-program-section-title">Program Information</h4>
              <dl className="uv-program-fields">
                <div><dt>Program Name</dt><dd>{detail.program_name || '—'}</dd></div>
                <div><dt>Status</dt><dd className={detail.status === 'active' ? 'uv-program-active' : ''}>{detail.status === 'active' ? 'Active' : detail.status === 'inactive' ? 'Inactive' : 'Not recorded'}</dd></div>
                <div><dt>Badge</dt><dd>{detail.badge || '—'}</dd></div>
                <div><dt>Subtitle</dt><dd>{detail.subtitle || '—'}</dd></div>
              </dl>
            </section>
            <section aria-labelledby="program-description-heading">
              <h4 id="program-description-heading" className="uv-program-section-title">Description</h4>
              <p className="uv-program-description">{detail.description || 'No description provided.'}</p>
            </section>
            <section aria-labelledby="program-courses-heading" className="uv-program-courses">
              <div className="uv-program-courses-heading">
                <h4 id="program-courses-heading" className="uv-program-section-title">Associated Courses</h4>
                {Array.isArray(linkedCourses) && <span className="uv-program-course-count">{linkedCourses.length} {linkedCourses.length === 1 ? 'course' : 'courses'}</span>}
              </div>
              <div className="uv-program-course-box" aria-live="polite">
                {linkedCourses === null ? <p>Loading courses…</p> : linkedCourses === false ? <p role="alert">Unable to load courses.</p> : linkedCourses.length ? (
                  <ul aria-label="Associated courses" className="uv-program-course-list">
                    {linkedCourses.map(course => <li key={course.id}><span>{course.name}</span></li>)}
                  </ul>
                ) : <p>No associated courses.</p>}
              </div>
            </section>
          </div>
        </FormalModal>
      )}
      {confirmation}
    </div>
  );
};

export default ProgramManagement;