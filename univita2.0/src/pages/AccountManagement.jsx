import { TableSkeleton, LoadError } from '../components/WorkspaceLoading';
import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import axios from 'axios';
import { useFormalConfirm } from '../components/FormalConfirmModal';
import { toast } from 'react-toastify';
import {
  Search,
  RefreshCw,
  KeyRound,
  ShieldCheck,
  ShieldOff,
  UserRoundPlus,
  X,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

import { API_BASE } from '../api';
import { getUserRole, decodeJwtPayload } from '../permissions';
import './AccountManagement.css';

// ============================================================
// Constants and helpers
// ============================================================

const PAGE_SIZE = 10;

const ACCOUNT_STATUS_LABELS = {
  not_provisioned: 'Not Provisioned',
  pending_role: 'Pending Role',
  active: 'Active',
  deactivated: 'Deactivated',
  archived: 'Legacy Archived',
  deleted: 'Legacy Deleted'
};

const ROLE_LABELS = {
  admin: 'System Administrator',
  hr_admin: 'HR Personnel',
  security: 'Security Personnel',
  instructor: 'Clinical Instructor'
};

const getAuthHeaders = () => ({
  headers: {
    Authorization: `Bearer ${localStorage.getItem('auth_token')}`
  }
});

const getAccountStatusLabel = (status) =>
  ACCOUNT_STATUS_LABELS[status] || 'Review Required';

const getRoleLabel = (role) => ROLE_LABELS[role] || 'Not Assigned';

const isPasswordValid = (value) =>
  value.length >= 8 &&
  /[A-Z]/.test(value) &&
  /[a-z]/.test(value) &&
  /[0-9]/.test(value) &&
  /[!@#$%^&*(),.?":{}|<>]/.test(value);

// Temporary credential: Hctunivita + numeric employee ID + ! + 12 secure random characters.
// Example format only: Hctunivita012!K7p4Q8r2M5x9
// The employee ID is not a secret; security depends on the random suffix.
const generateStrongPassword = (employeeId) => {
  const match = /^E(\d+)$/i.exec(String(employeeId || '').trim());
  if (!match) {
    throw new Error('Employee ID must use the E### format to generate a temporary password.');
  }

  if (!window.crypto?.getRandomValues) {
    throw new Error('Secure random generation is unavailable in this browser.');
  }

  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const max = alphabet.length;
  const limit = 256 - (256 % max);
  const bytes = new Uint8Array(1);
  const randomChar = () => {
    do {
      window.crypto.getRandomValues(bytes);
    } while (bytes[0] >= limit);
    return alphabet[bytes[0] % max];
  };

  const randomSuffix = Array.from({ length: 12 }, randomChar).join('');
  return `Hctunivita${match[1]}!${randomSuffix}`;
};

const formatDate = (value) =>
  value ? String(value).slice(0, 10) : '—';

// ============================================================
// Main component
// ============================================================

const AccountManagement = () => {
  // ----------------------------------------------------------
  // Role and authorization context
  // ----------------------------------------------------------
  const currentUserRole = getUserRole();
  const isAdmin = currentUserRole === 'admin';
  const { ask, confirmation } = useFormalConfirm();
  const isAuthorized = ['admin', 'hr_admin'].includes(currentUserRole);
  const currentUserId = decodeJwtPayload(
    localStorage.getItem('auth_token')
  )?.id;

  // ----------------------------------------------------------
  // Directory and filter state
  // ----------------------------------------------------------
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const accountRead = useRef(null);
  const [busyId, setBusyId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [personnelType, setPersonnelType] = useState('all');
  const [roleFilter,setRoleFilter] = useState('all');
  const [accountTab, setAccountTab] = useState('active');
  const [currentPage, setCurrentPage] = useState(1);

  // ----------------------------------------------------------
  // Modal and credential state
  // ----------------------------------------------------------
  const [activeModal, setActiveModal] = useState(null);
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleGeneratePassword = () => {
    try {
      const value = generateStrongPassword(selectedAccount?.employee_id);
      setPassword(value);
      setConfirmPassword(value);
      setShowPassword(false);
    } catch (error) {
      toast.error(error.message || 'Unable to generate a secure temporary password.');
    }
  };

  // ----------------------------------------------------------
  // API: account directory
  // ----------------------------------------------------------
  const loadAccounts = useCallback(async (quiet = false) => {
    if (quiet === true && accountRead.current) return;
    accountRead.current?.abort();
    const controller = new AbortController(); accountRead.current = controller;
    if (quiet !== true) setLoading(true);

    try {
      const response = await axios.get(
        `${API_BASE}/accounts`,
        {...getAuthHeaders(), signal: controller.signal}
      );
      if (controller.signal.aborted) return;
      if (!Array.isArray(response.data)) {
        throw new Error('Invalid account directory response');
      }

      setLoadError('');
      setAccounts(response.data.filter(record => (
        !['archived', 'deleted'].includes(String(record.status || '').trim().toLowerCase()) &&
        !['archived', 'deleted'].includes(String(record.account_status || '').trim().toLowerCase())
      )));
    } catch (error) {
      if (!controller.signal.aborted) setLoadError('Unable to load accounts.');
    } finally {
      if (accountRead.current === controller) { accountRead.current = null; if (!controller.signal.aborted) setLoading(false); }
    }
  }, []);

  // ----------------------------------------------------------
  // Effects
  // ----------------------------------------------------------
  useEffect(() => {
    if (isAuthorized) loadAccounts();
    return () => { accountRead.current?.abort(); accountRead.current = null; };
  }, [isAuthorized, loadAccounts]);

  useEffect(() => {
    if (!isAuthorized) return undefined;
    const tick = () => { if (document.visibilityState !== 'hidden') loadAccounts(true); };
    const refresh = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(refresh); document.removeEventListener('visibilitychange', tick); };
  }, [isAuthorized, loadAccounts]);

  useEffect(() => {
    if (!isAdmin || typeof WebSocket === 'undefined') return undefined;
    const token = localStorage.getItem('auth_token');
    if (!token) return undefined;
    const socketBase = API_BASE.replace(/\/api\/?$/, '').replace(/^http/, 'ws');
    const ws = new WebSocket(`${socketBase}/?token=${encodeURIComponent(token)}`);
    ws.onmessage = event => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'employment_separation_review') {
          toast.warning(`${data.employee_name || 'An employee'} was separated. Review Account Access for deactivation.`, { toastId: `separation-${data.employee_id}` });
          loadAccounts();
        }
      } catch { /* Ignore unrelated messages */ }
    };
    return () => ws.close();
  }, [isAdmin, loadAccounts]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, personnelType, accountTab, roleFilter]);

  // ----------------------------------------------------------
  // Derived directory data
  // ----------------------------------------------------------
  const requiresDeactivation = (item) =>
    item.account_status === 'active' && item.employment_status === 'separated';

  const matchesAccountTab = (item, tab) => {
    if (tab === 'active') return item.account_status === 'active';
    if (tab === 'provisioning') return item.account_status === 'not_provisioned';
    if (tab === 'pending_role') return item.account_status === 'pending_role';
    if (tab === 'deactivated') return item.account_status === 'deactivated';
    return true;
  };

  const accountTabs = [
    { key: 'active', label: 'Active' },
    { key: 'provisioning', label: 'Needs Provision' },
    { key: 'pending_role', label: 'Pending Role' },
    { key: 'deactivated', label: 'Deactivated' },
    { key: 'all', label: 'All' }
  ];

  const tabCounts = useMemo(() => ({
    active: accounts.filter(item => matchesAccountTab(item, 'active')).length,
    provisioning: accounts.filter(item => matchesAccountTab(item, 'provisioning')).length,
    pending_role: accounts.filter(item => matchesAccountTab(item, 'pending_role')).length,
    deactivated: accounts.filter(item => matchesAccountTab(item, 'deactivated')).length,
    all: accounts.length
  }), [accounts]);

  const deactivationRequired = useMemo(() =>
    accounts.filter(requiresDeactivation), [accounts]);

  const filteredAccounts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return accounts.filter((account) => {
      // For unassigned records, use HR's recommendation solely for directory grouping.
      const isInstructor = (account.role || account.requested_role) === 'instructor';
      const matchesDirectory =
        personnelType === 'all' ||
        (personnelType === 'instructors' && isInstructor) ||
        (personnelType === 'staff' && !isInstructor);

      const searchableText = [
        account.full_name,
        account.employee_id,
        account.role
      ].join(' ').toLowerCase();

      return matchesAccountTab(account, accountTab) && matchesDirectory && (roleFilter === 'all' || (account.role || account.requested_role) === roleFilter) && searchableText.includes(query);
    }).sort((left, right) => Number(requiresDeactivation(right)) - Number(requiresDeactivation(left)));
  }, [accounts, searchTerm, personnelType, accountTab, roleFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredAccounts.length / PAGE_SIZE)
  );

  const safePage = Math.min(currentPage, totalPages);
  const displayedAccounts = filteredAccounts.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const accountCounts = useMemo(() => ({
    total: accounts.filter(item => ['active','deactivated','pending_role'].includes(item.account_status)).length,
    active: accounts.filter((item) => item.account_status === 'active').length,
    provisioning: accounts.filter(
      (item) => item.account_status === 'not_provisioned'
    ).length,
    deactivated: accounts.filter(
      (item) => item.account_status === 'deactivated'
    ).length,
    deactivationRequired: deactivationRequired.length
  }), [accounts, deactivationRequired.length]);

  // ----------------------------------------------------------
  // Modal handlers
  // ----------------------------------------------------------
  const openModal = (account, action) => {
    if (!isAdmin && action !== 'view') return;

    setSelectedAccount(account);
    setActiveModal(action);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  const closeModal = async () => {
    if (busyId !== null) return;
    if (activeModal !== 'view' && (password || confirmPassword) && !(await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))) return;

    setActiveModal(null);
    setSelectedAccount(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  // ----------------------------------------------------------
  // API: provision credentials or reset password
  // ----------------------------------------------------------
  const handlePasswordSubmit = async () => {
    if (!isAdmin || !selectedAccount || busyId !== null) return;

    if (!isPasswordValid(password)) {
      toast.warning(
        'Use 8+ characters, uppercase, lowercase, number and special character.'
      );
      return;
    }

    if (password !== confirmPassword) {
      toast.warning('Passwords do not match.');
      return;
    }

    const action = activeModal === 'provision' ? 'Provision Account' : activeModal === 'resend' ? 'Regenerate Credentials' : 'Reset Password';
    if (!(await ask({title:action,message:activeModal === 'provision' ? 'Issue temporary credentials?' : 'Replace the existing password?',confirmLabel:activeModal === 'provision' ? 'Provision' : 'Reset'}))) return;
    setBusyId(selectedAccount.id);

    try {
      if (activeModal === 'provision') {
        const response = await axios.post(
          `${API_BASE}/accounts/${selectedAccount.id}/provision`,
          { password },
          getAuthHeaders()
        );

        if (response.data?.emailSent === false) {
          toast.warning('Credentials saved, but email was NOT sent. Use Regenerate & Email Credentials to retry.', { autoClose: 10000 });
        } else {
          toast.success('Credentials provisioned. Email accepted by provider. Assign a role in Role Management.');
        }
      } else if (activeModal === 'resend') {
        const response = await axios.post(
          `${API_BASE}/accounts/${selectedAccount.id}/resend-credentials`,
          { password }, getAuthHeaders()
        );
        if (response.data?.emailSent === false) {
          toast.warning('New credentials saved, but the email was NOT sent. Retry or contact the administrator.', { autoClose: 10000 });
        } else {
          toast.success('New temporary credentials accepted by email provider. Previous password invalidated.');
        }
      } else if (activeModal === 'reset') {
        await axios.put(
          `${API_BASE}/users/${selectedAccount.id}/reset-password`,
          { newPassword: password },
          getAuthHeaders()
        );

        toast.success('Account password reset successfully.');
      } else {
        return;
      }

      setActiveModal(null);
      setSelectedAccount(null);
      setPassword('');
      setConfirmPassword('');
      await loadAccounts();
    } catch (error) {
      toast.error(
        error.response?.data?.message || 'Account operation failed.'
      );
    } finally {
      setBusyId(null);
    }
  };

  // ----------------------------------------------------------
  // API: activate or deactivate account
  // ----------------------------------------------------------
  const handleAccountStatusChange = async (account, status) => {
    if (!isAdmin || busyId !== null) return;

    if (String(account.id) === String(currentUserId)) {
      toast.error('You cannot change your own account status.');
      return;
    }

    const actionLabel = status === 'active' ? 'Activate' : 'Deactivate';
    const confirmed = await ask({title:`${actionLabel} Account`,message:status === 'active' ? 'Restore account access?' : 'Account access will be restricted.',confirmLabel:actionLabel,variant:status === 'active' ? 'default' : 'danger'});

    if (!confirmed) return;

    setBusyId(account.id);

    try {
      await axios.put(
        `${API_BASE}/accounts/${account.id}/status`,
        { status },
        getAuthHeaders()
      );

      toast.success(
        `Account ${status === 'active' ? 'activated' : 'deactivated'}.`
      );
      setActiveModal(null); setSelectedAccount(null); await loadAccounts();
    } catch (error) {
      toast.error(
        error.response?.data?.message || 'Unable to update account status.'
      );
    } finally {
      setBusyId(null);
    }
  };

  // ----------------------------------------------------------
  // Render: route authorization
  // ----------------------------------------------------------
  if (!isAuthorized) return null;

  return (
    <main className="ac4-page">
      {/* Page heading */}
      <header className="ac4-header">
        <div>
         
        </div>

        
      </header>

      {!isAdmin && (
        <div className="ac4-notice">View-only access</div>
      )}

      {/* Summary statistics */}
      <section className="ac4-stats" aria-label="Account access summary">
        <div>
          <strong>{accountCounts.total}</strong>
          <span>Provisioned Accounts</span>
        </div>
        <div>
          <strong>{accountCounts.active}</strong>
          <span>Active Accounts</span>
        </div>
        <div>
          <strong>{accountCounts.provisioning}</strong>
          <span>Needs Provision</span>
        </div>
        <div>
          <strong>{accountCounts.deactivated}</strong>
          <span>Deactivated Accounts</span>
        </div>
      </section>

      {isAdmin && deactivationRequired.length > 0 && (
        <section className="ac4-deactivation-alert" role="status">
          <ShieldOff size={18} aria-hidden="true" />
          <div>
            <strong>{deactivationRequired.length} account{deactivationRequired.length !== 1 ? 's' : ''} require deactivation review</strong>
            <p>Employment separated. Review account deactivation.</p>
          </div>
          <button type="button" className="ac4-button" onClick={() => { setAccountTab('active'); setPersonnelType('all'); setSearchTerm(''); }}>
            Review Accounts
          </button>
        </section>
      )}

      {/* Accounts */}
      <section className="ac4-panel" aria-label="Accounts">
        {/* Account category tabs */}
        <div className="ac4-directory-heading">
          <h2>Accounts</h2>
          <span>{filteredAccounts.length} records</span>
        </div>

        <div className="ac4-status-tabs" role="tablist" aria-label="Account status">
          {accountTabs.map(tab => (
            <button key={tab.key} type="button" role="tab"
              aria-selected={accountTab === tab.key}
              className={`ac4-status-tab ${accountTab === tab.key ? 'active' : ''}`}
              onClick={() => { setAccountTab(tab.key); setPersonnelType('all'); setSearchTerm(''); }}>
              {tab.label} <span className="ac4-tab-count">{tabCounts[tab.key]}</span>
            </button>
          ))}
        </div>

        <div className="ac4-toolbar">
          <label className="ac4-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search accounts"
              placeholder="Search name or ID"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </label>
          <select
            aria-label="Filter personnel type"
            value={personnelType}
            onChange={(event) => setPersonnelType(event.target.value)}
          >
            <option value="all">All personnel</option>
            <option value="instructors">Instructors</option>
            <option value="staff">Staff</option>
          </select>
          <select aria-label="Filter role" value={roleFilter} onChange={e=>setRoleFilter(e.target.value)}><option value="all">All Roles</option>{Object.entries(ROLE_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
          <button type="button" className="ac4-button" disabled={loading} onClick={loadAccounts}><RefreshCw size={14}/> Refresh</button>
        </div>

        {accountTab === 'pending_role' && <p className="ac4-tab-guidance">Assign roles in the Roles tab.</p>}

        <div className="ac4-table-wrap">
          <table className="ac4-table">
            <thead>
              <tr>
                <th>Employee ID</th>
                <th>Employee</th>
                <th>Assigned Role</th>
                <th>Account Status</th>
                <th className="ac4-actions-heading">Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <TableSkeleton columns={5} label="Loading accounts" />
              ) : loadError ? <tr><td colSpan={5}><LoadError message={loadError} onRetry={loadAccounts}/></td></tr> : displayedAccounts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="ac4-empty">No matching accounts.</td>
                </tr>
              ) : (
                displayedAccounts.map((account) => {
                  const accountStatus = account.account_status;
                  const isBusy = busyId !== null;

                  return (
                    <tr key={account.id}>
                      <td className="ac4-code">{account.employee_id || '—'}</td>
                      <td className="ac4-employee-cell">
                        <strong>{account.full_name || '—'}</strong>
                        {requiresDeactivation(account) && <small className="ac4-review-text">Employment separated</small>}
                      </td>
                      <td>{getRoleLabel(account.role)}</td>
                      <td>
                        <span
                          className={`ac4-pill ${
                            accountStatus === 'active'
                              ? 'active'
                              : accountStatus === 'pending_role'
                                ? 'pending'
                                : 'muted'
                          }`}
                        >
                          {getAccountStatusLabel(accountStatus)}
                        </span>
                      </td>
                      <td className="ac4-action-cell">
                        <button type="button" className="ac4-button" disabled={isBusy} onClick={() => openModal(account,'view')}><Eye size={15}/> View</button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <footer className="ac4-pagination">
          <span>{filteredAccounts.length} matching records</span>

          <div>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((page) => page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft size={16} />
            </button>
            <span>{safePage} / {totalPages}</span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((page) => page + 1)}
              aria-label="Next page"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </footer>
      </section>

      {/* Account details / provision / password reset modal */}
      {activeModal && selectedAccount && (
        <div
          className="ac4-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <section
            className="ac4-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Account details"
          >
            <header>
              <div>
                <h2>
                  {activeModal === 'provision'
                    ? 'Provision Account'
                    : activeModal === 'resend'
                      ? 'Regenerate & Email Credentials'
                    : activeModal === 'reset'
                      ? 'Reset Account Password'
                      : 'Account Details'}
                </h2>
                <p>
                  {selectedAccount.full_name} · {selectedAccount.employee_id}
                </p>
              </div>

              <button
                type="button"
                aria-label="Close"
                onClick={closeModal}
              >
                <X size={19} />
              </button>
            </header>

            <div className="ac4-dialog-body">
              {[
                ['Login email', selectedAccount.email || '—'],
                ['Employment status', selectedAccount.employment_status || 'Review Required'],
                ['Account status', getAccountStatusLabel(selectedAccount.account_status)],
                ['Recommended role', getRoleLabel(selectedAccount.requested_role)],
                ['Assigned role', getRoleLabel(selectedAccount.role)],
                ['Password status', selectedAccount.account_status === 'not_provisioned' ? 'Not provisioned' : selectedAccount.must_change_password == null ? 'Not recorded' : Number(selectedAccount.must_change_password) === 1 ? 'Temporary password' : 'Personal password set'],
                ['Last password change', formatDate(selectedAccount.password_last_changed)],
                [
                  'Account expiration',
                  selectedAccount.account_expiration_date
                    ? formatDate(selectedAccount.account_expiration_date)
                    : 'Not set'
                ]
              ].map(([label, value]) => (
                <div key={label} className="ac4-detail">
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}

              {activeModal === 'view' && isAdmin && <section className="ew-account-actions" aria-label="Account actions">
                <strong>Account Actions</strong>
                {selectedAccount.employment_status === 'active' && selectedAccount.account_status === 'not_provisioned' && <button type="button" className="ac4-button" disabled={busyId !== null} onClick={() => openModal(selectedAccount,'provision')}><UserRoundPlus size={15}/> Provision Account</button>}
                {selectedAccount.employment_status === 'active' && selectedAccount.account_status === 'pending_role' && <button type="button" className="ac4-button" disabled={busyId !== null} onClick={() => openModal(selectedAccount,'resend')}><KeyRound size={15}/> Regenerate Credentials</button>}
                {String(selectedAccount.id) !== String(currentUserId) && selectedAccount.employment_status === 'active' && ['active','deactivated'].includes(selectedAccount.account_status) && <button type="button" className="ac4-button" disabled={busyId !== null} onClick={() => openModal(selectedAccount,'reset')}><KeyRound size={15}/> Reset Password</button>}
                {String(selectedAccount.id) !== String(currentUserId) && selectedAccount.account_status === 'active' && <button type="button" className="ac4-button ac4-action-danger" disabled={busyId !== null} onClick={() => handleAccountStatusChange(selectedAccount,'deactivated')}><ShieldOff size={15}/> Deactivate Account</button>}
                {String(selectedAccount.id) !== String(currentUserId) && selectedAccount.employment_status === 'active' && selectedAccount.account_status === 'deactivated' && <button type="button" className="ac4-button" disabled={busyId !== null} onClick={() => handleAccountStatusChange(selectedAccount,'active')}><ShieldCheck size={15}/> Activate Account</button>}
              </section>}
              {activeModal !== 'view' && (
                <>
                  <p className="ac4-hint">
                    {activeModal === 'provision'
                      ? 'Issue credentials by email. Assign a role to enable access.'
                      : activeModal === 'resend'
                        ? 'Replace temporary credentials and send by email.'
                        : 'Replace the account password.'}
                  </p>

                  {['provision', 'resend'].includes(activeModal) && (
                    <div className="ac4-generate-row">
                      <button type="button" className="ac4-button" disabled={busyId !== null} onClick={handleGeneratePassword}>
                        <KeyRound size={15} /> Generate Temporary Password
                      </button>
                    </div>
                  )}
                  {['provision', 'resend'].includes(activeModal) && (
                    <small className="ac4-temporary-hint">
                      Temporary password period: 7 calendar days.
                    </small>
                  )}
                  <label className="ac4-field">
                    <span>New password</span>
                    <div className="ac4-password">
                      <input
                        autoComplete="new-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((value) => !value)}
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </label>

                  <label className="ac4-field">
                    <span>Confirm password</span>
                    <input
                      autoComplete="new-password"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                    />
                  </label>
                  <small>
                    At least 8 characters: uppercase, lowercase, number and special character.
                  </small>
                </>
              )}
            </div>

            <footer>
              <button
                type="button"
                className="ac4-button"
                onClick={closeModal}
              >
                Close
              </button>

              {activeModal !== 'view' && (
                <button
                  type="button"
                  className="ac4-primary"
                  disabled={
                    busyId !== null ||
                    !isPasswordValid(password) ||
                    password !== confirmPassword
                  }
                  onClick={handlePasswordSubmit}
                >
                  {busyId !== null
                    ? 'Saving…'
                    : activeModal === 'provision'
                      ? 'Provision Account'
                      : activeModal === 'resend'
                        ? 'Regenerate & Email'
                        : 'Reset Password'}
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
      {confirmation}
    </main>
  );
};

export default AccountManagement;
