import { useMobileLayout, responsiveMobileStyles, mobilePalette } from './MobileLayout';
// src/screens/NotificationsScreen.js
import React, { useState, useCallback, useContext } from 'react';
import { FilterControl, FilterOptions } from './CompactFilters';
import {
  View, Text, StyleSheet, ScrollView,
  TouchableOpacity, ActivityIndicator, StatusBar, Platform, AppState, DeviceEventEmitter, Switch
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft, Inbox, CheckCircle, XCircle, FileText,
  Clock, AlertTriangle, Calendar, Bell
} from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import axios from 'axios';
import { ThemeContext, themeColors } from '../context/ThemeContext';
import { API_URL } from './api';

// C15.4: Store only pending read IDs, scoped to the signed-in employee.
// The server remains authoritative; no attendance records are changed here.
const c15ReadQueueKey = employeeId => `@c15_pending_notification_reads:${String(employeeId)}`;
const c15ValidIds = values => [...new Set((Array.isArray(values) ? values : [])
  .map(String).filter(id => /^(?:push:)?[1-9]\d{0,19}$/.test(id)))].slice(0, 200);
const c15GetQueuedReads = async employeeId => {
  if (!employeeId) return [];
  try { return c15ValidIds(JSON.parse(await AsyncStorage.getItem(c15ReadQueueKey(employeeId)) || '[]')); }
  catch { return []; }
};
const c15SaveQueuedReads = async (employeeId, ids) => {
  if (employeeId) await AsyncStorage.setItem(c15ReadQueueKey(employeeId), JSON.stringify(c15ValidIds(ids)));
};
const c15ResolveEmployeeId = async () => {
  let id = await AsyncStorage.getItem('employee_id');
  if (!id) {
    try {
      const user = JSON.parse(await AsyncStorage.getItem('user') || '{}');
      id = user.employee_id || user.employeeId || user.id;
    } catch {}
  }
  return id ? String(id) : null;
};
// Queue-backed notifications have a namespaced ID, separate from attendance IDs.
const c15MarkRead = async id => {
  const value = String(id);
  const token = await AsyncStorage.getItem('auth_token');
  if (!token) throw new Error('Please sign in again.');
  const { data } = await axios.put(
    `${API_URL}/attendance/notifications/${encodeURIComponent(value)}/read`, {},
    { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 }
  );
  if (!data?.success) throw new Error(data?.message || 'Unable to mark notification as read.');
};
// Sequential, idempotent PUTs; keep unsuccessful IDs to retry on next refresh.
const c15FlushQueuedReads = async employeeId => {
  const queued = await c15GetQueuedReads(employeeId);
  if (!queued.length) return [];
  const failed = [];
  for (const id of queued) {
    try { await c15MarkRead(id); }
    catch (error) {
      if (error?.response?.status === 404) continue;
      // Session expiry is handled in api.js. Don't send more requests with stale auth.
      failed.push(id);
      if ([401,403].includes(error?.response?.status) || /log in|session|unauthorized/i.test(String(error?.message || ''))) {
        failed.push(...queued.slice(queued.indexOf(id) + 1));
        break;
      }
    }
  }
  await c15SaveQueuedReads(employeeId, failed);
  if (failed.length !== queued.length) DeviceEventEmitter.emit('c15:attendance-notifications-changed');
  return failed;
};

const formatPHTDateTime = (dateInput) => {
  if (!dateInput) return '';

  let dateObj;

  if (typeof dateInput === 'string') {
    const raw = dateInput.trim();

    // Case 1: Plain SQL Date with Time (e.g., "2026-09-24 14:11:00")
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(raw)) {
      const [dPart, tPart] = raw.split(' ');
      const [y, m, d] = dPart.split('-').map(Number);
      const [h, min] = tPart.split(':').map(Number);

      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthStr = months[m - 1] || 'Jan';
      const ampm = h >= 12 ? 'PM' : 'AM';
      const hour12 = h % 12 || 12;

      return `${monthStr} ${d}, ${y}, ${hour12}:${String(min).padStart(2, '0')} ${ampm}`;
    }

    // Case 2: UTC ISO string from MySQL (e.g., "2026-09-24T06:11:00.000Z")
    let iso = raw.replace(' ', 'T');
    if (!iso.endsWith('Z') && !iso.includes('+')) {
      iso += 'Z';
    }
    dateObj = new Date(iso);
  } else {
    dateObj = new Date(dateInput);
  }

  if (isNaN(dateObj.getTime())) return String(dateInput);

  // Convert safely using Asia/Manila timezone
  return dateObj.toLocaleString('en-US', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
};

