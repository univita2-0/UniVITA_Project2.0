import { TableSkeleton } from '../components/WorkspaceLoading';
// src/pages/Attendance.jsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { timeLabel } from '../utils/employeeRequests';
import './Attendance.css';
import './AttendanceRefinement.css';
import { Printer, ChevronLeft, ChevronRight, Search, CalendarDays, Eye, X, Maximize2, RefreshCw, Users, UserCheck, UserX, Clock3, Timer, ClipboardList } from 'lucide-react';
import axios from 'axios';
import FormalModal from '../components/FormalModal';
import { toast } from 'react-toastify';
import { API_BASE, fetchC12WebRecovery, fetchC13RecoveryQueue } from '../api';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const STATIC_BASE = API_BASE.replace(/\/api$/, '');

const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);

const toISODate = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const toISOMonth = (d) => toISODate(d).slice(0, 7);

const parseDateInput = (value, mode) => {
  if (!value) return null;
  if (mode === 'monthly') {
    const m = /^(\d{4})-(\d{2})$/.exec(value);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (month < 1 || month > 12) return null;
    return new Date(year, month - 1, 1);
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
};

const formatTo12Hour = timeLabel;
// Missing or invalid hours are not equivalent to a recorded zero.
const formatReportedHours = value => {
  if (typeof value !== 'number' && typeof value !== 'string') return '—';
  if (typeof value === 'string' && value.trim() === '') return '—';
  const hours = Number(value);
  return Number.isFinite(hours) ? `${hours.toFixed(2)} hrs` : '—';
};
const formalDate = value => {
  const d = parseDateInput(String(value || '').slice(0,10), 'daily');
  return d ? d.toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'}) : '—';
};
const recordedCoordinates = (lat,lon) => {
  if (lat == null || lon == null || String(lat).trim() === '' || String(lon).trim() === '') return 'Not recorded';
  const a=Number(lat), b=Number(lon);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a)<=90 && Math.abs(b)<=180 && (a!==0 || b!==0) ? `${a.toFixed(6)}, ${b.toFixed(6)}` : 'Not recorded';
};

const addMinutes = (timeStr, minutes) => {
  const [hour, minute, second] = timeStr.split(':').map(Number);
  const date = new Date(0, 0, 0, hour, minute, second || 0);
  date.setMinutes(date.getMinutes() + minutes);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
};

const useDebouncedValue = (value, delay = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
};

// C10 legacy-data visibility: flag possible missing stored hours; never infer payable hours.
const leaveDurationLabel = value => ({ 'Whole Day': 'Full-day leave', '1st Half': 'First-half leave', '2nd Half': 'Second-half leave' }[value] || null);
const isApprovedFullLeave = r => r?.leave_duration === 'Whole Day' || (String(r?.status || '').toLowerCase() === 'on leave' && !r?.leave_duration);
const hasApprovedPartialLeave = r => ['1st Half', '2nd Half'].includes(r?.leave_duration);

const hasStoredHoursDiscrepancy = (record) => {
  const valid = value => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(String(value || ''));
  if (!valid(record?.time_in) || !valid(record?.time_out)) return false;
  return Number(record?.total_hours) === 0 && record.time_in !== record.time_out;
};

// C13 Web: these are HR/Admin explanations, NOT instructions to the instructor.
// Preserve the backend's mobile guidance. A scheduled shift ending does not
// mean the employee attended or that an HR request was submitted.
const getHrRecoveryStateLabel = (row) => {
  switch (String(row?.recovery_state || '').toUpperCase()) {
    case 'NEEDS_CORRECTION': return 'MISSING CLOCK-OUT';
    case 'NEEDS_REVIEW': return 'NO ATTENDANCE RECORDED';
    case 'AWAITING_HR': return 'PENDING HR REVIEW';
    case 'RESOLVED': return 'RESOLVED';
    case 'IN_PROGRESS': return 'SHIFT IN PROGRESS';
    default: return 'STATUS NOT VERIFIED';
  }
};


const getHrRecoveryGuidance = (row) => {
  switch (String(row?.recovery_state || '').toUpperCase()) {
    case 'NEEDS_CORRECTION':
      return 'Clock In recorded, but Clock Out is missing.';

    case 'AWAITING_HR':
      return 'Attendance correction or appeal awaiting HR approval.';

    case 'NEEDS_REVIEW':
      return 'No Clock In or Clock Out recorded for this shift.';

    case 'RESOLVED':
      return 'No outstanding attendance issue.';

    case 'IN_PROGRESS':
      return 'Instructor has clocked in and the shift is ongoing.';

    default:
      return 'Attendance recovery status is unavailable.';
  }
};


