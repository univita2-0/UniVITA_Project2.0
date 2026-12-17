import { LinearGradient } from 'expo-linear-gradient';
import { rememberLocalShift, clearLocalShift } from './ShiftLocationGate';
import { useMobileLayout, responsiveMobileStyles, mobilePalette } from './MobileLayout';
// src/screens/HomeScreen.js
import React, { useState, useEffect, useCallback, useRef, useContext, useMemo } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  Alert, RefreshControl, Modal, TextInput, Platform, StatusBar, AppState, ActivityIndicator, DeviceEventEmitter
} from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import NetInfo from '@react-native-community/netinfo';
import * as TaskManager from 'expo-task-manager';
import axios from 'axios';
import {
  clockIn, clockOut, fetchAttendanceHistory, fetchUserSchedule, setTrackingEnabled, sendLocationPing, API_URL, OFFLINE_QUEUE_KEY, fetchC12AttendanceRecovery, getC12LocalAttendanceEvents
} from './api';
import { ThemeContext, themeColors } from '../context/ThemeContext'; 
import {
  Clock, MapPin, X, CheckCircle, XCircle, AlertCircle, TrendingUp, FileText, Calendar, ArrowUpRight, Eye, Filter, Bell, Inbox, ChevronDown, ChevronRight
} from 'lucide-react-native';

import { isMockingLocation } from 'react-native-turbo-mock-location-detector';





const startBackgroundTracking = async (primaryColor) => {
  try {
    const { status: fgStatus } = await Location.getForegroundPermissionsAsync();
    const { status: bgStatus } = await Location.getBackgroundPermissionsAsync();
    if (fgStatus !== 'granted' || bgStatus !== 'granted') return false;

    const isRegistered = await TaskManager.isTaskRegisteredAsync(LOCATION_TASK_NAME);
    if (isRegistered) return true;

    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.High,
      timeInterval: 15000,
      distanceInterval: 0,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "Tracking Active",
        notificationBody: "Monitoring location for active shift",
        notificationColor: primaryColor, 
      },
    });
    return true;
  } catch (e) {
    console.warn('startBackgroundTracking failed:', e);
    return false;
  }
};

const LOCATION_TASK_NAME = 'background-location-task';

const getTodayString = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const EARLY_GRACE_MINUTES = 5;
const LATE_GRACE_MINUTES  = 15; 

const isRecoveryClockOutOverdue = (item, referenceDate = new Date()) => {
  if (item?.status !== 'MISSING_CLOCK_OUT') return false;

  const shiftDate = String(item.date || '').slice(0, 10);
  const shiftEnd = String(item.end_time || '').split('.')[0];
  const match = /^(\d{1,2}):(\d{2})/.exec(shiftEnd);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(shiftDate) || !match) return false;

  const endHour = Number(match[1]);
  const endMinute = Number(match[2]);
  if (endHour > 23 || endMinute > 59) return false;

  const today = referenceDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  if (shiftDate < today) return true;
  if (shiftDate > today) return false;

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(referenceDate);
  const hours = Number(parts.find(part => part.type === 'hour')?.value ?? 0);
  const minutes = Number(parts.find(part => part.type === 'minute')?.value ?? 0);
  return (hours * 60 + minutes) > (endHour * 60 + endMinute + LATE_GRACE_MINUTES);
};



// Attendance must use a recent, accurate, non-mocked device reading.
const ATTENDANCE_MAX_ACCURACY = 50;
const ATTENDANCE_MAX_AGE = 30000;
const ATTENDANCE_LOCATION_TIMEOUT = 45000;

const ensureAttendanceLocationReady = async (requestPermission = false) => {
  if (!await Location.hasServicesEnabledAsync()) {
    throw new Error('Location services are off. Turn on Location and try again.');
  }
  let permission = await Location.getForegroundPermissionsAsync();
  if (requestPermission && permission.status !== 'granted' && permission.canAskAgain !== false) {
    permission = await Location.requestForegroundPermissionsAsync();
  }
  if (permission.status !== 'granted') {
    throw new Error('Allow UniVITA to access your location in phone settings.');
  }
  // Android can grant approximate location while reporting status as granted.
  if (Platform.OS === 'android' && permission.android?.accuracy === 'coarse') {
    throw new Error('Enable Precise location for UniVITA in phone settings.');
  }
};

const waitForAttendanceForeground = async () => {
  const deadline = Date.now() + 5000;
  while (AppState.currentState && AppState.currentState !== 'active') {
    if (Date.now() >= deadline) {
      throw new Error('Return to UniVITA and try again.');
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
};

const getReliableAttendanceLocation = async () => {
  // The native camera can resolve just before the app becomes active again.
  await waitForAttendanceForeground();
  await ensureAttendanceLocationReady();
  const startedAt = Date.now();

  const location = await new Promise((resolve, reject) => {
    let settled = false;
    let subscription = null;
    let deadlineTimer = null;
    let cacheTimer = null;
    let cacheBusy = false;
    let sawReading = false;
    let sawLowAccuracy = false;
    let sawOldReading = false;
    let nativeError = false;

    const removeSubscription = sub => {
      try { sub?.remove(); } catch (error) {
        console.warn('Attendance location cleanup failed:', error?.message || error);
      }
    };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineTimer);
      clearInterval(cacheTimer);
      removeSubscription(subscription);
      subscription = null;
      if (error) reject(error);
      else resolve(value);
    };

    const inspect = reading => {
      if (settled || !reading || (AppState.currentState && AppState.currentState !== 'active')) return;
      if (reading.mocked === true) {
        finish(new Error('Mock location detected. Disable mock-location settings.'));
        return;
      }
      const { latitude, longitude, accuracy } = reading.coords || {};
      const timestamp = reading.timestamp;
      const age = Date.now() - timestamp;
      const validCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude)
        && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
        && !(latitude === 0 && longitude === 0);
      if (!validCoordinates) return;
      sawReading = true;
      // Accept only measurements made during this attempt, allowing 5 seconds
      // for an initial provider fix just before the subscription was started.
      const fresh = Number.isFinite(timestamp) && age >= -5000 && age <= ATTENDANCE_MAX_AGE
        && timestamp >= startedAt - 5000;
      const accurate = Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= ATTENDANCE_MAX_ACCURACY;
      if (!fresh) sawOldReading = true;
      if (!accurate) sawLowAccuracy = true;
      if (fresh && accurate) finish(null, reading);
    };

    const reportNativeError = error => {
      if (settled) return;
      nativeError = true;
      console.warn('Attendance location provider error:', error?.message || String(error));
      // Keep the deadline and fresh-fix fallback active. A provider failure
      // is not proof that the device's location services are disabled.
    };

    const checkRecentFix = async () => {
      if (settled || cacheBusy || (AppState.currentState && AppState.currentState !== 'active')) return;
      cacheBusy = true;
      try {
        const reading = await Location.getLastKnownPositionAsync({
          maxAge: 10000,
          requiredAccuracy: ATTENDANCE_MAX_ACCURACY,
        });
        // Never use a cached reading from before this attendance attempt.
        if (reading && Number.isFinite(reading.timestamp) && reading.timestamp >= startedAt
          && Date.now() - reading.timestamp <= 10000) inspect(reading);
      } catch (error) {
        if (!settled) console.warn('Attendance recent location unavailable:', error?.message || error);
      } finally { cacheBusy = false; }
    };

    deadlineTimer = setTimeout(() => {
      const message = sawLowAccuracy
        ? 'Location accuracy is insufficient. Enable Precise location and try again.'
        : sawOldReading
          ? 'A recent location could not be verified. Try again.'
          : nativeError
            ? 'Location provider unavailable. Check your phone location settings and try again.'
            : sawReading
              ? 'Unable to verify your location. Try again.'
              : 'No location reading received. Check location accuracy settings and try again.';
      finish(new Error(message));
    }, ATTENDANCE_LOCATION_TIMEOUT);

    // One continuous foreground subscription allows accuracy to improve.
    // Unlike racing a one-shot request against a timer, it can be removed.
    Promise.resolve().then(() => Location.watchPositionAsync({
      accuracy: Location.Accuracy.High,
      timeInterval: 1000,
      distanceInterval: 0,
      mayShowUserSettingsDialog: true,
    }, inspect, reportNativeError)).then(sub => {
      // A valid reading or timeout can occur before registration resolves.
      if (settled) removeSubscription(sub);
      else subscription = sub;
    }).catch(reportNativeError);

    // A newly measured OS fix can also be available through the native cache.
    cacheTimer = setInterval(checkRecentFix, 5000);
  });

  // Recheck device state and age before submitting attendance.
  await waitForAttendanceForeground();
  await ensureAttendanceLocationReady();
  const age = Date.now() - location.timestamp;
  if (age < -5000 || age > ATTENDANCE_MAX_AGE) {
    throw new Error('Location reading expired. Try again.');
  }
  return location;
};


const getInitialMonthString = () => {
  const now = new Date();
  return getTodayString().slice(0,7);
};

const parseDateOnly = (dateInput) => {
  if (!dateInput) return null;
  const dStr = String(dateInput).split('T')[0];
  const [y, m, d] = dStr.split('-').map(Number);
  if (!y || !m || !d) return new Date(dateInput);
  const dateObj = new Date(y, m - 1, d);
  dateObj.setHours(0, 0, 0, 0);
  return dateObj;
};

const formatNotificationDate = (dateStr) => {
  if (!dateStr) return '';
  const raw = String(dateStr).trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number);
    const dObj = new Date(y, m - 1, d, 12, 0, 0); 
    return dObj.toLocaleDateString('en-US', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: 'numeric',
    });
  }

  const iso = raw.replace(' ', 'T');
  const hasTZ = /[Zz]|[+-]\d{2}:?\d{2}$/.test(iso);
  const d = new Date(hasTZ ? iso : `${iso}+08:00`);
  if (isNaN(d.getTime())) return raw.split('T')[0];
  return d.toLocaleString('en-US', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
};

