import React, { useEffect, useRef, useState } from 'react';
import { AppState, View, Text, TouchableOpacity, ActivityIndicator, Linking, Platform, ScrollView, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as IntentLauncher from 'expo-intent-launcher';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { mobileFetch, API_URL } from './MobileSecurity';
const CACHE = '@univita_shift_gate_v1';
export const shiftGateChanged = 'univita:shift-changed';
const LOCAL = '@univita_local_shift_v1';
export async function rememberLocalShift(schedule, userId, provisional = false) {
  const date = String(schedule?.date || '').slice(0,10);
  const end = String(schedule?.end_time || '').slice(0,8);
  const endMs = Date.parse(`${date}T${end.length === 5 ? end + ':00' : end}+08:00`);
  if (!userId || !Number.isFinite(endMs)) return;
  await AsyncStorage.setItem(`${LOCAL}:${userId}`, JSON.stringify({activeUntil:endMs + 15*60000, provisional,savedAt:Date.now()}));
}
export async function clearLocalShift(userId) {
  if (userId) await AsyncStorage.removeItem(`${LOCAL}:${userId}`);
}
// Cache is per account, never interpreted as an authoritative clock-out.
const future = value => Number.isFinite(Number(value)) && Number(value) > Date.now();
export function useShiftLocationGate(userId) {
  const [state, setState] = useState({ userId: null, blocked: false, reason: '', checking: true });
  const checkRef = useRef(() => {});
  useEffect(() => {
    if (!userId) { setState({userId:null,blocked:false,reason:'',checking:false}); return; }
    let live = true, localBusy = false, serverBusy = false, current = null, lastReport = 0, reportPending = false;
    const cacheKey = `${CACHE}:${userId}`;
    let lastVerifiedAt = 0, localShift = null;
    const readLocal = async () => { try { localShift = JSON.parse(await AsyncStorage.getItem(`${LOCAL}:${userId}`) || 'null'); } catch (_) {} }; 
    const evaluate = async () => {
      if (!live || localBusy || AppState.currentState !== 'active') return;
      localBusy = true;
      try {
        const [enabled, permission, background, token] = await Promise.all([Location.hasServicesEnabledAsync(), Location.getForegroundPermissionsAsync(), Location.getBackgroundPermissionsAsync(), AsyncStorage.getItem('auth_token')]);
        if (!live || !token) return;
        const reason = !enabled ? 'services_disabled' : permission.status !== 'granted' ? 'permission_denied' : background.status !== 'granted' ? 'background_permission' : '';
        const active = future(current?.activeUntil) || future(localShift?.activeUntil);
        const unknown = !current || (!active && Date.now() - lastVerifiedAt > 60000);
        // If service is disabled and shift state is unknown, do not assert there is no active shift.
        setState({userId,blocked: Boolean(reason && (active || unknown)),reason,checking:false,unknown});
        if (active && !reportPending && (reason === 'services_disabled' || (reason === 'permission_denied' && permission.status === 'denied')) && Date.now() - lastReport > 15000) {
          lastReport = Date.now(); reportPending = true;
          const reportController = new AbortController();
          const reportTimer = setTimeout(() => reportController.abort(), 8000);
          const observed_at = new Date().toISOString();
          mobileFetch(`${API_URL}/instructor/location-permission`, {
            method:'POST',signal:reportController.signal,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
            body:JSON.stringify({state:'disabled',reason,observed_at})
          }).catch(() => {}).finally(() => { clearTimeout(reportTimer); reportPending = false; });
        }
      } catch (_) {
        if (live) setState({userId,blocked:future(current?.activeUntil) || future(localShift?.activeUntil) || !current || Date.now()-lastVerifiedAt>60000,reason:'verification_failed',checking:false});
      } finally { localBusy = false; }
    };
    const refresh = async () => {
      if (!live || serverBusy || AppState.currentState !== 'active') return;
      serverBusy = true;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const token = await AsyncStorage.getItem('auth_token');
        if (!token) return;
        const res = await mobileFetch(`${API_URL}/mobile/shift-state`, {headers:{Authorization:`Bearer ${token}`},signal:controller.signal});
        if (!res.ok) return;
        const data = await res.json();
        if (!live || data.success !== true || typeof data.active !== 'boolean' || String(data.userId) !== String(userId)) return;
        current = {activeUntil:data.active ? Number(data.activeUntil) : 0};
        // An acknowledged official shift supersedes the local clock-in marker.
        // A queued offline clock-in remains provisional until its shift window ends.
        if (data.active || (localShift && !localShift.provisional && Date.now() - Number(localShift.savedAt || 0) > 30000)) {
          localShift = null; await clearLocalShift(userId);
        }
        lastVerifiedAt = Date.now();
        await AsyncStorage.setItem(cacheKey,JSON.stringify({...current,verifiedAt:lastVerifiedAt}));
      } catch (_) {} finally { clearTimeout(timer); serverBusy = false; if(live) evaluate(); }
    };
    checkRef.current = () => { readLocal().then(evaluate); refresh(); };
    (async () => {
      try { const saved = JSON.parse(await AsyncStorage.getItem(cacheKey) || 'null'); if(live && saved) { current = saved; lastVerifiedAt = Number(saved.verifiedAt || 0); } } catch (_) {}
      await readLocal();
      if(live) { evaluate(); refresh(); }
    })();
    const localTimer = setInterval(evaluate, 2000);
    const serverTimer = setInterval(refresh, 20000);
    const sub = AppState.addEventListener('change', next => { if(next === 'active') { evaluate(); refresh(); } });
    // Attendance actions cause an immediate authoritative refresh.
    const {DeviceEventEmitter} = require('react-native');
    const changed = DeviceEventEmitter.addListener(shiftGateChanged, () => { readLocal().then(evaluate); refresh(); });
    return () => { live=false; clearInterval(localTimer); clearInterval(serverTimer); sub.remove(); changed.remove(); checkRef.current=()=>{}; };
  },[userId]);
  return {...state,checking:!!userId && (state.checking || String(state.userId)!==String(userId)),retry:()=>checkRef.current()};
}
export function ShiftLocationGate({ gate, colors }) {
  const openSettings = async () => {
    try {
      if (Platform.OS === 'android' && gate.reason === 'services_disabled') await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.LOCATION_SOURCE_SETTINGS);
      else await Linking.openSettings();
    } catch (_) { await Linking.openSettings().catch(()=>{}); }
  };
  return <SafeAreaView style={{flex:1,backgroundColor:colors.background}}><StatusBar barStyle={colors.isDark?"light-content":"dark-content"} backgroundColor={colors.background}/><ScrollView contentContainerStyle={{flexGrow:1,justifyContent:'center',padding:20}}><View style={{width:'100%',maxWidth:440,alignSelf:'center',gap:16,backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:20,padding:20}}>
    {gate.checking ? <ActivityIndicator color={colors.primary}/> : null}
    <Text style={{fontSize:20,fontWeight:'700',color:colors.textPrimary}}>{gate.checking ? 'Checking shift status' : 'Location required'}</Text>
    <Text style={{fontSize:14,lineHeight:21,color:colors.textSecondary}}>{gate.checking ? 'Verifying location access.' : gate.unknown ? 'Enable location or reconnect to verify your shift status.' : gate.reason === 'background_permission' ? 'Allow location access in the background to continue during your active shift.' : 'Enable location services and allow location access to continue during your active shift.'}</Text>
    {!gate.checking && <TouchableOpacity accessibilityRole="button" onPress={openSettings} style={{minHeight:48,justifyContent:'center',alignItems:'center',backgroundColor:colors.buttonBg,borderRadius:10,padding:12}}><Text style={{color:colors.buttonText,fontWeight:'600',fontSize:14}}>Open settings</Text></TouchableOpacity>}
    <TouchableOpacity accessibilityRole="button" onPress={gate.retry} style={{minHeight:48,justifyContent:'center',alignItems:'center',borderColor:colors.border,borderWidth:1,borderRadius:8,padding:12}}><Text style={{color:colors.textPrimary,fontSize:14}}>Check again</Text></TouchableOpacity>
    <Text style={{fontSize:12,lineHeight:18,color:colors.textSecondary}}>If location is unavailable, contact HR. Your recorded attendance is not changed by this restriction.</Text>
  </View></ScrollView></SafeAreaView>;
}
