// src/App.js
import React, { useState, useEffect } from 'react';
import LandingPageManagement from './pages/LandingPageManagement';
import Layout from './components/Layout';
import Login from './pages/Login';
import AppointmentPage from './pages/AppointmentPage';
import Profile from './pages/Profile';
import AdminDashboard from './pages/AdminDashboard';
import HRDashboard from './pages/HRDashboard';
import SecurityDashboard from './pages/SecurityDashboard';
import ManageRequest from './pages/ManageRequest';
import History from './pages/History';
import BuildingVisitorTracking from './pages/BuildingVisitorTracking';
import Attendance from './pages/Attendance';
import Schedule from './pages/Schedule';
import SharedCalendar from './pages/SharedCalendar';
import Payroll from './pages/Payroll';
import PayrollMain from './pages/PayrollMain';
import PayrollHistory from './pages/PayrollHistory';
import PayrollSummary from './pages/PayrollSummary';
import ReportsWorkspace from './pages/ReportsWorkspace';
import EmployeeManagement from './pages/EmployeeManagement';
import AccountManagement from './pages/AccountManagement';
import AcademicResourceManagement from './pages/AcademicResourceManagement';
import LeaveManagement from './pages/LeaveManagement';
import LeaveBalancesManagement from './pages/LeaveBalancesManagement';
import EmergencyAlerts from './pages/EmergencyAlerts';
import ComplianceReports from './pages/ComplianceReports';
import AttendanceAppeals from './pages/AttendanceAppeals';
import AttendanceCorrection from './pages/AttendanceCorrection';
import Documents from './pages/Documents';
import PinChangeModal from './pages/PinChangeModal';
import PayrollHistoryModal from './pages/PayrollHistoryModal';
import useInactivityTimer from './hooks/useInactivityTimer';
import JobPostings from './pages/JobPostings';
import PrivacyPolicy from './pages/PrivacyPolicy';

import ToastNotification from './components/ToastNotification';
import { NotificationProvider } from './contexts/NotificationContext';

import Settings from './pages/Settings';
import AuditLogs from './pages/AuditLogs';
import RoleManagement from './pages/RoleManagement';
import SystemConfig from './pages/SystemConfig';
import EmergencyAlertBanner from './components/EmergencyAlertBanner';
import 'leaflet/dist/leaflet.css';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import TodayVisitors from './pages/TodayVisitors';
import LocationTracking from './pages/LocationTracking';
import ManageReasons from './pages/ManageReasons';
import ManageBLETags from './pages/ManageBLETags';
import CompletedVisits from './pages/CompletedVisits';
import OvertimeRequests from './pages/OvertimeRequests';
import './App.css';

// FIX 10 — RBAC helpers + role matrix now live in a shared module so
// App.js (route guards) and Layout.jsx (menu filtering) read from ONE source.
import { ROUTE_ROLES, getUserRole, decodeJwtPayload, canAccessRoute } from './permissions';

// ============================================
// FIX 9 — CLIENT-SIDE ROLE GUARD (RequireRole stays here — it's
// the render primitive used by this file only)
// ============================================
function RequireRole({ roles, children }) {
  const role = getUserRole();
  if (!role || !Array.isArray(roles) || !roles.includes(role)) {
    console.warn(
      `[RequireRole] Blocked: role="${role || 'none'}" attempted a view requiring ${JSON.stringify(roles)}.`
    );
    return (
      <div style={{ textAlign: 'center', padding: '4rem', background: '#fff', borderRadius: '12px', border: '1px solid #E5E7EB' }}>
        <h3 style={{ color: '#DC2626', marginBottom: '0.5rem' }}>Access Denied</h3>
        <p style={{ color: '#6B7280' }}>
          Your account does not have permission to view this page.
          If you believe this is an error, contact your System Administrator.
        </p>
      </div>
    );
  }
  return children;
}

// ============================================
// APP
// ============================================

