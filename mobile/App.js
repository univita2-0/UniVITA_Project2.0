// App.js
import React, { useEffect, useState, useRef, useContext, Suspense, useCallback  } from 'react';
import { View, Text, StyleSheet, Animated, TouchableOpacity, Platform, Modal, ActivityIndicator, StatusBar, Alert, AppState, DeviceEventEmitter } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Home, Calendar, Clock, User, AlertCircle, MessageCircle } from 'lucide-react-native';
import * as TaskManager from 'expo-task-manager';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as SplashScreen from 'expo-splash-screen';
import * as Font from 'expo-font';
import { Sora_700Bold } from '@expo-google-fonts/sora'; 
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as Haptics from 'expo-haptics';
import { createAudioPlayer } from 'expo-audio'; 
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import axios from 'axios';
import ErrorBoundary from './ErrorBoundary';

import {
  API_URL,
  syncOfflineQueue,
  fetchEmergencyAlerts,
  markAlertAsRead,
  fetchUserSchedule,
} from './src/screens/api';
import { ThemeProvider, ThemeContext, themeColors } from './src/context/ThemeContext'; 

// Eagerly loaded screens (Needed immediately)
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import CalendarScreen from './src/screens/CalendarScreen';
import ScheduleScreen from './src/screens/ScheduleScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import HelpAndTermsScreen from './src/screens/HelpAndTermsScreen';

// Lazy-loaded screens (Downloaded on-demand)
const AppealHistoryScreen = React.lazy(() => import('./src/screens/AppealHistoryScreen'));
const OvertimeHistoryScreen = React.lazy(() => import('./src/screens/OvertimeHistoryScreen'));
const CorrectionHistoryScreen = React.lazy(() => import('./src/screens/CorrectionHistoryScreen'));
const ChatScreen = React.lazy(() => import('./src/screens/ChatScreen'));
const RequestsScreen = React.lazy(() => import('./src/screens/RequestsScreen'));
const MyPayrollScreen = React.lazy(() => import('./src/screens/MyPayrollScreen'));
const LeaveHistoryScreen = React.lazy(() => import('./src/screens/LeaveHistoryScreen'));
const AttendanceHistoryScreen = React.lazy(() => import('./src/screens/AttendanceHistoryScreen'));
const NotificationsScreen = React.lazy(() => import('./src/screens/NotificationsScreen'));

SplashScreen.preventAutoHideAsync();

const LOCATION_TASK_NAME = 'background-location-task';

TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
  // A task error or empty reading is not proof that GPS was disabled.
  // Only report an explicit OS state when the OS allows this task to run.
  try {
    const servicesEnabled = await Location.hasServicesEnabledAsync();
    const { status } = await Location.getForegroundPermissionsAsync();
    const reason = !servicesEnabled ? 'services_disabled'
      : status === 'denied' ? 'permission_denied' : null;
    if (reason) {
      const observed_at = new Date().toISOString();
      const token = await AsyncStorage.getItem('auth_token');
      if (token) {
        await axios.post(`${API_URL}/instructor/location-permission`,
          { state: 'disabled', reason, observed_at },
          { headers: { Authorization: `Bearer ${token}` }, timeout: 12000 });
      }
      return;
    }
    if (status !== 'granted') return;
  } catch (stateError) {
    console.warn('Background location state check/report failed:', stateError?.message);
    return;
  }
  if (error) {
    console.warn('Background location task error:', error.message);
    return;
  }
  if (!data || !data.locations || data.locations.length === 0) return;

  // Background reports are lower-trust than an authenticated attendance check.
  // Discard malformed, imprecise, stale, or explicitly mocked readings.
  const location = data.locations[data.locations.length - 1];
  const coords = location?.coords || {};
  const latitude = Number(coords.latitude);
  const longitude = Number(coords.longitude);
  const accuracy = coords.accuracy == null ? NaN : Number(coords.accuracy);
  const measuredAt = Number(location?.timestamp);
  const ageMs = Date.now() - measuredAt;
  const validCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180
    && !(latitude === 0 && longitude === 0);
  const validQuality = Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100
    && Number.isFinite(measuredAt) && ageMs >= -10000 && ageMs <= 60000;
  if (!validCoordinates || !validQuality || location?.mocked === true) return;

  try {
    const netState = await NetInfo.fetch();
    if (!netState.isConnected || netState.isInternetReachable === false) return;
    const token = await AsyncStorage.getItem('auth_token');
    if (!token) return;

    const response = await fetch(`${API_URL}/instructor/location`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        latitude,
        longitude,
        location_enabled: true,
        gps_accuracy: accuracy,
        gps_timestamp: new Date(measuredAt).toISOString(),
      }),
    });
    if (!response.ok) {
      console.warn('Background location report rejected:', response.status);
    }
  } catch (err) {
    console.warn('Background location transmission failed:', err?.message || err);
  }
});

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef();

