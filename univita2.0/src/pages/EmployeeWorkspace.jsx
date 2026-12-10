import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { lazy, Suspense, useState } from 'react';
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
  const [employeeActionsTarget, setEmployeeActionsTarget] = useState(null);
  const role = getUserRole();
  const tabs = TABS.filter(tab => canAccessRoute(role, tab.path));
  const selected = tabs.find(tab => tab.path === currentView) || tabs[0];
  if (!selected) return null;
  const Content = selected.Component;
  return (
    <section className="uv-employee-workspace" aria-label="Employee Management">
      <div className="ew-workspace-bar">
      <nav className="ew-primary-tabs" aria-label="Employee Management sections">
        {tabs.map(tab => (
          <button key={tab.path} type="button" aria-current={selected.path === tab.path ? 'page' : undefined}
            className={selected.path === tab.path ? 'ew-selected' : ''} onClick={() => setView(tab.path)}>
            {tab.label}
          </button>
        ))}
      </nav>
      {selected.path === 'employee-management' && <div className="ew-page-actions" ref={setEmployeeActionsTarget} />}
      </div>
      <div className="ew-content"><Suspense fallback={<LoadingPanel label="Loading directory"/>}><Content key={selected.path} {...(selected.path === 'employee-management' ? { actionsTarget: employeeActionsTarget } : {})}/></Suspense></div>
    </section>
  );
}
