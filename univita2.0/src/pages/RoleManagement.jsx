import { LoadingPanel, LoadError } from '../components/WorkspaceLoading';
import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import {
  Users,
  Search,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  X, AlertTriangle
} from 'lucide-react';
import { API_BASE } from '../api';
import { getUserRole, decodeJwtPayload, canAccessRoute } from '../permissions';
import './RoleManagement.css';
import { useFormalConfirm } from '../components/FormalConfirmModal';

// ============================================================
// API helpers and presentation constants
// ============================================================

const ROLE_OPTIONS = [
  { value: 'admin', label: 'System Administrator' },
  { value: 'hr_admin', label: 'HR Personnel' },
  { value: 'security', label: 'Security Personnel' },
  { value: 'instructor', label: 'Clinical Instructor' }
];

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

// ============================================================
// Main component
// ============================================================

const RoleManagement = () => {
  // Authorization context
  const currentUserRole = getUserRole();
  const isAdmin = currentUserRole === 'admin';
  const { ask, confirmation } = useFormalConfirm();
  const [roleDetails,setRoleDetails] = useState(null);
  const [newRole,setNewRole] = useState('');

  // Directory, filter, and pagination state
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [roleLoadError,setRoleLoadError] = useState('');
  const [updating, setUpdating] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [accountTab, setAccountTab] = useState('active');
  
  const currentUserId = useMemo(() => {
    try {
      const signedId = decodeJwtPayload(localStorage.getItem('auth_token'))?.id;
      if (signedId !== undefined && signedId !== null) return signedId;
      const idStr = localStorage.getItem('user_id');
      if (idStr) return parseInt(idStr, 10);
      
      const userStr = localStorage.getItem('user');
      if (userStr) {
        const parsed = JSON.parse(userStr);
        if (parsed && parsed.id) return parsed.id;
      }
      return 0;
    } catch (e) {
      console.warn("Failed to parse user ID from localStorage", e);
      return 0;
    }
  }, []);

  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);

  // Load role directory on mount
  useEffect(() => {
    if (['admin','hr_admin'].includes(currentUserRole)) fetchUsers();
  }, []);

  // API: retrieve accounts and pending-role personnel
  const fetchUsers = async () => {
    setLoading(true);setRoleLoadError('');
    try {
      const res = await axios.get(`${API_BASE}/accounts`, getAuthHeaders());
      if (!Array.isArray(res.data)) throw new Error('Invalid account response');
      const accountRows = res.data;
      // Keep pending-role accounts visible so an Admin can finish provisioning.
      // Deactivated accounts remain visible; archived/deleted accounts are hidden.
      setUsers(accountRows.filter(record => (
        !['archived', 'deleted'].includes(String(record.status || '').trim().toLowerCase()) &&
        !['archived', 'deleted'].includes(String(record.account_status || '').trim().toLowerCase())
      )));
    } catch (err) {
      console.error('Failed to fetch users', err);
      setRoleLoadError('Unable to load role assignments.');
    } finally {
      setLoading(false);
    }
  };

  const canAssign = target => isAdmin && target && String(target.id) !== String(currentUserId) && target.employment_status === 'active' && ['active','pending_role'].includes(target.account_status);
  const roleName = value => ROLE_OPTIONS.find(o=>o.value===value)?.label || 'Not Assigned';
  const openRole = target => { setRoleDetails(target); setNewRole(target.role || ''); };
  const closeRole = async () => {
    if (updating !== null) return;
    if (roleDetails && newRole !== (roleDetails.role || '') && !(await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))) return;
    setRoleDetails(null);
  };
  const confirmRoleChange = async () => {
    if (!roleDetails || updating !== null || !ROLE_OPTIONS.some(o=>o.value===newRole)) return;
    const latest = users.find(u=>String(u.id)===String(roleDetails.id));
    if (!canAssign(latest) || latest.role===newRole) return;
    const title = latest.role ? 'Change Role' : 'Assign Role';
    if (!(await ask({title,message:`Assign ${roleName(newRole)}?${latest.requested_role && latest.requested_role!==newRole ? ' Differs from HR recommendation.' : ''}`,confirmLabel:latest.role?'Save':'Assign'}))) return;
    setUpdating(latest.id);
    try {
      await axios.put(`${API_BASE}/users/${latest.id}/role`, { role:newRole }, getAuthHeaders());
      setRoleDetails(null); await fetchUsers(); toast.success('Role updated.');
    } catch (err) { toast.error(err.response?.data?.message || err.response?.data?.error || 'Role update failed.'); }
    finally { setUpdating(null); }
  };

  // Presentation helpers and derived directory data
  const getRoleBadgeClass = (role) => {
    const classes = {
      admin: 'rm-badge-admin',
      hr_admin: 'rm-badge-hr',
      security: 'rm-badge-security',
      instructor: 'rm-badge-instructor'
    };
    return classes[role] || 'rm-badge-default';
  };

  const roleTabs = [
    { key: 'active', label: 'Active' },
    { key: 'pending', label: 'Pending Role' },
    { key: 'deactivated', label: 'Deactivated' }
  ];

  const matchesRoleTab = (user, tab) =>
    tab === 'active' ? user.account_status === 'active' :
    tab === 'pending' ? user.account_status === 'pending_role' :
    user.account_status === 'deactivated';

  const roleTabCounts = {
    active: users.filter(user => matchesRoleTab(user, 'active')).length,
    pending: users.filter(user => matchesRoleTab(user, 'pending')).length,
    deactivated: users.filter(user => matchesRoleTab(user, 'deactivated')).length
  };

  const filteredUsers = useMemo(() => {
    return users.filter(user => {
      const matchesSearch =
        (user.full_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (user.employee_id || '').toLowerCase().includes(searchTerm.toLowerCase());

      const matchesRole = roleFilter ? user.role === roleFilter : true;

      return matchesRoleTab(user, accountTab) && matchesSearch && matchesRole;
    });
  }, [users, searchTerm, roleFilter, accountTab]);

  const totalUsers = filteredUsers.length;
  const totalPages = Math.max(1, Math.ceil(totalUsers / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return filteredUsers.slice(start, start + rowsPerPage);
  }, [filteredUsers, safePage, rowsPerPage]);

  if (!['admin','hr_admin'].includes(currentUserRole)) return null;
  if (loading) {
    return (
      <LoadingPanel label="Loading roles"/>
    );
  }
  if (roleLoadError) return <LoadError message={roleLoadError} onRetry={fetchUsers}/>;

  return (
    <div className="expert-container uv-admin-roles">
      <div className="expert-header">
        
      </div>

      {!isAdmin && (
        <div className="rm-readonly-banner">
          <ShieldAlert size={16} />
          <span>View-only access</span>
        </div>
      )}

      <div className="rep-stats-row">
        {ROLE_OPTIONS.map(option => <div className="rep-stat-box" key={option.value}><div className="rep-stat-info"><div className="rep-stat-label">{option.label}</div><div className="rep-stat-value">{users.filter(u=>u.role===option.value && u.account_status==='active').length}</div></div></div>)}
      </div>

      <div className="expert-card">
        <div className="uv-admin-section-heading">
          <span>Active accounts by role · Directory</span>
          <span>{totalUsers} matching accounts</span>
        </div>
        <div className="uv-role-toolbar">
<div className="rm-status-tabs" role="tablist" aria-label="Account lifecycle">
          {roleTabs.map(tab => (
            <button type="button" role="tab" key={tab.key}
              aria-selected={accountTab === tab.key}
              className={`rm-status-tab ${accountTab === tab.key ? 'active' : ''}`}
              onClick={() => { setAccountTab(tab.key); setSearchTerm(''); setRoleFilter(''); setCurrentPage(1); }}>
              {tab.label} <span>{roleTabCounts[tab.key]}</span>
            </button>
          ))}
        </div>
        <div className="expert-search-card">
          <div className="rm-filters">
            <div className="rm-search-group">
              <Search size={18} className="text-muted" />
              <input
                type="search"
                aria-label="Search roles by employee"
                placeholder="Search name or ID"
                value={searchTerm}
                onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                className="expert-clean-input"
              />
            </div>

            <div className="rm-filter-group">
              <select
                className="rm-select-filter"
                aria-label="Filter by role"
                value={roleFilter}
                onChange={e => { setRoleFilter(e.target.value); setCurrentPage(1); }}
              >
                <option value="">All Roles</option>
                {ROLE_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </div>
        </div>
</div>

        <div className="expert-table-wrapper">
          <table className="expert-table">
            <thead>
              <tr>
                <th>Employee ID</th>
                <th>Employee</th>
                <th>Recommended Role</th>
                <th>Assigned Role</th>
                <th>Account Status</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {paginatedUsers.length === 0 ? (
                <tr>
                  <td colSpan="6" className="expert-empty">
                    <Users size={48} className="text-muted" />
                    <p>No users found matching your criteria.</p>
                    <span>Try broadening your search or filter settings.</span>
                  </td>
                </tr>
              ) : (
                paginatedUsers.map(user => (
                  <tr key={user.id}>
                    <td className="font-mono text-muted">{user.employee_id}</td>
                    <td>
                      <div className="rm-emp-name">{user.full_name}</div>
                    </td>
                    <td>
                      <span className={`rm-badge ${getRoleBadgeClass(user.requested_role)}`}>
                        {ROLE_OPTIONS.find(option => option.value === user.requested_role)?.label || 'Not Specified'}
                      </span>
                    </td>
                    <td>
                      <span className={`rm-badge ${getRoleBadgeClass(user.role)}`}>
                        {ROLE_OPTIONS.find(option => option.value === user.role)?.label || 'Unassigned'}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`rm-badge ${
                          user.account_status === 'active'
                            ? 'rm-badge-hr'
                            : user.account_status === 'pending_role'
                              ? 'rm-badge-security'
                              : 'rm-badge-default'
                        }`}
                      >
                        {user.account_status === 'pending_role'
                          ? 'Pending Role'
                          : user.account_status === 'not_provisioned'
                            ? 'Not Provisioned'
                            : user.account_status || 'Review Required'}
                      </span>
                    </td>
                    <td className="text-right">
                      <button type="button" className="expert-page-btn" onClick={()=>openRole(user)}>View</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalUsers > 0 && (
          <div className="expert-pagination">
            <div className="al-rows-selector">
              <span className="expert-page-info">Rows per page:</span>
              <select
                className="al-select-small"
                value={rowsPerPage}
                onChange={e => { setRowsPerPage(Number(e.target.value)); setCurrentPage(1); }}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="expert-page-controls">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={safePage === 1}
                className="expert-page-btn"
              >
                <ChevronLeft size={16} /> Prev
              </button>
              <span className="expert-page-current">{safePage} / {totalPages || 1}</span>
              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="expert-page-btn"
              >
                Next <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
      {roleDetails && <div className="rm-confirm-overlay" onMouseDown={event=>{if(event.target===event.currentTarget) closeRole();}}>
        <section className="rm-confirm-dialog" role="dialog" aria-modal="true" aria-label="Role Details">
          <header className="rm-confirm-header"><div><h2>Role Details</h2><p>{roleDetails.full_name} · {roleDetails.employee_id}</p></div><button type="button" className="rm-confirm-close" aria-label="Close" disabled={updating !== null} onClick={closeRole}><X size={18}/></button></header>
          <div className="rm-confirm-body">
            <dl className="rm-confirm-details"><div><dt>Recommended Role</dt><dd>{roleName(roleDetails.requested_role)}</dd></div><div><dt>Assigned Role</dt><dd>{roleName(roleDetails.role)}</dd></div><div><dt>Account Status</dt><dd>{({active:'Active',deactivated:'Deactivated',pending_role:'Pending Role'})[roleDetails.account_status] || 'Review Required'}</dd></div></dl>
            {canAssign(roleDetails) && <label className="ew-role-field">Assign Role<select className="rm-select" value={newRole} onChange={e=>setNewRole(e.target.value)} disabled={updating !== null}><option value="" disabled>Select role</option>{ROLE_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
            {newRole && roleDetails.requested_role && newRole!==roleDetails.requested_role && <div className="rm-confirm-warning"><AlertTriangle size={17}/><span>Selected role differs from HR recommendation.</span></div>}
            {!canAssign(roleDetails) && <p className="rm-confirm-note">Role assignment unavailable for this account.</p>}
            <section aria-label="Role access preview">
              <strong>Role Access</strong>
              {(newRole || roleDetails.role) === 'instructor' ? <p className="rm-confirm-note">Mobile instructor access; no administrative web access.</p> : <ul className="ew-access-list">{[['employee-management','Employee Records'],['account-management','Accounts'],['role-management','Roles'],['attendance','Attendance Log'],['employee-requests','Employee Requests'],['payroll-main','Payroll'],['schedule','Scheduling'],['job-postings','Recruitment'],['manage-request','Visitor Appointments'],['today-visitors','Visitor Check-In'],['track-visitor','Visitor Monitoring'],['manage-ble','Tracking Devices'],['reports','Reports'],['system-config','System Settings'],['audit-logs','Audit Logs']].filter(([path])=>canAccessRoute(newRole || roleDetails.role,path)).map(([path,label])=><li key={path}>{label}</li>)}</ul>}
              <p className="rm-confirm-note">Web navigation preview only. Backend permissions govern actions.</p>
            </section>
          </div>
          <footer className="rm-confirm-footer"><button type="button" className="rm-confirm-cancel" disabled={updating !== null} onClick={closeRole}>Close</button>{canAssign(roleDetails) && <button type="button" className="rm-confirm-submit" disabled={updating !== null || !newRole || newRole===roleDetails.role} onClick={confirmRoleChange}>{updating !== null ? 'Saving…' : roleDetails.role ? 'Save Role' : 'Assign Role'}</button>}</footer>
        </section>
      </div>}
      {confirmation}
    </div>
  );
};

export default RoleManagement;