// Read only the expiration/role metadata locally; server verification is authoritative.
const readSessionClaims = (token) => {
  try {
    const segments = String(token || '').split('.');
    if (segments.length !== 3) return null;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const encoded = segments[1].replace(/-/g, '+').replace(/_/g, '/');
    let bits = 0, count = 0, output = '';
    for (const char of encoded) {
      if (char === '=') break;
      const value = alphabet.indexOf(char);
      if (value < 0) return null;
      bits = (bits << 6) | value;
      count += 6;
      if (count >= 8) {
        count -= 8;
        output += String.fromCharCode((bits >> count) & 255);
      }
    }
    return JSON.parse(output);
  } catch {
    return null;
  }
};

const SESSION_STORAGE_KEYS = [
  'auth_token', 'user', 'employee_id', 'user_id', 'user_email', 'user_name', 'user_role'
];

// ─────────────────────────────────────────────────────────────
// MODULE-SCOPE NAVIGATOR COMPONENTS
//
// These were previously defined INSIDE AppContent. Because React
// Navigation compares component references, defining them inside a
// re-rendering parent caused the entire Tab.Navigator (and every
// screen mounted underneath) to unmount and remount whenever any
// AppContent state changed — most visibly on every background→
// foreground transition (refreshTrigger bump), losing scroll
// position, tab selection, and any in-flight form state.
//
// Hoisting them to module scope gives them stable references.
// They read the theme from ThemeContext directly (instead of via
// props), so they don't need to be re-created when colors change.
// ─────────────────────────────────────────────────────────────

function ProfileStack() {
  const { isDark } = useContext(ThemeContext);
  const colors = isDark ? themeColors.dark : themeColors.light;

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: true,
        headerTintColor: colors.textPrimary,
        headerTitleStyle: { fontFamily: 'Inter_18pt-Bold', fontSize: 16 },
        headerTitleAlign: 'center',
        headerBackTitleVisible: false,
        headerStyle: { backgroundColor: colors.surface },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen name="ProfileMain" component={ProfileScreen} options={{ headerShown: false }} />
      <Stack.Screen name="HelpAndTerms" component={HelpAndTermsScreen} options={{ title: 'Help & Terms' }} />
    </Stack.Navigator>
  );
}