const Attendance = () => {
  const [view, setView] = useState('daily');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [attendanceData, setAttendanceData] = useState([]);
  const [c12Recovery, setC12Recovery] = useState([]);
  const [c13Queue, setC13Queue] = useState([]);
  const [c13QueueError, setC13QueueError] = useState('');
  const [c13Filter, setC13Filter] = useState('open');
  // Keep records and recovery as separate workspaces, without duplicating HR approval pages.
  const [attendanceTab, setAttendanceTab] = useState('records');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [stats, setStats] = useState({ present: 0, absent: 0, late: 0, overtime: 0 });

  const [requestPending, setLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState(null);
  const [fetchError, setFetchError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  // Prevent a new report view from rendering rows belonging to the old request.
  const requestKey = `${view}:${currentDate.getTime()}:${reloadKey}`;
  const loading = requestPending || loadedKey !== requestKey;

  const dateInputRef = useRef(null);

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [detailKind, setDetailKind] = useState('daily');
  const [recoveryDetail, setRecoveryDetail] = useState(null);
  const [recoverySearch, setRecoverySearch] = useState('');
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [expandedSelfie, setExpandedSelfie] = useState(null);

  const debouncedSearch = useDebouncedValue(searchTerm.trim(), 300);

  const now = new Date();
  const maxDaily = startOfDay(now);
  const maxMonthly = startOfMonth(now);

  const isFutureDate = (date) => {
    const checkDate = startOfDay(date);
    return view === 'daily' ? checkDate > maxDaily : checkDate > maxMonthly;
  };
  const isFuture = isFutureDate(currentDate);

  const fetchAttendance = useCallback(async (signal) => {
    if (signal?.aborted) return;
    setLoading(true);
    setFetchError('');

    if (view === 'daily' && isFuture) {
      setAttendanceData([]);
      setStats({ present: 0, absent: 0, late: 0, overtime: 0 });
      setC12Recovery([]);
      setC13Queue([]);
      setC13QueueError('');
      setLoadedKey(requestKey);
      setLoading(false);
      return;
    }

    try {
      const dateStr = toISODate(currentDate);
      const monthStr = toISOMonth(currentDate);

      const endpoint = view === 'monthly'
        ? `${API_BASE}/attendance-report?month=${monthStr}`
        : `${API_BASE}/attendance-report?date=${dateStr}`;

      const response = await axios.get(endpoint, { ...getAuthHeaders(), signal });
      if (signal?.aborted) return;
      const rawData = Array.isArray(response.data) ? response.data : [];
      // Recovery monitoring is best-effort; never suppress the existing report if unavailable.
      let recoveryRows = [];
      try {
        const rangeStart = view === 'daily' ? dateStr : `${monthStr}-01`;
        const rangeEnd = view === 'daily' ? dateStr : toISODate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0));
        const recovery = await fetchC12WebRecovery(rangeStart, rangeEnd);
        recoveryRows = Array.isArray(recovery?.data) ? recovery.data : [];
        if (!signal?.aborted) setC12Recovery(recoveryRows);
      } catch { if (!signal?.aborted) setC12Recovery([]); }
      if (signal?.aborted) return;
      // C13: Read-only HR recovery queue; never hide attendance if unavailable.
      try {
        const rangeStart = view === 'daily' ? dateStr : `${monthStr}-01`;
        const rangeEnd = view === 'daily' ? dateStr : toISODate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0));
        const result = await fetchC13RecoveryQueue(rangeStart, rangeEnd);
        if (!signal?.aborted) {
          setC13Queue(Array.isArray(result?.data) ? result.data : []);
          setC13QueueError(result?.truncated ? 'Results are limited to 500 schedules. Select a shorter period for a complete count.' : '');
        }
      } catch (error) {
        if (!signal?.aborted) {
          setC13Queue([]);
          setC13QueueError(error?.response?.data?.message || 'Recovery queue unavailable. Attendance records are still accessible.');
        }
      }

      if (signal?.aborted) return;
      if (view === 'daily') {
        const nowInner = new Date();
        const currentTimeStr = nowInner.toTimeString().split(' ')[0];
        const isToday = startOfDay(currentDate).getTime() === startOfDay(nowInner).getTime();
        const isPastDay = startOfDay(currentDate) < startOfDay(nowInner);

        const recoveryBySchedule = new Map(recoveryRows.map(r => [String(r.schedule_id), r]));
        const processed = rawData.map(record => {
          const c12 = recoveryBySchedule.get(String(record.schedule_id));
          const sStart = record.start_time || record.scheduled_start;
          const sEnd = record.end_time || record.scheduled_end;
          const storedStatus = String(record.status || '').trim();
          const approvedFullLeave = record.leave_duration === 'Whole Day';
          const knownStatuses = ['Present', 'Late', 'Absent', 'Scheduled', 'No Schedule', 'Pending', 'Missing Clock-Out', 'In Progress', 'On Leave', 'Partial Leave', 'Pending HR Review'];
          let calcStatus = approvedFullLeave ? 'On Leave' : (knownStatuses.find(s => s.toLowerCase() === storedStatus.toLowerCase()) || 'Scheduled');
          if (calcStatus === 'Scheduled' && (!sStart || sStart === '--:--')) calcStatus = 'No Schedule';
          return {
            ...record,
            status: approvedFullLeave ? 'On Leave' : c12?.status === 'MISSING_CLOCK_OUT' ? 'Missing Clock-Out'
              : c12?.status === 'IN_PROGRESS' ? 'In Progress'
              : ['PENDING_HR_REVIEW', 'OFFLINE_PENDING_REVIEW'].includes(c12?.status) ? 'Pending HR Review'
              : c12?.status === 'ON_LEAVE' ? 'On Leave'
              : calcStatus,
            start_time: sStart,
            end_time: sEnd,
            location: (record.time_in && record.time_in !== '--:--') ? (record.location || '--') : '--',
            time_in: record.time_in || '--:--',
            time_out: record.time_out || '--:--',
            total_hours: record.total_hours || '0.00',
            clock_in_selfie: (record.clock_in_selfie && record.clock_in_selfie !== 'null' && record.clock_in_selfie !== '--:--' && record.clock_in_selfie.trim() !== '') ? record.clock_in_selfie : null,
            clock_out_selfie: (record.clock_out_selfie && record.clock_out_selfie !== 'null' && record.clock_out_selfie !== '--:--' && record.clock_out_selfie.trim() !== '') ? record.clock_out_selfie : null,
          };
        });
        setAttendanceData(processed);
        calculateStats(processed);
      }
      else {
        const summaryMap = new Map();
        rawData.forEach(record => {
          const empId = record.employee_id;
          if (!summaryMap.has(empId)) {
            summaryMap.set(empId, {
              full_name: record.full_name,
              employee_id: empId,
              total_working: 0,
              present_days: 0,
              absent_days: 0,
              late_days: 0,
              overtime_days: 0,
              reported_hours: 0,
            });
          }
          const emp = summaryMap.get(empId);
          emp.total_working += 1;

          const hours = Number.parseFloat(record.total_hours);
          if (Number.isFinite(hours)) {
            emp.reported_hours += hours;
            if (hours > 8) emp.overtime_days += 1;
          }

          const hasClockedIn = record.time_in && record.time_in !== '--:--';
          const approvedFullLeave = isApprovedFullLeave(record);
          const approvedPartialLeave = hasApprovedPartialLeave(record);
          const hasSchedule = record.scheduled_start && record.scheduled_start !== '--:--';

          if (hasClockedIn) {
            emp.present_days += 1;
            if (hasSchedule) {
              const graceEnd = addMinutes(record.scheduled_start, 30);
              if (record.time_in > graceEnd) {
                emp.late_days += 1;
              }
            }
          } else if (hasSchedule && !approvedFullLeave && !approvedPartialLeave) {
            const recordDate =
              parseDateInput(String(record.attendance_date || '').slice(0, 10), 'daily') ||
              new Date(record.attendance_date);
            const nowInner = new Date();
            const isToday = startOfDay(recordDate).getTime() === startOfDay(nowInner).getTime();
            const currentTimeStr = nowInner.toTimeString().split(' ')[0];

            if (startOfDay(recordDate) < startOfDay(nowInner) && (!isToday || (record.scheduled_end && currentTimeStr >= record.scheduled_end))) {
              emp.absent_days += 1;
            }
          }
        });

        const summary = Array.from(summaryMap.values());
        setAttendanceData(summary);

        const monthlyStats = summary.reduce(
          (acc, emp) => ({
            present: acc.present + emp.present_days,
            absent: acc.absent + emp.absent_days,
            late: acc.late + emp.late_days,
            overtime: acc.overtime + emp.overtime_days,
          }),
          { present: 0, absent: 0, late: 0, overtime: 0 }
        );
        setStats(monthlyStats);
      }
    } catch (error) {
      if (
        axios.isCancel?.(error) ||
        error?.code === 'ERR_CANCELED' ||
        error?.name === 'CanceledError' ||
        signal?.aborted
      ) {
        return;
      }
      console.error('Error fetching attendance:', error);
      setAttendanceData([]);
      setStats({ present: 0, absent: 0, late: 0, overtime: 0 });
      setFetchError('Unable to load attendance records. Please try again.');
    } finally {
      if (!signal?.aborted) {
        setLoadedKey(requestKey);
        setLoading(false);
      }
    }
  }, [currentDate, view, isFuture, requestKey]);

  useEffect(() => {
    const controller = new AbortController();
    fetchAttendance(controller.signal);
    return () => controller.abort();
  }, [fetchAttendance, reloadKey]);

  useEffect(() => {
    setShowDetailModal(false);
    setSelectedRecord(null);
    setRecoveryDetail(null);
    setExpandedSelfie(null);
  }, [requestKey]);

  useEffect(() => {
    if (!expandedSelfie) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setExpandedSelfie(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expandedSelfie]);

  const calculateStats = (data) => {
    let counts = { present: 0, absent: 0, late: 0, overtime: 0 };
    data.forEach(item => {
      const s = item.status?.toLowerCase();
      if (isApprovedFullLeave(item)) return;
      if (s === 'present') counts.present++;
      else if (s === 'absent') counts.absent++;
      else if (s === 'late') counts.late++;
      const hours = Number.parseFloat(item.total_hours);
      if (Number.isFinite(hours) && hours > 8) counts.overtime++;
    });
    setStats(counts);
  };

  const changeDate = (offset) => {
    const newDate = new Date(currentDate);
    if (view === 'daily') {
      newDate.setDate(newDate.getDate() + offset);
      if (startOfDay(newDate) > maxDaily) return;
    } else {
      newDate.setDate(1);
      newDate.setMonth(newDate.getMonth() + offset);
      if (startOfMonth(newDate) > maxMonthly) return;
    }
    setCurrentDate(newDate);
  };

  const handleDateSelect = (e) => {
    const parsed = parseDateInput(e.target.value, view);
    if (!parsed) return;
    if (view === 'daily' && parsed > maxDaily) return;
    if (view === 'monthly' && parsed > maxMonthly) return;
    setCurrentDate(parsed);
  };

  const openDatePicker = () => {
    try {
      dateInputRef.current?.showPicker?.();
    } catch {
      dateInputRef.current?.focus?.();
    }
  };

  const handleViewDetails = (record) => {
    if (!record) return;
    setSelectedRecord(record);
    setDetailKind(view);
    setShowDetailModal(true);
  };

  const retryFetch = () => setReloadKey(k => k + 1);

  const filteredData = useMemo(() => {
    if (loading) return [];
    const term = debouncedSearch.toLowerCase();
    return attendanceData.filter(row => {
      const nameMatch = [row.full_name, row.employee_id].some(value => String(value ?? '').toLowerCase().includes(term));
      const statusMatch = view === 'monthly' || statusFilter === 'All Status' || row.status === statusFilter;
      return nameMatch && statusMatch;
    });
  }, [attendanceData, debouncedSearch, statusFilter, view, loading]);

  // C13.1: Clicking a recovery counter opens the queue. Selecting a record
  // also focuses its day and employee in existing attendance management.
  const c13Missing = c13Queue.filter(r => r.recovery_state === 'NEEDS_CORRECTION');
  const c13Pending = c13Queue.filter(r => r.recovery_state === 'AWAITING_HR');
  const c13Filtered = c13Queue.filter(r => (c13Filter === 'all' ||
    (c13Filter === 'open' && ['NEEDS_CORRECTION', 'NEEDS_REVIEW', 'AWAITING_HR'].includes(r.recovery_state)) ||
    (c13Filter === 'missing' && r.recovery_state === 'NEEDS_CORRECTION') ||
    (c13Filter === 'pending' && r.recovery_state === 'AWAITING_HR') ||
    (c13Filter === 'resolved' && r.recovery_state === 'RESOLVED')) && [r.full_name,r.employee_id].some(v => String(v ?? '').toLowerCase().includes(recoverySearch.trim().toLowerCase())));
  const c13Focus = row => {
    const match = /^\d{4}-\d{2}-\d{2}$/.test(String(row.date || ''));
    if (!match) return;
    const [y, m, d] = row.date.split('-').map(Number);
    setCurrentDate(new Date(y, m - 1, d));
    setView('daily');
    setAttendanceTab('records');
    setSearchTerm(row.full_name || '');
    setStatusFilter('All Status');
  };
  const c13OpenQueue = filter => { setAttendanceTab('recovery'); setC13Filter(filter); };

  const canGoForward = view === 'daily' ? startOfDay(currentDate) < maxDaily : startOfMonth(currentDate) < maxMonthly;
  const colSpan = view === 'daily' ? 6 : 7;

  
const statCards = view === 'daily'
  ? [
      {
        label: 'Present',
        value: isFuture ? 0 : stats.present,
        color: 'green'
      },
      {
        label: 'Absent',
        value: isFuture ? 0 : stats.absent,
        color: 'red'
      },
      {
        label: 'Late Arrivals',
        value: isFuture ? 0 : stats.late,
        color: 'orange'
      },
      {
        label: 'Shifts Over 8 Hours',
        value: isFuture ? 0 : stats.overtime,
        color: 'purple'
      }
    ]
  : [
      {
        label: 'Present (Month)',
        value: stats.present,
        color: 'green'
      },
      {
        label: 'Absent (Month)',
        value: stats.absent,
        color: 'red'
      },
      {
        label: 'Late (Month)',
        value: stats.late,
        color: 'orange'
      },
      {
        label: 'Shifts Over 8 Hours',
        value: stats.overtime,
        color: 'purple'
      }
    ];


  const metricIcons = [UserCheck, UserX, Clock3, Timer];
  const periodLabel = view === 'daily'
    ? currentDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
    : currentDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long' });

  // Print a standalone report instead of printing the full SPA layout.
  // The current page's layout and global @media print rules can otherwise
  // hide the Attendance component and produce a blank print preview.
  const handlePrintReport = () => {
    if (loading || fetchError) return;

    // Open synchronously from the click so popup blockers don't reject it.
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      toast.error('Allow pop-ups to print the report.');
      return;
    }

    const escapeHtml = (value) => String(value ?? '—').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));

    const daily = view === 'daily';
    const heading = daily ? 'Daily Attendance Report' : 'Monthly Attendance Summary';
    const columns = daily
      ? ['Employee', 'Employee ID', 'Status', 'Time In', 'Time Out', 'Total Hours']
      : ['Employee', 'Employee ID', 'Scheduled Shifts', 'Present', 'Absent', 'Late', 'Reported Hours'];
    const rows = filteredData.map(row => {
      const cells = daily
        ? [row.full_name, row.employee_id, row.status,
           formatTo12Hour(row.time_in), formatTo12Hour(row.time_out),
           `${Number(row.total_hours || 0).toFixed(2)} hrs${hasStoredHoursDiscrepancy(row) ? ' (Review)' : ''}`]
        : [row.full_name, row.employee_id, row.total_working,
           row.present_days, row.absent_days, row.late_days, formatReportedHours(row.reported_hours)];
      return `<tr>${cells.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`;
    }).join('');

    const reportStats = daily
      ? filteredData.reduce((totals, record) => {
          if (isApprovedFullLeave(record)) return totals;
          const status = String(record.status || '').toLowerCase();
          if (status === 'present') totals.present++;
          else if (status === 'absent') totals.absent++;
          else if (status === 'late') totals.late++;
          if (Number(record.total_hours) > 8) totals.overtime++;
          return totals;
        }, { present: 0, absent: 0, late: 0, overtime: 0 })
      : filteredData.reduce((totals, record) => ({
          present: totals.present + Number(record.present_days || 0),
          absent: totals.absent + Number(record.absent_days || 0),
          late: totals.late + Number(record.late_days || 0),
          overtime: totals.overtime + Number(record.overtime_days || 0)
        }), { present: 0, absent: 0, late: 0, overtime: 0 });

    const generatedAt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true
    }).format(new Date());
    const statusLabel = daily && statusFilter !== 'All Status'
      ? ` | Status: ${statusFilter}` : '';
    const searchLabel = searchTerm.trim() ? ` | Search: ${searchTerm.trim()}` : '';

    // The report is a printable A4 document in both browser preview and print.
    // Printing remains an explicit user action so HR can review the figures.
    const metrics = [
      ['Employees', filteredData.length],
      ['Present', reportStats.present],
      ['Absent', reportStats.absent],
      ['Late', reportStats.late],
      ['Recorded shifts over 8h', reportStats.overtime]
    ];
    const visibleFilters = [
      daily && statusFilter !== 'All Status' ? `Status: ${statusFilter}` : null,
      searchTerm.trim() ? `Search: ${searchTerm.trim()}` : null
    ].filter(Boolean).join(' · ');
    // Use the selected month, not the day the user printed the report.
    const monthlyStart = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
    const monthlyEnd = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);
    const monthRange = `${monthlyStart.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}–${monthlyEnd.toLocaleDateString('en-US', { day: 'numeric', year: 'numeric' })}`;

    const markup = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(heading)} - UniVITA</title>
  <style>
    @page { size: A4 portrait; margin: 15mm; }
    *, *::before, *::after { box-sizing: border-box; }
    html { background: #e9eef2; }
    body { margin: 0; color: #15293c; background: #e9eef2; font: 11px/1.5 Arial, Helvetica, sans-serif; }
    .print-toolbar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center;
      justify-content: space-between; gap: 12px; padding: 12px max(16px, calc((100vw - 840px)/2));
      background: #fff; border-bottom: 1px solid #dbe4ea; }
    .print-toolbar .toolbar-text { color: #64748b; font-size: 12px; }
    .toolbar-actions { display: flex; align-items: center; gap: 8px; }
    .print-toolbar button { padding: 9px 16px; min-height: 36px; font: 600 12px Arial, sans-serif;
      border-radius: 5px; cursor: pointer; }
    #uv-print-now { background: #0f766e; color: white; border: 1px solid #0f766e; }
    #uv-close { background: white; color: #334155; border: 1px solid #cbd5e1; }
    .sheet { width: 210mm; min-height: 297mm; margin: 24px auto; padding: 18mm;
      background: white; box-shadow: 0 6px 25px rgba(15, 23, 42, .12); }
    .document-header { display: flex; justify-content: space-between; align-items: flex-start;
      gap: 16px; border-bottom: 2px solid #0f766e; padding-bottom: 12px; }
    .brand { font-size: 19px; font-weight: 800; letter-spacing: -.4px; line-height: 1.2; }
    .brand span { color: #0d9488; }
    .subbrand { margin-top: 4px; color: #64748b; font-size: 9px; letter-spacing: .07em; }
    .header-right { max-width: 42%; text-align: right; color: #536579; font-size: 9px; }
    .document-title { padding: 18px 0 14px; text-align: center; }
    h1 { margin: 0 0 5px; color: #12283b; font-size: 16px; letter-spacing: .025em; }
    .period { color: #586e80; font-size: 10px; }
    .filters { color: #64748b; font-size: 9px; margin-top: 5px; }
    .summary { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; margin: 4px 0 20px; }
    .metric { border: 1px solid #dbe5eb; border-radius: 4px; padding: 9px 7px; min-width: 0; }
    .metric strong { display: block; font-size: 16px; line-height: 1.1; color: #142435; }
    .metric span { display: block; margin-top: 5px; font-size: 8px; line-height: 1.3; color: #607388; }
    .section-title { margin: 0 0 8px; font-size: 11px; font-weight: 700; color: #23394b; }
    table { width: 100%; border-collapse: collapse; font-size: 9px; }
    thead { display: table-header-group; }
    th { background: #eef3f6; color: #43566b; text-align: left; text-transform: uppercase;
      font-size: 8px; letter-spacing: .025em; }
    td, th { padding: 8px 6px; border-bottom: 1px solid #e3eaf0; vertical-align: top; overflow-wrap: anywhere; }
    td:nth-child(n+3), th:nth-child(n+3) { text-align: center; }
    td:first-child { font-weight: 600; }
    tbody tr:nth-child(even) { background: #fbfcfd; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .empty { color: #64748b; font-weight: 400 !important; text-align: center !important; padding: 18px 10px; }
    .note { margin: 14px 0 0; color: #64748b; font-size: 8.5px; line-height: 1.55; }
    .signatures { display: flex; justify-content: space-between; gap: 25px; margin-top: 46px; }
    .signature { width: 45%; border-top: 1px solid #94a3b8; padding-top: 6px; color: #64748b; font-size: 9px; }
    .document-footer { margin-top: 25px; padding-top: 10px; border-top: 1px solid #e2e8f0;
      color: #8190a0; font-size: 8.5px; text-align: center; }
    @media (max-width: 850px) {
      .sheet { width: 100%; min-height: 0; margin: 0 auto; padding: 20px; box-shadow: none; }
      .print-toolbar { padding: 12px 16px; }
      .print-toolbar .toolbar-text { display: none; }
    }
    @media print {
      html, body { background: white !important; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .print-toolbar { display: none !important; }
      .sheet { width: auto; min-height: 0; padding: 0; margin: 0; box-shadow: none; }
      .signatures, .document-footer { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <span class="toolbar-text">Review the report before printing or saving as PDF.</span>
    <div class="toolbar-actions">
      <button type="button" id="uv-close">Close</button>
      <button type="button" id="uv-print-now">Print Report</button>
    </div>
  </div>
  <main class="sheet">
    <header class="document-header">
      <div><div class="brand">Uni<span>VITA</span></div>
        <div class="subbrand">HCT ACADEMY · ADMINISTRATION PORTAL</div>
      </div>
      <div class="header-right">ATTENDANCE MANAGEMENT<br />
        Generated: ${escapeHtml(generatedAt)} (PHT)<br />
        ${filteredData.length} record${filteredData.length === 1 ? '' : 's'}
      </div>
    </header>
    <div class="document-title">
      <h1>${escapeHtml(heading.toUpperCase())}</h1>
      <div class="period">Reporting Period: ${escapeHtml(daily ? periodLabel : monthRange)}</div>
      ${visibleFilters ? `<div class="filters">${escapeHtml(visibleFilters)}</div>` : ''}
    </div>
    <section class="summary" aria-label="Report summary">
      ${metrics.map(([label, value]) => `<div class="metric"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`).join('')}
    </section>
    <h2 class="section-title">${daily ? 'Daily Attendance Records' : 'Monthly Employee Summary'}</h2>
    <table>
      <thead><tr>${columns.map(col => `<th>${escapeHtml(col)}</th>`).join('')}</tr></thead>
      <tbody>${rows || `<tr><td class="empty" colspan="${columns.length}">No matching records for this report.</td></tr>`}</tbody>
    </table>
    <p class="note">Attendance information is based on the selected report period and active filters. Shifts over eight hours do not automatically qualify as approved overtime. Records flagged for hours review must be verified before payroll processing.</p>
    <div class="signatures">
      <div class="signature">Prepared by / HR Personnel</div>
      <div class="signature">Date Generated: ${escapeHtml(generatedAt)} (PHT)</div>
    </div>
    <footer class="document-footer">UniVITA · HCT Academy · System-Generated Attendance Report</footer>
  </main>
</body></html>`;

    try {
      printWindow.document.open();
      printWindow.document.write(markup);
      printWindow.document.close();
      printWindow.document.getElementById('uv-print-now').addEventListener('click', () => {
        printWindow.focus();
        printWindow.print();
      });
      printWindow.document.getElementById('uv-close').addEventListener('click', () => {
        printWindow.close();
      });
      printWindow.focus();
    } catch (error) {
      console.error('Unable to prepare attendance report:', error);
      printWindow.close();
      toast.error('Unable to prepare the report.');
    }
  };


  return (
    <div className="att-container">
      <header className="att-header-row">
        <div className="att-page-heading">
          
          <p className="att-page-subtitle">Attendance records and recovery cases.</p>
        </div>
        <div className="att-header-actions">
          <button type="button" className="att-btn-neutral" onClick={retryFetch} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'att-spinning' : ''} /> Refresh
          </button>
          {attendanceTab === 'records' && <button type="button" className="att-btn-export" onClick={handlePrintReport} disabled={loading || !!fetchError}>
            <Printer size={16} /> Print Report
          </button>}
        </div>
      </header>

      <div className="att-main-tabs" role="tablist" aria-label="Attendance sections">
        <button type="button" id="att-tab-records" role="tab" aria-controls="att-panel-records"
          aria-selected={attendanceTab === 'records'} className={`att-main-tab ${attendanceTab === 'records' ? 'active' : ''}`}
          onClick={() => setAttendanceTab('records')}>
         Attendance Records
        </button>
        <button type="button" id="att-tab-recovery" role="tab" aria-controls="att-panel-recovery"
          aria-selected={attendanceTab === 'recovery'} className={`att-main-tab ${attendanceTab === 'recovery' ? 'active' : ''}`}
          onClick={() => setAttendanceTab('recovery')}>
           Attendance Recovery
        </button>

      </div>


      {attendanceTab === 'records' && <div id="att-panel-records" role="tabpanel" aria-labelledby="att-tab-records" className="att-tab-panel">
      <div className="att-stats-row" aria-label="Attendance metrics">
        {statCards.map((stat, idx) => {
          const Icon = metricIcons[idx];
          return (
            <section key={stat.label} className={`att-stat-card border-${stat.color}`}>
              <div className="att-stat-top"><span className="att-stat-label">{stat.label}</span><Icon size={17} aria-hidden="true" /></div>
              <p className="att-stat-value">{loading || fetchError ? '—' : stat.value}</p>

            </section>
          );
        })}
      </div>

      <p className="att-period-note">{view === 'daily' ? 'Long shifts are not approved overtime.' : 'Reported hours are not payroll-approved hours.'}</p>
      <section className="att-main-card" aria-label="Attendance records">
        <div className="att-controls">
          <div className="att-view-toggles" role="group" aria-label="Attendance report period">
            <button type="button" className={`att-btn-toggle ${view === 'daily' ? 'active' : ''}`} aria-pressed={view === 'daily'} onClick={() => setView('daily')}>Daily Records</button>
            <button type="button" className={`att-btn-toggle ${view === 'monthly' ? 'active' : ''}`} aria-pressed={view === 'monthly'} onClick={() => setView('monthly')}>Monthly Summary</button>
          </div>
          <div className="att-date-nav" aria-label="Select report date">
            <button type="button" className="att-nav-arrow" aria-label={view === 'daily' ? 'Previous day' : 'Previous month'} onClick={() => changeDate(-1)}><ChevronLeft size={17} /></button>
            <div className="att-current-date" role="button" tabIndex={0} onClick={openDatePicker}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDatePicker(); } }} title="Choose date">
              <CalendarDays size={16} /><span>{periodLabel}</span>
              <input type={view === 'daily' ? 'date' : 'month'} ref={dateInputRef} className="att-hidden-date-input"
                max={view === 'daily' ? toISODate(maxDaily) : toISOMonth(maxMonthly)}
                onChange={handleDateSelect} value={view === 'daily' ? toISODate(currentDate) : toISOMonth(currentDate)} tabIndex={-1} aria-label="Report date" />
            </div>
            <button type="button" className="att-nav-arrow" aria-label={view === 'daily' ? 'Next day' : 'Next month'} onClick={() => changeDate(1)} disabled={!canGoForward}><ChevronRight size={17} /></button>
          </div>
        </div>

        <div className="att-filter-bar">
          <div className="att-search"><Search size={16} className="att-search-icon" /><input type="search" placeholder="Search name or ID" maxLength={100}
            value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="att-input" aria-label="Search employee" /></div>
          {view === 'daily' && <select className="att-select" aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="All Status">All statuses</option><option value="Present">Present</option><option value="Late">Late</option>
            <option value="Absent">Absent</option><option value="Missing Clock-Out">Missing Clock-Out</option><option value="In Progress">In Progress</option><option value="Pending HR Review">Pending HR Review</option><option value="On Leave">On Leave</option><option value="Partial Leave">Partial Leave</option><option value="Scheduled">Scheduled</option><option value="No Schedule">No Schedule</option>
          </select>}
          <div className="att-filter-spacer" />
          <span className="att-filter-hint">{loading ? "Loading records…" : `Showing ${filteredData.length} of ${attendanceData.length} employees`}</span>
        </div>

        <div className="att-table-container">
          <table className="att-table">
            <thead>
              {view === 'daily' ? (
                <tr>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Clock In</th>
                  <th>Clock Out</th>
                  <th>Total Hours</th>
                  <th className="text-center">Action</th>
                </tr>
              ) : (
                <tr>
                  <th>Employee</th>
                  <th className="text-center">Scheduled Shifts</th>
                  <th className="text-center">Present</th>
                  <th className="text-center">Absent</th>
                  <th className="text-center">Late</th>
                  <th className="text-center">Reported Hours</th>
                  <th className="text-center">Action</th>
                </tr>
              )}
            </thead>
            <tbody>
              {loading ? (
                <TableSkeleton columns={colSpan} label="Loading attendance"/>
              ) : fetchError ? (
                <tr>
                  <td colSpan={colSpan} className="att-empty-cell">
                    <span className="text-rose-600">{fetchError}</span>{' '}
                    <button onClick={retryFetch} className="att-retry-btn">Retry</button>
                  </td>
                </tr>
              ) : (isFuture && view === 'daily') ? (
                <tr><td colSpan={colSpan} className="att-empty-cell">No records available for future dates.</td></tr>
              ) : filteredData.length === 0 ? (
                <tr><td colSpan={colSpan} className="att-empty-cell">No records found for this period.</td></tr>
              ) : (
                filteredData.map((row, idx) => (
                  <tr key={`${row.employee_id}-${idx}`}>
                    {view === 'daily' ? (
                      <>
                        <td>
                          <div className="att-emp-name">{row.full_name}</div>
                          <div className="att-emp-id">{row.employee_id}</div>
                        </td>
                        <td><span className={`att-status-badge ${row.status?.toLowerCase().replace(' ', '-')}`}>{row.status}</span>{hasApprovedPartialLeave(row) && <span className="att-leave-note">{leaveDurationLabel(row.leave_duration)} approved</span>}</td>
                        <td>{formatTo12Hour(row.time_in)}</td>
                        <td>{formatTo12Hour(row.time_out)}</td>
                        <td>{row.total_hours} hrs{hasStoredHoursDiscrepancy(row) && <span title="Recorded clock times differ, but stored hours are zero. Verify with HR before payroll use." style={{ display: 'block', color: '#b45309', fontSize: 11 }}>Review hours</span>}</td>
                        <td className="text-center">
                          <button
                            className="att-btn-view"
                            type="button" aria-label={`View attendance details for ${row.full_name || row.employee_id}`} title="View record"
                            onClick={() => handleViewDetails(row)}
                          >
                            View
                          </button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td>
                          <div className="att-emp-name">{row.full_name}</div>
                          <div className="att-emp-id">{row.employee_id}</div>
                        </td>
                        <td className="text-center font-medium">{row.total_working}</td>
                        <td className="text-center text-emerald font-semibold">{row.present_days}</td>
                        <td className="text-center text-rose font-semibold">{row.absent_days}</td>
                        <td className="text-center text-amber font-semibold">{row.late_days}</td>
                        <td className="text-center">{formatReportedHours(row.reported_hours)}</td>
                        <td className="text-center"><button type="button" className="att-btn-view" onClick={() => handleViewDetails(row)}>View</button></td>
                      </>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      </div>}

      {attendanceTab === 'recovery' && <div id="att-panel-recovery" role="tabpanel" aria-labelledby="att-tab-recovery" className="att-tab-panel">
      <section className="c13-monitor" aria-label="Attendance recovery monitoring">
        <div className="c13-monitor-heading">
          <div><p>Read-only recovery monitoring. Review requests in Employee Requests.</p></div>
        </div>
        <div className="att-controls c13-period-controls">
          <div className="att-view-toggles" role="group" aria-label="Recovery report period">
            <button type="button" className={`att-btn-toggle ${view === 'daily' ? 'active' : ''}`} aria-pressed={view === 'daily'} onClick={() => setView('daily')}>Daily Records</button>
            <button type="button" className={`att-btn-toggle ${view === 'monthly' ? 'active' : ''}`} aria-pressed={view === 'monthly'} onClick={() => setView('monthly')}>Monthly Summary</button>
          </div>
          <div className="att-date-nav" aria-label="Select recovery date">
            <button type="button" className="att-nav-arrow" aria-label={view === 'daily' ? 'Previous day' : 'Previous month'} onClick={() => changeDate(-1)}><ChevronLeft size={17} /></button>
            <div className="att-current-date" role="button" tabIndex={0} onClick={openDatePicker}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDatePicker(); } }} title="Choose date">
              <CalendarDays size={16} /><span>{periodLabel}</span>
              <input type={view === 'daily' ? 'date' : 'month'} ref={dateInputRef} className="att-hidden-date-input"
                max={view === 'daily' ? toISODate(maxDaily) : toISOMonth(maxMonthly)}
                onChange={handleDateSelect} value={view === 'daily' ? toISODate(currentDate) : toISOMonth(currentDate)} tabIndex={-1} aria-label="Recovery date" />
            </div>
            <button type="button" className="att-nav-arrow" aria-label={view === 'daily' ? 'Next day' : 'Next month'} onClick={() => changeDate(1)} disabled={!canGoForward}><ChevronRight size={17} /></button>
          </div>
        </div>
        <div className="c13-counter-row">
          <button type="button" className="c13-counter" onClick={() => c13OpenQueue('missing')}>
            <span>Missing Clock-Out</span><strong>{loading || c13QueueError ? "—" : c13Missing.length}</strong><small>View affected shifts</small>
          </button>
          <button type="button" className="c13-counter" onClick={() => c13OpenQueue('pending')}>
            <span>Pending HR Review</span><strong>{loading || c13QueueError ? "—" : c13Pending.length}</strong><small>View correction and appeal requests</small>
          </button>
        </div>
        {c13QueueError && <p role="alert" className="c13-note">{c13QueueError}</p>}
        <div className="c13-queue">
          <div className="c13-queue-top">
            <strong>Recovery Cases</strong><span className="att-recovery-count">{loading || c13QueueError ? '—' : `${c13Filtered.length} records`}</span>
            <input className="att-recovery-search" aria-label="Search recovery cases" placeholder="Search name or ID" value={recoverySearch} onChange={e => setRecoverySearch(e.target.value)}/>
            <select aria-label="Recovery queue filter" value={c13Filter} onChange={event => setC13Filter(event.target.value)}>
              <option value="open">Needs Attention</option><option value="missing">Missing Clock-Out</option>
              <option value="pending">Pending HR Review</option><option value="resolved">Resolved</option><option value="all">All Records</option>
            </select>
          </div>
          <div className="c13-queue-scroll"><table className="c13-table"><thead><tr><th>Employee</th><th className="c13-date-col">Date</th><th>Recovery Status</th><th>Action</th></tr></thead><tbody>
            {loading ? <tr><td colSpan="4">Loading recovery cases…</td></tr> : c13QueueError ? <tr><td colSpan="4">Unable to verify recovery cases for this period.</td></tr> : c13Filtered.length ? c13Filtered.map(row => <tr key={`c13-${row.schedule_id}`}>
              <td><strong>{row.full_name || row.employee_id}</strong><small>{row.employee_id}</small></td>
              <td className="c13-date-col">{formalDate(row.date)}</td>
              <td><span className="c13-state">{getHrRecoveryStateLabel(row).toLowerCase().replace(/^./, c => c.toUpperCase())}</span></td>
              
              <td><button className="att-btn-neutral" type="button" onClick={() => setRecoveryDetail(row)}>View</button></td>
            </tr>) : <tr><td colSpan="4">No matching recovery cases for this period.</td></tr>}
          </tbody></table></div>
          <p className="c13-note">No attendance recorded does not imply a pending request. Offline events appear after submission.</p>
        </div>
      </section>
      </div>}

      <div className="att-refine-drawer"><FormalModal show={showDetailModal} onClose={() => setShowDetailModal(false)} title={detailKind === 'monthly' ? 'Monthly Attendance Summary' : 'Attendance Details'} footer={<button type="button" className="btn-modal-cancel" onClick={() => setShowDetailModal(false)}>Close</button>}>
        {selectedRecord && (
          <div className="att-modal-wrapper">
            <div className="att-user-header">
              <div className="att-user-info">
                <div className="att-avatar">
                  {selectedRecord.full_name ? selectedRecord.full_name.charAt(0).toUpperCase() : 'E'}
                </div>
                <div className="att-user-meta">
                  <span className="att-user-name">{selectedRecord.full_name}</span>
                  <span className="att-user-id">{selectedRecord.employee_id}</span>
                </div>
              </div>
              {detailKind !== 'monthly' && <span className={`att-status-badge inline-flex ${selectedRecord.status?.toLowerCase().replace(' ', '-')}`}>{selectedRecord.status}</span>}
            </div>

            {detailKind === 'monthly' ? <><h3 className="att-section-title">Monthly Totals</h3><div className="att-detail-grid">{[['Period', periodLabel], ['Scheduled Shifts', selectedRecord.total_working], ['Present', selectedRecord.present_days], ['Absent', selectedRecord.absent_days], ['Late', selectedRecord.late_days], ['Shifts Over 8 Hours', selectedRecord.overtime_days], ['Reported Hours', formatReportedHours(selectedRecord.reported_hours)]].map(([label,value]) => <div className="att-detail-field" key={label}><span className="att-detail-label">{label}</span><span className="att-detail-value">{value ?? '—'}</span></div>)}</div><p className="att-refine-note">Recorded long shifts are not approved overtime.</p></> : <>
            <h3 className="att-section-title">Attendance Information</h3>
            <div className="att-detail-grid">
              <div className="att-detail-field"><span className="att-detail-label">Attendance Date</span><span className="att-detail-value">{formalDate(selectedRecord.attendance_date || toISODate(currentDate))}</span></div>
              <div className="att-detail-field">
                <span className="att-detail-label">Status</span>
                <span className="att-detail-value">{selectedRecord.status}</span>
                {selectedRecord.leave_duration && <span className="att-leave-note">Approved: {leaveDurationLabel(selectedRecord.leave_duration)}</span>}
              </div>
              <div className="att-detail-field">
                <span className="att-detail-label">Total Hours</span>
                <span className="att-detail-value">{selectedRecord.total_hours} hrs{hasStoredHoursDiscrepancy(selectedRecord) && <small style={{ display: 'block', color: '#b45309' }}>Stored hours need review; do not assume payable hours.</small>}</span>
              </div>
              <div className="att-detail-field">
                <span className="att-detail-label">Clock In</span>
                <span className="att-detail-value">{formatTo12Hour(selectedRecord.time_in)}</span>
              </div>
              <div className="att-detail-field">
                <span className="att-detail-label">Clock Out</span>
                <span className="att-detail-value">{formatTo12Hour(selectedRecord.time_out)}</span>
              </div>
            </div>
            <h3 className="att-section-title">Schedule and Location</h3>
            <div className="att-detail-grid">
              <div className="att-detail-field"><span className="att-detail-label">Scheduled Hours</span><span className="att-detail-value">{formatTo12Hour(selectedRecord.start_time)} – {formatTo12Hour(selectedRecord.end_time)}</span></div>
              <div className="att-detail-field"><span className="att-detail-label">Recorded Location</span><span className="att-detail-value">{selectedRecord.location && selectedRecord.location !== '--' ? selectedRecord.location : '—'}</span></div>
              <div className="att-detail-field"><span className="att-detail-label">Course</span><span className="att-detail-value">{selectedRecord.course || '—'}</span></div>
            </div>
            <h3 className="att-section-title">Location Evidence</h3>
            <div className="att-detail-grid">{[['Clock-in Coordinates', recordedCoordinates(selectedRecord.clock_in_latitude, selectedRecord.clock_in_longitude)], ['Clock-out Coordinates', recordedCoordinates(selectedRecord.clock_out_latitude, selectedRecord.clock_out_longitude)]].map(([label,value]) => <div className="att-detail-field" key={label}><span className="att-detail-label">{label}</span><span className="att-detail-value">{value}</span></div>)}</div>
            <h3 className="att-section-title">Attendance Evidence</h3>
            <div className="att-detail-grid">
              <div className="att-detail-field">
                <span className="att-detail-label">Clock-in Evidence</span>
                {selectedRecord.clock_in_selfie ? (
                  <button className="att-selfie-btn" type="button" onClick={() => setExpandedSelfie(selectedRecord.clock_in_selfie)}>
                    <Eye size={14} /> View Photo
                  </button>
                ) : (
                  <span className="att-detail-value text-gray">—</span>
                )}
              </div>
              <div className="att-detail-field">
                <span className="att-detail-label">Clock-out Evidence</span>
                {selectedRecord.clock_out_selfie ? (
                  <button className="att-selfie-btn" type="button" onClick={() => setExpandedSelfie(selectedRecord.clock_out_selfie)}>
                    <Eye size={14} /> View Photo
                  </button>
                ) : (
                  <span className="att-detail-value text-gray">—</span>
                )}
              </div>
            </div>
            <h3 className="att-section-title">Recovery Status</h3>
            <div className="att-refine-note">{c13QueueError ? 'Recovery status unavailable.' : (() => { const match = c13Queue.find(r => String(r.schedule_id) === String(selectedRecord.schedule_id)); return match ? getHrRecoveryGuidance(match) : 'No matching recovery record in this period.'; })()} Review submitted requests in Employee Requests.</div>
            </>}
          </div>
        )}
      </FormalModal></div>

      <div className="att-refine-drawer"><FormalModal show={Boolean(recoveryDetail)} onClose={() => setRecoveryDetail(null)} title="Recovery Details" footer={<><button type="button" className="btn-modal-cancel" onClick={() => setRecoveryDetail(null)}>Close</button><button type="button" className="btn-modal-submit" onClick={() => { c13Focus(recoveryDetail); setRecoveryDetail(null); }}>View Attendance</button></>}>{recoveryDetail && <div className="att-modal-wrapper"><div className="att-detail-grid">{[['Employee', recoveryDetail.full_name || recoveryDetail.employee_id], ['Employee ID', recoveryDetail.employee_id], ['Attendance Date', formalDate(recoveryDetail.date)], ['Recovery Status', getHrRecoveryStateLabel(recoveryDetail).toLowerCase().replace(/^./, c => c.toUpperCase())]].map(([label,value]) => <div key={label} className="att-detail-field"><span className="att-detail-label">{label}</span><span className="att-detail-value">{value || '—'}</span></div>)}</div><h3 className="att-section-title">Recovery Information</h3><p className="att-refine-note">{getHrRecoveryGuidance(recoveryDetail)}</p></div>}</FormalModal></div>

      {expandedSelfie && (
        <div
          className="att-selfie-overlay" role="presentation"
          onClick={() => setExpandedSelfie(null)}
        >
          <div className="att-selfie-modal" onClick={(e) => e.stopPropagation()}>
            <button className="att-selfie-close" type="button" aria-label="Close photo" onClick={() => setExpandedSelfie(null)}>
              <X size={20} />
            </button>
            <img src={`${STATIC_BASE}${expandedSelfie}`} alt="Attendance selfie" className="att-selfie-img" />
            <button className="att-selfie-fullscreen" type="button" onClick={() => window.open(`${STATIC_BASE}${expandedSelfie}`, '_blank')}>
              <Maximize2 size={16} /> Open Fullscreen
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Attendance;