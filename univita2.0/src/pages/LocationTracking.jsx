import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import {
  RefreshCw, History, AlertTriangle,
  Search, X, ChevronLeft, ChevronRight,
} from 'lucide-react';
import FormalModal from '../components/FormalModal';
import { MapContainer, TileLayer, CircleMarker } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { API_BASE } from '../api';
import './LocationTracking.css';
import './LocationTrackingRefinement.css';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` },
});

const PAGE_SIZE = 25;
const TIMELINE_PAGE_SIZE = 50;
const GPS_DISPLAY_GRACE_MS = 180_000;

const getLocationAlertMeta = (alert) => {
  if (alert?.category && alert?.severity) {
    return {
      category: alert.category,
      severity: alert.severity
    };
  }

  const message = String(
    alert?.alert_message || ''
  ).trim().toLowerCase();

  if (message === 'gps turned on' || message === 'location signal restored' ||
      message === 'location permission restored (reported by device)') {
    return {
      category: 'GPS Status',
      severity: 'information'
    };
  }

  if (
    message === 'gps turned off' ||
    message === 'location signal lost' ||
    message === 'location permission disabled (reported by device)' ||
    message === 'location services disabled (reported by device)'
  ) {
    return {
      category: 'GPS Status',
      severity: 'warning'
    };
  }

  if (
    message === 'entered campus perimeter' ||
    message === 'entered campus'
  ) {
    return {
      category: 'Geofence',
      severity: 'information'
    };
  }

  if (message === 'went outside campus perimeter') {
    return {
      category: 'Geofence',
      severity: 'warning'
    };
  }

  return {
    category: 'Other',
    severity: 'information'
  };
};

const severityLabel = {
  information: 'Information',
  warning: 'Warning',
  requires_review: 'Requires Review'
};


const toLocalISODate = (d = new Date()) =>
  d.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

const parseVisitorTimestamp = (value) => {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const input = String(value).trim();
  let normalized = input;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(input)) {
    normalized = input.replace(' ', 'T') + '+08:00';
  }
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatPHT = (dateStr) => {
  const date = parseVisitorTimestamp(dateStr);
  return date ? date.toLocaleString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : '—';
};

const formatTimePHT = (val) => {
  if (val == null || val === '') return '—';
  const s = String(val).trim();
  // SQL TIME is a local clock reading, not a UTC instant.
  if (/^\d{2}:\d{2}(?::\d{2})?$/.test(s)) {
    const [h, m, sec = 0] = s.split(':').map(Number);
    if (h > 23 || m > 59 || sec > 59) return '—';
    const date = new Date(Date.UTC(2020, 0, 1, h, m, sec));
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'UTC',
    });
  }
  const date = parseVisitorTimestamp(val);
  return date ? date.toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Manila',
  }) : '—';
};

const parseDateInput = (value) => {
  if (!value) return null;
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

const isAbortError = (err, signal) =>
  axios.isCancel?.(err) ||
  err?.code === 'ERR_CANCELED' ||
  err?.name === 'CanceledError' ||
  signal?.aborted;

const useDebouncedValue = (value, delay = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
};

const Pagination = ({ page, totalPages, onChange, label }) => {
  if (totalPages <= 1) return null;
  return (
    <div
      role="navigation"
      aria-label={label || 'Pagination'}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, padding: '12px 0' }}
    >
      <button
        type="button"
        className="btn-lt-outline"
        onClick={() => onChange(Math.max(1, page - 1))}
        disabled={page <= 1}
        aria-label="Previous page"
        style={{ padding: '6px 10px', opacity: page <= 1 ? 0.5 : 1 }}
      >
        <ChevronLeft size={16} />
      </button>
      <span style={{ fontSize: 13, color: "var(--uvx-muted)", fontWeight: 500 }}>
        Page {page} of {totalPages}
      </span>
      <button
        type="button"
        className="btn-lt-outline"
        onClick={() => onChange(Math.min(totalPages, page + 1))}
        disabled={page >= totalPages}
        aria-label="Next page"
        style={{ padding: '6px 10px', opacity: page >= totalPages ? 0.5 : 1 }}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
};

const LocationTracking = () => {
  const [instructors, setInstructors] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedDate, setSelectedDate] = useState(toLocalISODate());

  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyDate, setHistoryDate] = useState(toLocalISODate());
  const [alertHistory, setAlertHistory] = useState([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [alertDetail, setAlertDetail] = useState(null);
  const [detailTab, setDetailTab] = useState('overview');
  const [showReadingMap, setShowReadingMap] = useState(false);
  const [timelineError, setTimelineError] = useState('');

const [alertCategoryFilter, setAlertCategoryFilter] =
  useState('all');

const filteredAlertHistory = useMemo(() => {
  const q = historySearch.trim().toLowerCase();
  return alertHistory.filter(alert =>
    (alertCategoryFilter === 'all' || getLocationAlertMeta(alert).category === alertCategoryFilter) &&
    [alert.full_name, alert.employee_id, alert.alert_message].some(v => String(v ?? '').toLowerCase().includes(q))
  );
}, [alertHistory, alertCategoryFilter, historySearch]);

  const [historyLoading, setHistoryLoading] = useState(false);

  const [showTimelineModal, setShowTimelineModal] = useState(false);
  const [selectedInstructor, setSelectedInstructor] = useState(null);
  const [timelineData, setTimelineData] = useState({ timeline: [], alerts: [], start_time: null, end_time: null });
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelinePage, setTimelinePage] = useState(1);

  const [wsReconnectTrigger, setWsReconnectTrigger] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const debouncedSearch = useDebouncedValue(searchQuery.trim(), 300);

  const [suspiciousEvents, setSuspiciousEvents] = useState([]);
  const [showSuspiciousModal, setShowSuspiciousModal] = useState(false);
  const [suspiciousFilter, setSuspiciousFilter] = useState(null);

  const suspiciousByEmployee = useMemo(() => {
    const map = {};
    suspiciousEvents.forEach((ev) => {
      map[ev.employee_id] = (map[ev.employee_id] || 0) + 1;
    });
    return map;
  }, [suspiciousEvents]);

  const selectedDateRef = useRef(selectedDate);
  useEffect(() => { selectedDateRef.current = selectedDate; }, [selectedDate]);

  const formatTo12Hour = (timeString) => {
    if (!timeString || timeString === '00:00:00') return 'N/A';
    const [hours, minutes] = timeString.split(':');
    const h = parseInt(hours, 10);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const displayHours = h % 12 || 12;
    return `${displayHours}:${minutes} ${ampm}`;
  };

  const fetchSequence = useRef(0);
  const fetchData = useCallback(async (date = selectedDate, signal, quiet = false) => {
    const requestId = ++fetchSequence.current;
    if (!quiet) { setLoading(true); setError(''); }
    try {
      const [statusRes, alertsRes, suspiciousRes] = await Promise.all([
        axios.get(`${API_BASE}/location-tracking/status?date=${date}`, { ...getAuthHeaders(), signal }),
        axios.get(`${API_BASE}/location-tracking/alerts?date=${date}`, { ...getAuthHeaders(), signal }),
        axios.get(`${API_BASE}/location-tracking/suspicious?date=${date}`, { ...getAuthHeaders(), signal }),
      ]);
      if (signal?.aborted || requestId !== fetchSequence.current || date !== selectedDateRef.current) return;
      setError('');
      setInstructors(Array.isArray(statusRes.data) ? statusRes.data : []);
      setAlerts(Array.isArray(alertsRes.data) ? alertsRes.data : []);
      setSuspiciousEvents(Array.isArray(suspiciousRes.data) ? suspiciousRes.data : []);
      setLastSyncedAt(Date.now());
    } catch (err) {
      if (isAbortError(err, signal) || requestId !== fetchSequence.current || date !== selectedDateRef.current) return;
      console.error('fetchData error:', err);
      if (quiet) return; // Keep last known data and last successful sync time.
      setInstructors([]);
      setAlerts([]);
      setSuspiciousEvents([]);
      setError('Failed to load tracking data.');
      toast.error('Failed to load tracking data.');
    } finally {
      if (!signal?.aborted && requestId === fetchSequence.current) setLoading(false);
    }
  }, [selectedDate]);

  const fetchSuspiciousRef = useRef(null);
  useEffect(() => {
    fetchSuspiciousRef.current = async (date) => {
      try {
        const res = await axios.get(`${API_BASE}/location-tracking/suspicious?date=${date}`, getAuthHeaders());
        if (date === selectedDateRef.current) setSuspiciousEvents(Array.isArray(res.data) ? res.data : []);
      } catch (err) {
        console.warn('Suspicious refetch failed:', err?.message);
      }
    };
  }, []);

  const fetchDataRef = useRef(fetchData);
  useEffect(() => { fetchDataRef.current = fetchData; }, [fetchData]);

  // Poll today's data when push delivery is interrupted; do not flash the table.
  useEffect(() => {
    if (selectedDate !== toLocalISODate()) return undefined;
    let pending = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (pending || document.visibilityState === 'hidden' ||
          selectedDateRef.current !== toLocalISODate()) return;
      pending = true;
      try { await fetchDataRef.current(selectedDate, controller.signal, true); }
      finally { pending = false; }
    };
    const timer = setInterval(refresh, 20000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      controller.abort();
    };
  }, [selectedDate]);

  const fetchAlertHistory = useCallback(async (date, signal) => {
    setHistoryLoading(true);
    setHistoryError('');
    setAlertDetail(null);
    try {
      const res = await axios.get(`${API_BASE}/location-tracking/alerts?date=${date}`, { ...getAuthHeaders(), signal });
      if (signal?.aborted) return;
      setAlertHistory(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      if (isAbortError(err, signal)) return;
      console.error('fetchAlertHistory error:', err);
      setAlertHistory([]);
      setHistoryError('Unable to load alert history.');
      toast.error('Failed to load alert history');
    } finally {
      if (!signal?.aborted) setHistoryLoading(false);
    }
  }, []);

  const openTimelineModal = useCallback(async (inst, signal) => {
    setSelectedInstructor(inst);
    setDetailTab('overview');
    setShowReadingMap(false);
    setTimelineError('');
    setShowTimelineModal(true);
    setTimelinePage(1);
    setTimelineLoading(true);
    setTimelineData({ timeline: [], alerts: [], start_time: null, end_time: null });
    try {
      const res = await axios.get(
        `${API_BASE}/location-tracking/instructor-timeline/${encodeURIComponent(inst.employee_id)}` +
          `?date=${encodeURIComponent(selectedDate)}` +
          (inst.schedule_id ? `&schedule_id=${encodeURIComponent(inst.schedule_id)}` : ''),
        { ...getAuthHeaders(), signal }
      );
      if (signal?.aborted) return;
      const payload = res.data || {};
      setTimelineData({
        timeline: Array.isArray(payload.timeline) ? payload.timeline : [],
        alerts: Array.isArray(payload.alerts) ? payload.alerts : [],
        start_time: payload.start_time || null,
        end_time: payload.end_time || null,
      });
    } catch (err) {
      if (isAbortError(err, signal)) return;
      console.error('openTimelineModal error:', err);
      setTimelineError('Unable to load location timeline.');
      toast.error('Failed to load timeline data');
    } finally {
      if (!signal?.aborted) setTimelineLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    const controller = new AbortController();
    fetchData(selectedDate, controller.signal);
    return () => controller.abort();
  }, [selectedDate, fetchData]);

  useEffect(() => {
    let ws;
    let reconnectTimer;
    let suspiciousTimer;
    let statusRefreshTimer;
    const getWsUrl = () => {
      try {
        if (API_BASE.startsWith('http')) {
          const url = new URL(API_BASE);
          const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
          return `${wsProtocol}//${url.host}?token=${localStorage.getItem('auth_token')}`;
        }
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const host = window.location.hostname === 'localhost' ? 'localhost:5000' : window.location.host;
        return `${protocol}//${host}?token=${localStorage.getItem('auth_token')}`;
      } catch {
        return null;
      }
    };

    const wsUrl = getWsUrl();
    if (!wsUrl) return undefined;

    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        if (selectedDateRef.current === toLocalISODate()) fetchDataRef.current(toLocalISODate());
      };
      ws.onmessage = (event) => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (!data || typeof data !== 'object') return;

        const today = toLocalISODate();
        if (selectedDateRef.current !== today) return;

        if (data.type === 'instructor_status_update') {
          // Always request complete, schedule-specific status rows. A lightweight
          // push may omit attendance data or refer to another same-day shift.
          clearTimeout(statusRefreshTimer);
          statusRefreshTimer = setTimeout(() => {
            if (selectedDateRef.current === today) fetchDataRef.current(today, undefined, true);
          }, 350);
        } else if (data.type === 'new_alert') {
          clearTimeout(statusRefreshTimer);
          statusRefreshTimer = setTimeout(() => {
            if (selectedDateRef.current === today) fetchDataRef.current(today, undefined, true);
          }, 350);
        } else if (data.type === 'suspicious_location') {
          const ev = data.event || {};
          const name = ev.full_name || ev.employee_id || 'Unknown';
          const reason = ev.flags?.[0]?.reason || 'Suspicious location';
          const detail = ev.flags?.[0]?.detail || '';

          toast.warn(
  `Suspicious location requires review: ${name} — ${reason}` + (detail ? ` (${detail})` : ''),
  { toastId: 'suspicious-loc' }  
);

          // 400ms delay lets the server's audit_logs INSERT commit before we refetch.
          const isSevere = ev.flags?.some(f =>
            f.reason === 'Impossible travel speed' &&
            Number(f.speed_kmh) >= 1500
          );

          clearTimeout(suspiciousTimer);
          suspiciousTimer = setTimeout(() => {
            if (selectedDateRef.current !== today) return;
            fetchSuspiciousRef.current?.(today);
            if (isSevere) fetchDataRef.current(today, undefined, true);
          }, 400);
        }
      };

      ws.onerror = () => {
        console.warn('WebSocket error encountered.');
      };

      ws.onclose = () => {
        console.log('WebSocket disconnected. Reconnecting in 5s...');
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          setWsReconnectTrigger(prev => prev + 1);
        }, 5000);
      };
    } catch (err) {
      console.error('WebSocket Error:', err);
    }

    return () => {
      clearTimeout(reconnectTimer);
      clearTimeout(suspiciousTimer);
      clearTimeout(statusRefreshTimer);
      if (ws) {
        ws.onclose = null;
        ws.onmessage = null;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          try { ws.close(); } catch { /* noop */ }
        }
      }
    };
  }, [wsReconnectTrigger]);

  useEffect(() => {
    if (!showHistoryModal) return undefined;
    const controller = new AbortController();
    fetchAlertHistory(historyDate, controller.signal);
    return () => controller.abort();
  }, [showHistoryModal, historyDate, fetchAlertHistory]);

  useEffect(() => { setCurrentPage(1); }, [debouncedSearch, selectedDate]);

  const filteredInstructors = useMemo(() => {
    const q = debouncedSearch.toLowerCase();
    if (!q) return instructors;
    return instructors.filter(inst =>
      [inst.full_name, inst.employee_id, inst.schedule_course, inst.schedule_place]
        .some(value => String(value ?? '').toLowerCase().includes(q))
    );
  }, [instructors, debouncedSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredInstructors.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageRows = filteredInstructors.slice(pageStart, pageStart + PAGE_SIZE);

  // Location Events shows all recorded events on the selected date,
  // not a subset inferred from attendance-status text.
  const locationEventCount = alerts.length;

  const todayStr = toLocalISODate();
  const isToday = selectedDate === todayStr;

  const toTimestamp = useCallback((timeStr) => {
    const date = parseVisitorTimestamp(timeStr);
    return date ? date.getTime() : NaN;
  }, []);

  const unifiedEvents = useMemo(() => {
    // An assigned shift is not proof that attendance began.
    // Do not show GPS or geofence telemetry before a recorded clock-in.
    const clockedIn = selectedInstructor?.time_in != null &&
      selectedInstructor.time_in !== '--:--' &&
      selectedInstructor.time_in !== '00:00:00';
    if (!clockedIn) return [];

    const events = [];
    const timeline = timelineData.timeline || [];

    // API provides schedule-related telemetry. Do not suppress short or
    // overnight events again with local clock-only comparisons.
    const validTimeline = timeline;

    if (validTimeline.length > 0) {
      let currentSegment = {
        location_enabled: validTimeline[0].location_enabled,
        is_inside_campus: validTimeline[0].is_inside_campus,
        location_name: validTimeline[0].location_name,
        startTime: validTimeline[0].ping_time,
        endTime: validTimeline[0].ping_time,
      };

      const segments = [];

      for (let i = 1; i < validTimeline.length; i++) {
        const curr = validTimeline[i];
        if (
          currentSegment.location_enabled === curr.location_enabled &&
          currentSegment.is_inside_campus === curr.is_inside_campus &&
          currentSegment.location_name === curr.location_name
        ) {
          currentSegment.endTime = curr.ping_time;
        } else {
          segments.push(currentSegment);
          currentSegment = {
            location_enabled: curr.location_enabled,
            is_inside_campus: curr.is_inside_campus,
            location_name: curr.location_name,
            startTime: curr.ping_time,
            endTime: curr.ping_time,
          };
        }
      }
      segments.push(currentSegment);

      // Preserve even brief transitions; the visual timeline must not hide evidence.
      const stableSegments = segments;

      stableSegments.forEach(seg => {
        events.push({
          time: seg.startTime,
                     type: 'GPS Reading',
           severity: seg.location_enabled ? 'information' : 'warning',
           classification: 'Observation',
           detail: seg.location_enabled
             ? 'Device location reading received.'
             : (seg.location_name === 'Location Disabled'
               ? 'Device reported that location services were disabled.'
               : 'Device reported that GPS tracking was unavailable.'),
        });
        if (seg.location_enabled) {
          events.push({
            time: seg.startTime,
                         type: 'Geofence Reading',
             severity: seg.is_inside_campus ? 'information' : 'warning',
             classification: 'Observation',
             detail: seg.is_inside_campus
               ? `Device position recorded within the perimeter${seg.location_name ? ` (${seg.location_name})` : ''}.`
               : `Device position recorded outside the perimeter${seg.location_name ? ` (${seg.location_name})` : ''}.`,
          });
        }
      });
    }

    (timelineData.alerts || []).forEach(alert => {
      const meta = getLocationAlertMeta(alert);
      events.push({
        time: alert.created_at,
                 type: meta.category,
         severity: meta.severity,
         classification: meta.severity === 'requires_review'
           ? 'Review Required'
           : meta.severity === 'warning' ? 'Warning' : 'System Notice',
         detail: alert.alert_message || 'Location event',
      });
    });

    events.sort((a, b) => toTimestamp(a.time) - toTimestamp(b.time));
    return events;
  }, [timelineData, toTimestamp, selectedInstructor]);

  const totalTimelinePages = Math.max(1, Math.ceil(unifiedEvents.length / TIMELINE_PAGE_SIZE));
  const safeTimelinePage = Math.min(timelinePage, totalTimelinePages);
  useEffect(() => {
    if (timelinePage > totalTimelinePages) setTimelinePage(totalTimelinePages);
  }, [timelinePage, totalTimelinePages]);

  const timelinePageEvents = useMemo(() => {
    const start = (safeTimelinePage - 1) * TIMELINE_PAGE_SIZE;
    return unifiedEvents.slice(start, start + TIMELINE_PAGE_SIZE);
  }, [unifiedEvents, safeTimelinePage]);

  const renderEventTime = (time) => {
    const ts = toTimestamp(time);
    if (!Number.isFinite(ts)) return String(time ?? '—');
    return new Date(ts).toLocaleTimeString('en-US', {
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Manila',
    });
  };

  const handleSelectedDateChange = (e) => {
    const v = e.target.value;
    const parsed = parseDateInput(v);
    if (!parsed) return;
    if (v > todayStr) { toast.info('Future dates are not available.'); return; }
    setSelectedDate(v);
  };

  const handleHistoryDateChange = (e) => {
    const v = e.target.value;
    const parsed = parseDateInput(v);
    if (!parsed) return;
    if (v > todayStr) { toast.info('Future dates are not available.'); return; }
    setHistoryDate(v);
  };

  const closeTimelineModal = () => {
    setShowTimelineModal(false);
    setSelectedInstructor(null);
    setTimelinePage(1);
  };

  const displayShift = (inst) => {
                      const attStatus = inst.attendance_status || 'Unknown';
                      const normalizedAttendance = String(attStatus).trim().toLowerCase();
                      const isMissed = normalizedAttendance.includes('miss') || normalizedAttendance.includes('absent');
                      const attendanceLabel = isMissed ? 'Missed shift'
                        : normalizedAttendance.includes('not clocked in') ? 'Not clocked in'
                        : normalizedAttendance === 'scheduled' ? 'Scheduled'
                        : normalizedAttendance.includes('late') ? 'Late'
                        : normalizedAttendance.includes('present') ? 'Present'
                        : normalizedAttendance.includes('completed') ? 'Completed'
                        : normalizedAttendance.includes('leave') ? 'On leave'
                        : attStatus === 'Unknown' ? 'Not recorded'
                        : String(attStatus).replace(/[_-]+/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
                      const attendanceTone = isMissed ? 'negative'
                        : normalizedAttendance.includes('late') || normalizedAttendance.includes('not clocked in') ? 'caution'
                        : normalizedAttendance.includes('present') || normalizedAttendance.includes('completed') ? 'positive'
                        : 'neutral';

                      const gpsLastPing = inst.last_ping_time
                        ? toTimestamp(inst.last_ping_time)
                        : null;
                      const gpsIsStale =
                        (gpsLastPing === null || !Number.isFinite(gpsLastPing) ||
                          nowMs - gpsLastPing > GPS_DISPLAY_GRACE_MS ||
                          gpsLastPing - nowMs > 10000);

                      const hasOpenAttendance = inst.time_in != null && inst.time_in !== '--:--'
                        && (inst.time_out == null || inst.time_out === '--:--');
                      const reportedGps = String(inst.gps_status || '');
                       const isExplicitlyDisabled = reportedGps === 'Location Disabled' ||
                         inst.last_position_name === 'Location Disabled';
                       const trackingLabel = !isToday ? 'HISTORICAL'
                         : !hasOpenAttendance ? 'INACTIVE'
                         : isExplicitlyDisabled && reportedGps !== 'GPS OFF' ? 'LOCATION DISABLED'
                         : reportedGps === 'GPS OFF' ? 'INACTIVE'
                         : reportedGps === 'GPS Disabled' ? 'GPS DISABLED'
                         : reportedGps === 'Signal Lost' || (gpsIsStale && gpsLastPing !== null) ? 'SIGNAL LOST'
                         : gpsIsStale ? 'NO SIGNAL'
                         : reportedGps === 'GPS ON' ? 'ON' : 'NO SIGNAL';
                       const displayGpsOn = trackingLabel === 'ON';
                       const displayLocation = displayGpsOn && inst.last_is_inside != null ? Number(inst.last_is_inside) : null;

                      const gpsLabel = !isToday ? 'Historical'
                        : !hasOpenAttendance ? 'Not tracking'
                        : trackingLabel === 'ON' ? 'Available'
                        : trackingLabel === 'LOCATION DISABLED' ? 'Location disabled'
                        : trackingLabel === 'GPS DISABLED' ? 'GPS disabled'
                        : trackingLabel === 'SIGNAL LOST' ? 'Signal lost'
                        : trackingLabel === 'NO SIGNAL' ? 'No signal'
                        : 'Inactive';
                      const gpsTone = !isToday || !hasOpenAttendance ? 'neutral'
                        : trackingLabel === 'ON' ? 'positive'
                        : ['LOCATION DISABLED', 'GPS DISABLED', 'SIGNAL LOST', 'NO SIGNAL'].includes(trackingLabel) ? 'caution'
                        : 'neutral';
                      const locationLabel = !displayGpsOn || displayLocation === null ? 'Unavailable'
                        : displayLocation === 1 ? 'Within geofence' : 'Outside geofence';
                      const locationTone = !displayGpsOn || displayLocation === null ? 'neutral'
                        : displayLocation === 1 ? 'positive' : 'negative';

    return { attendanceLabel, attendanceTone, gpsLabel, gpsTone, locationLabel, locationTone, trackingLabel, displayGpsOn, displayLocation, isMissed };
  };
  const detailInstructor = selectedInstructor && (instructors.find(i => i.employee_id === selectedInstructor.employee_id && i.schedule_id === selectedInstructor.schedule_id) || selectedInstructor);
  const detailStatus = detailInstructor ? displayShift(detailInstructor) : null;
  // Only use actual, enabled observations returned for the selected shift.
  const lastValidReading = [...timelineData.timeline].reverse().find(row => {
    if (Number(row.location_enabled) !== 1 || row.latitude == null || row.longitude == null || String(row.latitude).trim() === '' || String(row.longitude).trim() === '') return false;
    const lat=Number(row.latitude), lon=Number(row.longitude);
    return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180 && (lat!==0 || lon!==0);
  });
  const mapPoint = lastValidReading ? [Number(lastValidReading.latitude), Number(lastValidReading.longitude)] : null;
  return (
    <div className="lt-container">
      <div className="lt-header-row">
        <div className="lt-title-group">
          <div>
            <p className="lt-page-subtitle">Shift location monitoring.
                {lastSyncedAt && ` Last synchronized: ${new Date(lastSyncedAt).toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true })}.`}
              </p>
          </div>
        </div>
        <div className="lt-header-actions">
          {(loading || error) && <input className="lt-date-input" type="date" value={selectedDate} max={todayStr} onChange={handleSelectedDateChange} aria-label="Tracking date"/>}
          <button className="btn-lt-outline" onClick={() => { setHistoryDate(selectedDate); setAlertDetail(null); setShowHistoryModal(true); }}>
            <History size={16} /> <span>Alert History</span>
          </button>
          <button
            className="btn-lt-primary"
            onClick={() => fetchData(selectedDate)}
            disabled={loading}
            aria-busy={loading}
          >
            <RefreshCw size={16} /> <span>Sync Data</span>
          </button>
        </div>
      </div>



      {loading ? (
        <div className="lt-loading-state" aria-live="polite">Gathering location telemetry...</div>
      ) : error ? (
        <div className="lt-loading-state" role="alert">
          <span style={{ color: "var(--uvx-danger)" }}>{error}</span>{' '}
          <button
            type="button"
            onClick={() => fetchData(selectedDate)}
            style={{
              marginLeft: 8, padding: '6px 12px', borderRadius: 6,
              border: "1px solid var(--uvx-accent)", background: "var(--uvx-surface)",
              color: "var(--uvx-accent)", cursor: 'pointer', fontSize: 13, fontWeight: 600,
            }}
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="lt-stats-grid">
            <div className="lt-stat-card">
              
              <div className="stat-info">
                <span className="stat-label">Active Shifts</span>
                <span className="stat-value">{isToday ? instructors.filter(i => i.time_in != null && i.time_in !== '--:--' && (i.time_out == null || i.time_out === '--:--')).length : '—'}</span>
              </div>
            </div>

            <div className="lt-stat-card">
              
              <div className="stat-info">
                <span className="stat-label">Within Geofence</span>
                <span className="stat-value">
                  {isToday ? instructors.filter(i => {
                    const ping = toTimestamp(i.last_ping_time);
                    return i.time_in != null && i.time_in !== '--:--'
                      && (i.time_out == null || i.time_out === '--:--')
                      && Number(i.last_is_inside) === 1 && i.gps_status === 'GPS ON'
                      && Number.isFinite(ping) && nowMs - ping <= GPS_DISPLAY_GRACE_MS
                      && ping - nowMs <= 10000;
                  }).length : '—'}
                </span>
              </div>
            </div>

            <div className="lt-stat-card">
              
              <div className="stat-info">
                <span className="stat-label">
                  Location Events
                </span>
                <span className="stat-value">{locationEventCount}</span>
              </div>
            </div>

            <div
              className="lt-stat-card lt-stat-action"
              role="button"
              tabIndex={0}
              aria-label={`View ${suspiciousEvents.length} flagged location events`}
              onClick={() => { setSuspiciousFilter(null); setShowSuspiciousModal(true); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSuspiciousFilter(null);
                  setShowSuspiciousModal(true);
                }
              }}
              style={{ cursor: 'pointer' }}
            >
              
              <div className="stat-info">
                <span className="stat-label">
                  Flagged Events
                </span>
                <span className="stat-value">{suspiciousEvents.length}</span>
              </div>
            </div>
          </div>

          <div className="lt-table-card">
            <div className="uv-location-toolbar">
<div className="lt-table-heading"><span>{filteredInstructors.length} records</span></div>
      <div className="lt-search-card">
        <div className="lt-search-input-group">
          <Search size={18} className="text-muted" />
          <input
            type="text"
            placeholder="Search name, ID or course"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="lt-clean-input"
            maxLength={100}
            aria-label="Search instructors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex' }}
            >
              <X size={16} className="text-muted" />
            </button>
          )}
        </div>
          <input
            type="date"
            value={selectedDate}
            max={todayStr}
            onChange={handleSelectedDateChange}
            className="lt-date-input"
            aria-label="Tracking date"
          />
      </div>
</div>
            <div className="lt-table-wrapper">
              <table className="lt-table">
                <thead>
                  <tr>
                    <th>Instructor</th>
                    <th>Assignment</th>
                    <th className="lt-table-status-head">Attendance</th>
                    <th className="lt-table-status-head">GPS Status</th>
                    <th className="lt-table-status-head">Location Status</th>
                    <th className="text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInstructors.length === 0 ? (
                    <tr className="lt-empty-row">
                      <td colSpan="6">No matching shift records.</td>
                    </tr>
                  ) : (
                    pageRows.map(inst => {
                      const { attendanceLabel, attendanceTone, gpsLabel, gpsTone, locationLabel, locationTone, trackingLabel, displayGpsOn, displayLocation, isMissed } = displayShift(inst);
                      const hasClockedIn =
                        inst.time_in !== null &&
                        inst.time_in !== '--:--' &&
                        inst.time_in !== undefined;

                      const shiftIsOpen = inst.time_out === null || inst.time_out === '--:--';

                      const isAlert =
                        isToday &&
                        !isMissed &&
                        hasClockedIn &&
                        shiftIsOpen &&
                        (
                          trackingLabel === 'LOCATION DISABLED' ||
                          (displayGpsOn && displayLocation === 0)
                        );

                      return (
                        <tr key={`${inst.employee_id}-${inst.schedule_id || 'unassigned'}`} className={isAlert ? 'lt-alert-row' : ''}>
                          <td>
                            <div className="lt-emp-name">
                              {inst.full_name}
                              {suspiciousByEmployee[inst.employee_id] > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSuspiciousFilter(inst.employee_id);
                                    setShowSuspiciousModal(true);
                                  }}
                                  title={`${suspiciousByEmployee[inst.employee_id]} flagged event(s)`}
                                  style={{
                                    background: 'none', border: 'none', padding: 0, marginLeft: 6,
                                    cursor: 'pointer', display: 'inline-flex', verticalAlign: 'middle'
                                  }}
                                  aria-label={`View flagged events for ${inst.full_name || inst.employee_id}`}
                                >
                                  <AlertTriangle size={14} color="#DC2626" />
                                </button>
                              )}
                            </div>
                            <div className="lt-emp-id">{inst.employee_id}</div>
                          </td>

                          <td>
                            {(inst.schedule_course || inst.schedule_place) ? (
                              <div className="lt-assignment">
                                <span className="lt-course">{inst.schedule_place || inst.schedule_course}</span>
                                {inst.schedule_place && inst.schedule_course && <span className="lt-time">{inst.schedule_course}</span>}
                                <span className="lt-time">
                                  {formatTo12Hour(inst.start_time)} – {formatTo12Hour(inst.end_time)}
                                </span>
                              </div>
                            ) : (
                              <span className="lt-no-shift">No active shift</span>
                            )}
                          </td>

                          <td className="lt-table-status-cell">
                            <span className={`lt-state-text ${attendanceTone}`}>
                              <span className="lt-state-dot" aria-hidden="true" />
                              {attendanceLabel}
                            </span>
                          </td>

                          <td className="lt-table-status-cell">
                            <span className={`lt-state-text ${gpsTone}`}>
                              <span className="lt-state-dot" aria-hidden="true" />
                              {gpsLabel}
                            </span>
                          </td>

                          <td className="lt-table-status-cell">
                            <span className={`lt-state-text ${locationTone}`}>
                              <span className="lt-state-dot" aria-hidden="true" />
                              {locationLabel}
                            </span>
                          </td>

                          <td className="text-center">
                            <button
                              className="lt-btn-icon"
                              onClick={() => openTimelineModal(inst)}
                              title="View location details"
                              aria-label={`View timeline for ${inst.full_name || inst.employee_id}`}
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {filteredInstructors.length > 0 && (
              <div className="lt-page-footer">
                <span style={{ fontSize: 12, color: "var(--uvx-muted)" }}>
                  Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, filteredInstructors.length)} of {filteredInstructors.length}
                </span>
                <Pagination
                  page={safePage}
                  totalPages={totalPages}
                  onChange={setCurrentPage}
                  label="Instructor table pagination"
                />
              </div>
            )}
          </div>
        </>
      )}

      
