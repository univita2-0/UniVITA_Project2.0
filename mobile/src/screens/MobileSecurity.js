import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, DeviceEventEmitter } from 'react-native';
import axios from 'axios';

// Only requests to this project's API receive the private installation credential.
export const API_URL = 'https://api.univitahct.tech/api';
const KEY = 'univita.installation.v1';
let keyPromise;
export function getInstallationKey() {
  if (!keyPromise) keyPromise = (async () => {
    let key = await SecureStore.getItemAsync(KEY);
    if (!/^[a-f0-9]{64}$/.test(key || '')) {
      const bytes = await Crypto.getRandomBytesAsync(32);
      key = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
      await SecureStore.setItemAsync(KEY, key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
    }
    return key;
  })().catch(e => { keyPromise = null; throw e; });
  return keyPromise;
}
const isApi = url => typeof url === 'string' && (url === API_URL || url.startsWith(API_URL + '/'));
const SESSION_MARKER = 'univita.session.marker.v1';
export async function storeSessionMarker(token) {
  const key = await getInstallationKey();
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${key}:${token}`);
  await SecureStore.setItemAsync(SESSION_MARKER, digest, {keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY});
}
export async function matchesSessionMarker(token) {
  if (!token) return false;
  const key = await getInstallationKey();
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${key}:${token}`);
  return digest === await SecureStore.getItemAsync(SESSION_MARKER);
}
export async function deviceHeaders(headers = {}) {
  const next = new Headers(headers);
  next.set('X-UniVITA-Device', await getInstallationKey());
  const result = {};
  next.forEach((v,k) => { result[k] = v; });
  return result;
}
const nativeFetch = globalThis.fetch.bind(globalThis);
let expiredToken;
async function invalidate(auth, data) {
  if (!['MOBILE_DEVICE_REVOKED','MOBILE_DEVICE_REQUIRED'].includes(data?.code)) return;
  const token = String(auth || '').replace(/^Bearer\s+/i,'');
  if (!token || token === expiredToken || token !== await AsyncStorage.getItem('auth_token')) return;
  expiredToken = token;
  DeviceEventEmitter.emit('univita:session-expired');
}
export async function mobileFetch(url, options = {}) {
  if (!isApi(url)) return nativeFetch(url, options);
  const headers = await deviceHeaders(options.headers);
  const response = await nativeFetch(url, { ...options, headers });
  if (response.status === 401 || response.status === 403) {
    try { await invalidate(headers.authorization, await response.clone().json()); } catch (_) {}
  }
  return response;
}
// This singleton is installed once, before screens issue requests.
axios.interceptors.request.use(async config => {
  if (isApi(config.url)) config.headers.set('X-UniVITA-Device', await getInstallationKey());
  return config;
});
axios.interceptors.response.use(r => r, async error => {
  if (isApi(error.config?.url)) {
    try { await invalidate(error.config?.headers?.get?.('Authorization'), error.response?.data); } catch (_) {}
  }
  return Promise.reject(error);
});
export async function mobileUpload(fs, url, uri, options) {
  const headers = await deviceHeaders(options.headers);
  const result = await fs.uploadAsync(url, uri, { ...options, headers });
  if (result.status === 401 || result.status === 403) {
    try { await invalidate(headers.authorization, JSON.parse(result.body)); } catch (_) {}
  }
  return result;
}
Notifications.setNotificationHandler({ handleNotification: async () => ({
  shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false
}) });
let registering;
export async function registerMobilePush(authToken, prompt = false) {
  if (!authToken) return false;
  if (registering) await registering.catch(() => {});
  const work = (async () => {
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('univita', {
      name: 'UniVITA updates', importance: Notifications.AndroidImportance.HIGH,
      sound: 'default', vibrationPattern: [0, 180, 100, 180]
    });
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && prompt && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted && permission.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) return false;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    if (!projectId) throw new Error('Expo project ID missing');
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (authToken !== await AsyncStorage.getItem('auth_token')) return false;
    const response = await mobileFetch(`${API_URL}/users/save-push-token`, {
      method: 'PUT', headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    if (!response.ok) throw new Error('Push registration rejected');
    return true;
  })();
  registering = work;
  try { return await work; } finally { if (registering === work) registering = null; }
}
// Explicit logout only; closing the app must not remove the push registration.
export async function unregisterMobilePush() {
  const token = await AsyncStorage.getItem('auth_token');
  await SecureStore.deleteItemAsync(SESSION_MARKER).catch(()=>{});
  if (!token) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try { await mobileFetch(`${API_URL}/mobile/push-token`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }); }
  catch (_) { /* Offline logout cannot guarantee remote removal. Payloads are generic. */ }
  finally { clearTimeout(timeout); }
}