const calculateStatsForMonth = (historyList, scheduleList, monthStr) => {
  let present = 0, late = 0, absent = 0, overtime = 0;
  const currentDateVal = new Date();
  const todayPH = currentDateVal.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  const timeParts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(currentDateVal);
  const nowMinutes = Number(timeParts.find(p => p.type === 'hour')?.value || 0) * 60 + Number(timeParts.find(p => p.type === 'minute')?.value || 0);

  const monthSchedules = (scheduleList || []).filter(s => {
    const sDateStr = String(s.date || '').split('T')[0];
    return monthStr ? sDateStr.startsWith(monthStr) : true;
  });

  const usedAttendanceIds = new Set();

  monthSchedules.forEach(s => {
    const sDateStr = String(s.date || '').split('T')[0];
    const schedDateVal = parseDateOnly(sDateStr);
    if (!schedDateVal) return;

    // Future shifts and today's incomplete windows cannot be marked absent.
    const [endHour, endMinute] = String(s.end_time || '00:00').split(':').map(Number);
    const shiftEndMinutes = endHour * 60 + (endMinute || 0);
    const hasShiftEnded = sDateStr < todayPH || (sDateStr === todayPH && nowMinutes > shiftEndMinutes + LATE_GRACE_MINUTES);
    if (sDateStr <= todayPH) {
      // Never attach Shift A attendance to Shift B using date-only fallback.
      const record = (historyList || []).find(r => String(r.schedule_id || '') === String(s.id) && !usedAttendanceIds.has(r.id));

      if (record) {
        if (record.id) usedAttendanceIds.add(record.id);
        const status = (record.status || '').toLowerCase();
        
        if (status === 'on leave' || ['Whole Day', '1st Half', '2nd Half'].includes(s.leave_duration)) {
          if (record.time_in && record.time_in !== '--:--') present++;
        } else if (status === 'late') late++;
        else if (status === 'present' || status === 'completed' || status === 'auto clock-out (geofence)') present++;
        else if (['absent', 'missed schedule', 'did not attend', 'missed shift', 'did_not_attend', 'absent today'].includes(status)) absent++;
        else {
          if (record.time_in && record.time_in !== '--:--') present++;
          else if (hasShiftEnded) absent++;
        }
        // Do not infer *approved* overtime from clocked hours.
        // Overtime is reported only when an authoritative approved request feed is available.
      } else if (hasShiftEnded && !['Whole Day', '1st Half', '2nd Half'].includes(s.leave_duration)) {
        absent++;
      }
    }
  });

  return { present, absent, late, overtime };
};

export default function HomeScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { isDark } = useContext(ThemeContext);
  const colors = mobilePalette(isDark ? themeColors.dark : themeColors.light, !isDark);
  const isLight = !isDark;
  const layout = useMobileLayout();
  const styles = React.useMemo(() => getDynamicStyles(colors, isLight, layout), [colors, isLight, layout]);

  const [currentTime, setCurrentTime] = useState(new Date());
  const [user, setUser] = useState({ id: null, name: "Employee", employeeId: "", full_name: "" });
  const [refreshing, setRefreshing] = useState(false);
  const [isNetworkOnline, setIsNetworkOnline] = useState(null);
  const [homeLoadError, setHomeLoadError] = useState('');
  const [monitoringLabel,setMonitoringLabel]=useState('Checking location monitoring');
  useEffect(() => {
    const sub = NetInfo.addEventListener(state => {
      setIsNetworkOnline(Boolean(state.isConnected && state.isInternetReachable !== false));
    });
    return () => sub();
  }, []);
  // C11.2: Keep the attendance UI locked through GPS, selfie and upload.
  const c11ActionRef = useRef(false);
  const [c11ActionBusy, setC11ActionBusy] = useState(false);
  const [attendanceProgress, setAttendanceProgress] = useState('');
  const c11RunAttendance = async task => {
    if (c11ActionRef.current) return;
    c11ActionRef.current = true;
    setC11ActionBusy(true);
    setAttendanceProgress('Preparing attendance…');
    try { await task(); }
    finally { c11ActionRef.current = false; setC11ActionBusy(false); setAttendanceProgress(''); }
  };

  
  const [c12Recovery, setC12Recovery] = useState({ missingRows: [], pendingReview: 0, waitingSync: 0 });
  const overdueMissingCount = useMemo(
    () => c12Recovery.missingRows.filter(item => isRecoveryClockOutOverdue(item, currentTime)).length,
    [c12Recovery.missingRows, currentTime]
  );
  const [rawHistory, setRawHistory] = useState([]);
  const [rawSchedule, setRawSchedule] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(getInitialMonthString());

  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [stats, setStats] = useState({ present: 0, absent: 0, late: 0, overtime: 0 });
  
  const [showMonthlyModal, setShowMonthlyModal] = useState(false);
  const [modalDateFilter, setModalDateFilter] = useState('');

  const [notifications, setNotifications] = useState([]);
  // Count the same unread records shown in Notifications, not request history.
  const [inboxUnread, setInboxUnread] = useState(0);
  const [announcementUnread, setAnnouncementUnread] = useState(0);
  const unreadNotificationCount = inboxUnread + announcementUnread;
  useEffect(() => {
    let active = true;
    let pending = false;
    let refreshAgain = false;
    let accountKey = null;
    const refresh = async () => {
      if (!active || AppState.currentState !== 'active') return;
      if (pending) { refreshAgain = true; return; }
      pending = true;
      try {
        const token = await AsyncStorage.getItem('auth_token');
        let employeeId = await AsyncStorage.getItem('employee_id');
        if (!employeeId) {
          try {
            const stored = JSON.parse(await AsyncStorage.getItem('user') || '{}');
            employeeId = stored.employee_id || stored.employeeId || stored.id;
          } catch {}
        }
        if (!token || !employeeId) {
          if (active) { setInboxUnread(0); setAnnouncementUnread(0); }
          accountKey = null;
          return;
        }
        const key = String(employeeId);
        if (accountKey !== key) {
          accountKey = key;
          if (active) { setInboxUnread(0); setAnnouncementUnread(0); }
        }
        const [inbox, announcements] = await Promise.allSettled([
          axios.get(`${API_URL}/attendance/notifications`, {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 15000
          }).then(response => response.data),
          axios.get(`${API_URL}/emergency-alerts/history`, {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 15000
          })
        ]);
        // The notification screen treats queued offline read IDs as read.
        let pendingReads = new Set();
        try {
          const ids = JSON.parse(await AsyncStorage.getItem(
            `@c15_pending_notification_reads:${key}`
          ) || '[]');
          pendingReads = new Set(Array.isArray(ids) ? ids.map(String) : []);
        } catch {}
        // A late response from a previous login must not change the badge.
        if (!active || token !== await AsyncStorage.getItem('auth_token') || !active) return;
        if (inbox.status === 'fulfilled' && inbox.value?.success &&
            Array.isArray(inbox.value.data)) {
          const unread = new Set(inbox.value.data.filter(n =>
            !n.read_at && !pendingReads.has(String(n.id))
          ).map(n => String(n.id)));
          setInboxUnread(unread.size);
        }
        if (announcements.status === 'fulfilled' &&
            Array.isArray(announcements.value?.data)) {
          const unread = new Set(announcements.value.data.filter(n =>
            !n.read_at
          ).map(n => String(n.id)));
          setAnnouncementUnread(unread.size);
        }
      } catch (error) {
        // Retain the previous successful value on a temporary connection failure.
        console.warn('Unread notification refresh unavailable:', error?.message);
      } finally {
        pending = false;
        if (active && refreshAgain) { refreshAgain = false; void refresh(); }
      }
    };
    void refresh();
    const timer = setInterval(refresh, 30000);
    const changed = DeviceEventEmitter.addListener('c15:attendance-notifications-changed', refresh);
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    const unsubscribeFocus = navigation.addListener('focus', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      changed.remove();
      foreground.remove();
      unsubscribeFocus();
    };
  }, [navigation]);

  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  

  

  const promptBatteryOptimizationOnce = async () => {
    if (Platform.OS !== 'android') return;
    try {
      const hasPrompted = await AsyncStorage.getItem('@has_prompted_battery');
      if (hasPrompted === 'true') return;
      await AsyncStorage.setItem('@has_prompted_battery', 'true');
      Alert.alert(
        "Background Location Tracking",
        "To keep your location tracking active during work shifts while your screen is locked, please set UniVITA's battery usage to 'Unrestricted'.",
        [
          { text: "Dismiss", style: "cancel" },
          {
            text: "Open Settings",
            onPress: async () => {
              try {
                await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
              } catch (err) {
                console.warn("Failed to open battery optimization settings:", err);
              }
            }
          }
        ]
      );
    } catch (error) {
      console.error("Battery prompt error:", error);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const initBackgroundTracking = async () => {
      try {
        const { status: fg } = await Location.requestForegroundPermissionsAsync();
        const { status: bg } = await Location.requestBackgroundPermissionsAsync();
        if (fg !== 'granted' || bg !== 'granted') return;
        if (Platform.OS === 'android') await promptBatteryOptimizationOnce();
      } catch (err) {}
    };
    initBackgroundTracking();
    return () => { isMounted = false; };
  }, []);

  const { currentMinutes, currentTimeStrPHT } = useMemo(() => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(currentTime);

  const h = parseInt(parts.find(p => p.type === 'hour')?.value ?? '0', 10);
  const m = parseInt(parts.find(p => p.type === 'minute')?.value ?? '0', 10);

  return {
    currentMinutes: h * 60 + m,
    currentTimeStrPHT: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
  };
}, [currentTime]);