function App() {
  // 🟢 FIX 9: Read role from JWT payload — not from localStorage.user_role
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    const payload = decodeJwtPayload(localStorage.getItem('auth_token'));
    return canAccessRoute(payload?.role, 'dashboard');
  });

  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [currentView, setCurrentView] = useState(() => {
    const token = localStorage.getItem('auth_token');
    return token ? 'dashboard' : 'appointment';
  });

  const [showHistoryDetail, setShowHistoryDetail] = useState(false);

  const [payrollToken, setPayrollToken] = useState(null);
  const [payrollLocked, setPayrollLocked] = useState(true);

  const [showPinModal, setShowPinModal] = useState(false);
  const [pinAdminEmail, setPinAdminEmail] = useState('');
  const [showPayrollHistoryModal, setShowPayrollHistoryModal] = useState(false);

  const adminEmail = localStorage.getItem('user_email') || '';

  // 🟢 FIX 9: Validate role from JWT payload, not from localStorage
  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    const payload = decodeJwtPayload(token);
    const role = payload?.role;

    if (token && canAccessRoute(role, 'dashboard')) {
      if (role === 'instructor') {
        localStorage.clear();
        setIsAuthenticated(false);
      } else {
        setIsAuthenticated(true);
        setCurrentView('dashboard');
      }
    } else {
      localStorage.clear();
      setIsAuthenticated(false);
    }

    const savedPayrollToken = localStorage.getItem('payroll_token');
    if (savedPayrollToken) {
      setPayrollToken(savedPayrollToken);
      setPayrollLocked(false);
    }
  }, []);

  useInactivityTimer(
    15 * 60 * 1000,
    () => {
      setPayrollToken(null);
      setPayrollLocked(true);
      localStorage.removeItem('payroll_token');
      if (currentView === 'payroll-main' || currentView === 'payroll-history') {
        setCurrentView('payroll');
      }
    },
    !payrollLocked
  );

  const handleLogout = () => {
    localStorage.clear();
    setIsAuthenticated(false);
    setIsLoggingIn(false);
    setCurrentView('appointment');
    setPayrollToken(null);
    setPayrollLocked(true);
  };

  const handleSetView = (view) => {
    // Reject unauthorized navigation attempts before updating application state.
    if (!canAccessRoute(getUserRole(), view)) {
      console.warn(`[RBAC] Navigation denied to ${String(view)}`);
      return;
    }
    if (view === 'payroll-main' || view === 'payroll-history') {
      if (!payrollToken) {
        setCurrentView('payroll');
        return;
      }
    }
    setCurrentView(view);
    setShowHistoryDetail(false);
  };

  const handlePayrollUnlock = (token) => {
    setPayrollToken(token);
    localStorage.setItem('payroll_token', token);
    setPayrollLocked(false);
    setCurrentView('payroll-main');
  };

  const handlePayrollLock = () => {
    setPayrollToken(null);
    setPayrollLocked(true);
    localStorage.removeItem('payroll_token');
    setCurrentView('payroll');
  };

  const openPinModalForAdmin = (email) => {
    setPinAdminEmail(email);
    setShowPinModal(true);
  };

  const openPayrollHistory = () => {
    if (canAccessRoute(getUserRole(), 'payroll-history')) setShowPayrollHistoryModal(true);
  };

  const getHeaderTitle = () => {
    if (showHistoryDetail) return { title: 'Visitor History' };
    switch (currentView) {
      case 'dashboard': return { title: 'Overview' };
      case 'manage-request': return { title: 'Manage Request' };
      case 'history': return { title: 'History' };
      case 'track-visitor': return { title: 'Building Visitor Tracking' };
      case 'attendance': return { title: 'Attendance' };
      case 'attendance-correction': return { title: 'Attendance Correction' };
      case 'attendance-appeals': return { title: 'Attendance Appeals' };
      case 'leave-management': return { title: 'Leave Requests' };
      case 'schedule': return { title: 'Schedule' };
      case 'shared-calendar': return { title: 'Calendar' };
      case 'payroll': return { title: 'Payroll Security' };
      case 'payroll-main': return { title: 'Payroll Main' };
      case 'payroll-history': return { title: 'Payroll History' };
      case 'payroll-summary': return { title: 'Payroll Summary' };
      case 'reports': return { title: 'Reports Dashboard' };
      case 'compliance-reports': return { title: 'Compliance Reports' };
      case 'employee-management': return { title: 'Employee Information' };
      case 'account-management': return { title: 'Account Access' };
      case 'locations': return { title: 'Academic Resource Management' };
      case 'courses': return { title: 'Academic Resource Management' };
      case 'programs': return { title: 'Academic Resource Management' };
      case 'leave-balances': return { title: 'Leave Balance' };
      case 'emergency-alerts': return { title: 'Announcement & Alerts Management' };
      case 'profile': return { title: 'Profile' };
      case 'job-postings': return { title: 'Recruitment' };
      case 'performance': return { title: 'Performance Evaluation' };
     
      case 'settings': return { title: 'Settings' };
      case 'audit-logs': return { title: 'Audit Logs' };
      case 'role-management': return { title: 'Role Management' };
      case 'system-config': return { title: 'System Configuration' };
      case 'landing-cms': return { title: 'Website Content Management' };
      case 'today-visitors': return { title: 'Today\'s Visitors' };
      case 'location-tracking': return { title: 'Location Tracking' };
      case 'manage-reasons': return { title: 'Manage Visit Reasons' };
      case 'manage-ble': return { title: 'Hardware Management' };
      case 'manage-scanners': return { title: 'Hardware Management' };
      case 'completed-visits': return { title: 'Completed Visits' };
      case 'overtime-requests': return { title: 'Overtime Requests' };
      default: return { title: 'Dashboard' };
    }
  };

  // 🟢 FIX 9 + FIX 10: every route gated by RequireRole + ROUTE_ROLES (single source)
  const renderContent = () => {
    if (showHistoryDetail) {
      return <RequireRole roles={ROUTE_ROLES.history}><BuildingVisitorTracking /></RequireRole>;
    }

    const roles = ROUTE_ROLES[currentView];

    if (!roles) {
      return (
        <div style={{ textAlign: 'center', padding: '4rem', background: '#fff', borderRadius: '12px', border: '1px solid #E5E7EB' }}>
          <h3 style={{ color: '#111827' }}>Page Not Found</h3>
          <p style={{ color: '#6B7280' }}>The module you are looking for does not exist or has been moved.</p>
        </div>
      );
    }

    // Dashboard is special — dispatches to a role-specific dashboard component.
    if (currentView === 'dashboard') {
      const role = getUserRole();
      return (
        <RequireRole roles={roles}>
          {role === 'admin'    && <AdminDashboard setView={handleSetView} onShowPayrollHistory={openPayrollHistory} />}
          {role === 'hr_admin' && <HRDashboard setView={handleSetView} />}
          {role === 'security' && <SecurityDashboard setView={handleSetView} />}
        </RequireRole>
      );
    }

    const renderView = () => {
      switch (currentView) {
        case 'manage-request':        return <ManageRequest />;
        case 'history':               return <BuildingVisitorTracking />;
        case 'track-visitor':         return <BuildingVisitorTracking />;
        case 'attendance':            return <Attendance />;
        case 'schedule':              return <Schedule />;
        case 'attendance-correction': return <AttendanceCorrection />;
        case 'attendance-appeals':    return <AttendanceAppeals />;
        case 'overtime-requests':     return <OvertimeRequests />;
        case 'leave-management':      return <LeaveManagement />;
        case 'shared-calendar':       return <SharedCalendar />;
        case 'job-postings':          return <JobPostings />;
        case 'manage-ble':            return <ManageBLETags />;
        case 'manage-scanners':       return <ManageBLETags initialTab="scanners" />;
        case 'completed-visits':      return <CompletedVisits />;
        case 'location-tracking':     return <LocationTracking />;
       
        case 'documents':             return <Documents />;
        case 'audit-logs':            return <AuditLogs />;
        case 'role-management':       return <RoleManagement />;
        case 'manage-reasons':        return <ManageReasons />;
        case 'system-config':         return <SystemConfig />;
        case 'landing-cms':           return <LandingPageManagement />;
        case 'today-visitors':        return <TodayVisitors />;
        case 'payroll':               return <Payroll onUnlock={handlePayrollUnlock} adminEmail={adminEmail} />;
        case 'payroll-main':
          return (
            <PayrollMain
              setView={handleSetView}
              onLock={handlePayrollLock}
              onChangePin={() => openPinModalForAdmin(adminEmail)}
              onShowHistory={openPayrollHistory}
            />
          );
        case 'payroll-history':       return <PayrollHistory />;
        case 'payroll-summary':       return <PayrollSummary />;
        case 'reports':               return <ReportsWorkspace initialTab="analytics" />;
        case 'compliance-reports':    return <ComplianceReports />;
        case 'employee-management':   return <EmployeeManagement onOpenPinChange={openPinModalForAdmin} />;
        case 'account-management':    return <AccountManagement />;
        case 'locations':             return <AcademicResourceManagement initialTab="locations" />;
        case 'courses':               return <AcademicResourceManagement initialTab="courses" />;
        case 'programs':              return <AcademicResourceManagement initialTab="programs" />;
        case 'leave-balances':        return <LeaveBalancesManagement />;
        case 'emergency-alerts':      return <EmergencyAlerts />;
        case 'profile':               return <Profile />;
        case 'settings':              return <Settings />;
        default:
          return (
            <div style={{ textAlign: 'center', padding: '4rem', background: '#fff', borderRadius: '12px', border: '1px solid #E5E7EB' }}>
              <h3 style={{ color: '#111827' }}>Page Not Found</h3>
              <p style={{ color: '#6B7280' }}>The module you are looking for does not exist or has been moved.</p>
            </div>
          );
      }
    };

    return <RequireRole roles={roles}>{renderView()}</RequireRole>;
  };

  const { title } = getHeaderTitle();
  if (window.location.pathname === '/privacy' || window.location.pathname === '/privacy/') {
    return <PrivacyPolicy />;
  }

  if (!isAuthenticated && !isLoggingIn) {
    return <AppointmentPage onAdminLogin={() => setIsLoggingIn(true)} />;
  }

  if (isLoggingIn && !isAuthenticated) {
    return <Login onBack={() => setIsLoggingIn(false)} />;
  }

  return (
    <NotificationProvider>
      <div className="global-alerts-overlay">
        <EmergencyAlertBanner />
      </div>

      <Layout
        currentView={currentView}
        setView={handleSetView}
        title={title}
        showBack={
          showHistoryDetail ||
          ['payroll-main', 'profile', 'payroll-history', 'settings', 'payroll-summary'].includes(currentView)
        }
        onBack={() => {
          if (showHistoryDetail) setShowHistoryDetail(false);
          else if (currentView === 'payroll-main') setCurrentView('payroll');
          else if (currentView === 'payroll-history') setCurrentView('payroll-main');
          else setCurrentView('dashboard');
        }}
        onLogout={handleLogout}
      >
        {renderContent()}
      </Layout>

      <ToastNotification />

      {showPinModal && (
        <PinChangeModal
          show={showPinModal}
          onClose={() => setShowPinModal(false)}
          adminEmail={pinAdminEmail}
        />
      )}

      {showPayrollHistoryModal && (
        <PayrollHistoryModal
          show={showPayrollHistoryModal}
          onClose={() => setShowPayrollHistoryModal(false)}
        />
      )}

      <ToastContainer
        position="top-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss={false}
        draggable
        pauseOnHover={false}
      />
    </NotificationProvider>
  );
}

export default App;