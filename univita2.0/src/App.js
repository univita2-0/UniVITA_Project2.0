import { AppearanceProvider, useWorkspaceScope, clearLocalStoragePreservingAppearance } from './components/AppearanceControl';
// src/App.js
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { LoadingPanel, WorkspaceBoundary } from './components/WorkspaceLoading';
import AppointmentPage from './pages/AppointmentPage';
import { isRequestRoute, requestRouteOptions } from './utils/employeeRequests';
import useInactivityTimer from './hooks/useInactivityTimer';

import ToastNotification from './components/ToastNotification';
import { NotificationProvider } from './contexts/NotificationContext';

import EmergencyAlertBanner from './components/EmergencyAlertBanner';
import 'leaflet/dist/leaflet.css';
import 'react-toastify/dist/ReactToastify.css';
import './App.css';
import './EnterpriseTheme.css';
import './CareersDirectory.css';

// FIX 10 — RBAC helpers + role matrix now live in a shared module so
// App.js (route guards) and Layout.jsx (menu filtering) read from ONE source.
import { ROUTE_ROLES, getUserRole, decodeJwtPayload, canAccessRoute } from './permissions';

const LandingPageManagement = lazy(() => import('./pages/LandingPageManagement'));
const Layout = lazy(() => import('./components/Layout'));
const Login = lazy(() => import('./pages/Login'));
const Profile = lazy(() => import('./pages/Profile'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const HRDashboard = lazy(() => import('./pages/HRDashboard'));
const SecurityDashboard = lazy(() => import('./pages/SecurityDashboard'));
const ManageRequest = lazy(() => import('./pages/ManageRequest'));
const BuildingVisitorTracking = lazy(() => import('./pages/BuildingVisitorTracking'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Schedule = lazy(() => import('./pages/Schedule'));
const SharedCalendar = lazy(() => import('./pages/SharedCalendar'));
const Payroll = lazy(() => import('./pages/Payroll'));
const PayrollMain = lazy(() => import('./pages/PayrollMain'));
const PayrollSummary = lazy(() => import('./pages/PayrollSummary'));
const ReportsWorkspace = lazy(() => import('./pages/ReportsWorkspace'));
const EmployeeWorkspace = lazy(() => import('./pages/EmployeeWorkspace'));
const AcademicResourceManagement = lazy(() => import('./pages/AcademicResourceManagement'));
const EmergencyAlerts = lazy(() => import('./pages/EmergencyAlerts'));
const ComplianceReports = lazy(() => import('./pages/ComplianceReports'));
const EmployeeRequests = lazy(() => import('./pages/EmployeeRequests'));
const Documents = lazy(() => import('./pages/Documents'));
const PinChangeModal = lazy(() => import('./pages/PinChangeModal'));
const JobPostings = lazy(() => import('./pages/JobPostings'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const Settings = lazy(() => import('./pages/Settings'));
const AuditLogs = lazy(() => import('./pages/AuditLogs'));
const SystemConfig = lazy(() => import('./pages/SystemConfig'));
const TodayVisitors = lazy(() => import('./pages/TodayVisitors'));
const LocationTracking = lazy(() => import('./pages/LocationTracking'));
const ManageBLETags = lazy(() => import('./pages/ManageBLETags'));
const CompletedVisits = lazy(() => import('./pages/CompletedVisits'));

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
      <div style={{ textAlign: 'center', padding: '4rem', background: "var(--uvx-surface)", borderRadius: '12px', border: "1px solid var(--uvx-border)" }}>
        <h3 style={{ color: "var(--uvx-danger)", marginBottom: '0.5rem' }}>Access Denied</h3>
        <p style={{ color: "var(--uvx-muted)" }}>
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
  const [requestNavigationKey, setRequestNavigationKey] = useState(0);

  const [payrollToken, setPayrollToken] = useState(null);
  const [payrollLocked, setPayrollLocked] = useState(true);

  const [showPinModal, setShowPinModal] = useState(false);
  const [pinAdminEmail, setPinAdminEmail] = useState('');
  const [payrollDestination, setPayrollDestination] = useState('payroll-main');

  const adminEmail = localStorage.getItem('user_email') || '';

  // 🟢 FIX 9: Validate role from JWT payload, not from localStorage
  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    const payload = decodeJwtPayload(token);
    const role = payload?.role;

    if (token && canAccessRoute(role, 'dashboard')) {
      if (role === 'instructor') {
        clearLocalStoragePreservingAppearance();
        setIsAuthenticated(false);
      } else {
        setIsAuthenticated(true);
        setCurrentView('dashboard');
      }
    } else {
      clearLocalStoragePreservingAppearance();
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
        setPayrollDestination(currentView);
        setCurrentView('payroll');
      }
    },
    !payrollLocked
  );

  const requestWorkspaceNavigation = (proceed) => {
  return window.dispatchEvent(
    new CustomEvent(
      'univita:before-view-change',
      {
        cancelable: true,
        detail: { proceed }
      }
    )
  );
};

  const handleLogout = (skipGuard = false) => {

  if (skipGuard !== true) {

    const allowed = requestWorkspaceNavigation(
      () => handleLogout(true)
    );

    if (!allowed) return;
  }
    clearLocalStoragePreservingAppearance();
    setIsAuthenticated(false);
    setIsLoggingIn(false);
    setCurrentView('appointment');
    setPayrollToken(null);
    setPayrollLocked(true);
  };

  const handleSetView = (view, skipGuard = false) => {

  if (
    skipGuard !== true &&
    view !== currentView
  ) {
    const allowed = requestWorkspaceNavigation(
      () => handleSetView(view, true)
    );

    if (!allowed) return;
  }
    if (view === 'payroll-main' || view === 'payroll-history') {
      if (!payrollToken) {
        setPayrollDestination(view);
        setCurrentView('payroll');
        return;
      }
    }
    if (isRequestRoute(view)) {
      setRequestNavigationKey(key => key + 1);
    }
    setCurrentView(view);
    setShowHistoryDetail(false);
  };

  const handlePayrollUnlock = (token) => {
    setPayrollToken(token);
    localStorage.setItem('payroll_token', token);
    setPayrollLocked(false);
    setCurrentView(payrollDestination);
  };

  const handlePayrollLock = () => {
    setPayrollDestination(currentView === 'payroll-history' ? 'payroll-history' : 'payroll-main');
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
    handleSetView('payroll-history');
  };

  const getHeaderTitle = () => {
    if (showHistoryDetail) return { title: 'Visitor History' };
    switch (currentView) {
      case 'dashboard': return { title: 'Overview' };
      case 'manage-request': return { title: 'Appointment Requests' };
      case 'history': return { title: 'History' };
      case 'track-visitor': return { title: 'Visitor Tracking' };
      case 'attendance': return { title: 'Attendance Log' };
      case 'attendance-correction-audit':
      case 'employee-requests':
      case 'attendance-correction':
      case 'attendance-appeals':
      case 'leave-management':
      case 'leave-balances':
      case 'overtime-requests': return { title: 'Instructor Requests' };
      case 'schedule': return { title: 'Instructor Schedules' };
      case 'shared-calendar': return { title: 'Shared Calendar' };
      case 'payroll': return { title: 'Payroll Security' };
      case 'payroll-main': return { title: 'Payroll Processing' };
      case 'payroll-history': return { title: 'Payroll Records' };
      case 'payroll-summary': return { title: 'Payroll Summary' };
      case 'reports': return { title: 'Reports & Analytics' };
      case 'compliance-reports': return { title: 'Compliance Reports' };
      case 'employee-management':
      case 'account-management':
      case 'role-management': return { title: 'Employee Management' };
      case 'locations': return { title: 'Academic Resources' };
      case 'courses': return { title: 'Academic Resources' };
      case 'programs': return { title: 'Academic Resources' };
      case 'emergency-alerts': return { title: 'Announcements' };
      case 'profile': return { title: 'Account' };
      case 'job-postings': return { title: 'Recruitment' };
      case 'performance': return { title: 'Performance Evaluation' };
     
      case 'settings': return { title: 'Account' };
      case 'audit-logs': return { title: 'Audit Logs' };
      case 'system-config': return { title: 'System Configuration' };
      case 'manage-reasons': return { title: 'Website Content Management' };
      case 'landing-cms': return { title: 'Website Content Management' };
      case 'today-visitors': return { title: 'Visit Management' };
      case 'location-tracking': return { title: 'Location Tracking' };
      
      case 'manage-ble': return { title: 'Hardware Management' };
      case 'manage-scanners': return { title: 'Hardware Management' };
      case 'completed-visits': return { title: 'Completed Visits' };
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
        <div style={{ textAlign: 'center', padding: '4rem', background: "var(--uvx-surface)", borderRadius: '12px', border: "1px solid var(--uvx-border)" }}>
          <h3 style={{ color: "var(--uvx-text)" }}>Page Not Found</h3>
          <p style={{ color: "var(--uvx-muted)" }}>The module you are looking for does not exist or has been moved.</p>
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
        case 'attendance':            return <Attendance key="attendance" />;
        case 'schedule':              return <Schedule />;
        // Preserve existing dashboard and notification destinations as aliases.
        case 'employee-requests':
        case 'attendance-correction-audit':
        case 'attendance-correction':
        case 'attendance-appeals':
        case 'overtime-requests':
        case 'leave-management':
        case 'leave-balances': {
          return <EmployeeRequests key={`${currentView}-${requestNavigationKey}`} {...requestRouteOptions(currentView)} />;
        }
        case 'shared-calendar':       return <SharedCalendar />;
        case 'job-postings':          return <JobPostings />;
        case 'manage-ble':            return <ManageBLETags />;
        case 'manage-scanners':       return <ManageBLETags initialTab="scanners" />;
        case 'completed-visits':      return <CompletedVisits />;
        case 'location-tracking':     return <LocationTracking />;
       
        case 'documents':             return <Documents />;
        case 'audit-logs':            return <AuditLogs />;
        case 'manage-reasons':
  return (
    <LandingPageManagement
      key="website-reasons"
      initialTab="reasons"
    />
  );
        case 'system-config':         return <SystemConfig />;
        case 'landing-cms':
  return (
    <LandingPageManagement
      key="website-content"
    />
  );
        case 'today-visitors':        return <TodayVisitors />;
        case 'payroll':               return <Payroll onUnlock={handlePayrollUnlock} adminEmail={adminEmail} />;
        case 'payroll-history':
        case 'payroll-main':
          return (
            <PayrollMain
              initialView={currentView === 'payroll-history' ? 'records' : 'processing'}
              setView={handleSetView}
              onLock={handlePayrollLock}
              onChangePin={() => openPinModalForAdmin(adminEmail)}
              onShowHistory={openPayrollHistory}
            />
          );
        case 'payroll-summary':       return <PayrollSummary />;
        case 'reports':               return <ReportsWorkspace initialTab="analytics" />;
        case 'compliance-reports':    return <ComplianceReports />;
        case 'employee-management':
        case 'account-management':
        case 'role-management': return <EmployeeWorkspace currentView={currentView} setView={handleSetView} />;
        case 'locations':             return <AcademicResourceManagement initialTab="locations" />;
        case 'courses':               return <AcademicResourceManagement initialTab="courses" />;
        case 'programs':              return <AcademicResourceManagement initialTab="programs" />;
        case 'emergency-alerts':      return <EmergencyAlerts />;
        case 'profile':               return <Profile />;
        case 'settings':              return <Settings />;
        default:
          return (
            <div style={{ textAlign: 'center', padding: '4rem', background: "var(--uvx-surface)", borderRadius: '12px', border: "1px solid var(--uvx-border)" }}>
              <h3 style={{ color: "var(--uvx-text)" }}>Page Not Found</h3>
              <p style={{ color: "var(--uvx-muted)" }}>The module you are looking for does not exist or has been moved.</p>
            </div>
          );
      }
    };

    return <RequireRole roles={roles}>{renderView()}</RequireRole>;
  };

  // The public appointment/careers page is intentionally outside the enterprise theme.
  const isPrivacyPage = window.location.pathname === '/privacy' || window.location.pathname === '/privacy/';
  const isPublicPreview = new URLSearchParams(window.location.search).get('public') === '1';
  useWorkspaceScope(isPrivacyPage || (!isPublicPreview && isAuthenticated));

  const { title } = getHeaderTitle();
  if (window.location.pathname === '/privacy' || window.location.pathname === '/privacy/') {
    return <WorkspaceBoundary route="privacy"><Suspense fallback={<LoadingPanel label="Loading privacy policy" standalone />}><PrivacyPolicy /></Suspense></WorkspaceBoundary>;
  }

  // Allow public website preview without signing out
// of the current administrative session.

if (
  new URLSearchParams(
    window.location.search
  ).get('public') === '1'
) {
  return (
    <AppointmentPage
      onAdminLogin={() =>
        window.location.assign(
          window.location.pathname
        )
      }
    />
  );
}

  if (!isAuthenticated && !isLoggingIn) {
    return <AppointmentPage onAdminLogin={() => setIsLoggingIn(true)} />;
  }

  if (isLoggingIn && !isAuthenticated) {
    return <WorkspaceBoundary route="login"><Suspense fallback={<LoadingPanel label="Loading sign in" standalone />}><Login onBack={() => setIsLoggingIn(false)} /></Suspense></WorkspaceBoundary>;
  }

  return (
    <NotificationProvider>
      <div className="global-alerts-overlay">
        <EmergencyAlertBanner />
      </div>

      <WorkspaceBoundary route="shell">
      <Suspense fallback={<LoadingPanel label="Loading workspace" standalone />}>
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
        <WorkspaceBoundary route={currentView}>
          <Suspense fallback={<LoadingPanel label="Loading workspace" />}>{renderContent()}</Suspense>
        </WorkspaceBoundary>
      </Layout>
      </Suspense>
      </WorkspaceBoundary>

      <ToastNotification />

      {showPinModal && (
        <WorkspaceBoundary route="pin">
        <Suspense fallback={<LoadingPanel label="Loading PIN settings" />}>
        <PinChangeModal
          show={showPinModal}
          onClose={() => setShowPinModal(false)}
          adminEmail={pinAdminEmail}
        />
        </Suspense>
        </WorkspaceBoundary>
      )}
    </NotificationProvider>
  );
}

export default function ThemedApp() {
  return <AppearanceProvider><App /></AppearanceProvider>;
}