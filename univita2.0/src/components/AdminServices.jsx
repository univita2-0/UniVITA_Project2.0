// src/components/AdminServices.jsx
import React from 'react';
import { NotificationProvider } from '../contexts/NotificationContext';
import EmergencyAlertBanner from './EmergencyAlertBanner';
import ToastNotification from './ToastNotification';
import 'leaflet/dist/leaflet.css';

export default function AdminServices({ children, afterWorkspace }) {
  return (
    <NotificationProvider>
      <div className="global-alerts-overlay"><EmergencyAlertBanner /></div>
      {children}
      <ToastNotification />
      {afterWorkspace}
    </NotificationProvider>
  );
}
