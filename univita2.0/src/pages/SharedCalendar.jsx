// src/pages/SharedCalendar.jsx
import { useFormalConfirm } from '../components/FormalConfirmModal';
import SchedulingTimeInput from '../components/SchedulingTimeInput';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import './SharedCalendar.css';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import axios from 'axios';
import { toast } from 'react-toastify';
import FormalModal from '../components/FormalModal';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const formatTime = value => { if (!value) return '—'; const [h,m] = String(value).slice(0,5).split(':'); const n=Number(h); return `${n%12||12}:${m} ${n>=12?'PM':'AM'}`; };
const formatCalendarDate = value => {
  const raw = String(value || '').slice(0,10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return value || '—';
  const date = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
};
const SharedCalendar = () => {
  const { ask, confirmation } = useFormalConfirm();
  const [mode,setMode] = useState('month');
  const [loadError,setLoadError] = useState('');
  const [loading,setLoading] = useState(true);
  const calendarRequest = useRef(null);
  const [saving,setSaving] = useState(false);
  const [baseline,setBaseline] = useState(null);
  const closeEvent = async () => {
    if (saving) return;
    if (baseline && JSON.stringify(newEvent)!==JSON.stringify(baseline) && !(await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))) return;
    setShowModal(false);resetForm();
  };
  const userRole = getUserRole();
  const isReadOnly = !['admin', 'hr_admin'].includes(userRole);

  const [events, setEvents] = useState([]);
  const [activeDate, setActiveDate] = useState(new Date().getDate());
  const [currentDate, setCurrentDate] = useState(new Date());
  const [showModal, setShowModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [currentEventId, setCurrentEventId] = useState(null);
  const [filterMonth, setFilterMonth] = useState('');
  const [filterYear, setFilterYear] = useState('');

  const [showUpcomingModal, setShowUpcomingModal] = useState(false);
  const [showHolidaysModal, setShowHolidaysModal] = useState(false);
  
  const [showDateModal, setShowDateModal] = useState(false);
  const [selectedDateStr, setSelectedDateStr] = useState(null);
  const [selectedEventKey,setSelectedEventKey]=useState(null);
  const eventKey=e=>`${String(e.status).toLowerCase()==='approved'?'leave':'event'}-${e.id}`;

  const [hoveredDateStr, setHoveredDateStr] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  const [newEvent, setNewEvent] = useState({
    title: '', date: '', place: '', start_time: '', end_time: '',
    type: 'School Event', description: ''
  });

  const legendItems = [
    { label: 'School Event', className: 'school-event' },
    { label: 'Holiday', className: 'holiday' },
    { label: 'Meeting', className: 'meeting' },
    { label: 'Note/Reminder', className: 'note' },
    { label: 'Leave', className: 'leave-event' }
  ];

  const leaveCategories = ['Leave'];
  const isLeaveEvent = e => String(e.status || '').toLowerCase()==='approved' || e.description==='Approved Leave' && e.place==='Leave';

  const getPHHolidays = (year) => [
    { id: `ph-${year}-1`, title: "New Year's Day", date: `${year}-01-01`, type: 'Holiday', description: 'Regular Holiday' },
    { id: `ph-${year}-2`, title: "Araw ng Kagitingan", date: `${year}-04-09`, type: 'Holiday', description: 'Regular Holiday' },
    { id: `ph-${year}-3`, title: "Labor Day", date: `${year}-05-01`, type: 'Holiday', description: 'Regular Holiday' },
    { id: `ph-${year}-4`, title: "Independence Day", date: `${year}-06-12`, type: 'Holiday', description: 'Regular Holiday' },
    { id: `ph-${year}-5`, title: "Ninoy Aquino Day", date: `${year}-08-21`, type: 'Holiday', description: 'Special Non-Working Day' },
    { id: `ph-${year}-6`, title: "National Heroes Day", date: `${year}-08-${31-((new Date(year,7,31).getDay()+6)%7)}`, type: 'Holiday', description: 'Regular Holiday' },
    { id: `ph-${year}-7`, title: "All Saints Day", date: `${year}-11-01`, type: 'Holiday', description: 'Special Non-Working Day' },
    { id: `ph-${year}-8`, title: "Bonifacio Day", date: `${year}-11-30`, type: 'Holiday', description: 'Regular Holiday' },
    { id: `ph-${year}-9`, title: "Immaculate Conception", date: `${year}-12-08`, type: 'Holiday', description: 'Special Non-Working Day' },
    { id: `ph-${year}-10`, title: "Christmas Day", date: `${year}-12-25`, type: 'Holiday', description: 'Regular Holiday' },
    { id: `ph-${year}-11`, title: "Rizal Day", date: `${year}-12-30`, type: 'Holiday', description: 'Regular Holiday' },
  ];

  const calendarYear = currentDate.getFullYear();
  const loadAllData = useCallback(async () => {
    calendarRequest.current?.abort();
    const controller = new AbortController(); calendarRequest.current = controller;
    setLoading(true); setLoadError('');
    try {
      const res = await axios.get(`${API_BASE}/events`, {...getAuthHeaders(),signal:controller.signal});
      if (controller.signal.aborted) return;
      if (!Array.isArray(res.data)) throw new Error('Invalid calendar response');
      const phHolidays = getPHHolidays(calendarYear);
      setEvents([...res.data, ...phHolidays]);
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error("Sync Error:", err);
      setLoadError('Unable to load calendar.'); toast.error('Unable to load calendar.');
    } finally {if (!controller.signal.aborted) setLoading(false);}
  }, [calendarYear]);

  useEffect(() => { loadAllData(); return () => calendarRequest.current?.abort(); }, [loadAllData]);

  useEffect(()=>{if(showModal)setBaseline(newEvent);else setBaseline(null);},[showModal]);
  const handleSaveEvent = async () => {
    if (isReadOnly || saving) return;
    
    // STRICT VALIDATION FOR ALL REQUIRED FIELDS
    if (
      !newEvent.title.trim() || 
      !newEvent.date || 
      !newEvent.place.trim() || 
      !newEvent.start_time || 
      !newEvent.end_time || 
      !newEvent.type
    ) {
      toast.warning("Complete all required fields.");
      return;
    }

    if (newEvent.start_time >= newEvent.end_time) {
      toast.warning("End time must be after the start time.");
      return;
    }

    if (!(await ask({title:isEditing?'Update Event':'Create Event',message:'Confirm event details.',confirmLabel:isEditing?'Save':'Create'}))) return;
    setSaving(true);
    try {
      if (isEditing) {
        await axios.put(`${API_BASE}/events/${currentEventId}`, newEvent, getAuthHeaders());
      } else {
        await axios.post(`${API_BASE}/events`, newEvent, getAuthHeaders());
      }
      toast.success(isEditing ? 'Event updated successfully' : 'Event created successfully');
      setShowModal(false);
      resetForm();
      loadAllData();
    } catch (err) {
      toast.error(err.response?.data?.message || "Unable to save event.");
    } finally {setSaving(false);}
  };

  const handleDeleteEvent = async (id) => {
    if (isReadOnly) return;
    if (String(id).startsWith('ph-')) {
      toast.info("Cannot delete official holidays.");
      return;
    }
    if (!(await ask({title:'Remove Event',message:'Remove this event?',confirmLabel:'Remove',variant:'danger'}))) return;
    try {
      await axios.delete(`${API_BASE}/events/${id}`, getAuthHeaders());
      toast.success('Event deleted');
      
      if (showDateModal && selectedDateStr) {
        const remainingForDate = events.filter(e => e.date === selectedDateStr && e.id !== id);
        if (selectedEventKey || remainingForDate.length === 0) setShowDateModal(false);
      }
      
      loadAllData();
    } catch (err) {
      console.error(err);
      toast.error('Failed to delete event');
    }
  };

  const handleEditClick = (event) => {
    if (isReadOnly) return;
    if (isLeaveEvent(event) || String(event.id).startsWith('ph-')) return;
    setNewEvent({
      title: event.title, date: event.date, place: event.place || '',
      start_time: String(event.start_time || '').slice(0,5), end_time: String(event.end_time || '').slice(0,5),
      type: event.type, description: event.description || ''
    });
    setShowDateModal(false);setShowUpcomingModal(false);
    setCurrentEventId(event.id);
    setIsEditing(true);
    setShowModal(true);
  };

  const resetForm = () => {
    setNewEvent({ title: '', date: '', place: '', start_time: '', end_time: '', type: 'School Event', description: '' });
    setIsEditing(false);
    setCurrentEventId(null);
  };

  const handleDayClick = (day, dateStr, dayEvents) => {
    setActiveDate(day);
    if (dayEvents.length > 0) {
      setHoveredDateStr(null); 
      setSelectedDateStr(dateStr);setSelectedEventKey(null);
      setShowDateModal(true);
    }
  };

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthName = currentDate.toLocaleString('default', { month: 'long' });
  const days = Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => i + 1);
  const startDay = new Date(year, month, 1).getDay();
  const emptySlots = Array(startDay === 0 ? 6 : startDay - 1).fill(null);

  // --- IMPROVED DATE & TIME FILTERING LOGIC ---
  const now = new Date();
  const currentTodayStr = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const currentTimeStr = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);

  const passedData = events.filter(e => {
    // If the event is from a past date OR it's today but the end time has already passed
    if (e.date < currentTodayStr) return true;
    if (e.date === currentTodayStr && e.end_time && String(e.end_time).slice(0,5) < currentTimeStr) return true;
    return false;
  }).sort((a, b) => new Date(b.date) - new Date(a.date));

  const upcomingData = events.filter(e => {
    // If the event is in the future OR it's today and the end time hasn't passed yet
    if (e.date > currentTodayStr) return true;
    if (e.date === currentTodayStr && (!e.end_time || String(e.end_time).slice(0,5) >= currentTimeStr)) return true;
    return false;
  });

  const filteredHistory = passedData.filter(item => {
    if (!item.date) return false;
    const [itemYear, itemMonth] = item.date.split('-');
    const matchMonth = filterMonth === '' || itemMonth === filterMonth;
    const matchYear = filterYear === '' || itemYear === String(filterYear);
    return matchMonth && matchYear;
  });

  const schoolEvents = upcomingData.filter(e => !isLeaveEvent(e) && !String(e.id).startsWith('ph-')).sort((a,b)=>a.date.localeCompare(b.date)||String(a.start_time||'').localeCompare(String(b.start_time||'')));



  const phHolidaysList = upcomingData.filter(e => e.type === 'Holiday' && String(e.id).startsWith('ph-'));

  const handleMouseEnter = (dateStr, e) => {
    setHoveredDateStr(dateStr);
    setTooltipPos({ x: e.clientX + 15, y: e.clientY + 15 });
  };

  const handleMouseMove = (e) => {
    if (hoveredDateStr) {
      setTooltipPos({ x: e.clientX + 15, y: e.clientY + 15 });
    }
  };

  const handleMouseLeave = () => {
    setHoveredDateStr(null);
  };

  const hoveredEvents = hoveredDateStr ? events.filter(e => e.date === hoveredDateStr) : [];

  const renderEventItem = (event) => {
    const legend = legendItems.find(l => l.label === (isLeaveEvent(event)?'Leave':event.type));
    const isLeave = isLeaveEvent(event);
    
    // Determine if the event is in the past to apply completed styling
    let isPast = false;
    if (event.date < currentTodayStr) isPast = true;
    else if (event.date === currentTodayStr && event.end_time && String(event.end_time).slice(0,5) < currentTimeStr) isPast = true;

    const canManage = !isReadOnly && !isLeave && !String(event.id).startsWith('ph-');
    const typeLabel = isLeave ? 'Leave' : event.type === 'Note/Reminder' ? 'Note / Reminder' : event.type;
    return (
      <article className="uv-event-card" key={`${isLeave ? 'leave' : 'event'}-${event.id}`}>
        <header className="uv-event-heading">
          <h4>{event.title}</h4>
          {isPast && <span className="uv-event-status">Past Event</span>}
        </header>
        <dl className="uv-event-fields">
          <div><dt>Date</dt><dd>{formatCalendarDate(event.date)}</dd></div>
          <div><dt>Time</dt><dd>{event.start_time && event.end_time ? `${formatTime(event.start_time)} – ${formatTime(event.end_time)}` : event.type === 'Holiday' && !event.start_time ? 'All Day' : '—'}</dd></div>
          <div><dt>Type</dt><dd><span className={`event-type-tag ${legend?.className || 'school-event'}`}>{typeLabel}</span></dd></div>
          {event.place && <div><dt>Location</dt><dd>{event.place}</dd></div>}
        </dl>
        {event.description && <section className="uv-event-description"><h5>Description</h5><p>{event.description}</p></section>}
        {canManage && <div className="uv-event-actions">
          <button type="button" className="uv-event-button danger" onClick={() => handleDeleteEvent(event.id)}>Remove</button>
          {!isPast && <button type="button" className="uv-event-button primary" onClick={() => handleEditClick(event)}>Edit</button>}
        </div>}
      </article>
    );
  };

  return (
    <div className="calendar-layout">
      <div className="cal-workspace-controls">
        <div className="cal-mode-tabs" role="group" aria-label="Calendar view">
          {['month','agenda'].map(v => <button type="button" key={v} className={`cal-today-btn ${mode===v?'is-active':''}`} aria-pressed={mode===v} onClick={()=>setMode(v)}>{v==='month'?'Month':'Agenda'}</button>)}
        </div>
        <div className="cal-toolbar-actions">
          <button type="button" className="cal-today-btn" onClick={()=>{setCurrentDate(new Date());setActiveDate(new Date().getDate());}}>Today</button>
          <button type="button" className="cal-today-btn" onClick={loadAllData} disabled={loading}>Refresh</button>
          {!isReadOnly&&<button type="button" className="sidebar-btn btn-add" onClick={()=>{resetForm();setShowModal(true);}}>Create Event</button>}
        </div>
      </div>
      {loadError&&<div className="cal-load-error" role="alert">{loadError} <button className="cal-today-btn" onClick={loadAllData}>Retry</button></div>}
      {/* Calendar overview */}
      <div className="cal-overview" aria-label="Calendar overview">
        <div>
          <span>Upcoming Events</span>
          <strong>{loading||loadError?"—":schoolEvents.length}</strong>
        </div>
        <div>
          <span>Events This Month</span>
          <strong>{loading||loadError?"—":events.filter(e=>e.date.startsWith(`${year}-${String(month+1).padStart(2,"0")}`)&&!isLeaveEvent(e)&&!String(e.id).startsWith("ph-")).length}</strong>
        </div>
        <div>
          <span>Upcoming Holidays</span>
          <strong>{loading||loadError?"—":phHolidaysList.length}</strong>
        </div>
      </div>

      {/* Calendar workspace */}
      <div className="cal-workspace">
        <div className="calendar-main">
          <div className="cal-header">
            <button
              type="button"
              className="cal-nav-btn"
              aria-label="Previous month"
              onClick={() => {
                const prev = new Date(currentDate);
                prev.setDate(1); prev.setMonth(prev.getMonth() - 1);
                setCurrentDate(prev);
              }}
            >
              <ChevronLeft size={20} />
            </button>

            <span className="cal-title">{monthName} {year}</span>

            <button
              type="button"
              className="cal-nav-btn"
              aria-label="Next month"
              onClick={() => {
                const next = new Date(currentDate);
                next.setDate(1); next.setMonth(next.getMonth() + 1);
                setCurrentDate(next);
              }}
            >
              <ChevronRight size={20} />
            </button>
          </div>

          {mode==='agenda'?<div className="cal-agenda-list">{events.filter(e=>e.date.startsWith(`${year}-${String(month+1).padStart(2,'0')}`)).map((e,i)=><div key={`${e.id}-${i}`} className="cal-agenda-row"><span className="cal-agenda-date">{formatCalendarDate(e.date)}</span><div className="cal-agenda-content"><strong>{e.title}</strong><div className="cal-agenda-meta">{isLeaveEvent(e)?'Approved Leave':e.type} · {e.start_time?`${formatTime(e.start_time)} – ${formatTime(e.end_time)}`:'All Day'}</div></div><button className="cal-today-btn" onClick={()=>{setSelectedDateStr(e.date);setSelectedEventKey(eventKey(e));setShowDateModal(true);}}>View</button></div>)}{!events.some(e=>e.date.startsWith(`${year}-${String(month+1).padStart(2,'0')}`))&&<p className="cal-empty-note">No events this month.</p>}</div>:<div className="cal-grid-wrapper">
            <div className="cal-grid-header">
              {['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map(dayName => (
                <div key={dayName} className="cal-day-name">{dayName}</div>
              ))}
            </div>

            <div className="cal-grid-body">
              {emptySlots.map((_, index) => (
                <div key={`e-${index}`} className="cal-date empty" />
              ))}

              {days.map(day => {
                const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const isToday = dateStr === currentTodayStr;
                const dayEvents = events.filter(event => event.date === dateStr);

                return (
                  <div
                    key={day}
                    className={`cal-date ${day === activeDate ? 'active' : ''} ${isToday ? 'current-today' : ''}`}
                    onClick={() => handleDayClick(day, dateStr, dayEvents)}
                    onMouseEnter={event => handleMouseEnter(dateStr, event)}
                    onMouseMove={handleMouseMove}
                    onMouseLeave={handleMouseLeave}
                  >
                    <span className="date-number">{day}</span>
                    <div className="dot-container">
                      {dayEvents.map((event, index) => {
                        const legend = legendItems.find(item =>
                          item.label === (isLeaveEvent(event)?'Leave':event.type)
                        );

                        return (
                          <div
                            key={index}
                            className={`dot ${legend?.className || 'event'}`}
                            title={event.title}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          }
          <div className="cal-legend">
            {legendItems.map(item => (
              <div key={item.label} className="legend-item">
                <span className={`dot ${item.className}`} />
                <span className="legend-text">{item.label}</span>
              </div>
            ))}
          </div>
        </div>

        <aside className="calendar-sidebar" aria-label="Upcoming events">
          <h2 className="cal-sidebar-heading">Upcoming Events</h2>
          {schoolEvents.slice(0,4).map((e,i)=><div key={`${e.id}-${i}`} className="cal-upcoming-row"><strong>{e.title}</strong><span>{formatCalendarDate(e.date)}{e.start_time?` · ${formatTime(e.start_time)}`:''}</span><button className="cal-today-btn" onClick={()=>{setSelectedDateStr(e.date);setSelectedEventKey(eventKey(e));setShowDateModal(true);}}>View</button></div>)}
          {!loading&&!loadError&&!schoolEvents.length&&<p className="cal-empty-note">No upcoming events.</p>}
          <div className="cal-quick-links" aria-label="Calendar records">
            {[['Upcoming Events',()=>setShowUpcomingModal(true)],['Event History',()=>setShowHistoryModal(true)],['Holidays',()=>setShowHolidaysModal(true)]].map(([label,action])=><button type="button" className="sidebar-btn" key={label} onClick={action}><span>{label}</span><ChevronRight size={14} aria-hidden="true"/></button>)}
          </div>
        </aside>
      </div>

      {/* Hover Tooltip (Only shows if modal is NOT open) */}
      {!showDateModal && hoveredEvents.length > 0 && hoveredDateStr && (
        <div className="calendar-tooltip" style={{ left: tooltipPos.x, top: tooltipPos.y, position: 'fixed' }}>
          {hoveredEvents.map((event, idx) => {
            const legend = legendItems.find(l => l.label === (isLeaveEvent(event)?'Leave':event.type));
            return (
              <div key={idx} className="tooltip-event">
                <div className="tooltip-title">{event.title}</div>
                {event.start_time && (
                  <div className="tooltip-time">{formatTime(event.start_time)} – {formatTime(event.end_time)}</div>
                )}
                {event.place && <div className="tooltip-place">{event.place}</div>}
                <span className={`event-type-tag inline ${legend?.className || 'school-event'}`}>{event.type}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Specific Date Events Modal */}
      <FormalModal 
        show={showDateModal} 
        onClose={() => setShowDateModal(false)} 
        title={selectedEventKey ? 'Event Details' : selectedDateStr ? `Events for ${new Date(selectedDateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}` : 'Events'} 
        footer={<button className="btn-modal-cancel" onClick={() => setShowDateModal(false)}>Close</button>}
      >
        <div className="event-list-scroll uv-calendar-dialog uv-calendar-details">
          {selectedDateStr && events.filter(e => e.date === selectedDateStr && (!selectedEventKey || eventKey(e)===selectedEventKey)).map(renderEventItem)}
        </div>
      </FormalModal>

      {/* Add/Edit Event Modal */}
      {!isReadOnly && (
        <FormalModal
          show={showModal}
          onClose={closeEvent}
          title={isEditing ? 'Edit Event' : 'Create Event'}
          wide
          footer={
            <>
              <button className="btn-modal-cancel" onClick={closeEvent}>Cancel</button>
              <button className="btn-modal-submit" onClick={handleSaveEvent} disabled={saving}>
                {isEditing ? 'Save Changes' : 'Create Event'}
              </button>
            </>
          }
        >
          <div className="uv-calendar-dialog uv-calendar-form">
            <section className="uv-event-form-section" aria-labelledby="event-information-heading">
              <h4 id="event-information-heading">Event Information</h4>
              <div className="modal-form-group">
                <label className="modal-label" htmlFor="uv-event-title">Event Title <span className="text-red-500">*</span></label>
                <input id="uv-event-title" type="text" className="modal-input" placeholder="Enter event title" value={newEvent.title}
                  onChange={e => setNewEvent({...newEvent, title: e.target.value})} disabled={saving} />
              </div>
              <div className="form-row-grid">
                <div className="modal-form-group">
                  <label className="modal-label" htmlFor="uv-event-type">Event Type <span className="text-red-500">*</span></label>
                  <select id="uv-event-type" className="modal-select" value={newEvent.type} disabled={saving}
                    onChange={e => setNewEvent({...newEvent, type: e.target.value})}>
                    {legendItems.filter(l => !leaveCategories.includes(l.label)).map(item => <option key={item.label} value={item.label}>{item.label}</option>)}
                  </select>
                </div>
                <div className="modal-form-group">
                  <label className="modal-label" htmlFor="uv-event-place">Location <span className="text-red-500">*</span></label>
                  <input id="uv-event-place" type="text" className="modal-input" placeholder="Enter location" value={newEvent.place} disabled={saving}
                    onChange={e => setNewEvent({...newEvent, place: e.target.value})} />
                </div>
              </div>
            </section>
            <section className="uv-event-form-section" aria-labelledby="event-schedule-heading">
              <h4 id="event-schedule-heading">Schedule</h4>
              <div className="modal-form-group uv-event-date-field">
                <label className="modal-label" htmlFor="uv-event-date">Date <span className="text-red-500">*</span></label>
                <input id="uv-event-date" type="date" className="modal-input" min={currentTodayStr} value={newEvent.date} disabled={saving}
                  onChange={e => setNewEvent({...newEvent, date: e.target.value})} />
              </div>
              <div className="form-row-grid">
                <div className="modal-form-group">
                  <label className="modal-label">Start Time <span className="text-red-500">*</span></label>
                  <SchedulingTimeInput className="modal-input" value={newEvent.start_time} disabled={saving}
                    onChange={e => setNewEvent({...newEvent, start_time: e.target.value})} label="Start Time" />
                </div>
                <div className="modal-form-group">
                  <label className="modal-label">End Time <span className="text-red-500">*</span></label>
                  <SchedulingTimeInput className="modal-input" value={newEvent.end_time} disabled={saving}
                    onChange={e => setNewEvent({...newEvent, end_time: e.target.value})} label="End Time" />
                </div>
              </div>
            </section>
            <div className="modal-form-group">
              <label className="modal-label" htmlFor="uv-event-description">Description (Optional)</label>
              <textarea id="uv-event-description" className="modal-input" rows={3} placeholder="Enter description" value={newEvent.description} disabled={saving}
                onChange={e => setNewEvent({...newEvent, description: e.target.value})} />
            </div>
          </div>
        </FormalModal>
      )}

      {/* History Modal */}
      <FormalModal
        show={showHistoryModal}
        onClose={() => setShowHistoryModal(false)}
        title="Event History"
        wide
        footer={<button className="btn-modal-cancel" onClick={() => setShowHistoryModal(false)}>Close</button>}
      >
        <div className="uv-calendar-dialog uv-calendar-history">
          <div className="history-filters">
            <div className="history-filter-group">
              <label className="history-filter-field">
                <span>Month</span>
                <select value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} className="modal-select">
                  <option value="">All Months</option>
                  {['01','02','03','04','05','06','07','08','09','10','11','12'].map((m, i) => (
                    <option key={m} value={m}>{new Date(2000, i).toLocaleString('default', { month: 'long' })}</option>
                  ))}
                </select>
              </label>
              <label className="history-filter-field">
                <span>Year</span>
                <select value={filterYear} onChange={(e) => setFilterYear(e.target.value)} className="modal-select">
                  <option value="">All Years</option>
                  {Array.from({length:5}, (_,i) => new Date().getFullYear()-i).map(y => (
                    <option key={y} value={String(y)}>{y}</option>
                  ))}
                </select>
              </label>
              <button type="button" className="history-clear-btn" onClick={() => { setFilterMonth(''); setFilterYear(''); }} disabled={!filterMonth && !filterYear}>Clear Filters</button>
            </div>
            <span className="history-count" role="status">{filteredHistory.length} {filteredHistory.length === 1 ? 'record' : 'records'}</span>
          </div>
          <div className="history-table-wrapper" role="region" aria-label="Event history records" tabIndex={0}>
            <table className="history-table">
              <colgroup>
                <col className="history-col-date" />
                <col className="history-col-title" />
                <col className="history-col-type" />
                <col className="history-col-action" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Event Title</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="history-action-cell">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.length === 0 ? (
                  <tr><td colSpan="4" className="no-history">No historical records found.</td></tr>
                ) : (
                  filteredHistory.map((item) => {
                    const category = isLeaveEvent(item) ? 'leave-event' : (legendItems.find(l => l.label === item.type)?.className || 'school-event');
                    const typeLabel = item.type === 'Note/Reminder' ? 'Note / Reminder' : (item.type || (isLeaveEvent(item) ? 'Leave' : '—'));
                    return (
                      <tr key={`${isLeaveEvent(item)?"leave":"event"}-${item.id}`}>
                        <td className="history-date-cell">{formatCalendarDate(item.date)}</td>
                        <td className="history-title-cell">{item.title}</td>
                        <td className="history-type-cell">
                          <span className={`history-type-label history-type-${category}`}><span className="history-type-dot" aria-hidden="true" />{typeLabel}</span>
                        </td>
                        <td className="history-action-cell"><button type="button" className="history-view-btn" aria-label={`View ${item.title} on ${formatCalendarDate(item.date)}`} onClick={()=>{setShowHistoryModal(false);setSelectedDateStr(item.date);setSelectedEventKey(eventKey(item));setShowDateModal(true);}}>View</button></td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </FormalModal>

      {/* Upcoming Events Modal */}
      <FormalModal show={showUpcomingModal} onClose={() => setShowUpcomingModal(false)} title="Upcoming Events" footer={<button className="btn-modal-cancel" onClick={() => setShowUpcomingModal(false)}>Close</button>}>
        <div className="event-list-scroll uv-calendar-dialog uv-calendar-details">
          {schoolEvents.length === 0 ? <div className="no-history">No upcoming events scheduled.</div> : schoolEvents.map(renderEventItem)}
        </div>
      </FormalModal>

      {/* Holidays Modal */}
      <FormalModal show={showHolidaysModal} onClose={() => setShowHolidaysModal(false)} title="Listed Holidays" footer={<button className="btn-modal-cancel" onClick={() => setShowHolidaysModal(false)}>Close</button>}>
        <div className="event-list-scroll uv-calendar-dialog uv-calendar-details">
          <p className="uv-holiday-note">Selected holidays from the built-in calendar.</p>
          {phHolidaysList.length === 0 ? <div className="no-history">No upcoming holidays recorded.</div> : phHolidaysList.map(renderEventItem)}
        </div>
      </FormalModal>

      {confirmation}
    </div>
  );
};

export default SharedCalendar;