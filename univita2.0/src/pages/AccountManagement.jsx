import { TableSkeleton, LoadError } from '../components/WorkspaceLoading';
import React, { useCallback, useEffect, useMemo, useState, useRef, useContext } from 'react';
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
import { NotificationContext } from '../contexts/NotificationContext';
import { getUserRole, decodeJwtPayload } from '../permissions';
import './AccountManagement.css';

// ============================================================
// Constants and helpers
// ============================================================

const PAGE_SIZE = 10;
// Keep in-flight operations locked across AccountManagement unmount/remount.
const pendingAccountWrites = new Set();
const isProvisioned = account => ['pending_role', 'active', 'deactivated'].includes(account?.account_status);

async function confirmProvisionedAccount(id, authConfig) {
  // Read-only reconciliation. Never resend a password automatically.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await axios.get(`${API_BASE}/accounts`, {
        ...authConfig, timeout: 5000
      });
      if (Array.isArray(response.data)) {
        const record = response.data.find(row => String(row.id) === String(id));
        if (isProvisioned(record)) return true;
      }
    } catch { /* A failed read cannot establish whether the write committed. */ }
    if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return false;
}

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

const DEVICE_REASON_LABELS = {lost:'Lost',stolen:'Stolen',damaged:'Damaged',replaced:'Replaced',reinstalled:'Reinstalled app',other:'Other'};
const deviceTime = value => value ? new Date(String(value).replace(' ','T')+'Z').toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'}) : '—';
const deviceStatus = account => account.role !== 'instructor' ? '—' : account.mobile_registered == null ? 'Unavailable' : Number(account.mobile_registered) === 1 ? 'Registered' : 'Not registered';

// Keep a submitted review locked across tab changes. Never retry a write automatically.
const pendingDeviceWrites = new Set();
const DEVICE_REQUEST_URL = `${API_BASE}/admin/mobile-device-requests`;
const DEVICE_STATUS_LABELS = { pending:'Pending', approved:'Approved', rejected:'Rejected', expired:'Expired' };

async function readDeviceRequests(status, page, signal, query, authConfig = getAuthHeaders()) {
  const { data } = await axios.get(DEVICE_REQUEST_URL, {
    ...authConfig, params: { status, page, q: query }, signal, timeout: 8000
  });
  if (!Array.isArray(data?.items) || !Number.isFinite(Number(data.total)) || !(Number(data.pageSize) > 0)) {
    throw new Error('Invalid request list response.');
  }
  return data;
}

// Search all statuses by employee ID and match the exact request ID.
// Absence from the Pending tab alone is not proof of a successful review.
async function readReviewedDevice(target, authConfig, signal) {
  const query = target.employee_id || target.full_name || '';
  for (let page = 1; page <= 5; page++) {
    const result = await readDeviceRequests('all', page, signal, query, authConfig);
    const match = result.items.find(item => String(item.id) === String(target.id));
    if (match) return match;
    if (page * Number(result.pageSize) >= Number(result.total)) break;
  }
  return null;
}