// C15.5: Keep notification labels short, consistent, and action-specific.
// The backend's event type determines the status; a message's wording does not.
// Emergency alerts share the existing backend alert_receipts read state.
// History is loaded from authenticated, server-filtered recipient records.
const fetchEmergencyAlertHistory = async token => {
  const response = await axios.get(`${API_URL}/emergency-alerts/history`, {
    headers: { Authorization: `Bearer ${token}` }, timeout: 15000
  });
  if (!Array.isArray(response.data)) throw new Error('Invalid emergency alert history response.');
  return response.data;
};

const acknowledgeEmergencyAlert = async (id, token) => {
  const response = await axios.post(
    `${API_URL}/emergency-alerts/${id}/read`,
    {},
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!response.data?.success) throw new Error('Emergency alert acknowledgment was not saved.');
};

// Classify by the event, not by the name of the inbox that stores it.
// The missing-attendance events use target_type "schedule", but belong to Attendance.
const describeNotification = notification => {
  const event = String(notification?.event_type || '').trim().toUpperCase();
  const target = String(notification?.target_type || '').trim().toLowerCase();
  if (notification?.source === 'push_outbox') {
    const kind = String(notification.kind || '').toLowerCase();
    const title = String(notification.title || 'Notification');
    const status = /\breject(?:ed|ion)?\b|\bdeclined\b/i.test(title) ? 'rejected'
      : /\bapprov(?:ed|al)?\b/i.test(title) ? 'approved' : 'info';
    if (kind === 'calendar') return { type: 'Calendar', category: 'Calendar', title, status: 'info' };
    if (kind === 'schedule' && /\brequest\b/i.test(title) && status !== 'info') {
      return { type: 'Request', category: 'Requests', title, status };
    }
    if (kind === 'schedule') return { type: 'Schedule', category: 'Schedule', title, status: 'info' };
    if (kind === 'payroll') return { type: 'Payroll', category: 'Payroll', title, status: 'info' };
    const type = kind.startsWith('leave') || /\bleave\b/i.test(title) ? 'Leave'
      : kind.startsWith('overtime') || /\bovertime\b/i.test(title) ? 'Overtime'
      : 'Request';
    return { type, category: 'Requests', title, status };
  }
  const calendarEvents = {
    EVENT_CREATED: 'New Event',
    EVENT_ADDED: 'New Event',
    EVENT_UPDATED: 'Event Updated',
    EVENT_CHANGED: 'Event Updated',
    EVENT_DELETED: 'Event Cancelled',
    EVENT_REMOVED: 'Event Cancelled',
    EVENT_CANCELLED: 'Event Cancelled',
    CALENDAR_EVENT_CREATED: 'New Event',
    CALENDAR_EVENT_ADDED: 'New Event',
    CALENDAR_EVENT_UPDATED: 'Event Updated',
    CALENDAR_EVENT_CHANGED: 'Event Updated',
    CALENDAR_EVENT_DELETED: 'Event Cancelled',
    CALENDAR_EVENT_REMOVED: 'Event Cancelled',
    CALENDAR_EVENT_CANCELLED: 'Event Cancelled',
    CALENDAR_REMINDER_TOMORROW: 'Event Tomorrow',
    CALENDAR_REMINDER_TODAY: 'Event Today'
  };
  if (calendarEvents[event] || target === 'event') {
    return {
      type: 'Calendar',
      category: 'Calendar',
      title: calendarEvents[event] || notification?.title || 'Calendar Update',
      status: 'info'
    };
  }
  const attendanceEvents = {
    MISSING_CLOCK_IN: 'Missing Clock-In',
    CLOCK_IN_MISSING: 'Missing Clock-In',
    MISSING_CLOCK_OUT: 'Missing Clock-Out',
    CLOCK_OUT_MISSING: 'Missing Clock-Out',
    MISSED_SCHEDULE: 'Missed Schedule',
    CLOCK_IN_REMINDER: 'Clock-In Reminder',
    CLOCK_OUT_REMINDER: 'Clock-Out Reminder'
  };
  if (attendanceEvents[event]) {
    return { type: 'Attendance', category: 'Attendance', title: attendanceEvents[event], status: 'attention' };
  }
  const requestKinds = [
    { prefix: 'LEAVE', target: 'leave', type: 'Leave', label: 'Leave request' },
    { prefix: 'OVERTIME', target: 'overtime', type: 'Overtime', label: 'Overtime request' },
    { prefix: 'CORRECTION', target: 'correction', type: 'Correction', label: 'Attendance correction' },
    { prefix: 'APPEAL', target: 'appeal', type: 'Appeal', label: 'Attendance appeal' }
  ];
  const request = requestKinds.find(k => event.startsWith(k.prefix + '_')) ||
    requestKinds.find(k => k.target === target);
  if (request) {
    const explicit = String(notification?.status || '').toLowerCase();
    const message = String(notification?.message || '').toLowerCase();
    const decision = explicit === 'approved' || explicit === 'rejected' ? explicit
      : event.endsWith('_REJECTED') ? 'rejected'
      : event.endsWith('_APPROVED') ? 'approved'
      : event.endsWith('_DECISION')
        ? (/\breject(?:ed|ion)?\b|\bdeclined\b/.test(message) ? 'rejected'
          : /\bapprov(?:ed|al)?\b/.test(message) ? 'approved' : 'info')
        : event.endsWith('_PENDING') ? 'pending' : 'info';
    const suffix = decision === 'pending' ? 'submitted'
      : decision === 'info' ? 'reviewed' : decision;
    return {
      type: request.type, category: 'Requests',
      title: `${request.label} ${suffix}`, status: decision
    };
  }
  const scheduleTitles = {
    SCHEDULE_ADDED: 'New Schedule',
    SCHEDULE_CREATED: 'New Schedule',
    SCHEDULE_ASSIGNED: 'New Schedule',
    SCHEDULE_UPDATED: 'Schedule Updated',
    SCHEDULE_CHANGED: 'Schedule Updated',
    SCHEDULE_REMOVED: 'Schedule Removed',
    SCHEDULE_DELETED: 'Schedule Removed',
    SCHEDULE_CANCELLED: 'Schedule Removed'
  };
  if (scheduleTitles[event]) {
    return { type: 'Schedule', category: 'Schedule', title: scheduleTitles[event], status: 'info' };
  }
  return { type: 'Attendance', category: 'Attendance', title: notification?.title || 'Attendance update', status: 'info' };
};