const greeting = useMemo(() => {
  const h = parseInt(currentTimeStrPHT.split(':')[0], 10);
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}, [currentTimeStrPHT]);

  const todayStr = getTodayString();

  const allTodaySchedules = useMemo(() => {
  const parseMins = (ts) => {
    if (!ts) return 0;
    let cs = String(ts).split('.')[0].replace(',', ':');
    const [h, m] = cs.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  return (rawSchedule || [])
    .filter(s => String(s.date).startsWith(todayStr))
    .map(s => {
      const record = (rawHistory || []).find(r => r.schedule_id != null && String(r.schedule_id) === String(s.id));
      const startMins = parseMins(s.start_time);
      const endMins = parseMins(s.end_time);
      // Shift is past its clock-out grace window entirely
      const isPastGrace = currentMinutes > (endMins + LATE_GRACE_MINUTES);
      // Active window includes the grace period so status stays "IN PROGRESS" / "SCHEDULED" until grace expires
      const isActive = currentMinutes >= (startMins - 30) &&
                       currentMinutes <= (endMins + LATE_GRACE_MINUTES);
      const isPassed = currentMinutes > endMins; 

      const hasClockIn  = record && record.time_in  && record.time_in  !== '--:--' && record.time_in  !== null;
      const hasClockOut = record && record.time_out && record.time_out !== '--:--' && record.time_out !== null;

      let computedStatus = 'SCHEDULED';

      if (hasClockOut) {
        const outMins = parseMins(record.time_out);
        const isEarlyByTime = endMins > 0 && outMins > 0 && outMins < endMins - 5;
        computedStatus = isEarlyByTime ? 'COMPLETED - EARLY CLOCK OUT' : 'COMPLETED';
      } else if (isPastGrace) {
        
        if (hasClockIn && !hasClockOut) {
          computedStatus = 'MISSING CLOCK-OUT';
        } else if (!hasClockIn) {
          computedStatus = 'MISSED SCHEDULE';
        } else {
          computedStatus = 'COMPLETED';
        }
      } else if (isActive) {
        computedStatus = hasClockIn ? 'IN PROGRESS' : 'SCHEDULED';
      } else {
        computedStatus = 'SCHEDULED';
      }

      return {
        ...s,
        startMins,
        endMins,
        isClockedIn: hasClockIn,
        isClockedOut: hasClockOut,
        computedStatus,
        record,
        isPassed,
        isPastGrace,
      };
    })
    .sort((a, b) => a.startMins - b.startMins);
}, [rawSchedule, rawHistory, todayStr, currentMinutes]);

  const todaySchedule = useMemo(() => {
  if (!allTodaySchedules.length) return null;

  // 1. Prefer the shift the user is actively clocked into (regardless of window)
  const activeClockIn = allTodaySchedules.find(s => s.isClockedIn && !s.isClockedOut);
  if (activeClockIn) return activeClockIn;

  // 2. Otherwise, the shift currently in its active or grace window
  //    (start − 30 min  →  end + LATE_GRACE_MINUTES)
  const inActiveWindow = allTodaySchedules.find(s =>
    currentMinutes >= (s.startMins - 30) &&
    currentMinutes <= (s.endMins + LATE_GRACE_MINUTES)
  );
  if (inActiveWindow) return inActiveWindow;

  // 3. Next upcoming shift
  const nextUpcoming = allTodaySchedules.find(s => s.startMins > currentMinutes);
  if (nextUpcoming) return nextUpcoming;

  // 4. Fallback: last shift of the day
  return allTodaySchedules[allTodaySchedules.length - 1] ?? null;
}, [allTodaySchedules, currentMinutes]);

  const attendanceStatus = useMemo(() => {
  if (!todaySchedule) {
    return {
      canClockIn: false,
      canClockOut: false,
      clockOutReason: 'no-schedule',
      graceEndStr: null,
      earlyOpenStr: null,        // NEW
      todayRecord: null,
    };
  }

  const endMins         = todaySchedule.endMins;
  const isPassed        = currentMinutes > endMins;
  const earlyWindowFrom = endMins - EARLY_GRACE_MINUTES;
  const lateWindowTo    = endMins + LATE_GRACE_MINUTES;

  // Late grace boundary (shift end + 15 min) as "HH:MM"
  const graceEndH   = Math.floor(lateWindowTo / 60) % 24;
  const graceEndM   = lateWindowTo % 60;
  const graceEndStr = `${String(graceEndH).padStart(2, '0')}:${String(graceEndM).padStart(2, '0')}`;

  // NEW: Early-open boundary (shift end − 5 min) as "HH:MM"
  const earlyOpenH   = Math.floor(earlyWindowFrom / 60) % 24;
  const earlyOpenM   = earlyWindowFrom % 60;
  const earlyOpenStr = `${String(earlyOpenH).padStart(2, '0')}:${String(earlyOpenM).padStart(2, '0')}`;

  let clockOutReason = null;
  if (currentMinutes < earlyWindowFrom) clockOutReason = 'too-early';
  else if (currentMinutes > lateWindowTo) clockOutReason = 'grace-expired';

  const withinWindow = clockOutReason === null;

  const todayRecord = (rawHistory || []).find(r => r.schedule_id === todaySchedule.id);

  if (todayRecord) {
    const isClockedIn  = !!todayRecord.time_in  && todayRecord.time_in  !== '--:--';
    const isClockedOut = !!todayRecord.time_out && todayRecord.time_out !== '--:--';

  
    let reason;
    if (isClockedOut)         reason = 'already-clocked-out';
    else if (!isClockedIn)    reason = 'not-clocked-in';
    else                      reason = clockOutReason;  

    return {
      canClockIn: false,
      canClockOut: isClockedIn && !isClockedOut && withinWindow,
      clockOutReason: reason,
      graceEndStr,
      earlyOpenStr,
      todayRecord: {
        ...todayRecord,
        time_in:  todayRecord.time_in  || '--:--',
        time_out: todayRecord.time_out || '--:--',
      },
    };
  }

  return {
    canClockIn: !isPassed,
    canClockOut: false,
    clockOutReason: 'not-clocked-in',
    graceEndStr,
    earlyOpenStr,
    todayRecord: null,
  };
}, [todaySchedule, rawHistory, currentMinutes]);

  
  // Report only an explicitly observed device-permission/service change.
  // This does not replace the existing permission prompt for attendance.
  const locationDisabledReportedRef = useRef(false);
  

const reportLocationDisabled = useCallback(
  async (reason, observedAt) => {
    if (locationDisabledReportedRef.current) return;

    const token = await AsyncStorage.getItem('auth_token');
    if (!token) return;

    const response = await axios.post(
      `${API_URL}/instructor/location-permission`,
      {
        state: 'disabled',
        reason,
        observed_at: observedAt
      },
      {
        headers: {
          Authorization: `Bearer ${token}`
        },
        timeout: 12000
      }
    );

    if (response.data?.success && !response.data?.ignored) {
      locationDisabledReportedRef.current = true;
    }
  },
  []
);


  const trackingRef = useRef({ allTodaySchedules, todaySchedule, currentMinutes });

  const loadDataRef = useRef(null); 
  useEffect(() => {
    trackingRef.current = { allTodaySchedules, todaySchedule, currentMinutes };
  }, [allTodaySchedules, todaySchedule, currentMinutes]);

  
  useEffect(() => {
  let isCancelled = false;
  let checkInProgress = false;

  const checkAndManageTracking = async (forceRestart = false) => {
    if (isCancelled || checkInProgress) return;
    checkInProgress = true;
    const { allTodaySchedules, todaySchedule, currentMinutes } = trackingRef.current;
    try {
      const hasActiveOrUpcomingShift = allTodaySchedules.some(shift => {
        const startMinutes = shift.startMins;
        const endMinutes = shift.endMins;
        const isClockedIn = shift.isClockedIn && !shift.isClockedOut;
        const isShiftTimeValid = currentMinutes <= endMinutes;

        return (isClockedIn && isShiftTimeValid) || (currentMinutes >= (startMinutes - 30) && currentMinutes <= endMinutes);
      });

      if (hasActiveOrUpcomingShift) {
        let permissionFailureReason = null;
let permissionObservedAt = null;
        try {
          const gpsHardwareOn = await Location.hasServicesEnabledAsync();
          const { status: fgStatus } = await Location.getForegroundPermissionsAsync();
          if (!gpsHardwareOn) permissionFailureReason = 'services_disabled';
          else if (fgStatus === 'denied') permissionFailureReason = 'permission_denied';
          else if (fgStatus !== 'granted') permissionFailureReason = 'permission_undetermined';
        } catch (permErr) {
          // A native API failure is not evidence of disabled location permission.
          console.warn('Unable to check location permission:', permErr);
          return;
        }

        if (
  permissionFailureReason === 'permission_denied' ||
  permissionFailureReason === 'services_disabled'
) {
  permissionObservedAt = new Date().toISOString();
}

        if (permissionFailureReason) {
          if(!isCancelled) setMonitoringLabel(permissionFailureReason==='services_disabled'?'Location services disabled':permissionFailureReason==='permission_denied'?'Location permission denied':'Location permission not verified');
          // Report first; a native task-stop error must not prevent reporting.
          if (forceRestart) locationDisabledReportedRef.current = false;
          // Do not falsely classify an unknown permission state as disabled.
          const hasOpenShift = allTodaySchedules.some(shift =>
            shift.isClockedIn && !shift.isClockedOut && currentMinutes <= shift.endMins);
          if (hasOpenShift && permissionFailureReason !== 'permission_undetermined') {
            try {
              await reportLocationDisabled(
  permissionFailureReason,
  permissionObservedAt
);
            } catch (reportError) {
              console.warn('Location-disabled report could not be delivered:', reportError?.message);
              // The server retains Signal Lost when device state is unknown.
            }
          }
          try {
            if (await TaskManager.isTaskRegisteredAsync(LOCATION_TASK_NAME)) {
              await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
            }
          } catch (stopError) {
            console.warn('Unable to stop location task:', stopError?.message);
          }
          return;
        }

        // Attendance acquisition has priority over periodic foreground fixes.
        // The existing background task remains active during this brief deferral.
        if (c11ActionRef.current || AppState.currentState !== 'active') return;
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const latitude = Number(loc?.coords?.latitude);
        const longitude = Number(loc?.coords?.longitude);
        const accuracy = loc?.coords?.accuracy == null ? NaN : Number(loc.coords.accuracy);
        const measuredAt = Number(loc?.timestamp);
        const ageMs = Date.now() - measuredAt;
        const usable = Number.isFinite(latitude) && Number.isFinite(longitude)
          && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
          && !(latitude === 0 && longitude === 0)
          && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100
          && Number.isFinite(measuredAt) && ageMs >= -10000 && ageMs <= 60000
          && loc?.mocked !== true;

        if (!isCancelled) setMonitoringLabel(usable ? 'Sending location update' : 'Location update not verified');
        if (!isCancelled && usable) {
          const result = await sendLocationPing(
            latitude, longitude, true, todaySchedule?.place || 'Campus',
            { accuracy, timestamp: new Date(measuredAt).toISOString() }
          );
          if (result?.success) {
            if(!isCancelled) setMonitoringLabel('Location update received');
            locationDisabledReportedRef.current = false;
            await setTrackingEnabled(true);
          } else if(!isCancelled) { setMonitoringLabel('Location update not confirmed'); }
        }

        const isRegistered = await TaskManager.isTaskRegisteredAsync(LOCATION_TASK_NAME);
        if (forceRestart && isRegistered) await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);

        if (!isRegistered || forceRestart) {
          const { status: bgStatus } = await Location.getBackgroundPermissionsAsync();
          if (bgStatus === 'granted') {
            await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
              accuracy: Location.Accuracy.High,
              timeInterval: 15000,
              distanceInterval: 0,
              showsBackgroundLocationIndicator: true,
              foregroundService: {
                notificationTitle: "Tracking Active",
                notificationBody: "Monitoring location for active shift",
                notificationColor: colors.primary
              },
            });
          }
        }
      } else {
        if(!isCancelled) setMonitoringLabel('Monitoring inactive');
        locationDisabledReportedRef.current = false;
        const isRegistered = await TaskManager.isTaskRegisteredAsync(LOCATION_TASK_NAME);
        if (isRegistered) {
          await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
        }
        await setTrackingEnabled(false);
        await sendLocationPing(0, 0, false, 'Shift Ended');
      }
    } catch (err) {
      // A timeout or network error is not evidence that GPS was disabled.
      if(!isCancelled) setMonitoringLabel('Location update not verified');
      console.warn('Location tracking check failed:', err?.message || err);
    } finally {
      checkInProgress = false;
    }
  };

  checkAndManageTracking();

  const subscription = AppState.addEventListener('change', state => {
    if (state === 'active') {
      checkAndManageTracking(true);
      loadDataRef.current?.();  
    }
  });

  const interval = setInterval(() => checkAndManageTracking(false), 15000);

  return () => {
    isCancelled = true;
    subscription.remove();
    clearInterval(interval);
  };
}, [colors.primary, reportLocationDisabled]);

  const captureSelfie = async () => {
  const { status } = await ImagePicker.requestCameraPermissionsAsync();
  if (status !== 'granted') {
    Alert.alert('Camera permission needed', 'Please allow camera access to clock in.');
    return null;
  }

  const result = await ImagePicker.launchCameraAsync({
    quality: 0.45,        
    cameraType: 'front',
    allowsEditing: false,
    exif: false,          
  });

  if (result.canceled || !result.assets || !result.assets[0]) return null;

  let asset = result.assets[0];
  const MAX_BYTES = 4 * 1024 * 1024; 

  
  if (asset.fileSize && asset.fileSize > MAX_BYTES) {
    try {
      const { manipulateAsync, SaveFormat } = require('expo-image-manipulator');
      const resized = await manipulateAsync(
        asset.uri,
        [{ resize: { width: 1080 } }],    
        { compress: 0.55, format: SaveFormat.JPEG }
      );
      return resized.uri;
    } catch (err) {
      console.error('Selfie compression failed:', err);
      Alert.alert(
        'Photo Too Large',
        'Your photo could not be compressed. In your phone\'s Camera settings, please reduce the photo resolution, or step back so the subject is smaller in the frame.'
      );
      return null;
    }
  }

  return asset.uri;
};

  const computeMonthlyStats = useCallback((historyList, scheduleList, monthStr) => {
    const result = calculateStatsForMonth(historyList, scheduleList, monthStr);
    setStats(result);
  }, []);

  const fetchNotifications = async (empId, token) => {
    if (!empId || !token) return;
    setLoadingNotifications(true);
    try {
      const config = { headers: { Authorization: `Bearer ${token}` } };
      const [leavesRes, overtimeRes, correctionsRes, appealsRes] = await Promise.allSettled([
        axios.get(`${API_URL}/leave-requests/history/${empId}`, config),
        axios.get(`${API_URL}/overtime-requests`, config),
        axios.get(`${API_URL}/attendance/corrections/user/${empId}`, config),
        axios.get(`${API_URL}/attendance-appeals/user/${empId}`, config),
      ]);

      let aggregated = [];
      const processItems = (res, type, titleField, dateField) => {
        if (res.status === 'fulfilled' && Array.isArray(res.value.data)) {
          res.value.data.forEach(item => {
            const status = (item.status || '').toLowerCase();
            if (status === 'approved' || status === 'rejected') {
              aggregated.push({
                id: `${type}_${item.id}`,
                type: type,
                title: `${type} Request: ${item[titleField] || ''}`,
                status: status,
                date: item.reviewed_at || item[dateField] || item.updated_at || item.created_at,
                remarks: item.admin_remarks || (status === 'approved' ? 'Your request has been approved.' : 'Your request was not approved.')
              });
            }
          });
        }
      };

      processItems(leavesRes, 'Leave', 'type', 'request_date');
      processItems(overtimeRes, 'Overtime', 'date', 'created_at');
      processItems(correctionsRes, 'Correction', 'attendance_date', 'attendance_date');
      processItems(appealsRes, 'Appeal', 'date', 'submitted_at');

      aggregated.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
      setNotifications(aggregated);
    } catch (err) {
      console.error('Failed to fetch request notifications:', err);
    } finally {
      setLoadingNotifications(false);
    }
  };

  const loadData = useCallback(async () => {
    setHomeLoadError('');
    try {
      const rawUser = await AsyncStorage.getItem('user');
      const token = await AsyncStorage.getItem('auth_token');
      if (rawUser) {
        const parsed = JSON.parse(rawUser);
        const empId = parsed.employee_id;
        setUser({ ...parsed, employeeId: empId });
        const schedule = await fetchUserSchedule(empId);
        const history = await fetchAttendanceHistory(empId);
        const [recovery, localEvents] = await Promise.all([
          fetchC12AttendanceRecovery(empId).catch(() => null),
          getC12LocalAttendanceEvents().catch(() => null)
        ]);
        const monitored = recovery?.success ? recovery.data : [];
        setC12Recovery({
          missingRows: monitored.filter(e => e.status === 'MISSING_CLOCK_OUT'),
          pendingReview: monitored.filter(e => ['OFFLINE_PENDING_REVIEW','PENDING_HR_REVIEW'].includes(e.status)).length,
          waitingSync: localEvents?.success ? localEvents.data.length : 0
        });
        
        setRawHistory(history || []);
        setRawSchedule(schedule || []);
        computeMonthlyStats(history || [], schedule || [], selectedMonth);
        await fetchNotifications(empId, token);
      }
    } catch (error) {
      console.error('LoadData error:', error);
      setHomeLoadError('Unable to refresh attendance data. Previously loaded information may be outdated.');
    }
  }, [selectedMonth, computeMonthlyStats]);

  useEffect(() => { computeMonthlyStats(rawHistory, rawSchedule, selectedMonth); }, [selectedMonth, rawHistory, rawSchedule, computeMonthlyStats]);

  useEffect(() => {
  loadDataRef.current = loadData;
}, [loadData]);

  
const handleClockIn = async () => {
  // 1. Check today's schedule
  if (!todaySchedule) {
    return Alert.alert(
      'Notice',
      'No schedule available for today.'
    );
  }

  // 2. Check approved leave restrictions
  if (isBlockedByLeave) {
    if (leaveDuration === 'Whole Day') {
      return Alert.alert(
        'On Approved Leave',
        'You have an approved Whole Day leave for today. Please contact HR if you wish to cancel your leave and work.'
      );
    }

    if (leaveDuration === '1st Half') {
      return Alert.alert(
        'On Approved Leave (1st Half)',
        'You are on leave this morning. Clock-in will become available at 12:00 PM.'
      );
    }

    if (leaveDuration === '2nd Half') {
      return Alert.alert(
        'On Approved Leave (2nd Half)',
        'You are on leave this afternoon. Clock-in is only available before 12:00 PM.'
      );
    }

    return;
  }

  // 3. C06: Prevent duplicate offline clock-ins
  try {
    const rawQueue = await AsyncStorage.getItem(
      OFFLINE_QUEUE_KEY
    );

    if (rawQueue) {
      const queued = JSON.parse(rawQueue) || [];

      const alreadyQueued =
        Array.isArray(queued) &&
        queued.some(
          q =>
            q.action === 'clock-in' &&
            String(q.payload?.schedule_id) ===
              String(todaySchedule.id)
        );

      if (alreadyQueued) {
        Alert.alert(
          'Clock-In Already Saved',
          'A clock-in for this shift is already saved offline. Please wait for synchronization or HR verification.',
          [{ text: 'OK' }]
        );
        return;
      }
    }
  } catch (e) {
    console.warn(
      'Queue read failed in clock-in guard:',
      e
    );

    Alert.alert(
      'Attendance Unavailable',
      'Unable to check saved offline attendance. Please try again.'
    );
    return;
  }

  // 4. Check pending leave
  if (isLeavePending) {
    Alert.alert(
      'Pending Leave Found',
      'You have a pending leave request for today. If you clock in, your leave request will be automatically cancelled. Do you want to proceed?',
      [
        {
          text: 'Cancel',
          style: 'cancel'
        },
        {
          text: 'Clock In',
          style: 'destructive',
          onPress: () => {
            c11RunAttendance(executeClockIn);
          }
        }
      ]
    );
    return;
  }

  // 5. Continue normal clock-in
  await executeClockIn();

  // 6. Actual clock-in process
  async function executeClockIn() {
    try {
      // Check fake/mock GPS
      try {
        const { isLocationMocked } =
          await isMockingLocation();

        if (isLocationMocked === true) {
          Alert.alert(
            'Security Alert',
            'Mock location detected. Please disable fake GPS apps or mock-location settings before clocking in.'
          );
          return;
        }
      } catch (e) {
        console.warn(
          'Mock location check failed (non-blocking):',
          e?.message || e
        );
      }

      // Verify GPS services and permission
      await ensureAttendanceLocationReady(true);

      // Capture required selfie
      const selfieUri = await captureSelfie();

      if (!selfieUri) {
        Alert.alert(
          'Action Required',
          'A selfie is mandatory for clock-in.'
        );
        return;
      }

      // C08: Request fresh, accurate GPS after selfie
      setAttendanceProgress('Verifying location…');
      const location = await getReliableAttendanceLocation();
      setAttendanceProgress('Submitting attendance…');

      // Submit clock-in to backend
      
const result = await clockIn({
  employee_id: String(user.employeeId || ''),
  latitude: String(location.coords.latitude),
  longitude: String(location.coords.longitude),

  // C08: GPS accuracy and timestamp
  gps_accuracy: String(location.coords.accuracy),
  gps_timestamp: new Date(location.timestamp).toISOString(),

  location_enabled: 'true',
  schedule_id: String(todaySchedule.id),
  selfie: selfieUri
});
if (result.success || result.queued) {
  await rememberLocalShift(todaySchedule, user.id, Boolean(result.queued)).catch(() => {});
  DeviceEventEmitter.emit('univita:shift-changed');
}



      // Successful online clock-in
      if (result.success) {
        Alert.alert(
          'Success',
          result.message
        );

        try {
          await setTrackingEnabled(true);
        } catch (e) {
          console.warn(
            'Enable tracking failed:',
            e
          );
        }

        await startBackgroundTracking(colors.primary);
        await loadData();

      // C06: Clock-in saved offline
      } else if (result.queued) {
        Alert.alert(
          'Saved Offline',
          result.message
        );

        try {
          await setTrackingEnabled(true);
        } catch (e) {
          console.warn(
            'Enable tracking failed:',
            e
          );
        }

        await startBackgroundTracking(colors.primary);
        await loadData();

      // Backend rejected clock-in
      } else {
        Alert.alert(
          'Clock-In Error',
          result.message ||
            'Clock-in could not be completed.'
        );
      }

    } catch (error) {
      console.warn(
        'Clock-in error:',
        error?.message || error
      );

      Alert.alert(
        'Clock-In Unavailable',
        error?.message ||
          'Unable to verify attendance location. Please try again.'
      );
    }
  }
};


