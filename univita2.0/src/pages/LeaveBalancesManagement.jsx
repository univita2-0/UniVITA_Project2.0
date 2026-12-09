import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { 
  RefreshCw, Edit3, X, AlertCircle, Search, 
  ChevronLeft, ChevronRight, Plus, Calendar, 
  Clock, ShieldAlert
} from 'lucide-react';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';
import './LeaveBalancesManagement.css';
import { useFormalConfirm } from '../components/FormalConfirmModal';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const LeaveBalancesManagement = () => {
  // ---- Role detection (Fix 10.14) ----
  const currentUserRole = getUserRole();
  const isHR = currentUserRole === 'hr_admin';
  const { ask, pendingRef, confirmation } = useFormalConfirm();
  const canWrite = isHR; // HR handles leave balances & CTO configurations

  const [employees, setEmployees] = useState([]);
  const [overview, setOverview] = useState({types:[],balances:[]});
  const [overviewError, setOverviewError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [usage, setUsage] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [adjustmentType, setAdjustmentType] = useState('add');
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const detailCloseRef = useRef(null);
  const detailDrawerRef = useRef(null);
  const previousFocus = useRef(null);
  const [allLeaveTypes, setAllLeaveTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const currentYear = Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Manila'}).format(new Date()));
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [activeSubTab, setActiveSubTab] = useState('balances');

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Modal Visibility States
  const [showBalanceModal, setShowBalanceModal] = useState(false);
  const [detailSection, setDetailSection] = useState('leave');
  const [ctoFilter, setCtoFilter] = useState('all');
  const [ctoLoading, setCtoLoading] = useState(false);
  const [ctoAdjustable, setCtoAdjustable] = useState(false);
  const ctoRequestRef = useRef(null);
  const ctoSaveRef = useRef(false);
  const adjustmentKeyRef = useRef(null);
  const [showAddTypeModal, setShowAddTypeModal] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState(null);

  // Leave Balances States
  const [balances, setBalances] = useState([]);
  const [editingBalance, setEditingBalance] = useState(null);
  const [tempValue, setTempValue] = useState('');

  // CTO States
  const [ctoSummary, setCtoSummary] = useState(null);
  const [ctoLogs, setCtoLogs] = useState([]);
  const [ctoError,setCtoError]=useState('');
  const [ctoAdjustment, setCtoAdjustment] = useState('');
  const [ctoEntryType, setCtoEntryType] = useState('CREDIT');
  const [ctoUnit, setCtoUnit] = useState('HOURS');
  const [ctoReason, setCtoReason] = useState('');
  const [isAdjustingCto, setIsAdjustingCto] = useState(false);

  // Leave Type Config States
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeQuota, setNewTypeQuota] = useState('15');
  const [saving, setSaving] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);

  const modalYearRef = useRef(selectedYear);
  const leaveDirty = editingBalance !== null && (tempValue !== '' || adjustmentReason !== '' || adjustmentType !== 'add');
  const ctoDirty = isAdjustingCto && (ctoAdjustment !== '' || ctoReason !== '' || ctoEntryType !== 'CREDIT' || ctoUnit !== 'HOURS');
  const discard = () => ask({title:'Discard Changes', message:'Unsaved changes will be lost.', confirmLabel:'Discard', variant:'danger'});
  const mayDiscard = async dirty => !pendingRef.current && (!dirty || await discard());

  useEffect(() => { 
    modalYearRef.current = selectedYear;
    setCurrentPage(1); 
  }, [searchQuery, selectedYear]);

  const loadEmployees = useCallback(async (signal) => {
    setLoading(true); setOverviewError('');
    try {
      const res = await axios.get(`${API_BASE}/leave-credit-overview`, {...getAuthHeaders(),params:{year:selectedYear},signal,timeout:20000});
      if(signal?.aborted)return;
      if(!Array.isArray(res.data?.employees)||!Array.isArray(res.data?.balances)||!Array.isArray(res.data?.types))throw new Error('Invalid balance response.');
      setEmployees(res.data.employees); setOverview({types:res.data.types,balances:res.data.balances});
    } catch (err) {
      if(!signal?.aborted){setOverviewError(err.response?.data?.message || 'Unable to load annual leave balances.');setEmployees([]);setOverview({types:[],balances:[]});}
    } finally { if(!signal?.aborted)setLoading(false); }
  }, [selectedYear]);
  const loadLeaveTypes = useCallback(async () => {
    try {
      const adminRes = await axios.get(`${API_BASE}/admin/leave-types`, getAuthHeaders());
      setAllLeaveTypes(adminRes.data);
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to load leave types'); }
  }, []);
  useEffect(() => {const ctrl=new AbortController();loadEmployees(ctrl.signal);return()=>ctrl.abort();}, [loadEmployees]);
  useEffect(() => {loadLeaveTypes();}, [loadLeaveTypes]);
  const isCto = name => /compensatory|cto|cpo/i.test(String(name||''));
  const fetchBalances = async (employee, year, signal) => {
    setModalLoading(true);setDetailError('');
    try {
      const res = await axios.get(`${API_BASE}/leave-credit-details`, {...getAuthHeaders(),params:{employee_id:employee.employee_id,year},signal,timeout:20000});
      if(signal?.aborted)return;
      if(!Array.isArray(res.data?.balances)||!Array.isArray(res.data?.usage)||!Array.isArray(res.data?.adjustments))throw new Error('Invalid leave details.');
      setBalances(res.data.balances.filter(b=>!isCto(b.leave_type)));
      setUsage(res.data.usage.filter(r=>!isCto(r.type)));setAdjustments(res.data.adjustments.filter(r=>!isCto(r.leave_type)));modalYearRef.current=year;
    } catch(err){if(!signal?.aborted){setDetailError(err.response?.data?.message||'Unable to load leave credit details.');setBalances([]);setUsage([]);setAdjustments([]);}}
    finally{if(!signal?.aborted)setModalLoading(false);}
  };
  const openBalanceModal = employee => {
    previousFocus.current=document.activeElement;setDetailSection('leave');setCtoSummary(null);setCtoLogs([]);setCtoError('');setCtoFilter('all');resetCtoForm();setSelectedEmployee(employee);setBalances([]);setUsage([]);setAdjustments([]);setEditingBalance(null);setShowBalanceModal(true);
  };
  const closeBalance = async () => {if(saving||ctoSaveRef.current||!(await mayDiscard(leaveDirty||ctoDirty)))return;ctoRequestRef.current?.abort();setShowBalanceModal(false);setSelectedEmployee(null);setEditingBalance(null);resetCtoForm();requestAnimationFrame(()=>previousFocus.current?.focus?.());};
  useEffect(() => {
    if(!showBalanceModal||!selectedEmployee)return;
    const ctrl=new AbortController();fetchBalances(selectedEmployee,selectedYear,ctrl.signal);return()=>ctrl.abort();
  },[selectedYear,showBalanceModal,selectedEmployee]);
  useEffect(()=>{
    if(!showBalanceModal)return;
    detailCloseRef.current?.focus();
  },[showBalanceModal]);
  useEffect(()=>{
    if(!showBalanceModal)return;
    const key=e=>{if(pendingRef.current||e.defaultPrevented)return;if(e.key==='Escape'){e.preventDefault();closeBalance();}if(e.key==='Tab'&&detailDrawerRef.current){const nodes=[...detailDrawerRef.current.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])')];if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
    document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);
  },[showBalanceModal,saving,editingBalance,isAdjustingCto,leaveDirty,ctoDirty]);
  const handleEditBalance = async balance => {
    if(!canWrite||saving||balance.remaining_days==null||!Number(balance.is_active)||!(await mayDiscard(leaveDirty)))return;
    setEditingBalance(balance.leave_type_id);setTempValue('');setAdjustmentType('add');setAdjustmentReason('');
  };
  const handleSaveBalance = async balance => {
    if(!canWrite||saving)return;
    const amount=Number(tempValue), reason=adjustmentReason.trim(), current=Number(balance.remaining_days);
    const next=Math.round((current+(adjustmentType==='add'?amount:-amount))*100)/100;
    if(!/^\d+(\.\d{1,2})?$/.test(tempValue.trim())||!Number.isFinite(amount)||amount<=0||next<0||next>999.99||reason.length<5||reason.length>500){toast.warning('Enter a valid amount and reason (5–500 characters).');return;}
    if(!await ask({title:'Save Adjustment',message:`${adjustmentType==='add'?'+':'−'}${amount} ${amount===1?'day':'days'} · New balance: ${next} days.`,confirmLabel:'Save',variant:adjustmentType==='deduct'?'danger':'default'}))return;
    setSaving(true);
    try {
      await axios.post(`${API_BASE}/leave-credit-adjustments/${selectedEmployee.id}`,{leave_type_id:balance.leave_type_id,year:modalYearRef.current,adjustment_type:adjustmentType,amount,expected_balance:current,reason},getAuthHeaders());
      setEditingBalance(null);setTempValue('');setAdjustmentReason('');toast.success('Adjustment saved.');
      await Promise.all([fetchBalances(selectedEmployee,selectedYear),loadEmployees()]);
    }catch(err){toast.error(err.response?.data?.message||'Adjustment failed. Refresh before retrying.');if(err.response?.status===409){setEditingBalance(null);await Promise.all([fetchBalances(selectedEmployee,selectedYear),loadEmployees()]);}}
    finally{setSaving(false);}
  };
  const initializeBalances = async () => {
    if(!canWrite||saving||!selectedEmployee)return;
    if(!await ask({title:'Initialize Balances',message:'Apply default quotas to missing balances only.',confirmLabel:'Initialize'}))return;
    setSaving(true);
    try{await axios.post(`${API_BASE}/leave-credit-initialize/${selectedEmployee.id}`,{year:selectedYear},getAuthHeaders());toast.success('Balances initialized.');await Promise.all([fetchBalances(selectedEmployee,selectedYear),loadEmployees()]);}
    catch(err){toast.error(err.response?.data?.message||'Unable to initialize leave credits.');}finally{setSaving(false);}
  };

  // CTO uses its own accounting API. Ordinary leave adjustments remain separate.
  const resetCtoForm = () => {
    setIsAdjustingCto(false);setCtoAdjustment('');setCtoEntryType('CREDIT');setCtoUnit('HOURS');setCtoReason('');adjustmentKeyRef.current=null;
  };
  const fetchCtoData = async (userId, year) => {
    ctoRequestRef.current?.abort();const ctrl=new AbortController();ctoRequestRef.current=ctrl;
    setCtoLoading(true);setCtoError('');setCtoSummary(null);setCtoLogs([]);setCtoAdjustable(false);
    try {
      const res=await axios.get(`${API_BASE}/cto-ledger/${userId}`,{...getAuthHeaders(),params:{year},signal:ctrl.signal,timeout:20000});
      if(ctrl.signal.aborted)return;
      if(!res.data?.summary||!Array.isArray(res.data?.transactions))throw new Error('Invalid CTO ledger response.');
      setCtoSummary(res.data.summary);setCtoLogs(res.data.transactions);setCtoAdjustable(res.data.adjustable===true);
    } catch(err){if(!ctrl.signal.aborted)setCtoError(err.response?.data?.message||'Unable to retrieve the CTO ledger.');}
    finally{if(!ctrl.signal.aborted)setCtoLoading(false);}
  };
  useEffect(()=>{
    if(!showBalanceModal||detailSection!=='cto'||!selectedEmployee)return;
    fetchCtoData(selectedEmployee.id,selectedYear);
    return()=>ctoRequestRef.current?.abort();
  },[showBalanceModal,detailSection,selectedEmployee,selectedYear]);
  const switchDetailSection = async section => {
    if(saving||ctoSaveRef.current||section===detailSection)return;
    if(!(await mayDiscard(leaveDirty||ctoDirty)))return;
    setEditingBalance(null);resetCtoForm();setDetailSection(section);
  };
  const ctoRaw=Number(ctoAdjustment), ctoRawDays=ctoUnit==='HOURS'?ctoRaw/8:ctoRaw;
  const ctoDelta=(ctoEntryType==='DEBIT'?-1:1)*Math.round(Math.abs(ctoRawDays)*100+1e-9)/100;
  const ctoCurrent=ctoSummary?.available_days==null?0:Number(ctoSummary.available_days);
  const ctoProjected=Math.round((ctoCurrent+ctoDelta)*100)/100;
  const ctoValid=!!ctoSummary&&ctoAdjustable&&/^\d+(\.\d{1,3})?$/.test(ctoAdjustment.trim())&&Number.isFinite(ctoRaw)&&ctoRaw>0&&ctoDelta!==0&&ctoProjected>=0&&ctoProjected<=999.99&&ctoReason.trim().length>=5&&ctoReason.trim().length<=500;
  const handleSaveCtoAdjustment = async e => {
    e.preventDefault();if(!canWrite||!ctoValid||ctoLoading||saving||ctoSaveRef.current)return;
    const sign=ctoEntryType==='DEBIT'?-1:1;
    const payload={adjustment_days:sign*ctoRawDays,credit_hours:sign*(ctoUnit==='HOURS'?ctoRaw:ctoRaw*8),year:selectedYear,expected_balance:ctoCurrent,reason:ctoReason.trim()};
    const signature=JSON.stringify([selectedEmployee.id,payload]);
    if(!await ask({title:'Save CTO Adjustment',message:`${ctoDelta>0?'+':''}${ctoDelta.toFixed(2)} days · New balance: ${ctoProjected.toFixed(2)} days.`,confirmLabel:'Save',variant:ctoDelta<0?'danger':'default'}))return;
    // Retain the same confirmation key after uncertain network failures.
    if(adjustmentKeyRef.current?.signature!==signature){
      if(!window.crypto?.getRandomValues){toast.error('A secure browser context is required for CTO adjustments.');return;}
      const key=Array.from(window.crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
      adjustmentKeyRef.current={signature,key};
    }
    ctoSaveRef.current=true;setSaving(true);
    try{
      await axios.post(`${API_BASE}/cto-ledger/${selectedEmployee.id}/adjust`,{...payload,adjustment_key:adjustmentKeyRef.current.key},{...getAuthHeaders(),timeout:20000});
      toast.success('CTO adjustment saved.');resetCtoForm();
      await Promise.all([fetchCtoData(selectedEmployee.id,selectedYear),loadEmployees()]);
    }catch(err){
      toast.error(err.response?.data?.message||'Outcome unconfirmed. Retry the same adjustment or refresh.');
      if(err.response?.status===409){resetCtoForm();await Promise.all([fetchCtoData(selectedEmployee.id,selectedYear),loadEmployees()]);}
    }finally{ctoSaveRef.current=false;setSaving(false);}
  };

  const cancelCto = async () => { if(!saving && !ctoSaveRef.current && await mayDiscard(ctoDirty)) resetCtoForm(); };
  const refreshCto = async () => { if(saving||ctoLoading||!(await mayDiscard(ctoDirty)))return;resetCtoForm();fetchCtoData(selectedEmployee.id,selectedYear); };

  // --- LEAVE TYPE CONFIG HANDLERS ---
  const closeAddType = async () => {
    if(saving||!(await mayDiscard(newTypeName!==''||newTypeQuota!=='15')))return;
    setShowAddTypeModal(false);setNewTypeName('');setNewTypeQuota('15');
  };
  const handleCreateLeaveType = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!canWrite) {
      toast.error('Leave type editing is restricted to HR.');
      return;
    }
    if (!newTypeName.trim()) {
      toast.warning('Enter a leave type name.');
      return;
    }
    const quotaVal = Number(String(newTypeQuota).trim());
    if (!String(newTypeQuota).trim() || !Number.isFinite(quotaVal) || quotaVal < 0) {
      toast.warning('Enter a valid quota (0 or greater).');
      return;
    }

    if(!await ask({title:'Add Leave Type',message:`Create ${newTypeName.trim()} with a default quota of ${quotaVal} days?`,confirmLabel:'Save'}))return;
    setSaving(true);
    try {
      await axios.post(`${API_BASE}/admin/leave-types`, {
        name: newTypeName.trim(),
        annual_quota: quotaVal
      }, getAuthHeaders());
      toast.success('Leave type added.');
      setNewTypeName('');
      setNewTypeQuota('15');
      setShowAddTypeModal(false);
      loadLeaveTypes();
      loadEmployees();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create leave type.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLeaveType = async (lt) => {
    const id=lt.id;
    const disabling=Number(lt.is_active)===1;
    if (saving) return;
    if (!canWrite) {
      toast.error('Leave type editing is restricted to HR.');
      return;
    }
    if(!await ask({title:disabling?'Disable Leave Type':'Enable Leave Type',message:disabling?`${lt.name} will no longer be available for new requests.`:`${lt.name} will be available for new requests.`,confirmLabel:disabling?'Disable':'Enable',variant:disabling?'danger':'default'}))return;
    setSaving(true);
    try {
      await axios.put(`${API_BASE}/admin/leave-types/${id}/toggle`, {}, getAuthHeaders());
      toast.success('Leave type status updated.');
      loadLeaveTypes();
      loadEmployees();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update status.');
    } finally { setSaving(false); }
  };

  const cancelEdit = async () => {
    if(saving||!(await mayDiscard(leaveDirty)))return;
    setEditingBalance(null);
    setTempValue('');
    setAdjustmentReason('');
  };

  const filteredEmployees = employees.filter(emp =>
    !searchQuery || 
    String(emp.full_name||'').toLowerCase().includes(searchQuery.toLowerCase()) ||
    String(emp.employee_id||'').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalPages = Math.max(1,Math.ceil(filteredEmployees.length / itemsPerPage));
  const currentEmployees = filteredEmployees.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const activeTypes=overview.types.filter(t=>Number(t.is_active)===1);
  const primaryTypes=activeTypes.filter(t=>/vacation|sick/i.test(t.name));
  const otherTypes=activeTypes.filter(t=>!primaryTypes.includes(t));
  const balanceMap=new Map(overview.balances.map(b=>[`${b.user_id}:${b.leave_type_id}`,b]));
  const getBalance=(emp,t)=>balanceMap.get(`${emp.id}:${t.id}`);
  const days = v => v == null ? 'Not initialized' : `${Number(v).toLocaleString('en-PH', { maximumFractionDigits: 2 })} ${Number(v) === 1 ? 'day' : 'days'}`;
  // Leave all balance values unchanged; this only controls their presentation.
  const creditClass = v => v == null ? 'lbm-credit-value lbm-credit-uninitialized' : 'lbm-credit-value';
  const formatUpdatedDate = value => {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return value || '—';
    const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
    }).format(date);
  };
  const usedFor=type=>usage.filter(r=>r.type===type).reduce((n,r)=>n+(r.duration==='Whole Day'?1:['1st Half','2nd Half'].includes(r.duration)?0.5:0),0);
  const latest=emp=>overview.balances.filter(b=>String(b.user_id)===String(emp.id)).map(b=>b.last_updated).filter(Boolean).sort().pop()||'—';
  return (
    <div className="lbm-container lbm-page">
      <section className="lbm-overview" aria-label="Leave credits overview">
        <div className="lbm-overview-item"><span>Active instructors</span><strong>{loading||overviewError?'—':employees.length}</strong></div>
        <div className="lbm-overview-item"><span>Configured leave types</span><strong>{allLeaveTypes.length}</strong></div>
        <div className="lbm-overview-item"><span>Active leave types</span><strong>{allLeaveTypes.filter(t => Number(t.is_active)===1).length}</strong></div>
      </section>

      <div className="lbm-toolbar">
        <div className="lbm-tabs">
          <button 
            className={`lbm-tab ${activeSubTab === 'balances' ? 'active' : ''}`} 
            onClick={() => setActiveSubTab('balances')}
          >
            Employee Balances
          </button>
          <button 
            className={`lbm-tab ${activeSubTab === 'types' ? 'active' : ''}`} 
            onClick={() => setActiveSubTab('types')}
          >
            Leave Type Settings
          </button>
        </div>


      </div>

      {activeSubTab === 'balances' ? (
        <div className="lbm-content-card">
          <div className="lbm-search-row border-bottom">
            <div className="lbm-search-input-group">
              <Search size={16} className="text-muted" />
              <input 
                type="text" 
                placeholder="Search name or ID" 
                value={searchQuery} 
                onChange={e => setSearchQuery(e.target.value)} 
                className="lbm-clean-input"
                aria-label="Search employee name or ID"
              />
              {searchQuery && <button type="button" className="lbm-input-clear" aria-label="Clear employee search" onClick={() => setSearchQuery('')}><X size={14}/></button>}
            </div>
            <div className="lbm-balance-controls">
              <div className="lbm-year-control"><span>Year</span>
            <div className="lbm-year-selector">
              <Calendar size={14} className="text-muted" />
              <select aria-label="Leave year" value={selectedYear} disabled={showBalanceModal||saving} onChange={(e) => setSelectedYear(parseInt(e.target.value))}>
                {[currentYear - 1,currentYear,currentYear + 1].map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
              </div>
              <button className="lbm-btn-outline" type="button" disabled={loading} onClick={()=>loadEmployees()}><RefreshCw size={14}/> Refresh</button>
            </div>
          </div>

          {loading ? (
            <div className="lbm-loading">
              <RefreshCw size={20} className="spin-icon" />
              <span>Loading employees…</span>
            </div>
          ) : overviewError ? (<div className="lbm-empty" role="alert"><AlertCircle size={24}/><p>{overviewError}</p><button className="lbm-btn-outline" onClick={()=>loadEmployees()}>Retry</button></div>) : filteredEmployees.length === 0 ? (
            <div className="lbm-empty">
              <AlertCircle size={32} className="text-muted" style={{ marginBottom: '0.5rem' }} />
              <p>No matching employees.</p>
            </div>
          ) : (
            <>
              <div className="lbm-table-wrapper lbm-employee-table-scroll" role="region" aria-label="Employee leave balances table" tabIndex={0}>
                <table className="lbm-table lbm-employee-table" style={{ minWidth: `${738 + primaryTypes.length * 112}px` }}>
                  <colgroup>
                    <col style={{ width: 160 }}/>
                    <col style={{ width: 140 }}/>
                    {primaryTypes.map(t => <col key={t.id} style={{ width: 112 }}/>) }
                    <col style={{ width: 236 }}/>
                    <col style={{ width: 112 }}/>
                    <col style={{ width: 90 }}/>
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">Employee</th>
                      <th scope="col">Position</th>
                      {primaryTypes.map(t => <th scope="col" key={t.id} className="lbm-col-balance">{t.name.toLowerCase().includes('leave') ? t.name : `${t.name} Leave`}</th>)}
                      <th scope="col">Other Credits</th>
                      <th scope="col" className="lbm-col-updated">Last Updated</th>
                      <th scope="col" className="lbm-col-actions">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentEmployees.map(emp => {
                      const lastUpdated = latest(emp);
                      return (
                        <tr key={emp.id}>
                          <td className="lbm-col-employee">
                            <strong>{emp.full_name}</strong>
                            <small className="lbm-employee-id">{emp.employee_id}</small>
                          </td>
                          <td className="lbm-col-position">{emp.position_level || emp.position || 'Clinical Instructor'}</td>
                          {primaryTypes.map(t => {
                            const value = getBalance(emp, t)?.remaining_days;
                            return <td key={t.id} className="lbm-col-balance"><span className={creditClass(value)}>{days(value)}</span></td>;
                          })}
                          <td className="lbm-col-other">
                            {otherTypes.length ? (
                              <div className="lbm-other-credits-list">
                                {otherTypes.map(t => {
                                  const value = getBalance(emp, t)?.remaining_days;
                                  return <div key={t.id} className="lbm-other-credit"><span className="lbm-other-label">{t.name}</span><strong className={creditClass(value)}>{days(value)}</strong></div>;
                                })}
                              </div>
                            ) : <span className="text-muted">—</span>}
                          </td>
                          <td className="lbm-col-updated"><span title={String(lastUpdated)}>{formatUpdatedDate(lastUpdated)}</span></td>
                          <td className="lbm-col-actions">
                            <div className="lbm-action-row-buttons">
                              <button type="button" className="lbm-btn-balances" onClick={() => openBalanceModal(emp)}>View</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filteredEmployees.length > 0 && (
                <div className="lbm-pagination">
                  <span className="lbm-page-info">Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredEmployees.length)} of {filteredEmployees.length}</span>
                  <div className="lbm-page-controls">
                    <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="lbm-page-btn" aria-label="Previous page"><ChevronLeft size={16} /></button>
                    <span className="lbm-page-current">{currentPage} / {totalPages}</span>
                    <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="lbm-page-btn" aria-label="Next page"><ChevronRight size={16} /></button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="lbm-content-card">
          <div className="lbm-search-row border-bottom">
            <div>
              <p className="lbm-card-subtitle">Disabled types are unavailable for new requests.</p>
            </div>
            {canWrite && (
              <button className="lbm-btn-primary" onClick={() => setShowAddTypeModal(true)}>
                <Plus size={16} /> Add Leave Type
              </button>
            )}
          </div>

          <div className="lbm-table-wrapper">
            <table className="lbm-table lbm-types-table">
              <thead>
                <tr>
                  <th>Leave Type</th>
                  <th className="text-center">Default Quota</th>
                  <th className="text-center">Status</th>
                  {canWrite && <th className="text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {allLeaveTypes.map(lt => (
                  <tr key={lt.id}>
                    <td className="font-semibold text-dark">{lt.name}</td>
                    <td className="text-center text-muted">{lt.annual_quota==null?'Not allocated':`${Number(lt.annual_quota)} days`}</td>
                    <td className="text-center">
                      <span className={`lbm-status-dot ${Number(lt.is_active)===1 ? 'active' : 'disabled'}`}>
                        {Number(lt.is_active)===1 ? 'Enabled' : 'Disabled'}
                      </span>
                    </td>
                    {canWrite && (
                      <td className="text-right">
                        <button 
                          className={`lbm-btn-toggle ${Number(lt.is_active)===1 ? 'disable' : 'enable'}`}
                          disabled={saving} onClick={() => handleToggleLeaveType(lt)}
                        >
                          {Number(lt.is_active)===1 ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Unified employee leave details: annual credits and CTO ledger */}
      {showBalanceModal && (
        <div className="lbm-custom-modal-backdrop lbm-unified-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)closeBalance();}}>
          <aside className="lbm-custom-modal lbm-unified-details" role="dialog" aria-modal="true" aria-labelledby="lbm-credit-title" ref={detailDrawerRef}>
            <header className="lbm-custom-modal-header"><div><h3 id="lbm-credit-title">Employee Leave Details</h3><p className="lbm-custom-modal-subtitle">{selectedEmployee?.full_name} · {selectedEmployee?.employee_id} · {selectedYear}</p><p className="lbm-custom-modal-subtitle">{selectedEmployee?.position_level||selectedEmployee?.position||'Clinical Instructor'}</p></div><button ref={detailCloseRef} className="lbm-custom-close-btn" disabled={saving} aria-label="Close leave details" onClick={closeBalance}><X size={20}/></button></header>
            <div className="lbm-detail-tabs" role="group" aria-label="Employee leave details views">
              <button type="button" className={detailSection==='leave'?'active':''} aria-pressed={detailSection==='leave'} disabled={saving} onClick={()=>switchDetailSection('leave')}>Leave Credits</button>
              <button type="button" className={detailSection==='cto'?'active':''} aria-pressed={detailSection==='cto'} disabled={saving} onClick={()=>switchDetailSection('cto')}>CTO Ledger</button>
            </div>
            <div className="lbm-custom-modal-body">
              {detailSection==='leave'?(modalLoading?<div className="lbm-loading" role="status"><RefreshCw size={20} className="spin-icon"/> Loading leave credits…</div>:detailError?<div className="lbm-alert-box" role="alert">{detailError}<button className="lbm-btn-outline" onClick={()=>fetchBalances(selectedEmployee,selectedYear)}>Retry</button></div>:<>
              <h4 className="lbm-section-label">Leave Credit Summary</h4>
              <p className="lbm-detail-note">Usage reflects approved records. Default quotas are current policy, not historical allocations.</p>
              {balances.length===0&&<p className="lbm-detail-note">No quota-based leave types.</p>}
              {balances.map(balance=>{
                const remaining=balance.remaining_days==null?null:Number(balance.remaining_days), quota=balance.annual_quota==null?null:Number(balance.annual_quota),used=usedFor(balance.leave_type);
                const editing=editingBalance===balance.leave_type_id;
                const amount=Number(tempValue), next=remaining==null?null:Math.round((remaining+(adjustmentType==='add'?amount:-amount))*100)/100;
                const valid=remaining!=null&&/^\d+(\.\d{1,2})?$/.test(tempValue.trim())&&amount>0&&next>=0&&next<=999.99&&adjustmentReason.trim().length>=5&&adjustmentReason.trim().length<=500;
                return <section className="lbm-credit-card" key={balance.leave_type_id}>
                  <div className="lbm-credit-card-top"><strong>{balance.leave_type}{!Number(balance.is_active)&&<small> (Inactive)</small>}</strong><b>{days(remaining)}</b></div>
                  {quota>0&&remaining!=null&&<div className="lbm-credit-progress" aria-label="Remaining credits as a proportion of the current default quota"><span style={{width:`${Math.max(0,Math.min(100,remaining/quota*100))}%`}}/></div>}
                  <div className="lbm-credit-stats"><div><small>Default Quota</small><strong>{quota==null?'Not allocated':days(quota)}</strong></div><div><small>Approved Usage</small><strong>{days(used)}</strong></div><div><small>Available</small><strong>{days(remaining)}</strong></div></div>
                  <p className="lbm-detail-note">Last updated: {balance.last_updated||'—'}</p>
                  {editing?<form className="lbm-adjust-form" onSubmit={e=>{e.preventDefault();handleSaveBalance(balance);}}><h4>Adjust Leave Credits</h4><div className="lbm-leave-adjust-grid"><label>Adjustment Type<select value={adjustmentType} disabled={saving} onChange={e=>setAdjustmentType(e.target.value)}><option value="add">Add Credits</option><option value="deduct">Deduct Credits</option></select></label><label>Amount (days)<input type="number" min="0.01" max="999.99" step="0.01" value={tempValue} disabled={saving} onChange={e=>setTempValue(e.target.value)} required/></label></div><label>Reason<textarea rows={3} minLength={5} maxLength={500} value={adjustmentReason} disabled={saving} onChange={e=>setAdjustmentReason(e.target.value)} required/></label><div className="lbm-credit-card-top"><strong>New available balance</strong><b className={next<0||next>999.99?'lbm-invalid':''}>{Number.isFinite(next)?days(next):'—'}</b></div>{next<0&&<p role="alert" className="lbm-invalid">Insufficient credits.</p>}<div className="lbm-adjust-actions"><button type="button" className="lbm-btn-outline" disabled={saving} onClick={cancelEdit}>Cancel</button><button type="submit" className="lbm-btn-primary" disabled={!valid||saving}>{saving?'Saving…':'Save Adjustment'}</button></div></form>:canWrite&&remaining!=null&&Number(balance.is_active)===1&&quota!=null?<button type="button" className="lbm-btn-outline" disabled={saving} onClick={()=>handleEditBalance(balance)}><Edit3 size={14}/> Adjust Leave Credits</button>:null}
                </section>;
              })}
              {canWrite&&balances.some(b=>b.remaining_days==null&&Number(b.is_active)===1&&b.annual_quota!=null)&&<button className="lbm-btn-outline" disabled={saving} onClick={initializeBalances}>Initialize Balances</button>}
              <h4 className="lbm-section-label">Recent Approved Leave Usage</h4>
              <div className="lbm-table-wrapper"><table className="lbm-table"><thead><tr><th>Date</th><th>Leave Type</th><th>Duration</th></tr></thead><tbody>{usage.length?usage.slice(0,10).map(r=><tr key={r.id}><td>{r.request_date}</td><td>{r.type}</td><td>{r.duration}</td></tr>):<tr><td colSpan={3}>No approved leave records.</td></tr>}</tbody></table></div>
              <h4 className="lbm-section-label">Adjustment History</h4><p className="lbm-detail-note">Latest 100 adjustments.</p>
              {adjustments.length?adjustments.map(a=><article className="lbm-history-entry" key={a.id}><div className="lbm-credit-card-top"><strong>{a.leave_type}</strong><b>{a.adjustment_days==null?'Balance set':`${Number(a.adjustment_days)>0?'+':''}${a.adjustment_days} days`}</b></div><small>{a.created_at} · {a.adjusted_by}</small><p>{days(a.previous_balance)} → {days(a.remaining_days)}</p><p>{a.reason}</p></article>):<p className="lbm-detail-note">No adjustments recorded.</p>}
              </>):(
                <section className="lbm-cto-workspace" aria-label="Compensatory Time Off Ledger">
                  <div className="lbm-cto-heading"><div><h4>Compensatory Time Off Ledger</h4><p>CTO credits · {selectedYear}</p></div><button type="button" className="lbm-btn-outline" disabled={saving||ctoLoading} onClick={refreshCto}><RefreshCw size={14}/> Refresh</button></div>
                  {ctoLoading?<div className="lbm-loading" role="status"><RefreshCw size={20} className="spin-icon"/> Loading CTO ledger…</div>:ctoError?<div className="lbm-alert-box" role="alert"><AlertCircle size={18}/><span>{ctoError}</span><button type="button" className="lbm-btn-outline" onClick={()=>fetchCtoData(selectedEmployee.id,selectedYear)}>Retry</button></div>:ctoSummary&&<>
                    <div className="lbm-cto-summary-strip lbm-cto-summary-v2">
                      {[['Approved CTO Hours',ctoSummary.earned_hours,'hours'],['Credits Earned',ctoSummary.earned_days,'days'],['Credits Utilized',ctoSummary.used_days,'days'],['Available Balance',ctoSummary.available_days,'days']].map(([label,value,unit],i)=><div className={`lbm-cto-card ${i===3?'highlight':''}`} key={label}><span className="lbm-cto-card-label">{label}</span><div className="lbm-cto-card-value">{value==null?'—':Number(value).toFixed(2)}{value!=null&&<span className="lbm-unit"> {unit}</span>}</div>{i===3&&value==null&&<small>Not initialized</small>}</div>)}
                    </div>
                    <div className="lbm-cto-note"><p>Net adjustments: <strong>{Number(ctoSummary.adjustment_days)>0?'+':''}{Number(ctoSummary.adjustment_days).toFixed(2)} days</strong>. Balance reflects stored annual credits.</p>
                    {ctoSummary.legacy_count>0&&<p>{ctoSummary.legacy_count} legacy entries lack a verified type or year; excluded from verified totals.</p>}
                    {ctoSummary.unrecognized_usage_count>0&&<p>{ctoSummary.unrecognized_usage_count} leave records have unknown durations; excluded from usage.</p>}</div>
                    {Number(ctoSummary.earned_days)>0&&Number(ctoSummary.used_days)<=Number(ctoSummary.earned_days)&&<div className="lbm-cto-utilization"><div><span>Verified credit utilization</span><strong>{(Number(ctoSummary.used_days)/Number(ctoSummary.earned_days)*100).toFixed(0)}%</strong></div><div className="lbm-credit-progress"><span style={{width:`${Number(ctoSummary.used_days)/Number(ctoSummary.earned_days)*100}%`}}/></div><small>Excludes adjustments and legacy credits.</small></div>}
                    <div className="lbm-cto-heading"><div><h4>Transaction History</h4></div>{canWrite&&ctoAdjustable&&<button type="button" className={isAdjustingCto?"lbm-btn-outline":"lbm-btn-primary"} disabled={saving} onClick={()=>{if(isAdjustingCto)cancelCto();else setIsAdjustingCto(true);}}>{isAdjustingCto?'Cancel Adjustment':<><Plus size={15}/> Adjust Credits</>}</button>}</div>
                    {isAdjustingCto&&canWrite&&<form className="lbm-cto-adjust-v2 lbm-adjust-form" onSubmit={handleSaveCtoAdjustment}>
                      <h4>Adjust CTO Credits</h4><p className="lbm-detail-note">{selectedEmployee?.full_name} · {selectedYear} · Current balance: {ctoCurrent.toFixed(2)} days{ctoSummary.available_days==null?' (not initialized)':''}</p>
                      <div className="lbm-cto-form-grid"><label>Adjustment Type<select disabled={saving} value={ctoEntryType} onChange={e=>setCtoEntryType(e.target.value)}><option value="CREDIT">Add Credits</option><option value="DEBIT">Deduct Credits</option></select></label><label>Unit<select disabled={saving} value={ctoUnit} onChange={e=>{setCtoUnit(e.target.value);setCtoAdjustment('');}}><option value="HOURS">Hours</option><option value="DAYS">Days</option></select></label><label>Amount ({ctoUnit.toLowerCase()})<input type="number" min="0.001" step="0.001" required disabled={saving} value={ctoAdjustment} onChange={e=>setCtoAdjustment(e.target.value)}/></label></div>
                      <label>Reason for Adjustment<textarea rows={3} required minLength={5} maxLength={500} disabled={saving} value={ctoReason} onChange={e=>setCtoReason(e.target.value)} placeholder="Enter adjustment reason"/></label>
                      <p className="lbm-detail-note">8 hours = 1 CTO day. Rounded to 2 decimals.</p>
                      <div className="lbm-credit-card-top"><strong>Projected Balance</strong><b className={ctoProjected<0||ctoProjected>999.99?'lbm-invalid':''}>{Number.isFinite(ctoProjected)?`${ctoProjected.toFixed(2)} days`:'—'}</b></div>
                      {(ctoProjected<0||ctoProjected>999.99)&&<p className="lbm-invalid" role="alert">Balance must be 0–999.99 days.</p>}
                      <div className="lbm-adjust-actions"><button type="button" className="lbm-btn-outline" disabled={saving} onClick={cancelCto}>Cancel</button><button type="submit" className="lbm-btn-primary" disabled={!ctoValid||saving}>{saving?'Recording…':'Save Adjustment'}</button></div>
                    </form>}
                    <div className="lbm-cto-filters" role="group" aria-label="CTO transaction filter">{[['all','All Transactions'],['earned','Earned'],['used','Utilized'],['adjustment','Adjustments'],['legacy','Legacy Entries']].map(([value,label])=><button key={value} type="button" className={ctoFilter===value?'active':''} aria-pressed={ctoFilter===value} onClick={()=>setCtoFilter(value)}>{label}</button>)}</div>
                    <div className="lbm-cto-table-scroll" tabIndex={0} role="region" aria-label="CTO transaction history"><table className="lbm-table lbm-cto-table-v2"><colgroup><col style={{width:'22%'}}/><col style={{width:'42%'}}/><col style={{width:'20%'}}/><col style={{width:'16%'}}/></colgroup><thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Type</th><th scope="col" className="lbm-cto-number">Movement (Days)</th></tr></thead><tbody>
                    {ctoLogs.filter(r=>ctoFilter==='all'||r.kind===ctoFilter).length===0?<tr><td colSpan={4}><div className="lbm-cto-empty"><Clock size={25}/><strong>No {ctoFilter==='all'?'CTO transactions':ctoFilter==='legacy'?'legacy entries':ctoFilter==='adjustment'?'adjustments':ctoFilter==='used'?'utilization records':'earned credit records'} recorded</strong></div></td></tr>:ctoLogs.filter(r=>ctoFilter==='all'||r.kind===ctoFilter).map(r=><tr key={r.id}><td>{formatUpdatedDate(r.created_at)}<small>{r.kind==='used'?'Leave date':'Recorded date'}</small></td><td><strong>{r.description||'Recorded credit movement'}</strong>{r.adjusted_by&&<small>Recorded by {r.adjusted_by}</small>}{r.duration&&<small>{r.duration}</small>}</td><td><span className={`lbm-cto-type ${r.kind}`}>{({earned:'Earned',used:'Utilized',adjustment:'Adjustment',legacy:'Legacy entry'})[r.kind]||'Unclassified'}</span></td><td className="lbm-cto-number"><strong className={Number(r.days)>0?'lbm-positive-credit':''}>{Number(r.days)>0?'+':''}{Number(r.days).toFixed(2)}</strong></td></tr>)}
                    </tbody></table></div><p className="lbm-detail-note">Historical running balances are unavailable. Usage includes archived approvals.</p>
                  </>}
                </section>
              )}
            </div>
            <footer className="lbm-custom-modal-footer"><button type="button" className="lbm-btn-outline" disabled={saving} onClick={closeBalance}>Close</button></footer>
          </aside>
        </div>
      )}

      {/* ADD LEAVE TYPE MODAL */}
      {showAddTypeModal && canWrite && (
        <div className="lbm-custom-modal-backdrop" onClick={closeAddType}>
          <div className="lbm-custom-modal small" role="dialog" aria-modal="true" aria-label="Add Leave Type" onClick={e => e.stopPropagation()}>
            <div className="lbm-custom-modal-header">
              <div>
                <h3>Add Leave Type</h3>
                
              </div>
              <button type="button" className="lbm-custom-close-btn" aria-label="Close leave type form" onClick={closeAddType}>
                <X size={18} />
              </button>
            </div>
            
            <div className="lbm-custom-modal-body">
              <form id="addLeaveForm" onSubmit={handleCreateLeaveType} className="lbm-form-grid">
                <div className="lbm-form-group">
                  <label>Leave Type</label>
                  <input 
                    type="text" 
                    placeholder="e.g. Bereavement Leave" 
                    value={newTypeName} 
                    onChange={e => setNewTypeName(e.target.value)}
                    className="lbm-clean-input border"
                    required
                  />
                </div>
                <div className="lbm-form-group">
                  <label>Default Quota (Days)</label>
                  <input 
                    type="number" 
                    step="0.5" 
                    min="0"
                    value={newTypeQuota} 
                    onChange={e => setNewTypeQuota(e.target.value)}
                    className="lbm-clean-input border"
                    required
                  />
                </div>
              </form>
            </div>

            <div className="lbm-custom-modal-footer">
              <button className="lbm-btn-outline" onClick={closeAddType}>Cancel</button>
              <button type="submit" form="addLeaveForm" className="lbm-btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Leave Type'}
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmation}
    </div>
  );
};

export default LeaveBalancesManagement;