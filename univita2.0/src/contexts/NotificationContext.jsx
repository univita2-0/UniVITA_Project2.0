import React, { createContext, useState, useCallback, useRef, useEffect, useMemo } from 'react';

import { toast } from 'react-toastify';
import { getUserRole } from '../permissions';
import { fetchDeviceRequestSummary } from '../api';

export const NotificationContext = createContext();

export const NotificationProvider = ({ children }) => {
  const [notifications, setNotifications] = useState([]);
  const timers = useRef(new Map());
  const [deviceRequestCount, setDeviceRequestCount] = useState(0);
  useEffect(() => {
    let active = true, controller = null, previousToken = null, latestId = 0;
    const refresh = async () => {
      const token = localStorage.getItem('auth_token');
      if (!token || getUserRole() !== 'admin') {
        controller?.abort(); controller = null; previousToken = null; latestId = 0;
        if (active) setDeviceRequestCount(0); return;
      }
      if (previousToken !== token) { controller?.abort(); controller=null; previousToken=token; latestId=0; setDeviceRequestCount(0); }
      if (document.visibilityState === 'hidden' || controller) return;
      const request = new AbortController(); controller = request;
      try {
        const result = await fetchDeviceRequestSummary(request.signal);
        if (!active || request.signal.aborted || localStorage.getItem('auth_token') !== token) return;
        const count=Number(result.pending || 0), newest=Number(result.latest_id || 0);
        setDeviceRequestCount(count);
        if (count > 0 && newest > latestId) toast.info('Device reset request pending. Open Account Management → Device Requests.', {toastId:`device-request-${newest}`});
        latestId=Math.max(latestId,newest);
      } catch (_) { /* Page-level queue has its own retry. */ }
      finally { if(controller===request) controller=null; }
    };
    const timer=window.setInterval(refresh,20000);
    window.addEventListener('focus',refresh);
    window.addEventListener('univita:device-requests-changed',refresh);
    document.addEventListener('visibilitychange',refresh);
    refresh();
    return ()=>{active=false;controller?.abort();window.clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('univita:device-requests-changed',refresh);document.removeEventListener('visibilitychange',refresh);};
  }, []);
  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current.clear(); }, []);

  const addNotification = useCallback((message, type = 'info', duration = 3000) => {
    const id = Date.now() + Math.random();
    const notification = { id, message, type, duration };

    setNotifications((prev) => [...prev, notification]);

    if (duration > 0) {
      timers.current.set(id, setTimeout(() => {
        removeNotification(id);
      }, duration));
    }

    return id;
  }, []);

  const removeNotification = useCallback((id) => {
    clearTimeout(timers.current.get(id)); timers.current.delete(id);
    setNotifications((prev) => prev.filter((notif) => notif.id !== id));
  }, []);

  const value = useMemo(() => ({ notifications, addNotification, removeNotification, deviceRequestCount }), [notifications, addNotification, removeNotification, deviceRequestCount]);
  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};