export default function NotificationsScreen({ navigation }) {
  const { isDark } = useContext(ThemeContext);
  const colors = mobilePalette(isDark ? themeColors.dark : themeColors.light, !isDark);
  const isLight = !isDark;
  const layout = useMobileLayout();
  const styles = getStyles(colors, isLight, layout);

  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const categoryOptions = ['All', 'Requests', 'Attendance', 'Schedule', 'Calendar', 'Payroll', 'Announcements']
    .map(value => ({ value, label: value === 'All' ? 'All notifications' : value }));
  const filteredNotifications = notifications.filter(item => (!unreadOnly || item.unread) && (
    categoryFilter === 'All' || item.category === categoryFilter));
  const [c14Error, setC14Error] = useState('');
  const [requestLoadError,setRequestLoadError]=useState('');
  const [c15ReadError, setC15ReadError] = useState('');
  const [emergencyError, setEmergencyError] = useState('');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let pending = false;
      let refreshAgain = false;
      const fetchNotifications = async () => {
        if (!active || AppState.currentState !== 'active') return;
        if (pending) { refreshAgain = true; return; }
        pending = true;
        if (!notifications.length) setLoading(true);
        try {
          const token = await AsyncStorage.getItem('auth_token');
          const employeeId = await c15ResolveEmployeeId();

          if (!token || !employeeId) {
            setNotifications([]);
            return;
          }

          const failedReadIds = await c15FlushQueuedReads(employeeId).catch(err => {
            console.warn('Pending notification read sync unavailable:', err?.message || err);
            return c15GetQueuedReads(employeeId);
          });
          if (active) setC15ReadError(failedReadIds.length ? 'Some read updates will retry when connected.' : '');
          const pendingReadIds = new Set(failedReadIds);
          const config = { headers: { Authorization: `Bearer ${token}` } };

          let aggregated = [];
          let inbox = null;
          try {
            const response = await axios.get(`${API_URL}/attendance/notifications`, {
              ...config, timeout: 15000
            });
            if (!response.data?.success || !Array.isArray(response.data.data)) {
              throw new Error(response.data?.message || 'Notification inbox unavailable.');
            }
            inbox = response.data;
            if (active) setC14Error('');
          } catch (error) {
            if (active) setC14Error('Some notifications are temporarily unavailable. Refresh to retry.');
          }

          // Older servers do not expose all queue-backed decisions. Keep the
          // historical fallback only until the unified endpoint is deployed.
          if (inbox?.unified !== true) {
            const requests = await Promise.allSettled([
              axios.get(`${API_URL}/leave-requests/history/${employeeId}`, { ...config, timeout: 15000 }),
              axios.get(`${API_URL}/overtime-requests`, { ...config, timeout: 15000 }),
              axios.get(`${API_URL}/attendance/corrections/user/${employeeId}`, { ...config, timeout: 15000 }),
              axios.get(`${API_URL}/attendance-appeals/user/${employeeId}`, { ...config, timeout: 15000 })
            ]);
            const types = ['Leave', 'Overtime', 'Correction', 'Appeal'];
            const dateFields = ['request_date', 'created_at', 'attendance_date', 'submitted_at'];
            if (active) setRequestLoadError(requests.some(r => r.status !== 'fulfilled' ||
              !Array.isArray(r.value?.data)) ? 'Some request updates could not be retrieved. Refresh to retry.' : '');
            requests.forEach((result, index) => {
              if (result.status !== 'fulfilled' || !Array.isArray(result.value?.data)) return;
              const type = types[index];
              result.value.data.forEach(item => {
                const status = String(item.status || '').toLowerCase();
                if (status !== 'approved' && status !== 'rejected') return;
                aggregated.push({
                  id: `${type}_${item.id}`, targetId: item.id,
                  type, category: 'Requests',
                  title: `${type === 'Correction' ? 'Attendance correction' : type === 'Appeal' ? 'Attendance appeal' : type + ' request'} ${status}`,
                  status, date: item.reviewed_at || item[dateFields[index]] || item.updated_at || item.created_at,
                  remarks: item.admin_remarks || (status === 'approved' ? 'Your request has been approved.' : 'Your request was not approved.'),
                  unread: false
                });
              });
            });
          } else if (active) {
            setRequestLoadError('');
          }

          if (inbox) {
            const records = inbox.data.map(n => ({
              id: `c14_${n.id}`, notificationId: String(n.id),
              ...describeNotification(n),
              targetType: n.target_type, targetId: n.target_id, eventType: n.event_type,
              remarks: n.message, date: n.created_at,
              unread: !n.read_at && !pendingReadIds.has(String(n.id))
            }));
            const decided = new Set(records.filter(n =>
              n.category === 'Requests' && n.targetId &&
              (n.status === 'approved' || n.status === 'rejected')
            ).map(n => `${n.type}_${n.targetId}`));
            aggregated = aggregated.filter(item => !decided.has(item.id));
            aggregated.push(...records);
          }
          // Emergency alert history remains visible after acknowledgment or expiry.
          // Unlike the active-only endpoint, the history endpoint reads durable receipts.
          try {
            const emergency = await fetchEmergencyAlertHistory(token);
            if (active) setEmergencyError('');
            aggregated.push(...emergency.map(alert => ({
              id: `emergency_${alert.id}`,
              notificationId: alert.id,
              type: 'Announcement', category: 'Announcements',
              title: alert.title || 'Announcement',
              remarks: alert.message || '',
              date: alert.sent_at,
              status: 'emergency',
              severity: String(alert.severity || 'info').toLowerCase(),
              unread: !alert.read_at,
              emergency: true
            })));
          } catch (err) {
            if (active) setEmergencyError('Announcement history is temporarily unavailable.');
          }
          // Sort descending by action date
          aggregated.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
          if (active) setNotifications([...new Map(aggregated.map(item=>[item.id,item])).values()]);
        } catch (error) {
          console.error("Failed to load notifications:", error);
          if (active) setC14Error("Unable to refresh notifications. Showing the last available updates.");
        } finally {
          pending = false;
          if (active) setLoading(false);
          if (active && refreshAgain) { refreshAgain = false; void fetchNotifications(); }
        }
      };

      fetchNotifications();
      const timer = setInterval(fetchNotifications, 30000);
      const stateListener = AppState.addEventListener('change', next => {
        if (next === 'active') fetchNotifications();
      });
      const notificationListener = DeviceEventEmitter.addListener(
        'c15:attendance-notifications-changed', fetchNotifications
      );
      return () => {
        active = false;
        clearInterval(timer);
        stateListener.remove();
        notificationListener.remove();
      };
    }, [refreshVersion])
  );

  // C15: Open the existing authoritative history screen, not a new review flow.
  // Navigation works for both read and unread notifications.
  const openNotification = async (item) => {
    if (item.emergency) {
      if (!item.unread) return;
      try {
        const token = await AsyncStorage.getItem('auth_token');
        if (!token) throw new Error('Please sign in again.');
        await acknowledgeEmergencyAlert(item.notificationId, token);
        setNotifications(old => old.map(n => n.id === item.id ? { ...n, unread: false } : n));
        setEmergencyError('');
        DeviceEventEmitter.emit('c15:attendance-notifications-changed');
      } catch (error) {
        setEmergencyError('Unable to acknowledge the announcement. Check your connection and retry.');
      }
      return;
    }
    if (item.notificationId && item.unread) {
      const employeeId = await c15ResolveEmployeeId();
      let locallyRead = false;
      try {
        await c15MarkRead(item.notificationId);
        locallyRead = true;
        if (employeeId) {
          const pending = await c15GetQueuedReads(employeeId);
          await c15SaveQueuedReads(employeeId, pending.filter(id => id !== String(item.notificationId)));
        }
        setC15ReadError('');
      } catch (err) {
        const status = err?.response?.status;
        if (status === 404) {
          // A retained notification may have expired or been removed.
          locallyRead = true;
        } else if (employeeId && ![400, 401, 403].includes(status) &&
                   !/log in|session|unauthorized/i.test(String(err?.message || ''))) {
          try {
            const pending = await c15GetQueuedReads(employeeId);
            await c15SaveQueuedReads(employeeId, [...pending, String(item.notificationId)]);
            locallyRead = true;
            setC15ReadError('Read status will sync when the connection returns.');
          } catch {
            setC15ReadError('Unable to save read status. Please retry.');
          }
        } else {
          setC15ReadError('Unable to update read status. Please sign in again if needed.');
        }
      }
      if (locallyRead) {
        setNotifications(old => old.map(n => n.id === item.id ? { ...n, unread: false } : n));
        DeviceEventEmitter.emit('c15:attendance-notifications-changed');
      }
    }
    if (item.category === 'Schedule') {
      navigation.navigate('Main', { screen: 'Schedule' });
      return;
    }
    if (item.category === 'Calendar') {
      navigation.navigate('Main', { screen: 'Calendar' });
      return;
    }
    if (item.category === 'Payroll') {
      navigation.navigate('MyPayroll');
      return;
    }
    if (item.type === 'Request') {
      navigation.navigate('Requests');
      return;
    }
    const kind = String(item.type || '').toLowerCase();
    const screen = kind === 'correction' ? 'CorrectionHistory'
      : kind === 'appeal' ? 'AppealHistory'
      : kind === 'attendance' ? 'AttendanceHistory'
      : kind === 'leave' ? 'LeaveHistory'
      : kind === 'overtime' ? 'OvertimeHistory' : null;
    if (screen) navigation.navigate(screen, { targetId: item.targetId ? String(item.targetId) : undefined });
  };

  const getIcon = (type) => {
    switch (type) {
      case 'Leave': return <FileText size={20} color={colors.primary} />;
      case 'Overtime': return <Clock size={20} color={colors.primary} />;
      case 'Correction': return <AlertTriangle size={20} color={colors.primary} />;
      case 'Appeal': return <AlertTriangle size={20} color={colors.primary} />;
      case 'Schedule':
      case 'Calendar': return <Calendar size={20} color={colors.primary} />;
      default: return <Bell size={20} color={colors.primary} />;
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <StatusBar
        barStyle={isDark ? "light-content" : "dark-content"}
        backgroundColor={isLight ? colors.background : colors.background}
        translucent={Platform.OS === 'android'}
      />
      
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.7}>
          <ArrowLeft size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Notifications</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={{ paddingHorizontal: layout.gutter, paddingTop: 12, paddingBottom: 4 }}>
        <View style={{ flexDirection: layout.narrow ? 'column' : 'row', alignItems: layout.narrow ? 'stretch' : 'flex-end', gap: 10 }}>
          <FilterControl style={layout.narrow ? { flex: 0 } : undefined} label="Category" value={categoryOptions.find(o => o.value === categoryFilter)?.label || 'All notifications'}
            expanded={categoryOpen} onPress={() => setCategoryOpen(v => !v)} colors={colors} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 48, paddingHorizontal: 10,
            backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}>
            <Text style={{ color: colors.textPrimary, fontSize: 13 }}>Unread only</Text>
            <Switch accessibilityLabel="Unread only" value={unreadOnly} onValueChange={setUnreadOnly}
              trackColor={{ false: colors.border, true: '#0F766E' }} thumbColor="#FFFFFF" />
          </View>
        </View>
        {categoryOpen && <FilterOptions label="Category" options={categoryOptions} value={categoryFilter} colors={colors}
          onSelect={value => { setCategoryFilter(value); setCategoryOpen(false); }} />}
      </View>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={true}
        nestedScrollEnabled={true}
        alwaysBounceVertical={true}
      >
        {!!emergencyError && (categoryFilter === 'All' || categoryFilter === 'Announcements') && <Text style={{color:colors.warning,padding:12}}>{emergencyError}</Text>}
        {!!requestLoadError && (categoryFilter === 'All' || categoryFilter === 'Requests') && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, paddingHorizontal: 8 }}>
          <Text style={{ flex: 1, color: colors.textSecondary, fontSize: 12 }}>Some request updates are unavailable.</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => setRefreshVersion(v => v + 1)} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 }}>
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '500' }}>Retry</Text>
          </TouchableOpacity>
        </View>}
         {!!c14Error && <Text style={{color:colors.warning,padding:12}}>{c14Error}</Text>}
        {!!c15ReadError && <Text style={{color:colors.warning,paddingHorizontal:12,paddingBottom:8}}>{c15ReadError}</Text>}
        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
        ) : filteredNotifications.length === 0 ? (
          <View style={styles.emptyState}>
            <Inbox size={48} color={colors.textSecondary} opacity={0.5} />
            <Text style={styles.emptyTitle}>No notifications</Text>
            <Text style={styles.emptySub}>No matching notifications.</Text>
          </View>
        ) : (
          filteredNotifications.map(item => (
            <TouchableOpacity key={item.id} style={[styles.card, item.unread && {backgroundColor:colors.selection,borderLeftWidth:3,borderLeftColor:colors.primary}]} onPress={() => openNotification(item)}>
              <View style={styles.iconBox}>
                {getIcon(item.type)}
              </View>
              <View style={styles.cardContent}>
                <View style={styles.titleRow}>
                  <Text style={styles.titleText}>{item.title}{item.unread ? " · Unread" : ""}</Text>
                  <Text style={styles.dateText}>{formatPHTDateTime(item.date)}</Text>
                </View>
                <Text style={styles.remarksText} numberOfLines={3}>{item.remarks}</Text>
                <View style={styles.statusWrap}>
                  {item.emergency ? (
                     <View style={styles.badgeNeutral}>
                       <AlertTriangle size={12} color={item.severity === 'critical' ? colors.danger : item.severity === 'warning' ? colors.warning : colors.textSecondary} />
                       <Text style={styles.badgeTextNeutral}>
                         {`${item.severity === 'critical' ? 'Emergency' : item.severity === 'warning' ? 'Warning' : 'General'} · ${item.unread ? 'Acknowledge' : 'Acknowledged'}`}
                       </Text>
                     </View>
                   ) : item.status === 'approved' ? (
                    <View style={styles.badgeSuccess}>
                      <CheckCircle size={12} color={colors.success} />
                      <Text style={styles.badgeTextSuccess}>Approved</Text>
                    </View>
                  ) : item.status === 'rejected' ? (
                    <View style={styles.badgeDanger}>
                      <XCircle size={12} color={colors.danger} />
                      <Text style={styles.badgeTextDanger}>Rejected</Text>
                    </View>
                  ) : item.status === 'pending' ? (
                    <View style={styles.badgeNeutral}>
                      <Clock size={12} color={colors.textSecondary} />
                      <Text style={styles.badgeTextNeutral}>Pending review</Text>
                    </View>
                  ) : item.status === 'attention' ? (
                    <View style={styles.badgeNeutral}>
                      <AlertTriangle size={12} color={colors.textSecondary} />
                      <Text style={styles.badgeTextNeutral}>Needs attention</Text>
                    </View>
                  ) : (
                    <View style={styles.badgeNeutral}>
                      <Bell size={12} color={colors.textSecondary} />
                      <Text style={styles.badgeTextNeutral}>{item.unread ? 'New' : 'Read'}</Text>
                    </View>
                  )}
                </View>
              </View>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const getStyles = (colors, isLight, layout) => StyleSheet.create(responsiveMobileStyles({
  safeArea: {
    flex: 1,
    backgroundColor: isLight ? '#F8FAFC' : colors.background
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: isLight ? '#E2E8F0' : colors.border
  },
  backBtn: { padding: 6 },
  headerTitle: {
    fontFamily: 'Inter_18pt-Bold',
    fontSize: 18,
    color: colors.textPrimary
  },
  headerSpacer: { width: 36 },

  // Unrestricted vertical scrolling
  scrollView: {
    flex: 1
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 60,
    flexGrow: 1
  },
  
  card: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: isLight ? '#E2E8F0' : colors.border
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: isLight ? '#F0FDFA' : colors.iconBg,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14
  },
  cardContent: {
    flex: 1
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4
  },
  titleText: {
    fontFamily: 'Inter_18pt-Bold',
    fontSize: 14,
    color: colors.textPrimary,
    flex: 1,
    marginRight: 10
  },
  dateText: {
    fontFamily: 'Inter_18pt-Medium',
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2
  },
  remarksText: {
    fontFamily: 'Inter_18pt-Medium',
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 10,
    lineHeight: 18
  },
  
  badgeNeutral: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start',
    gap: 5, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 5,
    backgroundColor: colors.surface || (isLight ? '#F1F5F9' : '#1E293B')
  },
  badgeTextNeutral: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  statusWrap: {
    alignSelf: 'flex-start'
  },
  badgeSuccess: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0'
  },
  badgeTextSuccess: {
    color: '#059669',
    fontSize: 11,
    fontFamily: 'Inter_18pt-Bold'
  },
  badgeDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  badgeTextDanger: {
    color: '#DC2626',
    fontSize: 11,
    fontFamily: 'Inter_18pt-Bold'
  },

  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 80
  },
  emptyTitle: {
    fontFamily: 'Inter_18pt-Bold',
    fontSize: 18,
    color: colors.textPrimary,
    marginTop: 16
  },
  emptySub: {
    fontFamily: 'Inter_18pt-Medium',
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 8,
    textAlign: 'center'
  }
}, layout, 'NotificationsScreen', colors, isLight));