function DeviceRequestsPanel({onReviewed, initialSearch = ''}) {
  const [status,setStatus]=useState('pending');
  const [page,setPage]=useState(1);
  const [query,setQuery]=useState(initialSearch);
  const [data,setData]=useState({items:[],total:0,pageSize:20});
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [selected,setSelected]=useState(null);
  const [remarks,setRemarks]=useState('');
  const [identity,setIdentity]=useState(false);
  const [attendance,setAttendance]=useState(false);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const reviewOperation=useRef(null);
  const mounted=useRef(false);
  const requestRef=useRef(null);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);
  const {ask,confirmation}=useFormalConfirm();
  const load=useCallback(async (quiet=false)=>{
    if(quiet===true && requestRef.current)return;
    requestRef.current?.abort();const controller=new AbortController();requestRef.current=controller;
    if(quiet!==true)setLoading(true);
    try{
      const result=await readDeviceRequests(status,page,controller.signal,query);
      if(!controller.signal.aborted){if(!Array.isArray(result?.items)||!Number.isFinite(Number(result.total))||!(Number(result.pageSize)>0))throw new Error('Invalid request list response.');setData(result);setError('');}
    }catch(e){if(!controller.signal.aborted)setError(e.response?.data?.message||'Unable to load device requests.');}
    finally{if(requestRef.current===controller){requestRef.current=null;if(!controller.signal.aborted)setLoading(false);}}
  },[status,page,query]);
  useEffect(()=>{load();const timer=window.setInterval(()=>{if(document.visibilityState!=='hidden')load(true);},20000);return()=>{requestRef.current?.abort();requestRef.current=null;window.clearInterval(timer);};},[load]);
  const loadRef=useRef(load);
  loadRef.current=load;
  const pages=Math.max(1,Math.ceil(data.total/data.pageSize));
  useEffect(()=>{if(!loading && !error && page>pages)setPage(pages);},[page,pages,loading,error]);
  const open=item=>{
    if (busyRef.current || pendingDeviceWrites.has(String(item.id))) return;
    setSelected(item);setRemarks('');setIdentity(false);setAttendance(false);
  };
  const closeReview=()=>{
    const op=reviewOperation.current;
    // Do not dismiss the underlying dialog while its confirmation is open.
    if (op && !op.started) return;
    setSelected(null);
    if (op?.started && !op.observed) toast.info('Review submitted. Check the request status for the result.');
  };
  const decide=async decision=>{
    if(!selected||busyRef.current||selected.status!=='pending')return;
    if(decision==='approved'&&(!identity||!attendance)){toast.warning('Complete both review checks.');return;}
    if(decision==='rejected'&&remarks.trim().length<5){toast.warning('Enter rejection remarks (at least 5 characters).');return;}

    const target=selected;
    const key=String(target.id);
    if(pendingDeviceWrites.has(key)){toast.info('This request is already being reviewed.');return;}
    const authConfig=getAuthHeaders();
    const sameSession=()=>getAuthHeaders().headers.Authorization===authConfig.headers.Authorization;
    const op={decision,started:false,observed:null,uiReleased:false};
    const payload={decision,remarks:remarks.trim(),identity_verified:identity,attendance_reviewed:attendance};
    const controller=new AbortController();
    const toastId=`device-review-${key}`;
    let timer;
    let checking=null;
    let stopped=false;
    busyRef.current=true;setBusy(true);
    reviewOperation.current=op;
    pendingDeviceWrites.add(key);

    const notify=(type,message)=>{
      if(!sameSession())return;
      toast.dismiss(toastId);
      toast[type](message,{autoClose:7000});
    };
    const refresh=()=>{
      if(!mounted.current||!sameSession())return;
      void loadRef.current();
      onReviewed?.();
      window.dispatchEvent(new Event('univita:device-requests-changed'));
    };
    const releaseUI=(close)=>{
      if(op.uiReleased)return;
      op.uiReleased=true;
      if(reviewOperation.current!==op)return;
      reviewOperation.current=null;
      busyRef.current=false;
      if(mounted.current&&sameSession()){
        if(close)setSelected(current=>String(current?.id)===key?null:current);
        setBusy(false);
      }
    };
    const check=()=>{
      if(stopped||op.observed||!sameSession())return Promise.resolve(op.observed);
      if(checking)return checking;
      checking=(async()=>{
        try{
          const latest=await readReviewedDevice(target,authConfig,controller.signal);
          if(stopped||!sameSession()||!latest||!['approved','rejected','expired'].includes(latest.status))return null;
          op.observed=latest;
          releaseUI(true);
          refresh();
          if(latest.status===decision){
            toast.info(`Request ${decision}. Checking email status…`,{toastId,autoClose:false});
          }else{
            notify('warning',`Request status: ${DEVICE_STATUS_LABELS[latest.status]}.`);
          }
          return latest;
        }catch{return null;}
        finally{checking=null;}
      })();
      return checking;
    };
    try{
      if(!(await ask({title:decision==='approved'?'Approve Device Replacement':'Reject Device Request',message:decision==='approved'?'The current device will lose access. Only the verified replacement will be registered.':'The existing device registration will remain unchanged.',confirmLabel:decision==='approved'?'Approve':'Reject',variant:decision==='rejected'?'danger':'default'})))return;
      if(!mounted.current||!sameSession())return;
      op.started=true;
      // Check the committed record while the review response may still be waiting for email.
      timer=window.setInterval(()=>{if(mounted.current)void check();},1500);
      const {data:result}=await axios.post(`${DEVICE_REQUEST_URL}/${encodeURIComponent(target.id)}/review`,payload,{...authConfig,timeout:45000});
      if(!result?.success)throw new Error(result?.message||'Review not confirmed.');
      stopped=true;controller.abort();
      releaseUI(true);
      refresh();
      if(result.emailSent===true)notify('success',`Request ${decision}.`);
      else if(result.emailSent===false)notify('warning',`Request ${decision}. Email not accepted. Notify the instructor securely.`);
      else notify('warning',`Request ${decision}. Email status unconfirmed.`);
    }catch(e){
      if(!op.started){notify('error','Unable to start review.');return;}
      // A timeout is not evidence that the review failed. Reconcile before reporting.
      window.clearInterval(timer);
      const latest=op.observed||await check();
      if(latest?.status===decision){
        releaseUI(true);
        notify(latest.email_sent!=null&&Number(latest.email_sent)===1?'success':'warning',
          latest.email_sent!=null&&Number(latest.email_sent)===1?`Request ${decision}.`:`Request ${decision}. Email status unconfirmed.`);
      }else if(latest){
        releaseUI(true);
        notify('warning',`Request status: ${DEVICE_STATUS_LABELS[latest.status]}.`);
      }else{
        const code=e.response?.status;
        const uncertain=!code||code>=500||code===408||code===409;
        releaseUI(uncertain);
        notify(uncertain?'warning':'error',uncertain?'Review status unconfirmed. Refresh before retrying.':e.response?.data?.message||'Unable to review request.');
      }
      refresh();
    }finally{
      stopped=true;
      window.clearInterval(timer);
      controller.abort();
      toast.dismiss(toastId);
      pendingDeviceWrites.delete(key);
      releaseUI(false);
    }
  };
  return <>
    <div className="ac4-toolbar ac4-device-toolbar">
      <label className="ac4-search"><Search size={16}/><input aria-label="Search device requests" placeholder="Search name or ID" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label>
      <select aria-label="Request status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>{['pending','approved','rejected','expired','all'].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}</select>
      <button type="button" className="ac4-button" disabled={loading} onClick={()=>load()}><RefreshCw size={14}/> Refresh</button>
    </div>
    <div className="ac4-table-wrap"><table className="ac4-table ac4-device-table"><thead><tr><th>Employee</th><th>Reason</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>
      {loading?<TableSkeleton columns={5} label="Loading device requests"/>:error?<tr><td colSpan={5}><LoadError message={error} onRetry={()=>load()}/></td></tr>:data.items.length===0?<tr><td colSpan={5} className="ac4-empty">No matching device requests.</td></tr>:data.items.map(item=><tr key={item.id}>
        <td className="ac4-employee-cell"><strong>{item.full_name}</strong><small>{item.employee_id}</small></td>
        <td>{DEVICE_REASON_LABELS[item.reason]||item.reason}</td><td>{deviceTime(item.submitted_at)}</td>
        <td><span className={`ac4-pill ${item.status==='pending'?'pending':item.status==='approved'?'active':'muted'}`}>{item.status}</span></td>
        <td><button className="ac4-button" type="button" disabled={busy||(item.status==='pending'&&pendingDeviceWrites.has(String(item.id)))} onClick={()=>open(item)}>{item.status==='pending'?'Review':'View'}</button></td>
      </tr>)}
    </tbody></table></div>
    <footer className="ac4-pagination"><span>{data.total} records</span><div><button type="button" aria-label="Previous page" disabled={page<=1||loading} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={16}/></button><span>{page} / {pages}</span><button type="button" aria-label="Next page" disabled={page>=pages||loading} onClick={()=>setPage(p=>p+1)}><ChevronRight size={16}/></button></div></footer>
    {selected&&<div className="ac4-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)closeReview();}}><section className="ac4-dialog" role="dialog" aria-modal="true" aria-label="Device request review">
      <header><div><h2>Device Reset Request</h2><p>{selected.full_name} · {selected.employee_id}</p></div><button type="button" aria-label="Close" onClick={closeReview}><X size={19}/></button></header>
      <div className="ac4-dialog-body">
        {[["Email",selected.email],["Reason",DEVICE_REASON_LABELS[selected.reason]||selected.reason],["Submitted",deviceTime(selected.submitted_at)],["Status",DEVICE_STATUS_LABELS[selected.status]||selected.status],["Current open attendance today",selected.open_attendance],["Pending corrections",selected.pending_corrections]].map(([k,v])=><div key={k} className="ac4-detail"><span>{k}</span><strong>{v??'—'}</strong></div>)}
        <div className="ac4-device-explanation"><strong>Explanation</strong><p>{selected.explanation}</p></div>
        {selected.status==='pending'?<>
          <p className="ac4-hint">Verify identity independently. Review open attendance with HR; unsynchronized records on the old phone may be unavailable.</p>
          <label className="ac4-device-check"><input type="checkbox" checked={identity} disabled={busy} onChange={e=>setIdentity(e.target.checked)}/> Identity verified</label>
          <label className="ac4-device-check"><input type="checkbox" checked={attendance} disabled={busy} onChange={e=>setAttendance(e.target.checked)}/> Attendance reviewed or referred to HR</label>
          <label className="ac4-field">Remarks (required for rejection)<textarea value={remarks} maxLength={500} disabled={busy} rows={3} onChange={e=>setRemarks(e.target.value)}/></label>
        </>:<><div className="ac4-detail"><span>Reviewed by</span><strong>{selected.reviewer_name||'—'}</strong></div><div className="ac4-detail"><span>Reviewed</span><strong>{deviceTime(selected.reviewed_at)}</strong></div><div className="ac4-detail"><span>Email decision</span><strong>{selected.email_sent===null?'Not recorded':Number(selected.email_sent)===1?'Accepted by provider':'Not accepted'}</strong></div>{selected.remarks&&<div className="ac4-device-explanation"><strong>Remarks</strong><p>{selected.remarks}</p></div>}</>}
      </div>
      <footer><button type="button" className="ac4-button" onClick={closeReview}>Close</button>{selected.status==='pending'&&<><button type="button" className="ac4-button ac4-action-danger" disabled={busy||remarks.trim().length<5} onClick={()=>decide('rejected')}>{busy&&reviewOperation.current?.decision==='rejected'?'Processing…':'Reject'}</button><button type="button" className="ac4-primary" disabled={busy||!identity||!attendance} onClick={()=>decide('approved')}>{busy&&reviewOperation.current?.decision==='approved'?'Processing…':'Approve'}</button></>}</footer>
    </section></div>}{confirmation}
  </>;
}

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
  const credentialOperation = useRef(null);
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [searchTerm, setSearchTerm] = useState('');
  const [personnelType, setPersonnelType] = useState('all');
  const [roleFilter,setRoleFilter] = useState('all');
  const [accountTab, setAccountTab] = useState('active');
  const [deviceSearch,setDeviceSearch]=useState('');
  const {deviceRequestCount=0}=useContext(NotificationContext)||{};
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
        {...getAuthHeaders(), signal: controller.signal, timeout: 8000}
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
      if (!controller.signal.aborted && quiet !== true) setLoadError('Unable to load accounts.');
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
    { key: 'all', label: 'All' },
    ...(isAdmin ? [{key:'device_requests',label:'Device Requests'}] : [])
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
  const clearAccountModal = useCallback(() => {
    setActiveModal(null);
    setSelectedAccount(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  }, []);

  const openModal = (account, action) => {
    if (busyId !== null || credentialOperation.current) return;
    if (!isAdmin && action !== 'view') return;
    setSelectedAccount(account);
    setActiveModal(action);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  // While provisioning, check the directory for the committed account state.
  // This is a read-only check; never repeat the credential POST automatically.
  useEffect(() => {
    const operation = credentialOperation.current;
    if (busyId === null || operation?.mode !== 'provision') return;
    const timer = window.setInterval(() => {
      if (credentialOperation.current === operation && !operation.provisioned) {
        void loadAccounts(true);
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [busyId, loadAccounts]);

  useEffect(() => {
    const operation = credentialOperation.current;
    if (busyId === null || operation?.mode !== 'provision' || operation.provisioned) return;
    const latest = accounts.find(account => String(account.id) === String(operation.id));
    if (!isProvisioned(latest)) return;
    operation.provisioned = true;
    if (!operation.closed) clearAccountModal();
    operation.closed = true;
    toast.info('Account is provisioned. Checking credential email status…', { toastId: `provision-pending-${operation.id}` });
  }, [accounts, busyId, clearAccountModal]);

  const closeModal = async () => {
    const operation = credentialOperation.current;
    if (busyId !== null) {
      if (!operation || !operation.started) return;
      // Closing the dialog does not cancel the already submitted request.
      operation.closed = true;
      clearAccountModal();
      toast.info('Account operation is still processing. You will receive an update.');
      return;
    }
    if (operation) return;
    if (activeModal !== 'view' && (password || confirmPassword) && !(await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))) return;
    clearAccountModal();
  };

  // ----------------------------------------------------------
  // API: provision credentials or reset password
  // ----------------------------------------------------------
  const handlePasswordSubmit = async () => {
    if (!isAdmin || !selectedAccount || busyId !== null || credentialOperation.current) return;
    if (!isPasswordValid(password)) {
      toast.warning('Use 8+ characters, uppercase, lowercase, number and special character.');
      return;
    }
    if (password !== confirmPassword) {
      toast.warning('Passwords do not match.');
      return;
    }
    const mode = activeModal;
    if (!['provision', 'resend', 'reset'].includes(mode)) return;
    const id = selectedAccount.id;
    const key = String(id);
    if (pendingAccountWrites.has(key)) {
      toast.info('An account operation is already in progress.');
      return;
    }
    const submittedPassword = password;
    const authConfig = getAuthHeaders();
    const sameSession = () => getAuthHeaders().headers.Authorization === authConfig.headers.Authorization;
    const notify = (type, message, options) => {
      if (sameSession()) toast[type](message, options);
    };
    const operation = { id, mode, started: false, closed: false, provisioned: false };
    credentialOperation.current = operation; // lock before async confirmation
    pendingAccountWrites.add(key);
    const action = mode === 'provision' ? 'Provision Account' : mode === 'resend' ? 'Regenerate Credentials' : 'Reset Password';

    try {
      if (!(await ask({title:action,message:mode === 'provision' ? 'Issue temporary credentials?' : 'Replace the existing password?',confirmLabel:mode === 'provision' ? 'Provision' : 'Reset'}))) return;
      if (!mountedRef.current || !sameSession()) return;
      operation.started = true;
      setBusyId(id);
      const config = {...authConfig, timeout: 30000};
      const response = mode === 'reset'
        ? await axios.put(`${API_BASE}/users/${id}/reset-password`, { newPassword: submittedPassword }, config)
        : await axios.post(`${API_BASE}/accounts/${id}/${mode === 'provision' ? 'provision' : 'resend-credentials'}`, { password: submittedPassword }, config);

      if (response.data?.success !== true) throw new Error('Unable to confirm account operation.');
      if (mode === 'provision') operation.provisioned = true;
      if (mode === 'reset') {
        notify('success', 'Account password reset successfully.');
      } else if (response.data.emailSent === true) {
        notify('success', mode === 'provision'
          ? 'Account provisioned. Email accepted by provider. Assign a role in Role Management.'
          : 'New credentials saved. Email accepted by provider. Previous password invalidated.');
      } else if (response.data.emailSent === false) {
        notify('warning', 'Credentials saved, but email was not accepted. Check with the employee before regenerating credentials.', { autoClose: 10000 });
      } else {
        notify('warning', 'Credentials saved. Email delivery could not be confirmed. Check with the employee before regenerating credentials.', { autoClose: 10000 });
      }
      if (mountedRef.current && !operation.closed) clearAccountModal();
    } catch (error) {
      if (!operation.started) {
        notify('error', 'Unable to start the account operation.');
      } else {
        const status = error.response?.status;
        const uncertain = !status || status >= 500 || status === 408;
        // A missing response is not proof of a failed database write. Check the
        // server directly, including when the user has left this page.
        if (mode === 'provision' && sameSession() && (uncertain || status === 409 || operation.provisioned)) {
          operation.provisioned = operation.provisioned || await confirmProvisionedAccount(id, authConfig);
        }
        if (mode === 'provision' && operation.provisioned) {
          if (mountedRef.current && !operation.closed) clearAccountModal();
          notify('warning', 'Account is already provisioned. Email delivery could not be confirmed. Check with the employee before regenerating credentials.', { autoClose: 10000 });
        } else if (uncertain) {
          if (mountedRef.current && !operation.closed) clearAccountModal();
          notify('warning', mode === 'provision'
            ? 'Provisioning status is not confirmed. Refresh the account before retrying.'
            : 'Password update is not confirmed. Check with the employee before retrying.', { autoClose: 10000 });
        } else {
          if (mountedRef.current && status === 409 && !operation.closed) clearAccountModal();
          notify('error', error.response?.data?.message || 'Account operation failed.');
        }
      }
    } finally {
      toast.dismiss(`provision-pending-${id}`);
      credentialOperation.current = null;
      pendingAccountWrites.delete(key);
      if (operation.started && mountedRef.current) {
        setBusyId(null);
        void loadAccounts();
      }
    }
  };

  // ----------------------------------------------------------
  // API: activate or deactivate account
  // ----------------------------------------------------------
  const handleAccountStatusChange = async (account, status) => {
    if (!isAdmin || busyId !== null || credentialOperation.current) return;
    if (pendingAccountWrites.has(String(account.id))) {
      toast.info('Wait for the current account operation to finish.');
      return;
    }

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
          <h2>{accountTab==='device_requests'?'Device requests':'Accounts'}</h2>
          <span>{accountTab==='device_requests'?`${deviceRequestCount} pending`:`${filteredAccounts.length} records`}</span>
        </div>

        <div className="ac4-status-tabs" role="tablist" aria-label="Account status">
          {accountTabs.map(tab => (
            <button key={tab.key} type="button" role="tab"
              aria-selected={accountTab === tab.key}
              className={`ac4-status-tab ${accountTab === tab.key ? 'active' : ''}`}
              onClick={() => { setAccountTab(tab.key); setPersonnelType('all'); setSearchTerm(''); setDeviceSearch(''); }}>
              {tab.label} <span className="ac4-tab-count">{tab.key==='device_requests'?deviceRequestCount:tabCounts[tab.key]}</span>
            </button>
          ))}
        </div>

        {accountTab==='device_requests' && isAdmin ? <DeviceRequestsPanel initialSearch={deviceSearch} onReviewed={()=>loadAccounts(true)}/> : <>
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
          <select aria-label="Filter role" value={roleFilter} onChange={e=>setRoleFilter(e.target.value)}><option value="all">All roles</option>{Object.entries(ROLE_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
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
                <th>Mobile device</th>
                <th className="ac4-actions-heading">Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <TableSkeleton columns={6} label="Loading accounts" />
              ) : loadError ? <tr><td colSpan={6}><LoadError message={loadError} onRetry={loadAccounts}/></td></tr> : displayedAccounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="ac4-empty">No matching accounts.</td>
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
                      <td>{deviceStatus(account)}</td>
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
        </>}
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
                ...(selectedAccount.role==='instructor' ? [['Mobile device',deviceStatus(selectedAccount)]] : []),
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
                {selectedAccount.role==='instructor'&&<button type="button" className="ac4-button" disabled={busyId!==null} onClick={()=>{setDeviceSearch(selectedAccount.employee_id||'');setActiveModal(null);setSelectedAccount(null);setAccountTab('device_requests');}}>Review Device Requests</button>}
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
                        disabled={busyId !== null}
                        onChange={(event) => setPassword(event.target.value)}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        disabled={busyId !== null}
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
                      disabled={busyId !== null}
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
