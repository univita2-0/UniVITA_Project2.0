import { LoadingPanel } from '../components/WorkspaceLoading';
// src/pages/Settings.jsx — personal Account workspace (existing route retained)
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { toast } from 'react-toastify';
import { UserRound, LockKeyhole, ShieldCheck, Eye, EyeOff, Check, Pencil, RefreshCw, X } from 'lucide-react';
import { API_BASE } from '../api';
import { getUserRole, canAccessRoute } from '../permissions';
import { useFormalConfirm } from '../components/FormalConfirmModal';
import './Settings.css';

const auth = signal => ({ headers: { Authorization: `Bearer ${localStorage.getItem('auth_token') || ''}` }, ...(signal ? { signal } : {}) });
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s()]{7,15}$/;
const DISPOSABLE_EMAIL_DOMAINS = new Set(['mailinator.com','tempmail.com','temp-mail.org','guerrillamail.com','yopmail.com','10minutemail.com','trashmail.com']);
const FAKE_EMAIL_LOCAL_PARTS = new Set(['test','dummy','fake','sample','demo','admin','user','guest','asdf','qwerty','abc','xyz','123','1234','temp']);
const RESERVED_TEST_DOMAINS = new Set(['example.com','example.net','example.org','test.com','test.net','test.org','localhost']);
const ROLE_LABELS = { admin: 'System Administrator', hr_admin: 'HR Personnel', security: 'Security Personnel', instructor: 'Clinical Instructor' };
const STATUS_LABELS = { active: 'Active', deactivated: 'Deactivated', pending_role: 'Pending Role', not_provisioned: 'Not Provisioned' };
const EMPTY_PASSWORD = { currentPassword: '', newPassword: '', confirmPassword: '' };
const EMPTY_PIN = { currentPin: '', newPin: '', confirmPin: '' };
const emptyProfile = { full_name: '', email: '', phone: '' };
const present = (v, fallback = 'Not provided') => String(v ?? '').trim() || fallback;
const profileFields = u => ({ full_name: u?.full_name || '', email: u?.email || '', phone: u?.phone_number || '' });
const normalizeProfile = p => ({ full_name: p.full_name.trim(), email: p.email.trim().toLowerCase(), phone: p.phone.trim() });
const sameProfile = (a,b) => JSON.stringify(normalizeProfile(a)) === JSON.stringify(normalizeProfile(b));
const validEmail = raw => {
  const value = raw.trim().toLowerCase();
  if (!EMAIL_REGEX.test(value)) return 'Enter a valid email address.';
  const [local, domain] = value.split('@');
  if (RESERVED_TEST_DOMAINS.has(domain) || FAKE_EMAIL_LOCAL_PARTS.has(local)) return 'Enter a valid email address.';
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return 'Use a permanent email address.';
  return '';
};
const passwordRules = value => [
  ['At least 8 characters', value.length >= 8],
  ['Uppercase and lowercase letters', /[A-Z]/.test(value) && /[a-z]/.test(value)],
  ['At least one number', /[0-9]/.test(value)],
  ['At least one special character', /[!@#$%^&*(),.?":{}|<>]/.test(value)]
];
const hasValues = obj => Object.values(obj).some(Boolean);
function errorMessage(err, action) {
  const status = err?.response?.status;
  const raw = String(err?.response?.data?.message || err?.response?.data?.error || '');
  if (status === 429) return 'Too many attempts. Please try again in 15 minutes.';
  if (status === 401 && /current password|current pin|account password/i.test(raw)) return action === 'password' ? 'Incorrect current password.' : 'Incorrect current PIN or account password.';
  if (status === 401) return 'Session expired. Please sign in again.';
  if (status === 403) return 'Access denied.';
  if (action === 'profile' && [400,409].includes(status) && /email.*(already|exist|used|duplicate)|duplicate.*email/i.test(raw)) return 'Email address is already in use.';
  if (action === 'pin' && status === 400 && /default pin/i.test(raw)) return 'Choose a different PIN.';
  if (action === 'pin' && status === 400 && /different/i.test(raw)) return 'Choose a different PIN.';
  return action === 'profile' ? 'Unable to save changes. Please try again.' : action === 'password' ? 'Unable to update password. Please try again.' : 'Unable to update payroll PIN. Please try again.';
}
function SecretField({ id, label, value, onChange, numeric = false, autoComplete = 'new-password', error, hint, disabled }) {
  const [visible, setVisible] = useState(false);
  return <div className="stx-field">
    <label htmlFor={id}>{label} <span className="stx-required">*</span></label>
    <div className="stx-secret"><input id={id} className="stx-input" type={visible ? 'text' : 'password'} value={value} onChange={e => onChange(numeric ? e.target.value.replace(/\D/g,'').slice(0,6) : e.target.value)} inputMode={numeric ? 'numeric' : undefined} maxLength={numeric ? 6 : undefined} autoComplete={autoComplete} required disabled={disabled} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-hint` : undefined}/><button type="button" className="stx-eye" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} onClick={() => setVisible(v => !v)} disabled={disabled}>{visible ? <EyeOff size={16}/> : <Eye size={16}/>}</button></div>
    {(error || hint) && <span id={`${id}-hint`} className={error ? 'stx-error' : 'stx-hint'}>{error || hint}</span>}
  </div>;
}
function AccountDialog({ title, onClose, busy, children, footer }) {
  const ref = useRef(null);
  useLayoutEffect(() => { const dialog = ref.current; dialog.showModal(); return () => { if (dialog.open) dialog.close(); }; }, []);
  return createPortal(<dialog ref={ref} className="stx-account-dialog" aria-labelledby="stx-dialog-title" onCancel={e => {e.preventDefault(); if (!busy) onClose();}}>
    <header className="stx-dialog-header"><h2 id="stx-dialog-title">{title}</h2><button type="button" className="stx-icon-btn" onClick={onClose} disabled={busy} aria-label="Close"><X size={18}/></button></header>
    <div className="stx-dialog-body">{children}</div>
    <footer className="stx-dialog-footer">{footer}</footer>
  </dialog>, document.body);
}
const FieldValue = ({label, children}) => <div className="stx-value"><dt>{label}</dt><dd>{children}</dd></div>;

export default function Settings({ readOnly = false }) {
  const role = getUserRole();
  const canManage = !readOnly && canAccessRoute(role, 'settings');
  // The existing employee-update handler disallows System Administrator edits.
  const canEditProfile = canManage && role === 'hr_admin';
  const canChangePin = canManage && role === 'hr_admin';
  const [tab,setTab] = useState('profile');
  const [user,setUser] = useState(null);
  const [loading,setLoading] = useState(true);
  const [loadError,setLoadError] = useState(false);
  const [draft,setDraft] = useState(emptyProfile);
  const [edit,setEdit] = useState(false);
  const [profileErrors,setProfileErrors] = useState({});
  const [profileSaveError,setProfileSaveError] = useState('');
  const [password,setPassword] = useState(EMPTY_PASSWORD);
  const [pin,setPin] = useState(EMPTY_PIN);
  const [pinConfigured,setPinConfigured] = useState(null);
  const [pinForm,setPinForm] = useState(false);
  const [busy,setBusy] = useState(false);
  const { ask, pendingRef, confirmation } = useFormalConfirm();
  const inFlight = useRef(false);
  const requestRef = useRef(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; requestRef.current?.abort(); }; }, []);
  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController(); requestRef.current = controller;
    const id = localStorage.getItem('user_id');
    setLoading(true); setLoadError(false);
    try {
      if (!id) throw new Error('Missing account');
      // Retrieve only the authenticated user's own profile.
      const res = await axios.get(`${API_BASE}/employees/${encodeURIComponent(id)}`, auth(controller.signal));
      const data = res.data?.employee || res.data;
      if (!data || data.success === false || String(data.id) !== String(id)) throw new Error('Invalid profile');
      if (controller.signal.aborted) return;
      setUser(data);
      if (canChangePin) {
        // Optional status endpoint. Older deployments retain the combined PIN form.
        try {
          const response = await axios.get(`${API_BASE}/users/payroll-pin-status`, { ...auth(controller.signal), timeout: 5000 });
          if (!controller.signal.aborted) setPinConfigured(typeof response.data?.configured === 'boolean' ? response.data.configured : null);
        } catch (err) { if (!controller.signal.aborted) setPinConfigured(null); }
      }
    } catch (err) {
      if (!controller.signal.aborted) { console.error('Account load failed', err); setLoadError(true); }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, [canChangePin]);
  useEffect(() => { load(); return () => requestRef.current?.abort(); }, [load]);
  const discard = () => ask({title:'Discard Changes', message:'Unsaved changes will be lost.', confirmLabel:'Discard', variant:'danger'});
  const changeTab = async next => {
    if (busy || inFlight.current || pendingRef.current || next === tab) return;
    if ((tab === 'password' && hasValues(password)) || (tab === 'pin' && pinForm && hasValues(pin))) { if (!await discard()) return; }
    setPassword(EMPTY_PASSWORD); setPin(EMPTY_PIN); setPinForm(next === 'pin'); setTab(next);
  };
  const openEdit = () => { if (!canEditProfile || !user || loading) return; setDraft(profileFields(user)); setProfileErrors({}); setProfileSaveError(''); setEdit(true); };
  const closeEdit = async () => { if (busy || inFlight.current || pendingRef.current) return; if (!sameProfile(draft,profileFields(user)) && !await discard()) return; setEdit(false); setDraft(emptyProfile); setProfileErrors({}); setProfileSaveError(''); };
  const run = async (action, task) => {
    if (inFlight.current || !mounted.current) return;
    inFlight.current = true; setBusy(true);
    try { await task(); } catch (err) { console.error(`${action} update failed`, err); if (mounted.current) { if (action === 'profile') setProfileSaveError(errorMessage(err,action)); else toast.error(errorMessage(err,action)); } }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  };
  const saveProfile = async e => {
    e.preventDefault(); if (!canEditProfile || !user || busy || inFlight.current || pendingRef.current) return;
    const values = normalizeProfile(draft); const errors = {};
    if (!values.full_name) errors.full_name = 'Enter your full name.';
    errors.email = validEmail(values.email); if (!errors.email) delete errors.email;
    if (values.phone && !PHONE_REGEX.test(values.phone)) errors.phone = 'Enter a valid phone number.';
    setProfileErrors(errors); setProfileSaveError('');
    if (Object.keys(errors).length || sameProfile(draft,profileFields(user))) return;
    if (!await ask({title:'Save Profile',message:'Save your profile changes?',confirmLabel:'Save'})) return;
    await run('profile', async () => {
      const res = await axios.put(`${API_BASE}/employees/${encodeURIComponent(user.id)}`, { full_name: values.full_name, email: values.email, phone_number: values.phone || null }, auth());
      if (res.data?.success === false) throw new Error('Update failed');
      if (!mounted.current || !localStorage.getItem('auth_token') || String(localStorage.getItem('user_id')) !== String(user.id)) return;
      localStorage.setItem('user_name', values.full_name); localStorage.setItem('user_email',values.email);
      window.dispatchEvent(new Event('univita:profile-updated'));
      setUser(prev => ({...prev, full_name: values.full_name, email: values.email, phone_number: values.phone || null}));
      setEdit(false); setDraft(emptyProfile); toast.success('Profile updated.');
    });
  };
  const rules = passwordRules(password.newPassword);
  const passwordMismatch = Boolean(password.confirmPassword) && password.confirmPassword !== password.newPassword;
  const passwordSame = Boolean(password.newPassword) && password.newPassword === password.currentPassword;
  const validPassword = Boolean(password.currentPassword && password.confirmPassword && !passwordMismatch && !passwordSame && rules.every(([,pass]) => pass));
  const changePassword = async e => {
    e.preventDefault(); if (!canManage || !user || !validPassword || busy || inFlight.current || pendingRef.current) return;
    if (!await ask({title:'Change Password',message:'Confirm your new password.',confirmLabel:'Confirm'})) return;
    await run('password', async () => {
      const res = await axios.put(`${API_BASE}/users/${encodeURIComponent(user.id)}/update-password`, {currentPassword:password.currentPassword,newPassword:password.newPassword},auth());
      if (res.data?.success === false) throw new Error('Update failed');
      if (mounted.current) {setPassword(EMPTY_PASSWORD); setTab('profile'); toast.success('Password updated.');}
    });
  };
  const pinMismatch = Boolean(pin.confirmPin) && pin.confirmPin !== pin.newPin;
  const pinValid = /^\d{4,6}$/.test(pin.newPin) && pin.newPin !== '1234';
  const pinSame = Boolean(pin.newPin) && pin.newPin === pin.currentPin;
  const validPin = Boolean(pin.currentPin && pinValid && pin.confirmPin && !pinMismatch && !pinSame);
  const cancelPin = async () => { if (busy || inFlight.current || pendingRef.current) return; if (hasValues(pin) && !await discard()) return; setPin(EMPTY_PIN); setPinForm(false); };
  const changePin = async e => {
    e.preventDefault(); if (!canChangePin || !user || !validPin || busy || inFlight.current || pendingRef.current) return;
    if (!await ask({title:'Update Payroll PIN',message:'Confirm your new payroll PIN.',confirmLabel:'Confirm'})) return;
    await run('pin', async () => {
      const res = await axios.put(`${API_BASE}/users/update-pin`, {email:user.email,currentPin:pin.currentPin,newPin:pin.newPin},auth());
      if (res.data?.success === false) throw new Error('Update failed');
      if (mounted.current) {setPinConfigured(true);setPin(EMPTY_PIN);setPinForm(false);toast.success('Payroll PIN updated.');}
    });
  };
  const label = ROLE_LABELS[role] || 'Personnel';
  const name = present(user?.full_name,'Account');
  const initials = name.split(/\s+/).filter(Boolean).slice(0,2).map(p => p[0].toUpperCase()).join('');
  const pinAction = pinConfigured === true ? 'Change PIN' : pinConfigured === false ? 'Set Up PIN' : 'Set or Change PIN';
  const pinCredentialLabel = pinConfigured === true ? 'Current PIN' : pinConfigured === false ? 'Account Password' : 'Current PIN or Account Password';
  const tabs = [{id:'profile',label:'Profile',Icon:UserRound}, ...(canManage ? [{id:'password',label:'Password',Icon:LockKeyhole}] : []), ...(canChangePin ? [{id:'pin',label:'Payroll PIN',Icon:ShieldCheck}] : [])];
  return <main className="stx-container">
    <div className="stx-layout">
      <nav className="stx-nav" aria-label="Account sections">{tabs.map(({id,label,Icon}) => <button key={id} type="button" className={`stx-nav-item ${tab===id?'active':''}`} aria-current={tab===id?'page':undefined} onClick={()=>changeTab(id)} disabled={busy}><Icon size={15}/>{label}</button>)}</nav>
      {loadError && <div className="stx-notice" role="alert"><span>Unable to load account information.</span><button className="stx-btn-secondary" type="button" onClick={load} disabled={loading || busy}><RefreshCw size={14}/> Retry</button></div>}
      {loading && !user ? <LoadingPanel label="Loading account"/> : !user ? null : <>
        {tab==='profile' && <div className="stx-profile-workspace">
          <section className="stx-hero">
            <div className="stx-avatar" aria-hidden="true">{initials}</div>
            <div className="stx-hero-text"><h2>{name}</h2><p>{label}<span className="stx-identity-separator" aria-hidden="true"> · </span>{present(user.employee_id,'—')}</p></div>
            {STATUS_LABELS[user.status] && <span className={`stx-status ${user.status==='active'?'is-active':''}`}>{STATUS_LABELS[user.status]}</span>}
            {canEditProfile && <button type="button" className="stx-btn-secondary" onClick={openEdit} disabled={loading||busy||loadError}><Pencil size={14}/> Edit Profile</button>}
          </section>
          <div className="stx-profile-grid">
            <section className="stx-section"><header className="stx-section-header"><h3><UserRound size={16} aria-hidden="true"/> Personal Information</h3></header>
              <dl className="stx-values stx-profile-values"><FieldValue label="Full Name">{name}</FieldValue><FieldValue label="Email Address">{present(user.email)}</FieldValue><FieldValue label="Phone Number">{present(user.phone_number)}</FieldValue></dl>
              {!canEditProfile && <p className="stx-section-note">Contact HR to update your personal information.</p>}
            </section>
            <section className="stx-section"><header className="stx-section-header"><h3><ShieldCheck size={16} aria-hidden="true"/> Account Information</h3></header>
              <dl className="stx-values stx-profile-values"><FieldValue label="Employee ID">{present(user.employee_id)}</FieldValue><FieldValue label="Assigned Role">{label}</FieldValue><FieldValue label="Position">{present(user.position_level || user.position,'Not assigned')}</FieldValue><FieldValue label="Account Status">{STATUS_LABELS[user.status] || 'Not available'}</FieldValue></dl>
            </section>
          </div>
        </div>}
        {tab==='password' && canManage && <div className="stx-security-grid">
          <section className="stx-section stx-security"><header className="stx-section-header"><h3><LockKeyhole size={16} aria-hidden="true"/> Change Password</h3></header><form className="stx-form" onSubmit={changePassword}>
            <SecretField id="stx-current-password" label="Current Password" autoComplete="current-password" value={password.currentPassword} onChange={v=>setPassword(p=>({...p,currentPassword:v}))} disabled={busy}/>
            <SecretField id="stx-new-password" label="New Password" value={password.newPassword} onChange={v=>setPassword(p=>({...p,newPassword:v}))} error={passwordSame?'Choose a different password.':undefined} disabled={busy}/>
            <SecretField id="stx-confirm-password" label="Confirm New Password" value={password.confirmPassword} onChange={v=>setPassword(p=>({...p,confirmPassword:v}))} error={passwordMismatch?'Passwords do not match.':undefined} disabled={busy}/>
            <div className="stx-actions"><button type="submit" className="stx-btn-primary" disabled={!validPassword||busy||loading||loadError}>{busy?'Updating…':'Update Password'}</button></div>
          </form></section>
          <section className="stx-section stx-guidance"><header className="stx-section-header"><h3><ShieldCheck size={16} aria-hidden="true"/> Password Requirements</h3></header>
            <div className="stx-guidance-body"><p className="stx-hint">Your new password must meet all requirements.</p>
              <div className="stx-checklist" aria-live="polite">{rules.map(([label,pass])=><div key={label} className={`stx-check-item ${pass?'pass':''}`}>{pass?<Check size={15}/>:<span className="stx-dot"/>}<span>{label}</span><span className="stx-sr-only">{pass?' — met':' — not met'}</span></div>)}</div>
              <div className="stx-guidance-note"><LockKeyhole size={15} aria-hidden="true"/><span>Use a unique password and keep it private.</span></div>
            </div>
          </section>
        </div>}
        {tab==='pin' && canChangePin && <div className="stx-security-grid">
          <section className="stx-section stx-security"><header className="stx-section-header"><h3><ShieldCheck size={16} aria-hidden="true"/> {pinAction}</h3></header>
            {pinForm ? <form className="stx-form" onSubmit={changePin}>
              <SecretField id="stx-current-pin" label={pinCredentialLabel} value={pin.currentPin} onChange={v=>setPin(p=>({...p,currentPin:v}))} autoComplete="off" hint={pinConfigured===null?'For first-time setup, use your account password.':undefined} disabled={busy}/>
              <SecretField id="stx-new-pin" label="New PIN" numeric value={pin.newPin} onChange={v=>setPin(p=>({...p,newPin:v}))} autoComplete="off" error={pinSame||pin.newPin==='1234'?'Choose a different PIN.':undefined} hint="4–6 digits" disabled={busy}/>
              <SecretField id="stx-confirm-pin" label="Confirm New PIN" numeric value={pin.confirmPin} onChange={v=>setPin(p=>({...p,confirmPin:v}))} autoComplete="off" error={pinMismatch?'PINs do not match.':undefined} disabled={busy}/>
              <div className="stx-actions"><button type="button" className="stx-btn-secondary" disabled={busy} onClick={cancelPin}>Cancel</button><button type="submit" className="stx-btn-primary" disabled={!validPin||busy||loading||loadError}>{busy?'Saving…':'Save PIN'}</button></div>
            </form> : <div className="stx-pin-summary"><div><strong>Payroll access</strong><span className="stx-hint">Manage your payroll security PIN.</span></div><button type="button" className="stx-btn-primary" onClick={()=>setPinForm(true)} disabled={loading||busy||loadError}>{pinAction}</button></div>}
          </section>
          <section className="stx-section stx-guidance"><header className="stx-section-header"><h3><LockKeyhole size={16} aria-hidden="true"/> Payroll Security</h3></header>
            <div className="stx-guidance-body">
              <div className="stx-pin-state"><span className="stx-label">PIN Status</span><strong className={pinConfigured===true?'stx-pin-active':''}>{pinConfigured===true?'Configured':pinConfigured===false?'Not configured':'Not available'}</strong></div>
              <p className="stx-hint">Your PIN protects access to payroll information.</p>
              <div className="stx-checklist"><strong>PIN Requirements</strong><div className="stx-check-item"><span className="stx-dot"/><span>4–6 digits</span></div><div className="stx-check-item"><span className="stx-dot"/><span>Different from your current PIN</span></div><div className="stx-check-item"><span className="stx-dot"/><span>Do not use 1234</span></div></div>
              <div className="stx-guidance-note"><ShieldCheck size={15} aria-hidden="true"/><span>Keep your payroll PIN private.</span></div>
            </div>
          </section>
        </div>}
      </>}
    </div>
    {edit && canEditProfile && <AccountDialog title="Edit Profile" onClose={closeEdit} busy={busy} footer={<><button type="button" className="stx-btn-secondary" onClick={closeEdit} disabled={busy}>Cancel</button><button type="submit" form="stx-edit-profile" className="stx-btn-primary" disabled={busy||sameProfile(draft,profileFields(user))}>{busy?'Saving…':'Save Changes'}</button></>}><form id="stx-edit-profile" className="stx-edit-form" onSubmit={saveProfile} noValidate>{profileSaveError && <p role="alert" className="stx-error">{profileSaveError}</p>}{[{key:'full_name',label:'Full Name',type:'text',required:true},{key:'email',label:'Email Address',type:'email',required:true},{key:'phone',label:'Phone Number',type:'tel'}].map(f=><div className="stx-field" key={f.key}><label htmlFor={`stx-edit-${f.key}`}>{f.label}{f.required&&<span className="stx-required"> *</span>}</label><input className="stx-input" id={`stx-edit-${f.key}`} type={f.type} required={f.required} value={draft[f.key]} autoComplete={f.key==='full_name'?'name':f.key==='email'?'email':'tel'} disabled={busy} onChange={e=>{setDraft(p=>({...p,[f.key]:e.target.value}));setProfileErrors(p=>({...p,[f.key]:undefined}));}} aria-invalid={Boolean(profileErrors[f.key])} aria-describedby={profileErrors[f.key]?`stx-error-${f.key}`:undefined}/>{profileErrors[f.key]&&<span className="stx-error" id={`stx-error-${f.key}`}>{profileErrors[f.key]}</span>}</div>)}</form></AccountDialog>}
    {confirmation}
  </main>;
}