function MainTabs() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(0, insets.bottom);
  const { isDark } = useContext(ThemeContext);
  const colors = isDark ? themeColors.dark : themeColors.light;
  const isLight = !isDark;

  const [isChatVisible, setIsChatVisible] = useState(false);
  const [activeTabName, setActiveTabName] = useState('Home');
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [localRefresh, setLocalRefresh] = useState(0);
  const appStateRef = useRef(AppState.currentState);

  // Local AppState tracking — refreshes the chat badge when the app
  // returns to the foreground. Kept inside MainTabs so the component
  // remains self-contained and doesn't need AppContent's appState ref.
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (appStateRef.current.match(/inactive|background/) && next === 'active') {
        setLocalRefresh(prev => prev + 1);
      }
      appStateRef.current = next;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let isFetching = false;

    const fetchUnread = async () => {
      if (appStateRef.current !== 'active' || isFetching) return;
      isFetching = true;

      try {
        const token = await AsyncStorage.getItem('auth_token');
        if (!token) return;
        const res = await fetch(`${API_URL}/chat/unread-counts`, { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json();
        let total = 0;
        (Array.isArray(data) ? data : []).forEach(r => { total += (r.unread || 0); });
        setUnreadChatCount(total);
      } catch (err) {
      } finally {
        isFetching = false;
      }
    };

    const initialFetch = setTimeout(fetchUnread, 1000);
    const interval = setInterval(fetchUnread, 10000);
    return () => {
      clearTimeout(initialFetch);
      clearInterval(interval);
    };
  }, [localRefresh]);

  return (
    <View style={{ flex: 1 }}>
      <Tab.Navigator
        screenListeners={{ state: (event) => {
          const current = event.data?.state;
          const route = current?.routes?.[current.index];
          if (route?.name) setActiveTabName(route.name);
        } }}
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.textPrimary,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarStyle: {
            // Make room for the system gesture area while lifting labels above it.
            height: 68 + bottomInset,
            paddingBottom: bottomInset + 8,
            paddingTop: 8,
            backgroundColor: colors.surface,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            elevation: 0,
            shadowOpacity: 0,
          },
          tabBarHideOnKeyboard: true,
          tabBarItemStyle: { paddingVertical: 2 },
          tabBarLabelStyle: { fontFamily: 'Inter_18pt-Medium', fontSize: 11, marginTop: 3 },
        }}
      >
        <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarIcon: ({ color }) => <Home size={22} color={color} /> }} />
        <Tab.Screen name="Calendar" component={CalendarScreen} options={{ tabBarIcon: ({ color }) => <Calendar size={22} color={color} /> }} />
        <Tab.Screen name="Schedule" component={ScheduleScreen} options={{ tabBarIcon: ({ color }) => <Clock size={22} color={color} /> }} />
        <Tab.Screen name="ProfileTab" component={ProfileStack} options={{ title: 'Profile', tabBarIcon: ({ color }) => <User size={22} color={color} /> }} />
      </Tab.Navigator>

      {activeTabName !== 'ProfileTab' && <TouchableOpacity
        style={[styles.globalFab, { bottom: 82 + bottomInset, backgroundColor: isLight ? '#0F172A' : colors.primary }]}
        onPress={() => setIsChatVisible(true)}
        activeOpacity={0.85}
      >
        <MessageCircle size={26} color="#FFFFFF" />
        {unreadChatCount > 0 && (
          <View style={[styles.fabBadge, { borderColor: isLight ? '#0F172A' : colors.primary }]}>
            <Text style={styles.fabBadgeText}>{unreadChatCount > 99 ? '99+' : unreadChatCount}</Text>
          </View>
        )}
      </TouchableOpacity>}

      <Modal visible={isChatVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setIsChatVisible(false)}>
        <Suspense
          fallback={
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          }
        >
          <ChatScreen onClose={() => setIsChatVisible(false)} />
        </Suspense>
      </Modal>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────
// APP CONTENT
// ─────────────────────────────────────────────────────────────

