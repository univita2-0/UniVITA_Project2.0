import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { lazy, Suspense } from 'react';
import { getUserRole, canAccessRoute } from '../permissions';



import './EmployeeWorkspace.css';

const EmployeeManagement = lazy(() => import('./EmployeeManagement'));
const AccountManagement = lazy(() => import('./AccountManagement'));
const RoleManagement = lazy(() => import('./RoleManagement'));
const TABS = [
  { path: 'employee-management', label: 'Employee Records', Component: EmployeeManagement },
  { path: 'account-management', label: 'Accounts', Component: AccountManagement },
  { path: 'role-management', label: 'Roles', Component: RoleManagement }
];

export default function EmployeeWorkspace({ currentView = 'employee-management', setView }) {
  const role = getUserRole();
  const tabs = TABS.filter(tab => canAccessRoute(role, tab.path));
  const selected = tabs.find(tab => tab.path === currentView) || tabs[0];
  if (!selected) return null;
  const Content = selected.Component;
  return (
    <section className="uv-employee-workspace" aria-label="Employee Management">
      <nav className="ew-primary-tabs" aria-label="Employee Management sections">
        {tabs.map(tab => (
          <button key={tab.path} type="button" aria-current={selected.path === tab.path ? 'page' : undefined}
            className={selected.path === tab.path ? 'ew-selected' : ''} onClick={() => setView(tab.path)}>
            {tab.label}
          </button>
        ))}
      </nav>
      <div className="ew-content"><Suspense fallback={<LoadingPanel label="Loading directory"/>}><Content key={selected.path}/></Suspense></div>
    </section>
  );
}
