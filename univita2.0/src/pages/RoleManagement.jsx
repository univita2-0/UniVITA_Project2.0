import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import {
  Users,
  Search,
  ShieldCheck,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  X, AlertTriangle
} from 'lucide-react';
import { API_BASE } from '../api';
import { getUserRole, decodeJwtPayload } from '../permissions';
import './RoleManagement.css';

// ============================================================
// API helpers and presentation constants
// ============================================================

const ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin' },
  { value: 'hr_admin', label: 'HR' },
  { value: 'security', label: 'Security' },
  { value: 'instructor', label: 'Instructor' }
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

  // Directory, filter, and pagination state
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(null);
  const [pendingRoleChange, setPendingRoleChange] = useState(null);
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
    fetchUsers();
  }, []);

  // API: retrieve accounts and pending-role personnel
  const fetchUsers = async () => {
    try {
      const res = await axios.get(`${API_BASE}/accounts`, getAuthHeaders());
      const accountRows = Array.isArray(res.data) ? res.data : [];
      // Keep pending-role accounts visible so an Admin can finish provisioning.
      // Deactivated accounts remain visible; archived/deleted accounts are hidden.
      setUsers(accountRows.filter(record => (
        !['archived', 'deleted'].includes(String(record.status || '').trim().toLowerCase()) &&
        !['archived', 'deleted'].includes(String(record.account_status || '').trim().toLowerCase())
      )));
    } catch (err) {
      console.error('Failed to fetch users', err);
      toast.error(err.response?.data?.message || err.response?.data?.error || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  // API: assign a predefined role (Admin only)
  const handleRoleChange = async (userId, newRole) => {
    if (!isAdmin) {
      toast.error('Only System Administrators can change user roles.');
      return;
    }
    if (String(userId) === String(currentUserId)) {
      toast.error('You cannot change your own role.');
      return;
    }

    const target = users.find(u => String(u.id) === String(userId));
    if (!target || target.role === newRole) return;
    if (target.employment_status !== 'active' || !['active', 'pending_role'].includes(target.account_status)) {
      toast.error('Role changes require active employment and an active or pending-role account.');
      return;
    }
    // Display a formal confirmation before changing any access privileges.
    setPendingRoleChange({ userId, newRole, target });
  };

  const confirmRoleChange = async () => {
    if (!pendingRoleChange || !isAdmin || updating !== null) return;
    const { userId, newRole, target } = pendingRoleChange;
    // Revalidate account state before executing the confirmed action.
    const latest = users.find(u => String(u.id) === String(userId));
    if (!latest || String(userId) === String(currentUserId) || latest.role === newRole ||
        latest.employment_status !== 'active' ||
        !['active', 'pending_role'].includes(latest.account_status)) {
      setPendingRoleChange(null);
      toast.error('This role assignment is no longer available. Refresh the directory.');
      return;
    }
    setUpdating(userId);

    try {
      const res = await axios.put(`${API_BASE}/users/${userId}/role`, { role: newRole }, getAuthHeaders());

      if (res.data.success || res.status === 200) {
        // Refresh: first role assignment also activates a pending-role account on the backend.
        await fetchUsers();
        setPendingRoleChange(null);
        toast.success(`Role updated for ${target.full_name}`);
      }
    } catch (err) {
      const errorMsg = err.response?.data?.message || err.response?.data?.error || 'Role update failed.';
      toast.error(errorMsg);
      setUsers([...users]); // Revert on failure
    } finally {
      setUpdating(null);
    }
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
    { key: 'active', label: 'Active Accounts' },
    { key: 'pending', label: 'Pending Role Assignment' },
    { key: 'deactivated', label: 'Deactivated Accounts' }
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
        (user.employee_id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (user.email || '').toLowerCase().includes(searchTerm.toLowerCase());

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

  const roleCounts = useMemo(() => {
    return {
      total: users.length,
      admin: users.filter(u => u.role === 'admin').length,
      hr: users.filter(u => u.role === 'hr_admin').length,
      security: users.filter(u => u.role === 'security').length,
      instructor: users.filter(u => u.role === 'instructor').length,
    };
  }, [users]);

  if (loading) {
    return (
      <div className="expert-loading">
        Loading users and access privileges...
      </div>
    );
  }

  return (
    <div className="expert-container uv-admin-roles">
      <div className="expert-header">
        <div className="expert-title-group">
          <div>
            
            <p className="expert-subtitle">Review user roles and assign predefined access levels to eligible provisioned accounts.</p>
          </div>
        </div>
      </div>

      {!isAdmin && (
        <div className="rm-readonly-banner">
          <ShieldAlert size={16} />
          <span>View-only access</span>
        </div>
      )}

      <div className="rep-stats-row">
        <div className="rep-stat-box">
          
          <div className="rep-stat-info">
            <div className="rep-stat-label">Personnel</div>
            <div className="rep-stat-value">{roleCounts.total}</div>
          </div>
        </div>
        <div className="rep-stat-box">
          
          <div className="rep-stat-info">
            <div className="rep-stat-label">Admins & HR</div>
            <div className="rep-stat-value">{roleCounts.admin + roleCounts.hr}</div>
          </div>
        </div>
        <div className="rep-stat-box">
         
          <div className="rep-stat-info">
            <div className="rep-stat-label">Instructors</div>
            <div className="rep-stat-value">{roleCounts.instructor}</div>
          </div>
        </div>
      </div>

      <div className="expert-card">
        <div className="uv-admin-section-heading">
          <span>Account directory</span>
          <span>{totalUsers} matching accounts</span>
        </div>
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
                placeholder="Search name, ID, or email"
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
                <option value="admin">Admin</option>
                <option value="hr_admin">HR</option>
                <option value="security">Security</option>
                <option value="instructor">Instructor</option>
              </select>
            </div>
          </div>
        </div>

        <div className="expert-table-wrapper">
          <table className="expert-table">
            <thead>
              <tr>
                <th>Employee ID</th>
                <th>User Details</th>
                <th>Requested Role</th>
                <th>Current Role</th>
                <th>Account Status</th>
                <th className="text-right">Access Action</th>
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
                      <div className="rm-emp-email">{user.email}</div>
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
                      <div className="rm-select-wrapper">
                        <select
                          value={user.role || ''}
                          onChange={e => handleRoleChange(user.id, e.target.value)}
                          disabled={
                            updating === user.id ||
                            String(user.id) === String(currentUserId) ||
                            !isAdmin ||
                            user.employment_status !== 'active' ||
                            !['active', 'pending_role'].includes(user.account_status)
                          }
                          className="rm-select"
                          title={String(user.id) === String(currentUserId) ? "You cannot change your own role" : ""}
                        >
                          <option value="" disabled>Assign a role</option>
                          {ROLE_OPTIONS.map(option => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        {!user.role && user.requested_role && (
                          <small className="rm-role-suggestion">
                            HR recommends: {ROLE_OPTIONS.find(option => option.value === user.requested_role)?.label || user.requested_role}
                          </small>
                        )}
                      </div>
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
      {pendingRoleChange && (
        <div className="rm-confirm-overlay" onMouseDown={event => {
          if (event.target === event.currentTarget && updating === null) setPendingRoleChange(null);
        }}>
          <section className="rm-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="rm-confirm-title" aria-describedby="rm-confirm-description">
            <header className="rm-confirm-header">
              <div>
                <h2 id="rm-confirm-title">Confirm Role Assignment</h2>
                <p id="rm-confirm-description">Review the access change before applying it.</p>
              </div>
              <button type="button" className="rm-confirm-close" aria-label="Close confirmation" disabled={updating !== null} onClick={() => setPendingRoleChange(null)}><X size={18} /></button>
            </header>
            <div className="rm-confirm-body">
              <div className="rm-confirm-person">
                <strong>{pendingRoleChange.target.full_name}</strong>
                <span>{pendingRoleChange.target.employee_id || '—'} · {pendingRoleChange.target.email || '—'}</span>
              </div>
              <dl className="rm-confirm-details">
                <div><dt>HR Recommended Role</dt><dd>{ROLE_OPTIONS.find(o => o.value === pendingRoleChange.target.requested_role)?.label || 'Not Specified'}</dd></div>
                <div><dt>Current Role</dt><dd>{ROLE_OPTIONS.find(o => o.value === pendingRoleChange.target.role)?.label || 'Unassigned'}</dd></div>
                <div><dt>New Role</dt><dd className="rm-confirm-new-role">{ROLE_OPTIONS.find(o => o.value === pendingRoleChange.newRole)?.label}</dd></div>
              </dl>
              {pendingRoleChange.target.requested_role && pendingRoleChange.target.requested_role !== pendingRoleChange.newRole ? (
                <div className="rm-confirm-warning" role="status"><AlertTriangle size={17} /><span>The selected role differs from HR's recommendation. Confirm that the access level is appropriate.</span></div>
              ) : (
                <p className="rm-confirm-note">Confirming will apply the selected system access level. A first role assignment may activate the account.</p>
              )}
            </div>
            <footer className="rm-confirm-footer">
              <button type="button" className="rm-confirm-cancel" disabled={updating !== null} onClick={() => setPendingRoleChange(null)}>Cancel</button>
              <button type="button" className="rm-confirm-submit" disabled={updating !== null} onClick={confirmRoleChange}>{updating !== null ? 'Applying…' : 'Confirm Assignment'}</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
};

export default RoleManagement;