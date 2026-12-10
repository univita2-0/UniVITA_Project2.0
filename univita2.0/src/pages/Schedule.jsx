import { LoadingPanel } from '../components/WorkspaceLoading';
import { useFormalConfirm } from '../components/FormalConfirmModal';
import SchedulingTimeInput from '../components/SchedulingTimeInput';
import React, { useState, useEffect, useCallback } from 'react';
import './Schedule.css';
import axios from 'axios';
import { toast } from 'react-toastify';
import {
  ChevronLeft, ChevronRight, Plus, Trash2, Calendar, ShieldAlert, Clock, MapPin
} from 'lucide-react';
import FormalModal from '../components/FormalModal';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const formatTo12Hour = (timeStr) => {
  if (!timeStr) return '';
  const parts = timeStr.substring(0, 5).split(':');
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1] || '00';
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  return `${hours}:${minutes} ${ampm}`;
};

const formatListDate = value => {
  const raw=String(value||'').slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return value||'—';
  const date=new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(date.getTime())?raw:date.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
};
const formatListStatus = value => String(value||'Scheduled').replace(/[_-]+/g,' ').toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());
const Schedule = () => {
  const { ask, confirmation } = useFormalConfirm();
  const [mode, setMode] = useState('board');
  const [filters, setFilters] = useState({ instructor: '', location: '', program: '', course: '' });
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [formBaseline, setFormBaseline] = useState(null);
  const closeForm = async () => {
    if (saving) return;
    if (formBaseline && JSON.stringify(formData) !== JSON.stringify(formBaseline) &&
        !(await ask({ title: 'Discard Changes', message: 'Unsaved changes will be lost.', confirmLabel: 'Discard', variant: 'danger' }))) return;
    setShowModal(false); resetForm();
  };
  const closeBulk = async () => {
    if (isUploadingBulk) return;
    if (manualBulkRows.some(r => r.employee_id || r.date || r.program_id || r.course) &&
        !(await ask({title:'Discard Changes',message:'Unsaved assignments will be lost.',confirmLabel:'Discard',variant:'danger'}))) return;
    setShowBulkModal(false); setManualBulkRows([]);
  };
  // ---- Role detection (Fix 10.10: use consistent 'role' key with fallback) ----
  const currentUserRole = getUserRole();
  const isHR = currentUserRole === 'hr_admin';
  const isAdmin = currentUserRole === 'admin';
  // Schedules are HR-owned. Admin is READ-ONLY. Instructors never reach this page.
  const canWrite = isHR;

  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [currentScheduleId, setCurrentScheduleId] = useState(null);
  const [instructors, setInstructors] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [schoolLocations, setSchoolLocations] = useState([]);

  const [programs, setPrograms] = useState([]);
  const [courses, setCourses] = useState([]);

  const [loading, setLoading] = useState(true);

  const [, setConflicts] = useState([]);
  const [hasConflict, setHasConflict] = useState(false);

  const [showDetailModal, setShowDetailModal] = useState(false);
  const [detailSession, setDetailSession] = useState(null);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState(null);

  const [showBulkModal, setShowBulkModal] = useState(false);
  const [manualBulkRows, setManualBulkRows] = useState([]);
  const [isUploadingBulk, setIsUploadingBulk] = useState(false);

  const [formData, setFormData] = useState({
    user_id: '', date: '', place: '',
    program_id: '', course: '',
    start_time: '08:00', end_time: '17:00', status: 'Scheduled'
  });

  useEffect(() => { if (showModal) setFormBaseline(formData); else setFormBaseline(null); }, [showModal]); // capture on open only
  const todayStr = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

  const getManualDateString = (dateObj) => {
    const y = dateObj.getFullYear(),
          m = String(dateObj.getMonth() + 1).padStart(2, '0'),
          d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const getStartOfWeek = (date) => {
    const d = new Date(date);
    d.setHours(12, 0, 0, 0);
    const day = d.getDay();
    const diff = d.getDate() - day;
    return new Date(d.setDate(diff));
  };

  const weekDaysDates = Array.from({ length: 7 }, (_, i) => {
    const d = getStartOfWeek(currentDate);
    d.setDate(d.getDate() + i);
    d.setHours(12, 0, 0, 0);
    return d;
  });

  const formatDateRange = () => {
    const start = weekDaysDates[0].toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    const end = weekDaysDates[6].toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    return `${start} – ${end}`;
  };

  const loadData = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const [empRes, schedRes, locRes, courseRes, progRes] = await Promise.all([
        axios.get(`${API_BASE}/employees`, getAuthHeaders()),
        axios.get(`${API_BASE}/schedules`, getAuthHeaders()),
        axios.get(`${API_BASE}/school-locations`, getAuthHeaders()),
        axios.get(`${API_BASE}/courses`, getAuthHeaders()),
        axios.get(`${API_BASE}/programs`, getAuthHeaders())
      ]);
      const instList = (Array.isArray(empRes.data) ? empRes.data : [])
  .filter(
    (u) =>
      String(u.role || '').toLowerCase() === 'instructor' &&
      String(u.status || '').toLowerCase() === 'active' &&
      String(u.employment_status || 'active').toLowerCase() === 'active'
  );
      setInstructors(instList);

      const cleaned = (schedRes.data || []).map(s => ({
        ...s,
        schedule_date: s.schedule_date ? s.schedule_date.split('T')[0] : ''
      }));
      setSchedules(cleaned);
      setSchoolLocations(locRes.data);
      setCourses(courseRes.data);
      setPrograms(progRes.data || []);
    } catch (err) {
      setLoadError('Unable to load schedules.'); toast.error('Unable to load schedules.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    let current = true;
    const {user_id,date,start_time,end_time} = formData;
    setHasConflict(false); setConflicts([]);
    if (!user_id || !date || !start_time || !end_time) return;
    axios.get(`${API_BASE}/schedules/conflicts`, {params:{user_id,date,exclude_id:currentScheduleId},headers:getAuthHeaders().headers})
      .then(res=>{if(!current)return;const busy=Array.isArray(res.data)?res.data:[];setConflicts(busy);setHasConflict(busy.some(b=>start_time<String(b.end_time).slice(0,5)&&end_time>String(b.start_time).slice(0,5)));})
      .catch(()=>{if(current)setHasConflict(false);});
    return ()=>{current=false;};
  }, [formData.user_id,formData.date,formData.start_time,formData.end_time,currentScheduleId]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name === 'program_id') {
      setFormData(prev => ({ ...prev, program_id: value, course: '' }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  // ---- Handlers: defense-in-depth canWrite guards ----
  const handleEditClick = (session) => {
    if (!canWrite) {
      toast.error('You do not have permission to edit schedules.');
      return;
    }
    const now = new Date();
    const currentLocalDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const currentTimeStr = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
    const sessionDateStr = session.schedule_date ? session.schedule_date.split('T')[0] : '';
    const sessionEndTime = session.end_time ? session.end_time.substring(0, 5) : '';

    if (sessionDateStr < currentLocalDate || (sessionDateStr === currentLocalDate && sessionEndTime < currentTimeStr)) {
      toast.warning('This schedule has already passed and cannot be edited.');
      return;
    }

    const matchedCourse = courses.find(c => c.name === session.course);

    setFormData({
      user_id: session.employee_id,
      date: session.schedule_date,
      place: session.place || '',
      program_id: matchedCourse ? matchedCourse.program_id : '',
      course: session.course || '',
      start_time: session.start_time ? session.start_time.substring(0, 5) : '08:00',
      end_time: session.end_time ? session.end_time.substring(0, 5) : '17:00',
      status: session.original_status || 'Scheduled'
    });
    setCurrentScheduleId(session.schedule_id);
    setIsEditing(true);
    setShowModal(true);
  };

  const handleQuickAdd = (instructor, dateStr) => {
    if (!canWrite) {
      toast.error('You do not have permission to create schedules.');
      return;
    }
    setFormData({
      user_id: instructor.employee_id,
      date: dateStr,
      place: schoolLocations[0]?.name || '',
      program_id: '',
      course: '',
      start_time: '08:00',
      end_time: '17:00',
      status: 'Scheduled'
    });
    setIsEditing(false); setCurrentScheduleId(null);
    setShowModal(true);
  };

  const resetForm = () => {
    setFormData({
      user_id: '', date: '', place: schoolLocations[0]?.name || '',
      program_id: '', course: '', start_time: '08:00', end_time: '17:00', status: 'Scheduled'
    });
    setIsEditing(false);
    setCurrentScheduleId(null);
    setConflicts([]);
    setHasConflict(false);
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (saving || loadError || loading) return;
    if (!canWrite) {
      toast.error('You do not have permission to save schedules.');
      return;
    }

    const isCompletelyEmpty = !formData.user_id && !formData.date && !formData.place && !formData.course;
    if (isCompletelyEmpty) return toast.warning('All fields are required!');
    if (!formData.user_id) return toast.warning('Instructor is required!');
    if (!formData.date) return toast.warning('Date is required!');
    if (!formData.place) return toast.warning('School Location is required!');
    if (!formData.program_id) return toast.warning('Program is required!');
    if (!formData.course) return toast.warning('Course / Subject is required!');
    if (!formData.start_time) return toast.warning('Start Time is required!');
    if (!formData.end_time) return toast.warning('End Time is required!');

    const userSchedules = schedules.filter(s => String(s.employee_id).trim() === String(formData.user_id).trim() && String(s.schedule_date).split('T')[0] === formData.date);
    const isOnLeave = userSchedules.some(s => s.course === 'On Leave' || s.place === 'Remote/Leave');

    if (isOnLeave) return toast.error('Cannot assign a schedule. The employee is on leave on this date.');
    if (hasConflict || userSchedules.some(s => s.schedule_id != null && String(s.schedule_id)!==String(currentScheduleId) && formData.start_time < String(s.end_time).slice(0,5) && formData.end_time > String(s.start_time).slice(0,5))) return toast.warning('Time conflict – please adjust.');

    const now = new Date();
    const currentLocalDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const currentTimeStr = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);

    if (formData.date < currentLocalDate) return toast.warning('Cannot schedule for a past date.');
    if (formData.date === currentLocalDate && formData.start_time < currentTimeStr) return toast.warning('Cannot schedule a start time that has already passed today.');
    if (formData.start_time >= formData.end_time) return toast.warning('End time must be after start time.');

    if (!(await ask({title:isEditing?'Update Schedule':'Add Schedule',message:'Confirm this assignment.',confirmLabel:'Save'}))) return;
    setSaving(true);
    try {
      const url = isEditing ? `${API_BASE}/schedules/${currentScheduleId}` : `${API_BASE}/schedules`;

      const payload = {
        user_id: formData.user_id,
        date: formData.date,
        place: formData.place,
        course: formData.course,
        start_time: formData.start_time,
        end_time: formData.end_time
      };

      const res = await (isEditing ? axios.put(url, payload, getAuthHeaders()) : axios.post(url, payload, getAuthHeaders()));
      if (res.data.success) {
        toast.success(isEditing ? 'Schedule updated' : 'Schedule added');
        setShowModal(false);
        resetForm();
        await loadData();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Error saving schedule.');
    } finally { setSaving(false); }
  };

  const openDeleteConfirm = (session) => {
    if (!canWrite) {
      toast.error('You do not have permission to delete schedules.');
      return;
    }
    const now = new Date();
    const currentLocalDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const currentTimeStr = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
    const sessionDateStr = session.schedule_date ? session.schedule_date.split('T')[0] : '';
    const sessionEndTime = session.end_time ? session.end_time.substring(0, 5) : '';

    if (sessionDateStr < currentLocalDate || (sessionDateStr === currentLocalDate && sessionEndTime < currentTimeStr)) {
      toast.warning('This schedule has already passed and cannot be deleted.');
      return;
    }

    setDeleteTargetId(session.schedule_id);
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    if (!canWrite) {
      toast.error('You do not have permission to delete schedules.');
      setShowDeleteConfirm(false);
      return;
    }
    if (!deleteTargetId) return;
    try {
      await axios.delete(`${API_BASE}/schedules/${deleteTargetId}`, getAuthHeaders());
      toast.success('Schedule deleted');
      loadData();
    } catch (error) {
      toast.error('Failed to delete schedule.');
    } finally {
      setShowDeleteConfirm(false);
      setDeleteTargetId(null);
    }
  };

  // --- BULK ROW LOGIC ---
  const addManualBulkRow = () => {
    if (!canWrite) return;
    setManualBulkRows([...manualBulkRows, {
      id: Date.now() + Math.random(),
      employee_id: '',
      date: '',
      place: schoolLocations[0]?.name || '',
      program_id: '',
      course: '',
      start_time: '08:00',
      end_time: '17:00'
    }]);
  };

  const removeManualBulkRow = (id) => {
    if (!canWrite) return;
    setManualBulkRows(manualBulkRows.filter(row => row.id !== id));
  };

  const updateManualBulkRow = (id, field, value) => {
    if (!canWrite) return;
    setManualBulkRows(manualBulkRows.map(row => {
      if (row.id === id) {
        if (field === 'program_id') {
          return { ...row, program_id: value, course: '' };
        }
        return { ...row, [field]: value };
      }
      return row;
    }));
  };

  const submitInteractiveBulk = async () => {
    if (!canWrite) {
      toast.error('You do not have permission to bulk assign schedules.');
      return;
    }
    for (let i = 0; i < manualBulkRows.length; i++) {
      const r = manualBulkRows[i];
      const isRowEmpty = !r.employee_id && !r.date && !r.place && !r.course;

      if (isRowEmpty) return toast.warning(`Row ${i + 1}: All fields are required!`);
      if (!r.employee_id) return toast.warning(`Row ${i + 1}: Instructor is required!`);
      if (!r.date) return toast.warning(`Row ${i + 1}: Date is required!`);
      if (!r.place) return toast.warning(`Row ${i + 1}: Location is required!`);
      if (!r.program_id) return toast.warning(`Row ${i + 1}: Program is required!`);
      if (!r.course) return toast.warning(`Row ${i + 1}: Course is required!`);
      if (!r.start_time) return toast.warning(`Row ${i + 1}: Start Time is required!`);
      if (!r.end_time) return toast.warning(`Row ${i + 1}: End Time is required!`);
    }

    const validRows = manualBulkRows.map(r => ({
      employee_id: r.employee_id,
      date: r.date,
      place: r.place,
      course: r.course,
      start_time: r.start_time,
      end_time: r.end_time
    }));

    if (validRows.length === 0) return toast.warning('Please add at least one row.');

    if (isUploadingBulk || !(await ask({title:'Bulk Assign',message:`Submit ${validRows.length} assignments? Invalid rows may be skipped.`,confirmLabel:'Assign'}))) return;
    setIsUploadingBulk(true);
    try {
      const res = await axios.post(`${API_BASE}/schedules/bulk`, { schedules: validRows }, getAuthHeaders());
      if (res.data.successCount > 0) toast.success(`Successfully assigned ${res.data.successCount} schedules.`);
      if (res.data.errors && res.data.errors.length > 0) {
        const errorSummary = res.data.errors.slice(0, 3).join('\n');
        toast.error(`Skipped ${res.data.errors.length} rows with errors:\n${errorSummary}`);
      }
      setShowBulkModal(false);
      setManualBulkRows([]);
      await loadData();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Error processing schedules.');
    } finally {
      setIsUploadingBulk(false);
    }
  };

  const openBulkModal = () => {
    if (!canWrite) {
      toast.error('You do not have permission to bulk assign schedules.');
      return;
    }
    setManualBulkRows([{
      id: Date.now(),
      employee_id: '',
      date: '',
      place: schoolLocations[0]?.name || '',
      program_id: '',
      course: '',
      start_time: '08:00',
      end_time: '17:00'
    }]);
    setShowBulkModal(true);
  };

  const weekStart = getManualDateString(weekDaysDates[0]);
  const weekEnd = getManualDateString(weekDaysDates[6]);
  const weekSessions = schedules.filter(item => item.schedule_date >= weekStart && item.schedule_date <= weekEnd);
  const isLeave = s => s.schedule_id == null || s.course === 'On Leave' || s.place === 'Remote/Leave';
  const activeIds = new Set(instructors.map(i => String(i.employee_id)));
  const assignments = [...new Map(weekSessions.filter(s => !isLeave(s) && activeIds.has(String(s.employee_id))).map(s=>[s.schedule_id,s])).values()];
  const assignedInstructors = new Set(assignments.map(s => String(s.employee_id)).filter(id => activeIds.has(id)));
  const visibleInstructors = instructors.filter(i => !filters.instructor || String(i.employee_id) === filters.instructor);
  const matches = s => (!filters.location || s.place === filters.location) &&
    (!filters.course || s.course === filters.course) &&
    (!filters.program || courses.some(c => c.name === s.course && String(c.program_id) === filters.program));
  const visibleSessions = [...assignments, ...weekSessions.filter(isLeave)].filter(s => visibleInstructors.some(i => String(i.employee_id) === String(s.employee_id)) && (isLeave(s) || matches(s)));
  const hasResourceFilter = Boolean(filters.location || filters.program || filters.course);
  const canChange = s => !isLeave(s) && canWrite && s.schedule_date >= todayStr && !['COMPLETED','IN PROGRESS'].includes(String(s.attendance_status).toUpperCase());
  const openDetails = sessions => {setDetailSession(sessions);setShowDetailModal(true);};

  return (
    <div className="sch-container">
      <div className="sch-header">
        <div className="sch-title-area">
          
          <p className="sch-subtitle">
            {isAdmin
              ? 'View-only access'
              : ''}
          </p>
        </div>

        <div className="sch-actions">
          <button type="button" className="btn-sch-outline" onClick={loadData} disabled={loading} title="Refresh schedule data">Refresh</button>
          {canWrite && (
            <>
              <button className="btn-sch-outline" onClick={openBulkModal} disabled={loading || !!loadError}>
                <Calendar size={16} />
                <span>Bulk Assign</span>
              </button>

              <button className="btn-sch-primary" onClick={() => { resetForm(); setShowModal(true); }} disabled={loading || !!loadError}>
                <Plus size={16} />
                <span>Add Schedule</span>
              </button>
            </>
          )}
        </div>
      </div>

      

      <div className="sch-overview" aria-label="Schedule summary">
        <div className="sch-overview-item"><span>Active Instructors</span><strong>{loadError || loading ? "—" : instructors.length}</strong></div>
        <div className="sch-overview-item"><span>Weekly Assignments</span><strong>{loadError || loading ? "—" : assignments.length}</strong></div>
        <div className="sch-overview-item"><span>Scheduled Instructors</span><strong>{loadError || loading ? "—" : assignedInstructors.size}</strong></div>
        <div className="sch-overview-item"><span>Unscheduled Instructors</span><strong>{loadError || loading ? "—" : instructors.length - assignedInstructors.size}</strong></div>
      </div>

      <div className="sch-card">
        <div className="uv-schedule-tools">
        <div className="sch-toolbar">
          <div className="sch-toolbar-title"><strong>{mode === "board" ? "Weekly Assignment Board" : "Schedule List"}</strong></div>
          <div className="sch-date-nav">
            <button className="sch-nav-btn" onClick={() => {
              const prev = new Date(currentDate);
              prev.setDate(prev.getDate() - 7);
              setCurrentDate(prev);
            }} title="Previous Week">
              <ChevronLeft size={18} />
            </button>
            <div className="sch-current-date">
              <Calendar size={18} className="sch-date-icon" />
              <span>{formatDateRange()}</span>
            </div>
            <button className="sch-nav-btn" onClick={() => {
              const next = new Date(currentDate);
              next.setDate(next.getDate() + 7);
              setCurrentDate(next);
            }} title="Next Week">
              <ChevronRight size={18} />
            </button>
          </div>
          <button type="button" className="btn-sch-outline sch-today-btn" onClick={() => setCurrentDate(new Date())}>Today</button>
        </div>

        <div className="sch-view-controls">
          <div className="sch-view-tabs" role="group" aria-label="Schedule view">
            {['board','list'].map(v => <button key={v} type="button" className={`btn-sch-outline ${mode===v?'is-active':''}`} aria-pressed={mode===v} onClick={()=>setMode(v)}>{v==='board'?'Weekly Board':'List View'}</button>)}
          </div>
          <div className="sch-view-filters">
            <select className="sch-input" aria-label="Instructor" value={filters.instructor} onChange={e=>setFilters(f=>({...f,instructor:e.target.value}))}><option value="">All Instructors</option>{instructors.map(i=><option key={i.employee_id} value={i.employee_id}>{i.full_name}</option>)}</select>
            <select className="sch-input" aria-label="Location" value={filters.location} onChange={e=>setFilters(f=>({...f,location:e.target.value}))}><option value="">All Locations</option>{schoolLocations.map(l=><option key={l.id} value={l.name}>{l.name}</option>)}</select>
            <select className="sch-input" aria-label="Program" value={filters.program} onChange={e=>setFilters(f=>({...f,program:e.target.value,course:''}))}><option value="">All Programs</option>{programs.map(p=><option key={p.id} value={p.id}>{p.program_name}</option>)}</select>
            <select className="sch-input" aria-label="Course" value={filters.course} onChange={e=>setFilters(f=>({...f,course:e.target.value}))}><option value="">All Courses</option>{courses.filter(c=>!filters.program||String(c.program_id)===filters.program).map(c=><option key={c.id} value={c.name}>{c.name}</option>)}</select>
            <button className="btn-sch-outline" type="button" onClick={()=>setFilters({instructor:'',location:'',program:'',course:''})}>Clear</button>
          </div>
        </div>
        </div>
        {loading ? (
          <LoadingPanel label="Loading schedules"/>
        ) : loadError ? <div className="sch-loading-state" role="alert">{loadError} <button className="btn-sch-outline" onClick={loadData}>Retry</button></div> : mode==='list' ? (
          <div className="sch-table-wrapper"><table className="sch-table sch-list-table"><thead><tr>{['Instructor','Date','Time','Location','Status','Action'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
            {visibleSessions.map((s,i)=><tr key={s.schedule_id ?? `${s.employee_id}-${s.schedule_date}-${i}`}><td><div className="sch-emp-name">{instructors.find(x=>String(x.employee_id)===String(s.employee_id))?.full_name || s.employee_id}</div><div className="sch-emp-id">{s.employee_id}</div></td><td className="sch-list-date">{formatListDate(s.schedule_date)}</td><td className="sch-list-time">{isLeave(s)?'—':`${formatTo12Hour(s.start_time)} – ${formatTo12Hour(s.end_time)}`}</td><td>{isLeave(s)?'—':s.place}</td><td><span className="sch-list-status">{isLeave(s)?'On Leave':formatListStatus(s.attendance_status)}</span></td><td><button className="btn-sch-outline" onClick={()=>openDetails([s])}>View</button></td></tr>)}
            {!visibleSessions.length&&<tr><td colSpan="6" className="sch-loading-state">No matching assignments.</td></tr>}
          </tbody></table></div>
        ) : (
          <div className="sch-table-wrapper">
            <table className="sch-table">
              <thead>
                <tr>
                  <th className="sch-col-fixed">Instructors</th>
                  {weekDaysDates.map(date => {
                    const isToday = getManualDateString(date) === todayStr;
                    return (
                      <th key={date.toString()} className={`text-center ${isToday ? 'sch-th-today' : ''}`}>
                        <div className="sch-th-day">{date.toLocaleDateString('en-US', { weekday: 'short' })}</div>
                        <div className="sch-th-date">{date.getDate()}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleInstructors.map((inst) => (
                  <tr key={inst.employee_id}>
                    <td className="sch-col-fixed">
                      <div className="sch-emp-name">{inst.full_name}</div>
                      <div className="sch-emp-id">{inst.employee_id}</div>
                    </td>

                    {weekDaysDates.map((dateObj) => {
                      const colDateStr = getManualDateString(dateObj);
                      const daySessions = visibleSessions.filter(s =>
                        String(s.employee_id).trim() === String(inst.employee_id).trim() &&
                        String(s.schedule_date || '').split('T')[0] === colDateStr
                      );

                      const leaveSession = daySessions.find(isLeave);

                      if (leaveSession) {
                        return (
                          <td key={colDateStr} className="sch-cell">
                            <div className="sch-session-block on-leave-block" onClick={()=>openDetails(daySessions)} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetails(daySessions);}}}>
                              <div className="sch-session-course">ON LEAVE</div>
                              <div className="sch-session-place">Not available</div>
                            </div>
                          </td>
                        );
                      }

                      if (daySessions.length === 0) {
                        return (
                          <td key={colDateStr} className="sch-cell">
                            <div
                              className={`sch-empty-slot ${!canWrite ? 'readonly' : ''}`}
                              onClick={() => canWrite && !hasResourceFilter && colDateStr >= todayStr && handleQuickAdd(inst, colDateStr)}
                            >
                              {canWrite && !hasResourceFilter && colDateStr >= todayStr ? <><Plus size={14} /> Add</> : '—'}
                            </div>
                          </td>
                        );
                      }

                      const pendingSessions = daySessions.filter(s => s.attendance_status !== 'COMPLETED');
                      const displaySession = pendingSessions.length > 0 ? pendingSessions[0] : daySessions[0];
                      const isCompleted = displaySession.attendance_status === 'COMPLETED';
                      const totalCount = daySessions.length;

                      return (
                        <td key={colDateStr} className="sch-cell">
                          <div
                            className={`sch-session-block ${isCompleted ? 'completed' : 'active'}`}
                            onClick={() => openDetails(daySessions)} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetails(daySessions);}}}
                          >
                            {totalCount > 1 && (
                              <div className="sch-multi-badge">{totalCount}</div>
                            )}

                            <div className="sch-session-header">
                              <span className="sch-session-time">
                                {formatTo12Hour(displaySession.start_time)} – {formatTo12Hour(displaySession.end_time)}
                              </span>
                            </div>
                            <div className="sch-session-course">{displaySession.place || 'Unassigned'}</div>
                            <div className="sch-session-place">
                              {totalCount > 1 ? `${totalCount} assignments` : ''}
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ---- Add / Edit Modal — HR only ---- */}
      {canWrite && (
        <FormalModal
          show={showModal}
          onClose={closeForm}
          title={isEditing ? 'Edit Instructor Schedule' : 'Add Instructor Schedule'}
          wide
          footer={
            <>
              <button className="btn-sch-cancel" onClick={closeForm}>Cancel</button>
              <button className="btn-sch-primary" onClick={handleSubmit} disabled={hasConflict || saving}>
                {isEditing ? 'Update Schedule' : 'Save Schedule'}
              </button>
            </>
          }
        >
          <form className="sch-form" onSubmit={handleSubmit}>
            <div className="sch-form-group">
              <label>Select Instructor</label>
              <select disabled={isEditing} name="user_id" className="sch-input" value={formData.user_id} onChange={handleInputChange} required>
                <option value="">Select Instructor</option>
                {instructors.map(inst => (
                  <option key={inst.employee_id} value={inst.employee_id}>{inst.full_name} ({inst.employee_id})</option>
                ))}
              </select>
            </div>

            <div className="sch-form-row">
              <div className="sch-form-group">
                <label>Date</label>
                <input type="date" name="date" className="sch-input" value={formData.date} onChange={handleInputChange} min={todayStr} required />
              </div>
              <div className="sch-form-group">
                <label>School Location</label>
                <select name="place" className="sch-input" value={formData.place} onChange={handleInputChange} required>
                  <option value="">Select Location</option>
                  {schoolLocations.map(loc => (
                    <option key={loc.id} value={loc.name}>{loc.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sch-form-row">
              <div className="sch-form-group">
                <label>Program</label>
                <select name="program_id" className="sch-input" value={formData.program_id} onChange={handleInputChange} required>
                  <option value="">Select Program</option>
                  {programs.map(p => (
                    <option key={p.id} value={p.id}>{p.program_name}</option>
                  ))}
                </select>
              </div>
              <div className="sch-form-group">
                <label>Course / Subject</label>
                <select name="course" className="sch-input" value={formData.course} onChange={handleInputChange} required disabled={!formData.program_id}>
                  <option value="">{formData.program_id ? 'Select Course' : 'Select Program First'}</option>
                  {courses.filter(c => String(c.program_id) === String(formData.program_id)).map(c => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sch-form-row">
              <div className="sch-form-group">
                <label>Start Time (AM/PM format)</label>
                <SchedulingTimeInput name="start_time" className="sch-input" value={formData.start_time} onChange={handleInputChange} required label="Start Time" />
              </div>
              <div className="sch-form-group">
                <label>End Time (AM/PM format)</label>
                <SchedulingTimeInput name="end_time" className="sch-input" value={formData.end_time} onChange={handleInputChange} required label="End Time" />
              </div>
            </div>

            {hasConflict && (
              <div className="sch-conflict-alert">
                <ShieldAlert size={16} />
                <span>Time conflict detected. Please adjust the schedule.</span>
              </div>
            )}
          </form>
        </FormalModal>
      )}

      {/* ---- Bulk Modal — HR only ---- */}
      {canWrite && (
        <FormalModal
          show={showBulkModal}
          onClose={closeBulk}
          title="Bulk Assign Schedules"
          wide
          footer={
            <>
              <button className="btn-sch-cancel" onClick={closeBulk}>Cancel</button>
              <button
                className="btn-sch-primary"
                onClick={submitInteractiveBulk}
                disabled={isUploadingBulk || manualBulkRows.length === 0}
              >
                {isUploadingBulk ? 'Processing...' : `Assign Schedules`}
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="sch-interactive-grid-container">
              <p className="sch-bulk-desc">Complete each assignment row.</p>

              <div className="sch-interactive-table-wrapper">
                <table className="sch-interactive-table">
                  <thead>
                    <tr>
                      <th>Instructor</th>
                      <th>Date</th>
                      <th>Location</th>
                      <th>Program</th>
                      <th>Course</th>
                      <th>Start</th>
                      <th>End</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {manualBulkRows.map(row => (
                      <tr key={row.id}>
                        <td>
                          <select className="sch-input-small" value={row.employee_id} onChange={(e) => updateManualBulkRow(row.id, 'employee_id', e.target.value)}>
                            <option value="">Select...</option>
                            {instructors.map(inst => <option key={inst.employee_id} value={inst.employee_id}>{inst.full_name}</option>)}
                          </select>
                        </td>
                        <td>
                          <input type="date" className="sch-input-small" min={todayStr} value={row.date} onChange={(e) => updateManualBulkRow(row.id, 'date', e.target.value)} />
                        </td>
                        <td>
                          <select className="sch-input-small" value={row.place} onChange={(e) => updateManualBulkRow(row.id, 'place', e.target.value)}>
                            <option value="">Select...</option>
                            {schoolLocations.map(loc => <option key={loc.id} value={loc.name}>{loc.name}</option>)}
                          </select>
                        </td>
                        <td>
                          <select className="sch-input-small" value={row.program_id} onChange={(e) => updateManualBulkRow(row.id, 'program_id', e.target.value)}>
                            <option value="">Select...</option>
                            {programs.map(p => <option key={p.id} value={p.id}>{p.program_name}</option>)}
                          </select>
                        </td>
                        <td>
                          <select className="sch-input-small" value={row.course} onChange={(e) => updateManualBulkRow(row.id, 'course', e.target.value)} disabled={!row.program_id}>
                            <option value="">{row.program_id ? 'Select...' : 'Pick Program First'}</option>
                            {courses.filter(c => String(c.program_id) === String(row.program_id)).map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                          </select>
                        </td>
                        <td>
                          <SchedulingTimeInput className="sch-input-small" value={row.start_time} onChange={(e) => updateManualBulkRow(row.id, 'start_time', e.target.value)} label="Start Time" />
                        </td>
                        <td>
                          <SchedulingTimeInput className="sch-input-small" value={row.end_time} onChange={(e) => updateManualBulkRow(row.id, 'end_time', e.target.value)} label="End Time" />
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button className="sch-remove-row-btn" onClick={() => removeManualBulkRow(row.id)} title="Remove row">
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button className="btn-sch-outline" style={{ alignSelf: 'flex-start', marginTop: '12px' }} onClick={addManualBulkRow}>
                <Plus size={15} /> Add Another Row
              </button>
            </div>
          </div>
        </FormalModal>
      )}

      {/* ---- Detail Modal — read-only, visible to both roles ---- */}
      <FormalModal
        show={showDetailModal}
        onClose={() => setShowDetailModal(false)}
        title="Schedule Details"
        wide
        footer={<button className="btn-sch-cancel" onClick={() => setShowDetailModal(false)}>Close</button>}
      >
        <div className="sch-detail-list">
          {Array.isArray(detailSession) && detailSession.length > 0 ? (
            detailSession.map((s, idx) => {
              const now = new Date();
              const scheduleDateStr = s.schedule_date ? s.schedule_date.split('T')[0] : '';
              const startTime = new Date(`${scheduleDateStr}T${s.start_time}`);
              const endTime = new Date(`${scheduleDateStr}T${s.end_time}`);
              let finalStatus = s.attendance_status || 'SCHEDULED';

              if (finalStatus.toUpperCase() === 'IN PROGRESS' && now > endTime) {
                finalStatus = 'MISSING CLOCK-OUT';
              } else if (finalStatus.toUpperCase() === 'SCHEDULED' && now > endTime) {
                finalStatus = 'MISSED SHIFT';
              } else if (finalStatus.toUpperCase() === 'SCHEDULED' && now >= startTime && now <= endTime) {
                finalStatus = 'LATE / PENDING';
              }

              const statusClass =
                finalStatus === 'COMPLETED' ? 'status-completed' :
                finalStatus === 'IN PROGRESS' ? 'status-inprogress' :
                finalStatus === 'MISSING CLOCK-OUT' || finalStatus === 'MISSED SHIFT' ? 'status-danger' :
                finalStatus === 'LATE / PENDING' ? 'status-warning' :
                'status-scheduled';

              return (
                <div key={s.schedule_id || idx} className="sch-detail-card">
                  <div className="sch-detail-header">
                    <h4 className="sch-detail-course">{isLeave(s)?"On Leave":s.course}</h4>
                    <span className={`sch-detail-status ${statusClass}`}>
                      {isLeave(s)?"On Leave":finalStatus}
                    </span>
                  </div>
                  <div className="sch-detail-body">
                    <div className="sch-detail-item">{instructors.find(i=>String(i.employee_id)===String(s.employee_id))?.full_name || s.employee_id} · {s.schedule_date}</div>
                    {!isLeave(s)&&<div className="sch-detail-item">Program: {programs.find(p=>String(p.id)===String(courses.find(c=>c.name===s.course)?.program_id))?.program_name || 'Not recorded'}</div>}
                    <div className="sch-detail-item">
                      <Clock size={14} />
                      <span>{isLeave(s)?"Approved leave":`${formatTo12Hour(s.start_time)} – ${formatTo12Hour(s.end_time)}`}</span>
                    </div>
                    <div className="sch-detail-item">
                      <MapPin size={14} />
                      <span>{s.place || 'Unassigned'}</span>
                    </div>
                  </div>
                  {canChange(s)&&<div className="sch-detail-actions"><button className="btn-sch-outline" onClick={()=>{handleEditClick(s);setShowDetailModal(false);}}>Edit Schedule</button><button className="btn-sch-outline" onClick={()=>{openDeleteConfirm(s);setShowDetailModal(false);}}>Remove Schedule</button></div>}
                </div>
              );
            })
          ) : (
            <div className="sch-empty-state">No schedule details available.</div>
          )}
        </div>
      </FormalModal>

      {/* ---- Delete Confirm Modal — HR only ---- */}
      {canWrite && (
        <FormalModal
          show={showDeleteConfirm}
          onClose={() => setShowDeleteConfirm(false)}
          title="Delete Schedule"
          footer={
            <>
              <button className="btn-sch-cancel" onClick={() => setShowDeleteConfirm(false)}>Cancel</button>
              <button className="btn-sch-danger" onClick={confirmDelete}>Remove</button>
            </>
          }
        >
          <p className="sch-confirm-text">Remove this assignment?</p>
        </FormalModal>
      )}
      {confirmation}
    </div>
  );
};

export default Schedule;