<div className="lt-refine-history lt-alert-history-modal"><FormalModal
  show={showHistoryModal}
  onClose={() => { setAlertDetail(null); setShowHistoryModal(false); }}
  title="Alert History"
  wide
  footer={
    <button
      type="button"
      className="btn-modal-cancel"
      onClick={() => setShowHistoryModal(false)}
    >
      Close
    </button>
  }
>
  {alertDetail ? <div className="lt-modal-wrapper"><button type="button" className="btn-lt-outline lt-back" onClick={() => setAlertDetail(null)}><ChevronLeft size={14}/> Back to History</button><h3 className="lt-section-title">Alert Details</h3><div className="lt-timeline-summary">{[['Instructor', alertDetail.full_name || 'Unknown'], ['Employee ID', alertDetail.employee_id], ['Recorded At', formatPHT(alertDetail.created_at)], ['Category', getLocationAlertMeta(alertDetail).category], ['Severity', severityLabel[getLocationAlertMeta(alertDetail).severity] || 'Information'], ['Assigned Location', alertDetail.location_name]].map(([label,value]) => <div className="summary-item" key={label}><span className="summary-label">{label}</span><span className="summary-value">{value || '—'}</span></div>)}</div><h3 className="lt-section-title">Alert Message</h3><div className="lt-modal-info">{alertDetail.alert_message || '—'}</div></div> : <>
  <div className="lt-modal-toolbar lt-alert-history-filters">
    <label className="lt-modal-filter"><span>Search</span><input type="search" className="lt-refine-input" value={historySearch} placeholder="Name, ID or event" onChange={e => setHistorySearch(e.target.value)} /></label>
    <label className="lt-modal-filter"><span>Date</span><input type="date" value={historyDate} max={todayStr} onChange={handleHistoryDateChange} className="lt-date-input" /></label>
    <label className="lt-modal-filter"><span>Category</span><select className="lt-refine-input" value={alertCategoryFilter} onChange={e => setAlertCategoryFilter(e.target.value)}>{[['all','All categories'],['GPS Status','GPS Status'],['Geofence','Geofence'],['Other','Other']].map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    <div className="lt-alert-history-actions">
    <button type="button" className="btn-lt-outline" onClick={() => {setHistorySearch('');setAlertCategoryFilter('all');setHistoryDate(selectedDate);}}>Clear Filters</button>
    <button type="button" className="btn-lt-outline" onClick={() => fetchAlertHistory(historyDate)} disabled={historyLoading}><RefreshCw size={14}/> Refresh</button>
    </div>
  </div>
  <div className="lt-history-count">{historyLoading || historyError ? '—' : `${filteredAlertHistory.length} ${filteredAlertHistory.length === 1 ? 'record' : 'records'}`}</div>
  {historyLoading ? <LoadingPanel label="Loading alert history"/> : historyError ? <div className="lt-loading-state" role="alert">{historyError}</div> : <div className="lt-table-wrapper lt-history-scroll"><table className="lt-table lt-history-table"><thead><tr><th>Instructor</th><th>Category</th><th>Recorded At</th><th>Severity</th><th className="text-center">Action</th></tr></thead><tbody>{filteredAlertHistory.length ? filteredAlertHistory.map(alert => {const meta=getLocationAlertMeta(alert); return <tr key={alert.id}><td><div className="lt-emp-name">{alert.full_name || 'Unknown'}</div><div className="lt-emp-id">{alert.employee_id || '—'}</div></td><td>{meta.category}</td><td className="lt-time-text">{formatPHT(alert.created_at)}</td><td><span className={`lt-severity-badge ${meta.severity}`}>{severityLabel[meta.severity] || 'Information'}</span></td><td className="text-center"><button type="button" className="lt-btn-icon" onClick={() => setAlertDetail(alert)}>View</button></td></tr>;}) : <tr className="lt-empty-row"><td colSpan="5">No matching location alerts.</td></tr>}</tbody></table></div>}
  </>}
</FormalModal></div>

      <div className="lt-refine-drawer"><FormalModal
        show={showTimelineModal}
        onClose={closeTimelineModal}
        title="Location Details"
        wide
        footer={<button className="btn-modal-cancel" onClick={closeTimelineModal}>Close</button>}
      >
        {timelineLoading ? (
          <div className="lt-loading-state" aria-live="polite">Compiling timeline...</div>
        ) : (
          <div className="lt-modal-wrapper">
            <div className="lt-user-profile-header">
              <div className="lt-user-info-group">
                <div className="lt-avatar-circle">
                  {selectedInstructor?.full_name
                    ? selectedInstructor.full_name.charAt(0).toUpperCase()
                    : selectedInstructor?.name
                      ? selectedInstructor.name.charAt(0).toUpperCase()
                      : 'I'}
                </div>
                <div className="lt-user-meta">
                  <span className="lt-user-name">
                    {selectedInstructor?.full_name || selectedInstructor?.name || 'Unknown'}
                  </span>
                  <span className="lt-user-id">{selectedInstructor?.employee_id || '—'}</span>
                </div>
              </div>
            </div>
            <div className="lt-detail-tabs" role="group" aria-label="Location detail sections">{[['overview','Overview'],['timeline','Location Timeline']].map(([v,label]) => <button type="button" key={v} className={detailTab===v?'active':''} aria-pressed={detailTab===v} onClick={()=>setDetailTab(v)}>{label}</button>)}</div>
            {detailTab === 'overview' ? <>
              <h3 className="lt-section-title">Monitoring Status</h3>
              <div className="lt-timeline-summary">{[['Attendance',detailStatus?.attendanceLabel],['GPS Status',detailStatus?.gpsLabel],['Location Status',detailStatus?.locationLabel],['Last Reported Update',formatPHT(detailInstructor?.last_ping_time)]].map(([label,value])=><div className="summary-item" key={label}><span className="summary-label">{label}</span><span className="summary-value">{value || '—'}</span></div>)}</div>
              <h3 className="lt-section-title">Assigned Schedule</h3>
              <div className="lt-timeline-summary">{[['Date',parseDateInput(selectedDate)?.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) || selectedDate],['Scheduled Hours',`${formatTimePHT(detailInstructor?.start_time)} – ${formatTimePHT(detailInstructor?.end_time)}`],['Assigned Location',detailInstructor?.schedule_place],['Course',detailInstructor?.schedule_course],['Clock In',formatTimePHT(detailInstructor?.time_in)],['Clock Out',formatTimePHT(detailInstructor?.time_out)]].map(([label,value])=><div className="summary-item" key={label}><span className="summary-label">{label}</span><span className="summary-value">{value || '—'}</span></div>)}</div>
              <h3 className="lt-section-title">Last Reported Location</h3>
              <div className="lt-modal-info">{detailInstructor?.last_position_name || 'Unavailable'}. Location information reflects the last reported status, not continuous tracking.</div>
              {timelineError ? <p className="lt-alert-description" role="alert">{timelineError}</p> : mapPoint ? <><div className="lt-timeline-summary">{[['Last Valid Reading',formatPHT(lastValidReading.ping_time)],['Recorded Coordinates',`${mapPoint[0].toFixed(6)}, ${mapPoint[1].toFixed(6)}`]].map(([label,value]) => <div className="summary-item" key={label}><span className="summary-label">{label}</span><span className="summary-value">{value}</span></div>)}</div><div className="lt-map-actions"><span className="lt-alert-description">Map tiles are loaded from OpenStreetMap only when opened.</span><button type="button" className="btn-lt-outline" onClick={()=>setShowReadingMap(v=>!v)}>{showReadingMap?'Hide Map':'Show Map'}</button></div>{showReadingMap && <MapContainer className="lt-last-map" key={mapPoint.join(',')} center={mapPoint} zoom={16} scrollWheelZoom={false}><TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; OpenStreetMap contributors'/><CircleMarker center={mapPoint} radius={7} pathOptions={{color:'#087f75',fillOpacity:0.8}}/></MapContainer>}</> : <p className="lt-alert-description">No valid coordinates recorded for this shift.</p>}

            </> : <>
            <p className="lt-alert-description">Device readings are observations. System notices and warnings are identified separately.</p>{timelineError && <p role="alert" className="lt-alert-description">{timelineError}</p>}
            <div className="lt-table-wrapper" style={{ maxHeight: '40vh', overflowY: 'auto' }}>
              <table className="lt-table unified-timeline">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Event Category</th>
                                         <th>Record Type</th>
                     <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  {timelineError ? <tr className="lt-empty-row"><td colSpan="4">Timeline unavailable.</td></tr> : unifiedEvents.length === 0 ? (
                                         <tr className="lt-empty-row"><td colSpan="4">{selectedInstructor?.time_in == null || selectedInstructor?.time_in === '--:--'
                       ? 'No location activity available. The instructor has not clocked in for this shift.'
                       : 'No location readings or system alerts were recorded for this shift.'}</td></tr>
                  ) : (
                    timelinePageEvents.map((ev, idx) => (
                      <tr
                        key={idx}
                                                 className={ev.severity === 'warning' ? 'lt-timeline-warning' : ''}
                      >
                        <td className="lt-mono-text">{renderEventTime(ev.time)}</td>
                        <td>
                                                     <span className="lt-category-label lt-timeline-category">{ev.type}</span>
                        </td>
                        <td>
                                                     <span className={`lt-record-type ${ev.classification === 'Observation' ? 'observation' : ev.severity === 'warning' ? 'warning' : 'notice'}`}>
                             {ev.classification || 'System Notice'}
                           </span>
                        </td>
                        <td className="lt-event-description">{ev.detail}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              page={safeTimelinePage}
              totalPages={totalTimelinePages}
              onChange={setTimelinePage}
              label="Timeline pagination"
            />
            </>}
          </div>
        )}
      </FormalModal></div>

      <div className="lt-refine-history"><FormalModal
        show={showSuspiciousModal}
        onClose={() => { setShowSuspiciousModal(false); setSuspiciousFilter(null); }}
        title={
          suspiciousFilter
            ? `Flagged Events — ${instructors.find(i => i.employee_id === suspiciousFilter)?.full_name || suspiciousFilter}`
            : 'Flagged Location Events'
        }
        wide
        footer={
          <button
            className="btn-modal-cancel"
            onClick={() => { setShowSuspiciousModal(false); setSuspiciousFilter(null); }}
          >
            Close
          </button>
        }
      >
        <div className="lt-modal-info">
          Automated flags require review and do not establish misconduct.
          Showing <strong>{
            (suspiciousFilter
              ? suspiciousEvents.filter(e => e.employee_id === suspiciousFilter)
              : suspiciousEvents
            ).length
          }</strong> flagged event(s) for <strong>{selectedDate}</strong>.
        </div>

        <div className="lt-table-wrapper" style={{ maxHeight: '55vh', overflowY: 'auto' }}>
          <table className="lt-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Instructor</th>
                <th>Event</th>
                <th>Classification</th>
                <th>Flags Detected</th>
                <th>Coordinates</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                const rows = suspiciousFilter
                  ? suspiciousEvents.filter(e => e.employee_id === suspiciousFilter)
                  : suspiciousEvents;
                if (rows.length === 0) {
                  return <tr className="lt-empty-row"><td colSpan="6">No flagged events recorded.</td></tr>;
                }
                return rows.map((ev) => (
                  <tr key={ev.id}>
                    <td className="lt-mono-text">{formatPHT(ev.created_at)}</td>
                    <td>
                      <div className="lt-emp-name">{ev.full_name || '—'}</div>
                      <div className="lt-emp-id">{ev.employee_id || '—'}</div>
                    </td>
                    <td>
                      <span className={`lt-status-badge ${ev.event === 'clock_in' ? 'inside' : 'warning'}`}>
                        {ev.event === 'clock_in' ? 'CLOCK-IN' : ev.event === 'clock_out' ? 'CLOCK-OUT' : 'UNKNOWN'}
                      </span>
                    </td>
                    <td>
                      <span className="lt-severity-badge requires_review">Requires Review</span>
                    </td>
                    <td className="text-red-600">
                      {ev.flags && ev.flags.length > 0 ? (
                        ev.flags.map((f, i) => (
                          <div key={i} style={{ marginBottom: 4 }}>
                            <strong>{f.reason}:</strong> {f.detail}
                          </div>
                        ))
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="lt-mono-text">
                      {ev.lat != null && ev.lon != null
                        ? `${Number(ev.lat).toFixed(6)}, ${Number(ev.lon).toFixed(6)}`
                        : '—'}
                    </td>
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
      </FormalModal></div>
    </div>
  );
};

export default LocationTracking;