// ==========================================
// CLOCK OUT
// ==========================================

const handleClockOut = async () => {
  // 1. Check today's schedule
  if (!todaySchedule) {
    return Alert.alert(
      'Notice',
      'No schedule available for today.'
    );
  }

  // 2. Check mock GPS
  try {
    const { isLocationMocked } =
      await isMockingLocation();

    if (isLocationMocked === true) {
      Alert.alert(
        'Security Alert',
        'Mock location detected. Please disable fake GPS apps or mock-location settings before clocking out.'
      );
      return;
    }
  } catch (e) {
    console.warn(
      'Mock location check failed (non-blocking):',
      e?.message || e
    );
  }

  // 3. C06: Prevent duplicate offline clock-outs
  try {
    const rawQueue = await AsyncStorage.getItem(
      OFFLINE_QUEUE_KEY
    );

    if (rawQueue) {
      const queued = JSON.parse(rawQueue) || [];

      const alreadyQueued =
        Array.isArray(queued) &&
        queued.some(
          q =>
            q.action === 'clock-out' &&
            String(q.payload?.schedule_id) ===
              String(todaySchedule.id)
        );

      if (alreadyQueued) {
        Alert.alert(
          'Clock-Out Already Saved',
          'A clock-out for this shift is already saved offline. Please wait for synchronization or HR verification.',
          [{ text: 'OK' }]
        );
        return;
      }
    }
  } catch (e) {
    console.warn(
      'Queue read failed in clock-out guard:',
      e
    );

    Alert.alert(
      'Attendance Unavailable',
      'Unable to check saved offline attendance. Please try again.'
    );
    return;
  }

  // 4. Check clock-out time window
  const endMins = todaySchedule.endMins;

  const earlyWindowFrom =
    endMins - EARLY_GRACE_MINUTES;

  const lateWindowTo =
    endMins + LATE_GRACE_MINUTES;

  // 5. Too early to clock out
  if (currentMinutes < earlyWindowFrom) {
    Alert.alert(
      'Early Clock-Out',
      `Clock-out opens ${EARLY_GRACE_MINUTES} minutes before your shift ends at ` +
        `${formatTo12H(todaySchedule.end_time)}. Do you wish to request a correction for an early departure?`,
      [
        {
          text: 'Cancel',
          style: 'cancel'
        },
        {
          text: 'Request',
          onPress: () =>
            navigation.navigate('Requests', {
              prefillTab: 'correction',
              prefillDate: getTodayString(),
              prefillType: 'clock_out',
              prefillTime: currentTimeStrPHT,
              prefillReason: 'Early departure requested',
              prefillScheduleId: todaySchedule?.id
            })
        }
      ]
    );
    return;
  }

  // 6. Too late to clock out
  if (currentMinutes > lateWindowTo) {
    Alert.alert(
      'Grace Period Expired',
      `The ${LATE_GRACE_MINUTES}-minute clock-out grace period ended at ` +
        `${formatTo12H(attendanceStatus.graceEndStr)}. Please file an Overtime request ` +
        `or an Attendance Correction for this shift.`,
      [{ text: 'OK' }]
    );
    return;
  }

  // 7. C08: Verify GPS and submit clock-out
  try {
    await ensureAttendanceLocationReady(true);

    // Capture selfie
    const selfieUri = await captureSelfie();

    if (!selfieUri) {
      Alert.alert(
        'Action Required',
        'A selfie is mandatory for clock-out.'
      );
      return;
    }

    // C08: Obtain accurate and recent GPS
    setAttendanceProgress('Verifying location…');
      const location = await getReliableAttendanceLocation();
      setAttendanceProgress('Submitting attendance…');

    // 8. Submit clock-out
    
const result = await clockOut({
  employee_id: String(user.employeeId || ''),
  latitude: String(location.coords.latitude),
  longitude: String(location.coords.longitude),

  // C08: GPS accuracy and timestamp
  gps_accuracy: String(location.coords.accuracy),
  gps_timestamp: new Date(location.timestamp).toISOString(),

  location_enabled: 'false',
  schedule_id: String(todaySchedule.id),
  selfie: selfieUri
});
if (result.success) await clearLocalShift(user.id).catch(() => {});
if (result.success || result.queued) DeviceEventEmitter.emit('univita:shift-changed');



    // 9. Successful online clock-out
    if (result.success) {
      Alert.alert(
        'Success',
        result.message
      );

      try {
        const isRegistered =
          await TaskManager.isTaskRegisteredAsync(
            LOCATION_TASK_NAME
          );

        if (isRegistered) {
          await Location.stopLocationUpdatesAsync(
            LOCATION_TASK_NAME
          );
        }
      } catch (e) {
        console.warn(
          'Stop background tracking failed:',
          e
        );
      }

      await loadData();

    // 10. C06: Saved offline for HR verification
    } else if (result.queued) {
      Alert.alert(
        'Saved Offline',
        result.message
      );

      await loadData();

    // 11. Backend rejected clock-out
    } else {
      Alert.alert(
        'Clock-Out Error',
        result.message ||
          'Clock-out could not be completed.'
      );
    }

  } catch (error) {
    console.warn(
      'Clock-out error:',
      error?.message || error
    );

    Alert.alert(
      'Clock-Out Unavailable',
      error?.message ||
        'Unable to verify attendance location. Please try again.'
    );
  }
};


  useEffect(() => { const timer = setInterval(() => setCurrentTime(new Date()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => { loadData(); }, [loadData]);
  const onRefresh = async () => { setRefreshing(true); await loadData(); setRefreshing(false); };
  
  const formattedDate = currentTime.toLocaleDateString('en-US', {
  timeZone: 'Asia/Manila',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
  const formattedTime = currentTime.toLocaleTimeString('en-US', {
  timeZone: 'Asia/Manila',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
  
  const formatNameForDisplay = (name) => {
    if (!name) return "";
    const parts = name.split(" ");
    if (parts.length > 2) return `${parts.slice(0, parts.length - 1).join(" ")}\n${parts[parts.length - 1]}`;
    return name;
  };

  const formatTo12H = (timeStr) => {
    if (!timeStr || timeStr === '--:--' || timeStr === '00:00:00' || timeStr == null) return '—';
    const timePart = String(timeStr).includes('T') ? String(timeStr).split('T')[1].split('Z')[0] : String(timeStr);
    const cleanTime = timePart.split('.')[0].replace(',', ':');
    const [rawH, rawM] = cleanTime.split(':');
    const h = parseInt(rawH, 10);
    const m = parseInt(rawM, 10) || 0;
    if (isNaN(h)) return timeStr;
    const ampm = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 || 12;
    return `${hour12}:${String(m).padStart(2, '0')} ${ampm}`;
  };

  const formatMonthDisplay = (yyyyMm, month = 'long') => {
    if (!yyyyMm || !yyyyMm.includes('-')) return yyyyMm;
    const [y, m] = yyyyMm.split('-');
    const dateObj = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1);
    return dateObj.toLocaleDateString('en-US', { month, year: 'numeric' });
  };

  const monthlySummaries = useMemo(() => {
    const map = {};
    const allMonths = new Set();
    rawSchedule.forEach(s => { if (s.date) allMonths.add(String(s.date).substring(0, 7)); });
    rawHistory.forEach(r => { const d = r.date || r.attendance_date; if (d) allMonths.add(String(d).substring(0, 7)); });

    Array.from(allMonths).forEach(mKey => { map[mKey] = { monthYear: mKey, ...calculateStatsForMonth(rawHistory, rawSchedule, mKey) }; });
    return Object.values(map).sort((a, b) => b.monthYear.localeCompare(a.monthYear));
  }, [rawSchedule, rawHistory]);

  const filteredMonthlySummaries = useMemo(() => {
    if (!modalDateFilter.trim()) return monthlySummaries;
    const query = modalDateFilter.trim().toLowerCase();
    return monthlySummaries.filter(item => {
      const fullDisplay = formatMonthDisplay(item.monthYear).toLowerCase();
      return item.monthYear.toLowerCase().includes(query) || fullDisplay.includes(query);
    });
  }, [monthlySummaries, modalDateFilter]);

  const getModalStatusStyle = (sched) => {
  const status = (sched.computedStatus || sched.attendance_status || '').toUpperCase();

  if (sched.leave_duration === 'Whole Day' || status.includes('ON LEAVE')) {
    return { label: 'ON LEAVE', bg: isLight ? '#DBEAFE' : 'rgba(37,99,235,.15)', text: isLight ? '#1D4ED8' : '#93C5FD' };
  }
  if (['1st Half', '2nd Half'].includes(sched.leave_duration)) {
    return { label: `${sched.leave_duration.toUpperCase()} LEAVE`, bg: isLight ? '#CCFBF1' : 'rgba(13,148,136,.15)', text: isLight ? '#0F766E' : '#5EEAD4' };
  }
  if (status.includes('MISSING CLOCK-OUT')) {
    return { label: 'MISSING CLOCK-OUT', bg: isLight ? '#FEE2E2' : 'rgba(248, 113, 113, 0.15)', text: isLight ? '#DC2626' : '#F87171' };
  }
  else if (status.includes('MISSED SHIFT') || status.includes('ABSENT') || status.includes('DID NOT ATTEND') || status.includes('MISSED SCHEDULE')) {
    return { label: 'MISSED SCHEDULE', bg: isLight ? '#FEE2E2' : 'rgba(248, 113, 113, 0.15)', text: isLight ? '#DC2626' : '#F87171' };
  }
  else if (status.includes('EARLY') || status.includes('CLOCK OUT') || status.includes('DEPARTURE')) {
    
    return { label: 'EARLY CLOCK-OUT', bg: isLight ? '#FEF3C7' : 'rgba(251, 191, 36, 0.15)', text: isLight ? '#B45309' : '#FBBF24' };
  }
  else if (status.includes('COMPLETED') || status.includes('PRESENT')) {
    return { label: 'COMPLETED', bg: isLight ? '#ECFDF5' : 'rgba(52, 211, 153, 0.15)', text: isLight ? '#059669' : '#34D399' };
  }
  else if (status.includes('IN PROGRESS') || status.includes('LATE')) {
    return { label: status, bg: isLight ? '#FEF3C7' : 'rgba(251, 191, 36, 0.15)', text: isLight ? '#D97706' : '#FBBF24' };
  }
  else {
    return { label: 'SCHEDULED', bg: isLight ? '#EFF6FF' : 'rgba(37, 99, 235, 0.15)', text: isLight ? '#2563EB' : '#60A5FA' };
  }
};

  // Defensive fallback: if the API only reported status (no duration), treat it as Whole Day
const leaveDuration =
  todaySchedule?.leave_duration ||
  (todaySchedule?.attendance_record_status === 'On Leave' ? 'Whole Day' : null);

const currentHour = parseInt(currentTimeStrPHT.split(':')[0], 10);
const isPastNoon = currentHour >= 12;

let isBlockedByLeave = false;
if (leaveDuration === 'Whole Day') {
  isBlockedByLeave = true;
} else if (leaveDuration === '1st Half' && !isPastNoon) {
  isBlockedByLeave = true; // Blocked before 12 PM
} else if (leaveDuration === '2nd Half' && isPastNoon) {
  isBlockedByLeave = true; // Blocked after 12 PM
}

const finalCanClockIn = todaySchedule !== null && attendanceStatus.canClockIn && !isBlockedByLeave;
const finalCanClockOut = todaySchedule !== null && attendanceStatus.canClockOut;

const hasClockedInToday =
  !!attendanceStatus.todayRecord?.time_in &&
  attendanceStatus.todayRecord.time_in !== '--:--';

const isPendingCorrection = attendanceStatus.todayRecord?.correction_status === 'pending';

const isLeavePending =
  todaySchedule?.attendance_record_status === 'Pending Leave' &&
  !isPendingCorrection &&
  !hasClockedInToday;

const isAppealPending =
  todaySchedule?.attendance_record_status === 'Pending Appeal' &&
  !hasClockedInToday;

const canClockOutNow =
  finalCanClockOut && !isPendingCorrection && !isLeavePending && !isAppealPending;

  // Unavailable actions remain tappable for explanation, but never enter
  // the attendance handler. The original eligibility rules remain authoritative.
  const unavailableAttendanceMessage = (label) => {
    if (c11ActionRef.current || c11ActionBusy) return 'Attendance is being processed. Please wait.';
    if (!todaySchedule) return homeLoadError
      ? 'Unable to verify your schedule. Refresh and try again.'
      : 'No schedule available for today.';
    const reason = attendanceStatus.clockOutReason;
    if (label === 'Clock In' || !hasClockedInToday) {
      if (isBlockedByLeave) {
        if (leaveDuration === '1st Half') return 'Approved morning leave. Clock-in opens at 12:00 PM, subject to your schedule.';
        if (leaveDuration === '2nd Half') return 'Approved afternoon leave. Clock-in is restricted from 12:00 PM.';
        return 'Approved whole-day leave. Contact HR if you need to work.';
      }
    }
    if (reason === 'already-clocked-out') return 'Attendance already completed for this shift.';
    if (label === 'Clock In') {
      if (hasClockedInToday) return 'You have already clocked in for this shift.';
      if (isPendingCorrection) return 'Attendance correction is under HR review.';
      if (isAppealPending) return 'Attendance appeal is under HR review.';
      if (currentMinutes > todaySchedule.endMins) return 'This shift has ended. Review your attendance history.';
      return 'Clock-in is unavailable for this shift.';
    }
    if (isPendingCorrection) return 'Attendance correction is under HR review.';
    if (isAppealPending) return 'Attendance appeal is under HR review.';
    if (isLeavePending) return 'Leave request pending. Clock in first if you intend to work.';
    if (!hasClockedInToday || reason === 'not-clocked-in') return 'Clock in before clocking out.';
    if (reason === 'too-early') return `Clock-out opens at ${formatTo12H(attendanceStatus.earlyOpenStr)}.`;
    if (reason === 'grace-expired') return 'Clock-out window closed. Submit a correction if needed.';
    return 'Clock-out is unavailable for this shift.';
  };

  const attendanceButtons = [
    { label: 'Clock In', enabled: finalCanClockIn, handler: handleClockIn },
    { label: 'Clock Out', enabled: !finalCanClockIn && canClockOutNow, handler: handleClockOut },
  ];

  return (
    <>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={styles.safeArea.backgroundColor} />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={isLight ? colors.textPrimary : "#FFFFFF"} />} showsVerticalScrollIndicator={false}>
          
          <View style={styles.heroHeaderRow}>
            <Text style={styles.greeting}>{greeting}</Text>
            <View style={styles.liveBadgeContainer}>
              <View style={[styles.liveDot, isNetworkOnline === false && { backgroundColor: '#D97706' }]} />
              <Text style={styles.liveBadgeText}>{isNetworkOnline === null ? 'Checking' : isNetworkOnline ? 'Online' : 'Offline'}</Text>
            </View>
          </View>

          <View style={styles.userHeaderRow}>
            <Text style={styles.userName}>{formatNameForDisplay(user.full_name || user.name)}</Text>
            <TouchableOpacity 
              accessibilityRole="button" accessibilityLabel="Notifications" style={styles.notificationBtn} 
              onPress={() => navigation.navigate('Notifications')} 
              activeOpacity={0.7}
            >
              <Bell size={22} color={isLight ? colors.textPrimary : colors.textPrimary} strokeWidth={1.8} />
              {unreadNotificationCount > 0 && (
                <View style={styles.notificationBadge}>
                  <Text style={styles.notificationBadgeText}>{unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          {!!homeLoadError && (
            <TouchableOpacity onPress={loadData} accessibilityRole="button" style={{ padding: 12, borderWidth: 1, borderColor: '#D97706', borderRadius: 12, marginBottom: 12 }}>
              <Text style={{ color: colors.textPrimary }}>{homeLoadError} Tap to retry.</Text>
            </TouchableOpacity>
          )}
          <View style={{backgroundColor:colors.surface,borderRadius:18,borderWidth:1,borderColor:colors.border,marginBottom:16,overflow:'hidden'}}>
            <LinearGradient colors={colors.heroGradient} start={{x:0,y:0}} end={{x:1,y:1}}>
              <View style={styles.glassBanner}>
                <Text style={styles.bannerDateText}>{formattedDate}</Text>
                <Text style={styles.bannerTimeText}>{formattedTime}</Text>
              </View>
            </LinearGradient>
          <View style={[styles.card,{borderWidth:0,borderRadius:0,marginBottom:0}]}>
            <View style={styles.cardHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={styles.cardTitle}>Assigned shift</Text>
                {allTodaySchedules.length > 1 && <View style={styles.shiftBadge}><Text style={styles.shiftBadgeText}>{allTodaySchedules.length}</Text></View>}
              </View>
              {allTodaySchedules.length > 1 && <TouchableOpacity onPress={() => setShowScheduleModal(true)}><Text style={styles.seeAllText}>View shifts</Text></TouchableOpacity>}
            </View>
            {todaySchedule ? (
              <View style={styles.scheduleBody}>
                {(() => {
                  let shiftStatus = todaySchedule.computedStatus ? todaySchedule.computedStatus.toUpperCase() : 'SCHEDULED';
                  let statusBadgeStyle = styles.statusScheduled;
                  let statusBadgeTextColor = isLight ? '#475569' : '#CBD5E1';

                  if (shiftStatus.includes('MISS') || shiftStatus.includes('ABSENT') || shiftStatus.includes('DID NOT ATTEND')) {
  statusBadgeStyle = { backgroundColor: isLight ? '#FEE2E2' : 'rgba(248, 113, 113, 0.15)' };
  statusBadgeTextColor = isLight ? '#DC2626' : '#F87171';
} else if (shiftStatus.includes('IN PROGRESS') || shiftStatus.includes('LATE')) {
  statusBadgeStyle = styles.statusInProgress;
  statusBadgeTextColor = isLight ? '#059669' : '#34D399';
} else if (shiftStatus.includes('EARLY') || shiftStatus.includes('CLOCK OUT') || shiftStatus.includes('DEPARTURE')) {
 
  shiftStatus = 'EARLY CLOCK-OUT';
  statusBadgeStyle = { backgroundColor: isLight ? '#FEF3C7' : 'rgba(251, 191, 36, 0.15)' };
  statusBadgeTextColor = isLight ? '#B45309' : '#FBBF24';
} else if (shiftStatus.includes('COMPLETED') || shiftStatus.includes('PRESENT')) {
  shiftStatus = 'COMPLETED';
  statusBadgeStyle = { backgroundColor: isLight ? '#ECFDF5' : 'rgba(52, 211, 153, 0.15)' };
  statusBadgeTextColor = isLight ? '#059669' : '#34D399';
} else { 
  shiftStatus = 'SCHEDULED'; 
}

                  return (
                    <>
                      <View style={styles.scheduleRow}>
                        
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', flexWrap:'wrap', gap:6, justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                            <Text style={styles.scheduleSubLabel}>Shift hours</Text>
                            <View style={[styles.statusBadge, statusBadgeStyle]}>
                              <Text style={[styles.statusBadgeText, { color: statusBadgeTextColor }]}>{shiftStatus}</Text>
                            </View>
                          </View>
                          <Text style={styles.scheduleDataText}>{formatTo12H(todaySchedule.start_time)} – {formatTo12H(todaySchedule.end_time)}</Text>
                        </View>
                      </View>
                      <View style={styles.scheduleRow}>
                        
                        <View style={{flex:1,minWidth:0}}><Text style={styles.scheduleSubLabel}>Location</Text><Text style={styles.scheduleDataText}>{todaySchedule.place}</Text></View>
                      </View>
                      
                      <View style={styles.scheduleRow}>
  
  <View style={{flex:1,minWidth:0}}>
    <Text style={styles.scheduleSubLabel}>Course / Department</Text>
    <Text style={styles.scheduleDataText}>
      {todaySchedule.course || "General Assignment"}
      {todaySchedule.program_name ? ` (${todaySchedule.program_name})` : ''}
    </Text>
  </View>
</View>
                    </>
                  );
                })()}
              </View>
            ) : <View style={styles.emptyState}><Text style={styles.emptyStateText}>{homeLoadError?'Unable to verify schedule.':'No shift scheduled today.'}</Text></View>}
          </View>

          <View style={[styles.card,{borderWidth:0,borderRadius:0,marginBottom:0,backgroundColor:colors.secondarySurface}]}>
            <View style={styles.cardHeader}><Text style={styles.cardTitle}>Attendance</Text></View>
            <View style={{padding:14, flexDirection:'row', flexWrap:'wrap', gap:12}}>
              {[['Clock-in', attendanceStatus.todayRecord?.time_in], ['Clock-out', attendanceStatus.todayRecord?.time_out]].map(([label,value]) => <View key={label} style={{flexGrow:1,flexBasis:110,minWidth:0}}><Text style={styles.scheduleSubLabel}>{label}</Text><Text style={[styles.scheduleDataText,{fontSize:value&&value!=='--:--'?19:14,fontVariant:['tabular-nums']}]}>{value && value !== '--:--' ? formatTo12H(value) : '-'}</Text></View>)}
            </View>
            {todaySchedule ? <Text style={{color:colors.textSecondary,fontSize:12,paddingHorizontal:14,paddingBottom:8}}>{monitoringLabel}</Text> : null}
            {homeLoadError ? <Text style={{color:colors.textSecondary,fontSize:12,paddingHorizontal:14,paddingBottom:8}}>Unable to verify attendance.</Text> : null}
          <View style={{paddingHorizontal:14,paddingBottom:14,gap:6}}>
            <View style={{flexDirection:layout.narrow?'column':'row',gap:8}}>
              {attendanceButtons.map(({label,enabled,handler}) => {
                const disabled = !enabled || c11ActionBusy;
                const ink = disabled ? colors.textSecondary : '#FFFFFF';
                return <TouchableOpacity key={label} accessibilityRole="button" accessibilityLabel={label}
                  accessibilityHint={disabled ? 'Unavailable. Activate to hear the reason.' : undefined}
                  activeOpacity={0.85}
                  onPress={() => {
                    if (disabled || c11ActionRef.current) {
                      Alert.alert('Attendance unavailable', unavailableAttendanceMessage(label));
                      return;
                    }
                    void c11RunAttendance(handler);
                  }}
                  style={[styles.btnPillPrimary,{flex:layout.narrow?0:1,minWidth:0,minHeight:48,marginBottom:0,paddingHorizontal:10,paddingVertical:12,borderWidth:1,
                    backgroundColor:disabled?colors.surface:colors.attendanceButton,borderColor:disabled?colors.border:colors.attendanceButton}]}> 
                  <Text style={[styles.btnPillPrimaryText,{color:ink,fontFamily:'Inter_18pt-Medium',fontSize:14,textAlign:'center'}]}>{label}</Text>
                </TouchableOpacity>;
              })}
            </View>
            {c11ActionBusy && <Text accessibilityLiveRegion="polite" style={{color:colors.textSecondary,fontSize:12,textAlign:'center'}}>{attendanceProgress || 'Recording attendance…'}</Text>}
            {todaySchedule && !finalCanClockIn && !canClockOutNow && <View accessibilityRole="text" style={{paddingTop:8,paddingBottom:2,gap:2}}>
              <Text style={{fontSize:13,fontFamily:'Inter_18pt-Medium',color:colors.textPrimary}}>{isPendingCorrection?'Correction under review':isAppealPending?'Appeal under review':isLeavePending?'Leave request pending':isBlockedByLeave?'On approved leave':attendanceStatus.clockOutReason==='already-clocked-out'?'Attendance completed':attendanceStatus.clockOutReason==='too-early'?'Shift in progress':attendanceStatus.clockOutReason==='grace-expired'?'Clock-out window closed':'Attendance not available'}</Text>
              {attendanceStatus.clockOutReason==='too-early' && <Text style={{fontSize:12,color:colors.textSecondary,marginTop:4}}>Clock-out opens at {formatTo12H(attendanceStatus.earlyOpenStr)}.</Text>}
              {attendanceStatus.clockOutReason==='grace-expired' && hasClockedInToday && !isPendingCorrection && <TouchableOpacity accessibilityRole="button" onPress={()=>navigation.navigate('AttendanceHistory')} style={{minHeight:48,justifyContent:'center'}}><Text style={{fontSize:13,color:colors.primary,fontFamily:'Inter_18pt-Bold'}}>Review attendance</Text></TouchableOpacity>}
              {isBlockedByLeave && <Text style={{fontSize:12,color:colors.textSecondary,marginTop:4}}>Attendance availability follows your approved leave duration.</Text>}
            </View>}
          </View>

          </View>
          </View>

          {(overdueMissingCount > 0 || c12Recovery.pendingReview > 0 || c12Recovery.waitingSync > 0) && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open attendance history for attendance recovery details"
              activeOpacity={0.8}
              onPress={() => navigation.navigate('AttendanceHistory')}
              style={styles.recoveryNotice}
            >
              <AlertCircle
                size={17}
                color={overdueMissingCount > 0 ? (isLight ? colors.warning : colors.warning) : (isLight ? colors.primary : colors.primary)}
                strokeWidth={1.8}
              />
              <View style={styles.recoveryNoticeContent}>
                <Text style={styles.recoveryNoticeTitle}>
                  {overdueMissingCount > 0 ? 'Attendance needs review'
                    : c12Recovery.waitingSync > 0 ? 'Attendance awaiting sync'
                    : 'Attendance review in progress'}
                </Text>
                <Text style={styles.recoveryNoticeDescription}>
                  {overdueMissingCount > 0
                    ? `${overdueMissingCount} shift${overdueMissingCount === 1 ? '' : 's'} missing clock-out. Tap to review.`
                    : c12Recovery.waitingSync > 0
                      ? `${c12Recovery.waitingSync} offline attendance event${c12Recovery.waitingSync === 1 ? '' : 's'} saved on this phone, awaiting synchronization.`
                      : `${c12Recovery.pendingReview} attendance request${c12Recovery.pendingReview === 1 ? '' : 's'} awaiting HR review. Do not submit duplicates.`}
                </Text>
              </View>
              <ArrowUpRight size={17} color={isLight ? colors.textSecondary : colors.textSecondary} />
            </TouchableOpacity>
          )}

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { flexGrow: 1, flexShrink: 1 }]}>
              Attendance Summary
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Select attendance month, ${formatMonthDisplay(selectedMonth)}`}
              onPress={() => setShowMonthlyModal(true)}
              style={styles.summaryMonthTouch}
              activeOpacity={0.8}
            >
              <View style={styles.summaryMonthChip}>
                <Calendar size={14} color={colors.primary} strokeWidth={1.8} />
                <Text style={styles.summaryMonthLabel}>
                  {formatMonthDisplay(selectedMonth, 'short')}
                </Text>
                <ChevronDown size={13} color={colors.textSecondary} strokeWidth={1.8} />
              </View>
            </TouchableOpacity>
          </View>
          
          <View style={styles.statsScroll}>
            {[["Present",stats.present],["Absent",stats.absent],["Late",stats.late]].map(([label,value])=><View key={label} style={styles.statCard}><Text style={styles.statValue}>{value}</Text><Text style={styles.statLabel}>{label}</Text></View>)}
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Quick access</Text>
          </View>
          <View style={styles.quickAccessList}>
            {[
              { label: 'My Requests', route: 'Requests', icon: FileText },
              { label: 'My Payroll', route: 'MyPayroll', icon: TrendingUp },
              { label: 'Attendance History', route: 'AttendanceHistory', icon: Clock },
            ].map(({ label, route, icon: Icon }) => (
              <TouchableOpacity
                key={route}
                accessibilityRole="button"
                accessibilityLabel={label}
                style={styles.quickAccessRow}
                onPress={() => navigation.navigate(route)}
                activeOpacity={0.8}
              >
                <View style={styles.quickAccessLeading}>
                  <View style={styles.quickAccessIcon}>
                    <Icon size={17} color={colors.primary} strokeWidth={1.8} />
                  </View>
                  <Text style={styles.quickAccessLabel}>{label}</Text>
                </View>
                <ChevronRight size={16} color={colors.textSecondary} strokeWidth={1.8} />
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        <Modal visible={showNotificationsModal} transparent animationType="fade" onRequestClose={()=>setShowNotificationsModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.notifModal}>
              <View style={styles.schedModalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Bell size={18} color={isLight ? colors.primary : colors.primary} />
                  <Text style={styles.schedModalTitle}>Request Notifications</Text>
                </View>
                <TouchableOpacity onPress={() => setShowNotificationsModal(false)}><X size={22} color={colors.textSecondary} /></TouchableOpacity>
              </View>

              {loadingNotifications ? (
                <ActivityIndicator size="small" color={colors.primary} style={{ paddingVertical: 20 }} />
              ) : (
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 8, maxHeight: 380 }}>
                  {notifications.length === 0 ? (
                    <View style={{ alignItems: 'center', paddingVertical: 32, gap: 8 }}>
                      <Inbox size={36} color={colors.textSecondary} opacity={0.5} />
                      <Text style={styles.emptyStateText}>No request updates found.</Text>
                    </View>
                  ) : (
                    notifications.map(item => (
                      <View key={item.id} style={styles.notifCard}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                          <Text style={styles.notifTitle}>{item.title}</Text>
                          <View style={item.status === 'approved' ? styles.badgeSuccess : styles.badgeDanger}>
                            <Text style={item.status === 'approved' ? styles.badgeTextSuccess : styles.badgeTextDanger}>
                              {item.status.toUpperCase()}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.notifRemarks}>{item.remarks}</Text>
                        <Text style={styles.notifDate}>{formatNotificationDate(item.date)}</Text>
                      </View>
                    ))
                  )}
                </ScrollView>
              )}

              <TouchableOpacity style={styles.btnCloseModal} onPress={() => setShowNotificationsModal(false)}>
                <Text style={{ fontFamily: 'Inter_18pt-Bold', color: isLight ? colors.textPrimary : colors.textPrimary, fontSize: 13 }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        <Modal visible={showMonthlyModal} transparent animationType="fade" onRequestClose={()=>setShowMonthlyModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.schedModal}>
              <View style={styles.schedModalHeader}>
                <Text style={styles.schedModalTitle}>Attendance by month</Text>
                <TouchableOpacity onPress={() => setShowMonthlyModal(false)}><X size={22} color={colors.textSecondary} /></TouchableOpacity>
              </View>

              <View style={styles.modalFilterRow}>
                <Filter size={16} color={isLight ? colors.textSecondary : colors.textSecondary} />
                <TextInput style={styles.modalDateFilterInput} placeholder="Filter by Year or Month" placeholderTextColor={isLight ? colors.placeholder : colors.textSecondary} value={modalDateFilter} onChangeText={setModalDateFilter} />
                {modalDateFilter ? <TouchableOpacity onPress={() => setModalDateFilter('')}><X size={16} color={isLight ? colors.textSecondary : colors.textSecondary} /></TouchableOpacity> : null}
              </View>

              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 10 }}>
                {filteredMonthlySummaries.length === 0 ? <Text style={styles.emptyStateText}>No monthly history found.</Text> : filteredMonthlySummaries.map((item) => (
                  <TouchableOpacity key={item.monthYear} style={[styles.monthlySummaryCard, selectedMonth === item.monthYear && styles.monthlySummaryCardActive]} onPress={() => { setSelectedMonth(item.monthYear); setShowMonthlyModal(false); }} activeOpacity={0.8}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}><Text style={styles.monthlySummaryTitle}>{formatMonthDisplay(item.monthYear)}</Text><Text style={styles.selectMonthHintText}>{selectedMonth === item.monthYear ? 'Active Cycle' : 'Tap to View'}</Text></View>
                    <View style={styles.monthlySummaryGrid}>
                      <Text style={styles.monthlySummaryStat}>Present: <Text style={{ fontFamily: 'Inter_18pt-Bold', color: colors.success }}>{item.present}</Text></Text>
                      <Text style={styles.monthlySummaryStat}>Absent: <Text style={{ fontFamily: 'Inter_18pt-Bold', color: colors.danger }}>{item.absent}</Text></Text>
                      <Text style={styles.monthlySummaryStat}>Late: <Text style={{ fontFamily: 'Inter_18pt-Bold', color: colors.warning }}>{item.late}</Text></Text>

                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TouchableOpacity style={styles.btnCloseModal} onPress={() => setShowMonthlyModal(false)}><Text style={{ fontFamily: 'Inter_18pt-Bold', color: isLight ? colors.textPrimary : colors.textPrimary, fontSize: 13 }}>Close</Text></TouchableOpacity>
            </View>
          </View>
        </Modal>

        <Modal visible={showScheduleModal} transparent animationType="fade" onRequestClose={()=>setShowScheduleModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.schedModal}>
              <View style={styles.schedModalHeader}>
                <Text style={styles.schedModalTitle}>Daily Schedule Overview</Text>
                <TouchableOpacity onPress={() => setShowScheduleModal(false)}><X size={22} color={colors.textSecondary} /></TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false}>
                {allTodaySchedules.map((sched, index) => {
                  const statusData = getModalStatusStyle(sched);
                  return (
                    <View key={index} style={styles.schedItem}>
                      <View style={styles.schedItemTop}>
                        <Text style={styles.schedItemTitle}>
  {sched.course || "General Assignment"}
  {sched.program_name ? ` (${sched.program_name})` : ''}
</Text>
                        <View style={[styles.statusBadge, { backgroundColor: statusData.bg }]}><Text style={[styles.statusBadgeText, { color: statusData.text }]}>{statusData.label}</Text></View>
                      </View>
                      <View style={styles.schedItemBottom}>
                        <View style={styles.schedItemDetail}><Clock size={12} color={isLight ? colors.textSecondary : colors.textSecondary} /><Text style={styles.schedItemText}>{formatTo12H(sched.start_time)} – {formatTo12H(sched.end_time)}</Text></View>
                        <View style={styles.schedItemDetail}><MapPin size={12} color={isLight ? colors.textSecondary : colors.textSecondary} /><Text style={styles.schedItemText}>{sched.place}</Text></View>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
              <TouchableOpacity style={styles.btnCloseModal} onPress={() => setShowScheduleModal(false)}><Text style={{ fontFamily: 'Inter_18pt-Bold', color: isLight ? colors.textPrimary : colors.textPrimary, fontSize: 13 }}>Close</Text></TouchableOpacity>
            </View>
          </View>
        </Modal>

      </SafeAreaView>
    </>
  );
}

const getDynamicStyles = (colors, isLight, layout) => StyleSheet.create(responsiveMobileStyles({
  safeArea: { flex: 1, backgroundColor: isLight ? '#F8FAFC' : colors.background },
  scroll: { paddingHorizontal: 20, paddingBottom: 120, paddingTop: 10 },
  heroHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  greeting: { fontFamily: 'Inter_18pt-Medium', fontSize: 12, color: isLight ? '#64748B' : colors.textSecondary, letterSpacing: 1.2 },
  
  userHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  userName: { fontFamily: 'Inter_18pt-Bold', fontSize: 26, color: isLight ? '#0F172A' : colors.textPrimary, lineHeight: 32, flex: 1, marginRight: 10 },
  notificationBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: isLight ? '#FFFFFF' : colors.surface, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, position: 'relative' },
  notificationBadge: { position: 'absolute', top: 2, right: 2, backgroundColor: '#EF4444', borderRadius: 10, minWidth: 18, height: 18, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  notificationBadgeText: { color: '#FFFFFF', fontSize: 9, fontFamily: 'Inter_18pt-Bold' },

  liveBadgeContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: isLight ? '#D1FAE5' : 'rgba(52, 211, 153, 0.15)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, gap: 5 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: isLight ? '#059669' : '#34D399' },
  liveBadgeText: { fontFamily: 'Inter_18pt-Bold', fontSize: 10, color: isLight ? '#059669' : '#34D399', letterSpacing: 0.5 },
  glassBanner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 18, padding: 16, borderWidth: isLight ? 1 : 1, borderColor: isLight ? '#E2E8F0' : colors.border, marginBottom: 20, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: isLight ? 0.05 : 0.2, shadowRadius: 10, elevation: 2 },
  bannerContentLeft: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  calendarIconWrapper: { width: 44, height: 44, borderRadius: 22, backgroundColor: isLight ? '#F1F5F9' : colors.iconBg, justifyContent: 'center', alignItems: 'center' },
  bannerLabel: { fontFamily: 'Inter_18pt-Medium', fontSize: 11, color: isLight ? '#64748B' : colors.textSecondary, letterSpacing: 0.5, marginBottom: 2 },
  bannerDateText: { fontFamily: 'Inter_18pt-Medium', fontSize: 15, color: isLight ? '#0F172A' : colors.textPrimary },
  bannerTimeText: { fontFamily: 'Inter_18pt-Bold', fontSize: 20, color: isLight ? '#0F172A' : colors.textPrimary },
  card: { backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 24, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, marginBottom: 24, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 16, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: isLight ? '#F1F5F9' : colors.border, alignItems: 'center' },
  cardTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 12, color: isLight ? '#0F172A' : colors.textPrimary, letterSpacing: 0.8 },
  shiftBadge: { backgroundColor: '#0D9488', borderRadius: 12, paddingHorizontal: 6, paddingVertical: 2 },
  shiftBadgeText: { color: '#FFFFFF', fontSize: 10, fontFamily: 'Inter_18pt-Bold' },
  seeAllText: { color: '#0D9488', fontSize: 12, fontFamily: 'Inter_18pt-Bold' },
  scheduleBody: { padding: 20, gap: 18 },
  scheduleRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  iconBox: { width: 36, height: 36, borderRadius: 10, backgroundColor: isLight ? '#F1F5F9' : colors.iconBg, justifyContent: 'center', alignItems: 'center' },
  scheduleSubLabel: { fontFamily: 'Inter_18pt-Medium', fontSize: 11, color: isLight ? '#64748B' : colors.textSecondary, textTransform: 'uppercase' },
  scheduleDataText: { fontFamily: 'Inter_18pt-Bold', fontSize: 15, color: isLight ? '#0F172A' : colors.textPrimary, marginTop: 1 },
  emptyState: { paddingVertical: 36, paddingHorizontal: 20, alignItems: 'center' },
  emptyStateText: { fontFamily: 'Inter_18pt-Medium', color: isLight ? '#64748B' : colors.textSecondary, fontSize: 14 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  statusBadgeText: { fontFamily: 'Inter_18pt-Bold', fontSize: 9, letterSpacing: 0.3, textAlign: 'right' },
  statusScheduled: { backgroundColor: isLight ? '#F1F5F9' : '#334155' },
  statusInProgress: { backgroundColor: isLight ? '#D1FAE5' : 'rgba(52, 211, 153, 0.2)' },
  statusMissed: { backgroundColor: isLight ? '#ECFDF5' : 'rgba(52, 211, 153, 0.15)' },
  actionContainer: { flexDirection: 'row', gap: 14, marginBottom: 16 },
  recoveryNotice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, backgroundColor: isLight ? '#FFFFFF' : colors.surface, marginBottom: 22 },
  recoveryNoticeContent: { flex: 1, gap: 3 },
  recoveryNoticeTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 12, color: isLight ? '#0F172A' : colors.textPrimary },
  recoveryNoticeDescription: { fontFamily: 'Inter_18pt-Medium', fontSize: 11, lineHeight: 16, color: isLight ? '#64748B' : colors.textSecondary },
  btnPillPrimary: { flex: 1, flexDirection: 'row', backgroundColor: isLight ? '#0F172A' : colors.buttonBg, paddingVertical: 18, borderRadius: 30, alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnPillPrimaryText: { fontFamily: 'Inter_18pt-Bold', color: isLight ? '#FFFFFF' : colors.buttonText, fontSize: 14, letterSpacing: 0.5 },
  btnPillOutline: { flex: 1, flexDirection: 'row', backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, paddingVertical: 18, borderRadius: 30, alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnPillOutlineText: { fontFamily: 'Inter_18pt-Bold', color: isLight ? '#0F172A' : colors.textPrimary, fontSize: 14, letterSpacing: 0.5 },
  btnDisabled: { backgroundColor: isLight ? '#F1F5F9' : colors.iconBg, elevation: 0, shadowOpacity: 0 },
  btnDisabledOutline: { borderColor: isLight ? '#F1F5F9' : colors.border, backgroundColor: isLight ? '#F8FAFC' : colors.background, elevation: 0, shadowOpacity: 0 },
  btnDisabledText: { color: isLight ? '#94A3B8' : colors.textSecondary },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 },
  sectionTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 18, color: isLight ? '#0F172A' : colors.textPrimary, flexShrink: 1 },
  eyeIconBtn: { padding: 4, backgroundColor: isLight ? '#F1F5F9' : colors.iconBg, borderRadius: 8, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  summaryMonthTouch: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-end', flexShrink: 0, maxWidth: '100%' },
  summaryMonthChip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 32, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  summaryMonthLabel: { fontFamily: 'Inter_18pt-Medium', fontSize: 12, color: colors.textPrimary, flexShrink: 1 },
  statsScroll: { flexDirection: 'row', marginBottom: 32 },
  statCard: { backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 24, paddingVertical: 20, paddingHorizontal: 16, width: 110, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, alignItems: 'center' },
  statIconWrapper: { width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  statValue: { fontFamily: 'Inter_18pt-Bold', fontSize: 24, color: isLight ? '#0F172A' : colors.textPrimary, marginBottom: 4 },
  statLabel: { fontFamily: 'Inter_18pt-Medium', fontSize: 10, color: isLight ? '#64748B' : colors.textSecondary, letterSpacing: 1 },
  
  quickAccessList: { gap: 8, marginBottom: 14 },
  quickAccessRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 52, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  quickAccessLeading: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, gap: 10 },
  quickAccessIcon: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.selection, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  quickAccessLabel: { fontFamily: 'Inter_18pt-Medium', fontSize: 14, color: colors.textPrimary, lineHeight: 20, flexShrink: 1 },
  
  attendanceHistoryCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, marginBottom: 24 },
  attendanceHistoryLeft: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  attendanceHistoryTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 15, color: isLight ? '#0F172A' : colors.textPrimary, marginBottom: 2 },
  attendanceHistorySubtitle: { fontFamily: 'Inter_18pt-Medium', fontSize: 12, color: isLight ? '#64748B' : colors.textSecondary },

  modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: 20 },
  schedModal: { width: '100%', borderRadius: 24, padding: 24, backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, maxHeight: '80%' },
  schedModalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  schedModalTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 16, color: isLight ? '#0F172A' : colors.textPrimary },
  modalFilterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: isLight ? '#F8FAFC' : colors.background, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, marginBottom: 14 },
  modalDateFilterInput: { flex: 1, fontFamily: 'Inter_18pt-Medium', fontSize: 13, color: isLight ? '#0F172A' : colors.textPrimary },
  monthlySummaryCard: { backgroundColor: isLight ? '#F8FAFC' : colors.background, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  monthlySummaryCardActive: { borderColor: '#0D9488', backgroundColor: isLight ? '#F0FDFA' : 'rgba(13, 148, 136, 0.1)' },
  monthlySummaryTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 15, color: isLight ? '#0F172A' : colors.textPrimary },
  selectMonthHintText: { fontFamily: 'Inter_18pt-Medium', fontSize: 11, color: '#0D9488' },
  monthlySummaryGrid: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  monthlySummaryStat: { fontFamily: 'Inter_18pt-Medium', fontSize: 12, color: isLight ? '#475569' : colors.textSecondary },
  schedItem: { borderBottomWidth: 1, borderBottomColor: isLight ? '#F1F5F9' : colors.border, paddingVertical: 16 },
  schedItemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  schedItemTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 14, color: isLight ? '#0F172A' : colors.textPrimary },
  schedItemBottom: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  schedItemDetail: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  schedItemText: { fontFamily: 'Inter_18pt-Medium', fontSize: 11, color: isLight ? '#64748B' : colors.textSecondary },
  btnCloseModal: { alignSelf: 'flex-end', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, marginTop: 20 },

  notifModal: { width: '100%', borderRadius: 24, padding: 22, backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  notifCard: { backgroundColor: isLight ? '#F8FAFC' : colors.background, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  notifTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 13, color: isLight ? '#0F172A' : colors.textPrimary, flex: 1, marginRight: 8 },
  notifRemarks: { fontFamily: 'Inter_18pt-Medium', fontSize: 12, color: isLight ? '#475569' : colors.textSecondary, marginBottom: 6 },
  notifDate: { fontFamily: 'Inter_18pt-Medium', fontSize: 10, color: isLight ? '#94A3B8' : colors.textSecondary },
  badgeSuccess: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgeTextSuccess: { color: '#059669', fontSize: 9, fontFamily: 'Inter_18pt-Bold' },
  badgeDanger: { backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgeTextDanger: { color: '#DC2626', fontSize: 9, fontFamily: 'Inter_18pt-Bold' }
}, layout, 'HomeScreen', colors, isLight));