function AppContent() {
  const { isDark } = useContext(ThemeContext);
  const colors = isDark ? themeColors.dark : themeColors.light;

  const [appIsReady, setAppIsReady] = useState(false);
  
  const [showCustomSplash, setShowCustomSplash] = useState(true);
  const splashFadeAnim = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  const [userId, setUserId] = useState(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [initialScreen, setInitialScreen] = useState('Login');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const appState = useRef(AppState.currentState);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [currentAlert, setCurrentAlert] = useState(null);
  const [alertQueue, setAlertQueue] = useState([]);
  const alertSound = useRef(null);
  const activeAlertId = useRef(null);
  const gpsPromptShown = useRef(false);

  // Restore only sessions explicitly opted into "Stay logged in".
  // An authenticated employee endpoint verifies the token and account status.
  useEffect(() => {
    let cancelled = false;
    const restoreSession = async () => {
      try {
        const [[, stay], [, token], [, rawUser]] = await AsyncStorage.multiGet([
          '@stay_logged_in', 'auth_token', 'user'
        ]);

        if (stay !== 'true') {
          // An unchecked session is valid only for the running app, not a cold start.
          await AsyncStorage.multiRemove(SESSION_STORAGE_KEYS);
          return;
        }
        if (!token || !rawUser) {
          await AsyncStorage.multiRemove(SESSION_STORAGE_KEYS);
          return;
        }
        const user = JSON.parse(rawUser);
        const claims = readSessionClaims(token);
        if (
          !claims || claims.purpose !== 'session' ||
          claims.role !== 'instructor' || user?.role !== 'instructor' ||
          String(claims.id) !== String(user?.id) ||
          !Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now()
        ) {
          await AsyncStorage.multiRemove(SESSION_STORAGE_KEYS);
          return;
        }

        let serverRejected = false;
        try {
          const controller = new AbortController();
          const request = fetch(`${API_URL}/employees/${encodeURIComponent(user.id)}`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal
          });
          const result = await Promise.race([
            request,
            new Promise((_, reject) => setTimeout(() => {
              controller.abort();
              reject(new Error('Session check timed out'));
            }, 7000))
          ]);
          if ([401, 403, 404].includes(result.status)) {
            serverRejected = true;
          } else if (result.ok) {
            const verified = await result.json();
            serverRejected = String(verified.id) !== String(user.id) || verified.role !== 'instructor';
          }
          // 5xx: do not delete an otherwise unexpired session; retry on next API call.
        } catch (error) {
          // Offline/timeout: keep the unexpired session for offline attendance support.
          console.warn('Session check deferred:', error?.message || error);
        }
        if (serverRejected) {
          await AsyncStorage.multiRemove(SESSION_STORAGE_KEYS);
          return;
        }
        if (!cancelled) {
          setUserId(user.id);
          setInitialScreen('Main');
        }
      } catch (error) {
        console.warn('Unable to restore session:', error?.message || error);
        await AsyncStorage.multiRemove(SESSION_STORAGE_KEYS).catch(() => {});
      } finally {
        if (!cancelled) setSessionReady(true);
      }
    };
    restoreSession();
    return () => { cancelled = true; };
  }, []);

  // Root-level navigation is necessary because Profile is nested inside MainTabs.
  useEffect(() => {
    const resetToLogin = () => {
      setUserId(null);
      if (navigationRef.isReady()) {
        navigationRef.resetRoot({ index: 0, routes: [{ name: 'Login' }] });
      }
    };
    const expired = DeviceEventEmitter.addListener('univita:session-expired', async () => {
      await AsyncStorage.multiRemove(SESSION_STORAGE_KEYS).catch(error => {
        console.warn('Failed to clear expired session:', error);
      });
      resetToLogin();
      Alert.alert('Session Expired', 'Please sign in again. Offline attendance remains saved.');
    });
    const loggedOut = DeviceEventEmitter.addListener('univita:logout', resetToLogin);
    return () => { expired.remove(); loggedOut.remove(); };
  }, []);

  useEffect(() => {
  let cancelled = false;

  // C09: Synchronize pending attendance when online.
  const trySyncAttendance = async () => {
    if (cancelled) return;

    try {
      const network = await NetInfo.fetch();

      // Require an actual network connection.
      if (
        !network.isConnected ||
        network.isInternetReachable === false
      ) {
        return;
      }

      const token = await AsyncStorage.getItem(
        'auth_token'
      );

      if (!token || cancelled) return;

      const count = await syncOfflineQueue();

      if (count > 0 && !cancelled) {
        DeviceEventEmitter.emit('univita:c12-attendance-updated');
        console.log(
          `C09: ${count} attendance event(s) acknowledged by server.`
        );

        setRefreshTrigger(prev => prev + 1);
      }
    } catch (error) {
      console.warn(
        'C09 attendance sync failed:',
        error?.message || error
      );
    }
  };

  // 1. Sync when internet connectivity changes.
  const unsubscribe = NetInfo.addEventListener(
    state => {
      if (
        state.isConnected &&
        state.isInternetReachable !== false
      ) {
        trySyncAttendance();
      }
    }
  );

  // 2. Sync when the app returns to foreground.
  const appSubscription = AppState.addEventListener(
    'change',
    state => {
      if (state === 'active') {
        trySyncAttendance();
      }
    }
  );

  // 3. Check pending attendance when the app starts.
  trySyncAttendance();

  return () => {
    cancelled = true;
    unsubscribe();
    appSubscription.remove();
  };
}, []);


  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        console.log('App has come back to the foreground! Refreshing data...');
        setRefreshTrigger(prev => prev + 1); 
      }
      appState.current = nextAppState;
    });

    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    async function prepare() {
      try {
        await Font.loadAsync({
          'Inter_18pt-Regular': require('./assets/fonts/Inter_18pt-Regular.ttf'),
          'Inter_18pt-Medium': require('./assets/fonts/Inter_18pt-Medium.ttf'),
          'Inter_18pt-Bold': require('./assets/fonts/Inter_18pt-Bold.ttf'),
          'Inter_18pt-Black': require('./assets/fonts/Inter_18pt-Black.ttf'),
          'Sora_700Bold': Sora_700Bold, 
        });
      } catch (e) { 
        console.warn(e); 
      } finally { 
        setAppIsReady(true);
      }
    }
    
    prepare();

    const timer = setTimeout(async () => {
      try {
        const { status } = await Location.requestBackgroundPermissionsAsync();
        if (status !== 'granted') {
          console.warn('Background location permission not granted');
        }
      } catch (err) {
        console.warn('Location permission error:', err);
      }
    }, 2000);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (appIsReady) {
      SplashScreen.hideAsync();
      
      Animated.timing(progressAnim, { toValue: 100, duration: 100, useNativeDriver: false }).start(() => {
        Animated.timing(splashFadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }).start(() => {
          setShowCustomSplash(false);
        });
      });
    }
  }, [appIsReady, progressAnim, splashFadeAnim]);

  useEffect(() => {
    let isFetching = false; 

    const checkUserAndLocation = async () => {
      if (appState.current !== 'active' || isFetching) return;
      
      isFetching = true;

      try {
        const rawUser = await AsyncStorage.getItem('user');
        if (rawUser) {
          const parsed = JSON.parse(rawUser);
          const resolvedId = parsed.id || parsed.employee_id || parsed.user_id;
          setUserId(resolvedId);

          const empId = parsed.employee_id;
          if (empId) {
            const schedules = await fetchUserSchedule(empId);
            const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
            const hasScheduleToday = (Array.isArray(schedules) ? schedules : []).some(s => String(s.date).startsWith(todayStr));

            if (hasScheduleToday) {
              const gpsEnabled = await Location.hasServicesEnabledAsync();
              if (!gpsEnabled) {
                if (!gpsPromptShown.current) {
                  gpsPromptShown.current = true;
                  Alert.alert("Location Services Required", "You have an active shift scheduled for today. Please enable device GPS/Location services to ensure accurate attendance tracking.", [
                    { text: "Open Settings", onPress: () => { Location.enableNetworkProviderAsync().catch(() => {}); } },
                    { text: "Dismiss", style: "cancel" }
                  ]);
                }
              } else {
                gpsPromptShown.current = false;
              }
            }
          }
        } else {
          setUserId(null);
        }
      } catch (e) {
        
      } finally {
        isFetching = false; 
      }
    };
    
    const initialDelay = setTimeout(() => {
      checkUserAndLocation();
    }, 1500);

    const interval = setInterval(checkUserAndLocation, 5000);
    
    return () => {
      clearTimeout(initialDelay);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const registerPushToken = async () => {
      try {
        const authToken = await AsyncStorage.getItem('auth_token');
        if (!authToken) return;
        const projectId = Constants?.expoConfig?.extra?.eas?.projectId || Constants?.easConfig?.projectId;
        const tokenData = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : {});
        await axios.put(`${API_URL}/users/save-push-token`, { token: tokenData.data }, { headers: { Authorization: `Bearer ${authToken}` } });
      } catch (error) {}
    };
    registerPushToken();
  }, [userId]);

  const showNextAlert = useCallback(async (alert) => {
    activeAlertId.current = alert.id;
    setCurrentAlert(alert);
    setShowAlertModal(true);

    if (alert.severity === 'critical') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    else if (alert.severity === 'warning') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    try {
      if (alertSound.current) {
        alertSound.current.pause();
        alertSound.current.release();
        alertSound.current = null;
      }
      let soundSource;
      if (alert.severity === 'critical') soundSource = require('./assets/critical.mp3'); 
      else if (alert.severity === 'warning') soundSource = require('./assets/warning.mp3'); 
      else soundSource = require('./assets/info.mp3'); 
      
      const sound = createAudioPlayer(soundSource);
      alertSound.current = sound;
      sound.loop = true;
      sound.play();
    } catch (error) {}
  }, []);

  useEffect(() => {
    if (!userId) return;
    let isFetching = false;

    const loadAlerts = async () => {
      if (appState.current !== 'active') return; 
      if (isFetching) return;
      isFetching = true;

      try {
        const alerts = await fetchEmergencyAlerts(userId);
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const unreadAlerts = alerts.filter(a => !a.read_at && new Date(a.sent_at) > oneDayAgo);
        
        if (unreadAlerts.length > 0 && activeAlertId.current !== unreadAlerts[0].id) {
          setAlertQueue(unreadAlerts);
          showNextAlert(unreadAlerts[0]);
        }
      } catch (err) {
      } finally {
        isFetching = false;
      }
    };
    
    loadAlerts();
    const intervalId = setInterval(loadAlerts, 10000);
    return () => clearInterval(intervalId);
  }, [userId, showNextAlert, refreshTrigger]); 

  const dismissAlert = async () => {
    if (alertSound.current) {
      try { alertSound.current.pause(); alertSound.current.release(); alertSound.current = null; } catch (error) {}
    }
    if (currentAlert && userId) {
      await markAlertAsRead(currentAlert.id, userId);
      const newQueue = alertQueue.filter(a => a.id !== currentAlert.id);
      setAlertQueue(newQueue);
      setShowAlertModal(false);
      if (newQueue.length > 0) showNextAlert(newQueue[0]);
      else activeAlertId.current = null;
    } else {
      setShowAlertModal(false);
      activeAlertId.current = null;
    }
  };

  if (!appIsReady || !sessionReady) return null; 

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={colors.background} />
      
      <ErrorBoundary>
        {/* Top-level Suspense is required for the lazy-loaded Stack screens below */}
        <Suspense 
          fallback={
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          }
        >
          <NavigationContainer ref={navigationRef}>
            <Stack.Navigator initialRouteName={initialScreen} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
              <Stack.Screen name="Login" component={LoginScreen} />
              <Stack.Screen name="Main" component={MainTabs} />
              <Stack.Screen name="Requests" component={RequestsScreen} options={{ headerShown: false }} />
              <Stack.Screen name="MyPayroll" component={MyPayrollScreen} options={{ headerShown: true, title: 'My Payroll', headerTintColor: colors.textPrimary, headerTitleStyle: { fontFamily: 'Inter_18pt-Bold' }, headerStyle: { backgroundColor: colors.surface }, headerShadowVisible: false }} />
              <Stack.Screen name="LeaveHistory" component={LeaveHistoryScreen} options={{ headerShown: false }} />
              
              <Stack.Screen name="AppealHistory" component={AppealHistoryScreen} options={{ headerShown: false }} />
              <Stack.Screen name="CorrectionHistory" component={CorrectionHistoryScreen} options={{ headerShown: false }} /> 
              <Stack.Screen name="OvertimeHistory" component={OvertimeHistoryScreen} options={{ headerTintColor: colors.textPrimary, headerTitleStyle: { fontFamily: 'Inter_18pt-Bold' }, headerStyle: { backgroundColor: colors.surface }, headerShadowVisible: false }} />
              <Stack.Screen name="AttendanceHistory" component={AttendanceHistoryScreen} options={{ headerShown: false }} />
              <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ headerShown: false }} />
            </Stack.Navigator>
          </NavigationContainer>
        </Suspense>
      </ErrorBoundary>

      <Modal visible={showAlertModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.alertModal, { backgroundColor: colors.surface, borderColor: colors.border }, currentAlert?.severity === 'critical' ? styles.alertCritical : currentAlert?.severity === 'warning' ? styles.alertWarning : styles.alertInfo]}>
            <View style={{ alignItems: 'center', marginBottom: 16 }}>
              <AlertCircle size={48} color={currentAlert?.severity === 'critical' ? colors.danger : currentAlert?.severity === 'warning' ? colors.warning : colors.info} />
            </View>
            <Text style={[styles.alertHeader, { color: colors.textSecondary }]}>
              {currentAlert?.severity === 'critical' ? 'CRITICAL ALERT' : currentAlert?.severity === 'warning' ? 'WARNING' : 'SYSTEM INFO'}
            </Text>
            <Text style={[styles.alertTitle, { color: colors.textPrimary }]}>{currentAlert?.title}</Text>
            <Text style={[styles.alertBody, { color: colors.textPrimary }]}>{currentAlert?.message}</Text>
            <View style={styles.alertActions}>
              <TouchableOpacity style={[styles.btnAlertDismiss, { backgroundColor: colors.buttonBg }]} onPress={dismissAlert} activeOpacity={0.8}>
                <Text style={[styles.btnAlertText, { color: colors.buttonText }]}>Acknowledge</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {showCustomSplash && (
        <Animated.View style={[styles.customSplashContainer, { opacity: splashFadeAnim }]}>
          <StatusBar barStyle="light-content" backgroundColor="#020817" />
          <View style={styles.splashCenterContent}>
            <Text style={styles.splashBrand}><Text style={{ color: '#FFFFFF' }}>Uni</Text><Text style={{ color: '#0EA5E9' }}>VITA</Text></Text>
            <Text style={styles.splashTagline}>SIMPLER  •  SMARTER  •  TOGETHER</Text>
          </View>
          <View style={styles.progressBarWrapper}>
            <View style={styles.progressBarTrack}>
              <Animated.View style={[styles.progressBarFill, { width: progressAnim.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }]} />
            </View>
          </View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  customSplashContainer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', backgroundColor: '#020817', zIndex: 99999, elevation: 99999, justifyContent: 'center', alignItems: 'center' },
  splashCenterContent: { alignItems: 'center', marginBottom: 60 },
  splashBrand: { fontFamily: 'Sora_700Bold', fontSize: 54, letterSpacing: 2, marginBottom: 12 },
  splashTagline: { fontFamily: 'Inter_18pt-Medium', color: '#94A3B8', fontSize: 10, letterSpacing: 3 },
  progressBarWrapper: { position: 'absolute', bottom: 80, width: '100%', alignItems: 'center' },
  progressBarTrack: { width: 140, height: 4, backgroundColor: '#1E293B', borderRadius: 4, overflow: 'hidden' },
  progressBarFill: { height: '100%', backgroundColor: '#00D8D6', borderRadius: 4 },
  
  modalOverlay: { flex: 1, backgroundColor: 'rgba(6, 9, 19, 0.85)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  alertModal: { width: '100%', borderRadius: 20, padding: 24, borderWidth: 1 },
  alertCritical: { borderColor: '#F87171' },
  alertWarning: { borderColor: '#FBBF24' },
  alertInfo: { borderColor: '#60A5FA' },
  alertHeader: { fontFamily: 'Inter_18pt-Bold', textAlign: 'center', fontSize: 14, marginBottom: 12, letterSpacing: 1 },
  alertTitle: { fontFamily: 'Inter_18pt-Bold', textAlign: 'center', fontSize: 20, marginBottom: 12 },
  alertBody: { fontFamily: 'Inter_18pt-Regular', textAlign: 'center', lineHeight: 22, marginBottom: 20, marginTop: 8 },
  alertActions: { width: '100%', marginTop: 24, alignItems: 'stretch' },
  btnAlertDismiss: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  btnAlertText: { fontFamily: 'Inter_18pt-Bold', fontSize: 15 },

  globalFab: {
    position: 'absolute',
    bottom: 90,
    right: 18,
    width: 54,
    height: 54,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    zIndex: 9999,
  },
  fabBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#EF4444',
    borderRadius: 12,
    minWidth: 22,
    height: 22,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
  },
  fabBadgeText: {
    fontFamily: 'Inter_18pt-Bold',
    color: '#FFFFFF',
    fontSize: 10,
  }
});

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppContent />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}