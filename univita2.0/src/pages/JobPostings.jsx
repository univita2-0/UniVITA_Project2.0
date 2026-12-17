import { LoadingPanel } from '../components/WorkspaceLoading';
// src/pages/JobPostings.jsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import {
  Plus, Calendar as CalendarIcon, Users, CheckCircle, Search, ChevronLeft, ChevronRight, RefreshCw, Briefcase, FileText
} from 'lucide-react';
import FormalModal from '../components/FormalModal';
import { API_BASE } from '../api';
import { useRole } from '../permissions';
import './JobPostings.css';
import { useFormalConfirm } from '../components/FormalConfirmModal';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const staticBase = API_BASE.replace(/\/api$/, '');

const formatDateTime = (value, dateOnly = false) => {
  if (!value) return '—';
  const raw = String(value);
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00+08:00` :
    /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(raw) ? `${raw.replace(' ', 'T')}+08:00` : value;
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('en-US', { timeZone:'Asia/Manila', month:'short',day:'numeric',year:'numeric', ...(dateOnly ? {} : {hour:'numeric',minute:'2-digit',hour12:true}) });
};
const interviewTime = i => new Date(`${i?.interview_date}T${String(i?.interview_time || '').slice(0,5)}:00+08:00`).getTime();
const interviewLabel = i => Number.isFinite(interviewTime(i)) ? formatDateTime(new Date(interviewTime(i))) : '—';
const titleCase = value => String(value || '—').replace(/^./, c => c.toUpperCase());
const verified = value => value === true || Number(value) === 1;
const checklist = [['nbi_verified','NBI Clearance'],['csc_form_verified','CSC Form 212'],['medical_verified','Medical Certificate']];
const verifiedCount = a => checklist.filter(([key]) => verified(a?.[key])).length;
const currency = value => value == null || value === '' || !Number.isFinite(Number(value)) ? '—' : new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(value));
const Field = ({label,children,wide=false}) => <div className={`jp-field${wide?' full':''}`}><span>{label}</span><div>{children ?? '—'}</div></div>;
const Status = ({value,label}) => <span className={`jp-status ${value || ''}`}>{label || titleCase(value)}</span>;
const Pager = ({page,setPage,total,size}) => {const pages=Math.max(1,Math.ceil(total/size));return <div className="jp-pagination"><span>{total ? `Showing ${(page-1)*size+1}–${Math.min(page*size,total)} of ${total}` : '0 records'}</span><div className="jp-page-controls"><button type="button" aria-label="Previous page" onClick={()=>setPage(n=>Math.max(1,n-1))} disabled={page<=1}><ChevronLeft size={14}/></button><span>{page} / {pages}</span><button type="button" aria-label="Next page" onClick={()=>setPage(n=>Math.min(pages,n+1))} disabled={page>=pages}><ChevronRight size={14}/></button></div></div>};
// Bounded parallel requests: no new endpoint or unbounded network fan-out.
const inBatches = async (items, work, signal) => {const results=[];for(let i=0;i<items.length;i+=5){if(signal.aborted)break;results.push(...await Promise.allSettled(items.slice(i,i+5).map(work)));}return results;};

const NEXT_APPLICANT_STATUS = {
  new: ['reviewed', 'rejected'],
  reviewed: ['shortlisted', 'rejected'],
  shortlisted: ['hired', 'rejected'],
  rejected: [],
  hired: []
};

const getRecruitmentError = (err, fallback) =>
  err.response?.data?.message || err.response?.data?.error || fallback;

const JobPostings = () => {
  const { can, isAdmin } = useRole();
  const {ask, pendingRef, confirmation} = useFormalConfirm();
  const [workspace,setWorkspace] = useState('jobs');
  const [appView,setAppView] = useState('all');
  const [positionFilter,setPositionFilter] = useState('all');
  const [interviewDateFilter,setInterviewDateFilter] = useState('');
  const [employmentFilter,setEmploymentFilter] = useState('all');
  const [jobDetail,setJobDetail] = useState(null);
  const [profileTab,setProfileTab] = useState('profile');
  const [appLoading,setAppLoading] = useState(true);
  const [appError,setAppError] = useState('');
  const [jobsError,setJobsError] = useState('');
  const [interviews,setInterviews] = useState({});
  const [interviewsLoading,setInterviewsLoading] = useState(true);
  const [interviewsError,setInterviewsError] = useState('');
  const [interviewError,setInterviewError] = useState('');
  const detailRequest = useRef(0);
  const jobFormInitial = useRef('');

  const [jobs, setJobs] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const [showJobModal, setShowJobModal] = useState(false);
  const [editingJob, setEditingJob] = useState(null);
  const [jobForm, setJobForm] = useState({
    title: '', department: '', employment_type: 'Full-time',
    location_type: 'On-site', location: '', salary_min: '', salary_max: '',
    description: '', requirements: '', status: 'open', requires_prc: false
  });

  const [showStatusConfirm, setShowStatusConfirm] = useState(false);
  const [jobToToggle, setJobToToggle] = useState(null);

  const [applicants, setApplicants] = useState([]);
  const [applicantTab, setApplicantTab] = useState('all');
  const [applicantSearch, setApplicantSearch] = useState('');
  const [applicantsPage, setApplicantsPage] = useState(1);
  const applicantsPerPage = 10;

  const [showApplicantDetailsModal, setShowApplicantDetailsModal] = useState(false);
  const [selectedApplicant, setSelectedApplicant] = useState(null);
  const [savingOnboarding, setSavingOnboarding] = useState(false);

  const [showInterviewModal, setShowInterviewModal] = useState(false);
  const [interviewApplicant, setInterviewApplicant] = useState(null);
  const [interviewForm, setInterviewForm] = useState({ date: '', time: '', notes: '' });
  const [interviewRecord, setInterviewRecord] = useState(null);
  const [loadingInterview, setLoadingInterview] = useState(false);
  const [showInterviewResultModal, setShowInterviewResultModal] = useState(false);
  const [interviewOutcome, setInterviewOutcome] = useState('passed');
  const [interviewNotes, setInterviewNotes] = useState('');
  const [showCandidateDecision, setShowCandidateDecision] = useState(false);
  const [candidateDecisionStatus, setCandidateDecisionStatus] = useState('');
  const [candidateDecisionReason, setCandidateDecisionReason] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchJobs = useCallback(async () => {
    setLoading(true); setJobsError('');
    try {
      const res = await axios.get(`${API_BASE}/jobs`, getAuthHeaders());
      if (!Array.isArray(res.data)) throw new Error('Invalid jobs response');
      setJobs(res.data);
    } catch (err) {
      console.error(err);
      setJobsError('Unable to load job postings. Refresh to retry.');setAppLoading(false);setInterviewsLoading(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchJobs(); }, [fetchJobs]);

  useEffect(() => {
    if (loading || jobsError) return;
    const ctrl = new AbortController();
    const load = async () => {
      setAppLoading(true);setInterviewsLoading(true);setAppError('');setInterviewsError('');setApplicants([]);setInterviews({});
      const options={...getAuthHeaders(),signal:ctrl.signal,timeout:20000};
      const results=await inBatches(jobs, async job => {
        const r=await axios.get(`${API_BASE}/jobs/${job.id}/applicants`,options);
        if(!Array.isArray(r.data)) throw new Error('Invalid applicants response');
        return r.data.map(a=>({...a,job_id:a.job_id ?? job.id,job_title:job.title}));
      },ctrl.signal);
      if(ctrl.signal.aborted)return;
      const all=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).sort((a,b)=>String(b.applied_at||'').localeCompare(String(a.applied_at||'')));
      setApplicants(all);setAppLoading(false);
      if(results.some(r=>r.status==='rejected'))setAppError('Some applications could not be loaded. Refresh to retry.');
      const eligible=all.filter(a=>['shortlisted','hired','rejected'].includes(a.status));
      const ir=await inBatches(eligible, async a=>{
        const r=await axios.get(`${API_BASE}/recruitment/interviews/applicant/${a.id}`,options);
        if(r.data?.success!==true || !('interview' in r.data)) throw new Error('Invalid interview response');
        return [a.id,r.data.interview];
      },ctrl.signal);
      if(ctrl.signal.aborted)return;
      setInterviews(Object.fromEntries(ir.filter(r=>r.status==='fulfilled').map(r=>r.value)));
      if(ir.some(r=>r.status==='rejected'))setInterviewsError('Some interview records could not be loaded. Refresh to retry.');
      setInterviewsLoading(false);
    };
    load();return ()=>ctrl.abort();
  },[jobs,loading,jobsError]);
  const filteredJobs = jobs.filter(job => {
    if(employmentFilter!=='all' && job.employment_type!==employmentFilter)return false;
    if (activeTab === 'active' && job.status !== 'open') return false;
    if (activeTab === 'closed' && job.status !== 'closed') return false;
    if (searchTerm && !String(job.title || '').toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  const totalPages = Math.max(1,Math.ceil(filteredJobs.length / itemsPerPage));
  useEffect(()=>setCurrentPage(n=>Math.min(n,totalPages)),[totalPages]);
  const paginatedJobs = filteredJobs.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const activeCount = jobs.filter(j => j.status === 'open').length;
  const closedCount = jobs.filter(j => j.status === 'closed').length;

  const openJobForm = (job = null) => {
    if (job ? !can('jobs:edit') : !can('jobs:create')) {
      toast.error('You do not have permission to modify job postings.');
      return;
    }
    if (job) {
      setEditingJob(job);
      setJobForm({
        title: job.title,
        department: job.department || '',
        employment_type: job.employment_type || 'Full-time',
        location_type: job.location_type || 'On-site',
        location: job.location || '',
        salary_min: job.salary_min ?? '',
        salary_max: job.salary_max ?? '',
        description: job.description || '',
        requirements: job.requirements || '',
        status: job.status,
        requires_prc: verified(job.requires_prc)
      });
    } else {
      setEditingJob(null);
      setJobForm({
        title: '', department: '', employment_type: 'Full-time',
        location_type: 'On-site', location: '', salary_min: '', salary_max: '',
        description: '', requirements: '', status: 'open', requires_prc: false
      });
    }
    setJobDetail(null);
    jobFormInitial.current = JSON.stringify(job ? { title: job.title, department: job.department || '', employment_type: job.employment_type || 'Full-time', location_type: job.location_type || 'On-site', location: job.location || '', salary_min: job.salary_min ?? '', salary_max: job.salary_max ?? '', description: job.description || '', requirements: job.requirements || '', status: job.status, requires_prc: verified(job.requires_prc) } : {title:'', department:'',employment_type:'Full-time',location_type:'On-site',location:'',salary_min:'',salary_max:'',description:'',requirements:'',status:'open',requires_prc:false});
    setShowJobModal(true);
  };

  const discard = async (dirty, close) => {if(saving || pendingRef.current)return; if(!dirty || await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))close();};
  const closeJobForm = () => discard(JSON.stringify(jobForm)!==jobFormInitial.current,()=>setShowJobModal(false));
  const handleSaveJob = async () => {
    if(saving || pendingRef.current)return;
    if (editingJob ? !can('jobs:edit') : !can('jobs:create')) return;

    if (!jobForm.title || !jobForm.description) {
      return toast.warning('Title and description are required.');
    }
    if (jobForm.salary_min === '' || jobForm.salary_max === '') {
      return toast.warning('Salary minimum and maximum are required.');
    }
    const salaryMin = Number(jobForm.salary_min);
    const salaryMax = Number(jobForm.salary_max);
    if (!Number.isFinite(salaryMin) || !Number.isFinite(salaryMax) || salaryMin < 0 || salaryMax < 0 ||
        !/^\d+(?:\.\d{1,2})?$/.test(String(jobForm.salary_min)) ||
        !/^\d+(?:\.\d{1,2})?$/.test(String(jobForm.salary_max))) {
      return toast.warning('Enter valid non-negative salaries (up to two decimal places).');
    }
    if (salaryMax < salaryMin) {
      return toast.warning('Maximum salary must be greater than or equal to minimum salary.');
    }

    if(!await ask({title:editingJob?'Save Changes':'Publish Posting',message:editingJob?'Save job posting changes?':'Publish this job posting?',confirmLabel:editingJob?'Save':'Publish'}))return;
    setSaving(true);
    try {
      const payload = {
        ...jobForm,
        salary_min: Number(jobForm.salary_min),
        salary_max: Number(jobForm.salary_max),
        requires_prc: jobForm.requires_prc ? 1 : 0
      };

      if (editingJob) {
        await axios.put(`${API_BASE}/jobs/${editingJob.id}`, payload, getAuthHeaders());
        toast.success('Job posting updated successfully.');
      } else {
        await axios.post(`${API_BASE}/jobs`, payload, getAuthHeaders());
        toast.success('Job posting published successfully.');
      }
      setShowJobModal(false);
      fetchJobs();
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.error || 'Failed to process request.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleClick = (job) => {
    if (!can('jobs:edit')) return;
    setJobToToggle(job);
    setShowStatusConfirm(true);
  };

  const confirmToggleStatus = async () => {
    if (!can('jobs:edit') || !jobToToggle) return;
    setSaving(true);
    const newStatus = jobToToggle.status === 'open' ? 'closed' : 'open';
    try {
      await axios.put(`${API_BASE}/jobs/${jobToToggle.id}`, {
        ...jobToToggle,
        status: newStatus,
        requires_prc: verified(jobToToggle.requires_prc) ? 1 : 0
      }, getAuthHeaders());
      toast.success(`Job ${newStatus === 'open' ? 'opened' : 'closed'} successfully.`);
      setJobDetail(null);
      fetchJobs();
    } catch (err) {
      toast.error('Failed to update status.');
    } finally {
      setSaving(false);
      setShowStatusConfirm(false);
      setJobToToggle(null);
    }
  };

  const viewApplicants = job => {setPositionFilter(String(job.id));setWorkspace('applicants');setAppView('all');setInterviewDateFilter('');setApplicantTab('all');setApplicantSearch('');setApplicantsPage(1);setJobDetail(null);};
  const loadApplicantInterview = async applicantId => {
    const request=++detailRequest.current;
    setLoadingInterview(true);setInterviewError('');setInterviewRecord(null);
    try {
      const response=await axios.get(`${API_BASE}/recruitment/interviews/applicant/${applicantId}`,{...getAuthHeaders(),timeout:20000});
      if(request!==detailRequest.current)return;
      if(response.data?.success!==true || !('interview' in response.data))throw new Error('Invalid interview response');
      const record=response.data.interview || null;
      setInterviewRecord(record);setInterviews(prev=>({...prev,[applicantId]:record}));
    } catch(error) {if(request===detailRequest.current)setInterviewError(getRecruitmentError(error,'Unable to load interview details.'));}
    finally {if(request===detailRequest.current)setLoadingInterview(false);}
  };
  const openApplicantDetails = applicant => {setSelectedApplicant(applicant);setProfileTab(appView==='interviews'?'interview':appView==='onboarding'?'onboarding':'profile');setShowApplicantDetailsModal(true);loadApplicantInterview(applicant.id);};
  const updateApplicantStatus = async (applicantId, newStatus, reason = '') => {
    if (!can('applicants:update') || saving || pendingRef.current) return;
    const current = selectedApplicant?.id === applicantId ? selectedApplicant : applicants.find(a => Number(a.id) === Number(applicantId));
    if (!current || !(NEXT_APPLICANT_STATUS[current.status] || []).includes(newStatus)) {
      toast.error('This candidate status change is not permitted.');
      return;
    }
    if (newStatus === 'rejected' && reason.trim().length < 5) {
      toast.warning('Provide a brief internal reason for rejection (at least 5 characters).');
      return;
    }
    if (newStatus === 'hired' && (interviewRecord?.outcome !== 'passed' || Number(interviewRecord?.applicant_id) !== Number(applicantId))) {
      toast.warning('Record a passed interview before confirming a hire.');
      return;
    }
    setSaving(true);
    try {
      const response = await axios.put(`${API_BASE}/applicants/${applicantId}`,
        { status: newStatus, decision_reason: reason.trim() || null }, {...getAuthHeaders(), timeout: 15000});
      if (response.data?.success !== true) throw new Error("Invalid decision response");
      // A successful status write must not be reported as failed if the subsequent refresh fails.
      setSelectedApplicant(prev=>prev&&Number(prev.id)===Number(applicantId)?{...prev,status:newStatus,decision_reason:reason.trim()||null}:prev);
      setApplicants(prev=>prev.map(a=>Number(a.id)===Number(applicantId)?{...a,status:newStatus,decision_reason:reason.trim()||null}:a));
      setShowCandidateDecision(false);
      setCandidateDecisionReason('');
      if (response.data?.notificationQueued) {
        toast.success(`Candidate status updated to ${newStatus}. Notification will be attempted separately.`);
      } else if (['hired', 'rejected'].includes(newStatus) && response.data?.emailSent === false) {
        toast.warning('Candidate status saved, but notification email was not sent. Contact the applicant.');
      } else if (['hired', 'rejected'].includes(newStatus) && response.data?.emailSent === true) {
        toast.success(`Candidate status updated to ${newStatus}. Email accepted by provider.`);
      } else {
        toast.success(`Candidate status updated to ${newStatus}.`);
      }
    } catch (err) {
      if (!err.response) {
        toast.warning('Unable to confirm the decision. Checking saved status…');
        try {
          const res = await axios.get(`${API_BASE}/jobs/${current.job_id}/applicants`, {...getAuthHeaders(), timeout: 8000});
          const latest = res.data.find(a => Number(a.id) === Number(applicantId));
          if (latest) {
            const updated = {...current, ...latest};
            setApplicants(prev => prev.map(a => Number(a.id) === Number(applicantId) ? updated : a));
            setSelectedApplicant(prev => Number(prev?.id) === Number(applicantId) ? updated : prev);
            if (latest.status === newStatus) {
              setShowCandidateDecision(false);
              setCandidateDecisionReason('');
              toast.success('Candidate status saved. Email status is unconfirmed.');
              return;
            }
          }
        } catch (checkError) { console.error(checkError); }
        toast.warning('Decision could not be confirmed. Refresh before retrying.');
      } else toast.error(getRecruitmentError(err, 'Failed to update candidate status.'));
    } finally {
      setSaving(false);
    }
  };

  const requestStatusChange = async (newStatus) => {
    if(saving || pendingRef.current || !can('applicants:update'))return;
    if (!selectedApplicant || newStatus === selectedApplicant.status) return;
    if (!(NEXT_APPLICANT_STATUS[selectedApplicant.status] || []).includes(newStatus)) return;
    if (newStatus === 'rejected' || newStatus === 'hired') {
      setCandidateDecisionStatus(newStatus);
      setCandidateDecisionReason('');
      setShowCandidateDecision(true);
      return;
    }
    if(await ask({title:newStatus==='reviewed'?'Mark as Reviewed':'Shortlist Applicant',message:newStatus==='reviewed'?'Mark this application as reviewed?':'Shortlist this applicant?',confirmLabel:newStatus==='reviewed'?'Confirm':'Shortlist'}))updateApplicantStatus(selectedApplicant.id, newStatus);
  };

  const handleOnboardingToggle = async (field, value) => {
    if (!can('applicants:update') || pendingRef.current || savingOnboarding || !selectedApplicant || selectedApplicant.status !== 'hired') return;
    if(!await ask({title:value?'Verify Document':'Remove Verification',message:`${value?'Verify':'Remove verification for'} ${checklist.find(([key])=>key===field)?.[1]}?`,confirmLabel:value?'Verify':'Confirm',variant:value?'default':'danger'}))return;
    const previous = selectedApplicant;
    const updated = { ...selectedApplicant, [field]: value ? 1 : 0 };
    setSelectedApplicant(updated);
    setApplicants(prev => prev.map(a => a.id === updated.id ? { ...a, [field]: value ? 1 : 0 } : a));
    setSavingOnboarding(true);
    try {
      await axios.put(`${API_BASE}/applicants/${updated.id}/onboarding`, {
        nbi_verified: updated.nbi_verified,
        csc_form_verified: updated.csc_form_verified,
        medical_verified: updated.medical_verified
      }, getAuthHeaders());
      toast.success('Onboarding checklist updated.');
    } catch (err) {
      setSelectedApplicant(previous);
      setApplicants(prev => prev.map(a => a.id === previous.id ? previous : a));
      toast.error(getRecruitmentError(err, 'Failed to update onboarding checklist.'));
    } finally {
      setSavingOnboarding(false);
    }
  };

  const openScheduleInterview = (applicant) => {
    if (!can('applicants:update') || applicant.status !== 'shortlisted') return;
    setInterviewApplicant(applicant);
    setInterviewForm({ date: '', time: '', notes: '' });
    setShowInterviewModal(true);
  };

  const scheduleInterview = async () => {
    if (!can('applicants:update') || !interviewApplicant || saving || pendingRef.current) return;
    if (!interviewForm.date || !interviewForm.time) return toast.warning('Date and time are required.');
    if (!Number.isFinite(new Date(`${interviewForm.date}T${interviewForm.time}:00+08:00`).getTime()) || new Date(`${interviewForm.date}T${interviewForm.time}:00+08:00`).getTime() <= Date.now()) {
      return toast.warning('Choose a future interview date and time.');
    }
    if(!await ask({title:'Schedule Interview',message:'Save schedule and send invitation?',confirmLabel:'Schedule'}))return;
    setSaving(true);
    try {
      const response = await axios.post(
  `${API_BASE}/recruitment/interviews`,
  {
    applicant_id: interviewApplicant.id,
    date: interviewForm.date,
    time: interviewForm.time,
    notes: interviewForm.notes.trim()
  },
  getAuthHeaders()
);

if (response.data.emailSent) {
  toast.success(
    'Interview scheduled. Invitation accepted by the email provider.'
  );
} else {
  toast.warning(
    'Interview saved, but the email invitation was not sent. Please contact the applicant.'
  );
}
      setShowInterviewModal(false);
      await loadApplicantInterview(interviewApplicant.id);
    } catch (err) {
      toast.error(getRecruitmentError(err, 'Unable to schedule interview.'));
    } finally {
      setSaving(false);
    }
  };

  const resendInterviewInvitation = async () => {
    if (!can('applicants:update') || !interviewRecord?.id || saving || pendingRef.current) return;
    if(!await ask({title:'Resend Invitation',message:'Send another interview invitation?',confirmLabel:'Send'}))return;
    setSaving(true);
    try {
      const response = await axios.post(
        `${API_BASE}/recruitment/interviews/${interviewRecord.id}/resend-invitation`,
        {}, getAuthHeaders()
      );
      if (response.data?.emailSent) {
        toast.success('Interview invitation submitted to the email provider.');
      } else {
        toast.warning('Invitation could not be sent. Check the backend email logs.');
      }
    } catch (error) {
      toast.error(getRecruitmentError(error, 'Unable to resend interview invitation.'));
    } finally {
      setSaving(false);
    }
  };

  const recordInterviewOutcome = async () => {
    if (!can('applicants:update') || !interviewRecord || saving || pendingRef.current) return;
    if (interviewNotes.trim().length < 5) return toast.warning('Add an interview assessment of at least 5 characters.');
    if(!await ask({title:'Save Assessment',message:'Record this interview outcome?',confirmLabel:'Save'}))return;
    setSaving(true);
    try {
      await axios.put(`${API_BASE}/recruitment/interviews/${interviewRecord.id}/outcome`,
        { outcome: interviewOutcome, notes: interviewNotes.trim() }, getAuthHeaders());
      setShowInterviewResultModal(false);
      setInterviewNotes('');
      await loadApplicantInterview(interviewRecord.applicant_id);
      toast.success('Interview outcome recorded.');
    } catch (err) {
      toast.error(getRecruitmentError(err, 'Unable to save interview assessment.'));
    } finally {
      setSaving(false);
    }
  };

  const visibleApplicants = applicants.filter(a => {
    if (positionFilter !== 'all' && String(a.job_id)!==positionFilter) return false;
    if (appView==='onboarding' && a.status!=='hired') return false;
    if (appView==='interviews' && !interviews[a.id] && !(a.status==='shortlisted' && Object.prototype.hasOwnProperty.call(interviews,a.id))) return false;
    if (appView==='interviews' && interviewDateFilter && interviews[a.id]?.interview_date!==interviewDateFilter)return false;
    if (applicantTab!=='all') {
      if(appView==='onboarding') {if((verifiedCount(a)===3?'completed':'pending')!==applicantTab)return false;}
      else if(appView==='interviews') {const i=interviews[a.id];const stage=!i?'unscheduled':i.status==='completed'?'completed':a.status==='rejected'?'inactive':interviewTime(i)>Date.now()?'upcoming':'assessment';if(stage!==applicantTab)return false;}
      else if(a.status!==applicantTab)return false;
    }
    return `${a.full_name||''} ${a.job_title||''}`.toLowerCase().includes(applicantSearch.trim().toLowerCase());
  });
  const appPages=Math.max(1,Math.ceil(visibleApplicants.length/applicantsPerPage));
  useEffect(()=>setApplicantsPage(n=>Math.min(n,appPages)),[appPages]);
  const applicantReady=!loading&&!appLoading&&!jobsError&&!appError;
  const interviewReady=applicantReady&&!interviewsLoading&&!interviewsError;
  const upcoming=Object.values(interviews).filter(i=>i?.status==='scheduled'&&interviewTime(i)>Date.now()&&applicants.some(a=>Number(a.id)===Number(i.applicant_id)&&a.status==='shortlisted')).length;
  const changeWorkspace=w=>{setWorkspace(w);setAppView('all');setInterviewDateFilter('');setApplicantTab('all');setPositionFilter('all');setApplicantSearch('');setApplicantsPage(1);};
  const closeApplicant=()=>{if(saving||savingOnboarding||pendingRef.current)return;detailRequest.current++;setShowApplicantDetailsModal(false);setSelectedApplicant(null);};
  const closeInterview=()=>discard(!!(interviewForm.date||interviewForm.time||interviewForm.notes),()=>setShowInterviewModal(false));
  const closeDecision=()=>discard(!!candidateDecisionReason.trim(),()=>setShowCandidateDecision(false));
  const closeAssessment=()=>discard(!!interviewNotes.trim()||interviewOutcome!=='passed',()=>setShowInterviewResultModal(false));
  const selectedInterview=interviewRecord&&Number(interviewRecord.applicant_id)===Number(selectedApplicant?.id)?interviewRecord:null;
  const canChange=can('applicants:update')&&!saving&&!savingOnboarding&&!interviewsLoading;
  const actions=NEXT_APPLICANT_STATUS[selectedApplicant?.status]||[];
  const interviewStage=(i,a)=>!i?'Not scheduled':i.status==='completed'?'Completed':a.status==='rejected'?'Inactive application':interviewTime(i)>Date.now()?'Upcoming':'For assessment';
  const statusOptions=appView==='all'?[['new','New'],['reviewed','Reviewed'],['shortlisted','Shortlisted'],['hired','Hired'],['rejected','Rejected']]:appView==='interviews'?[['unscheduled','Not scheduled'],['upcoming','Upcoming'],['assessment','For assessment'],['completed','Completed'],['inactive','Inactive application']]:[['pending','Pending'],['completed','Completed']];
  return <div className="jp-wrapper jp-recruitment-v2">
    <div className="jp-topbar"><span>{isAdmin?'View-only access':''}</span><button className="jp-btn-cancel" onClick={fetchJobs} disabled={loading||saving}><RefreshCw size={14}/> Refresh</button></div>
    <section className="jp-metric-grid" aria-label="Recruitment summary">
      {[['Open Vacancies',loading||jobsError?'—':activeCount,Briefcase],['New Applications',applicantReady?applicants.filter(a=>a.status==='new').length:'—',Users],['Upcoming Interviews',interviewReady?upcoming:'—',CalendarIcon],['Hired Applicants',applicantReady?applicants.filter(a=>a.status==='hired').length:'—',CheckCircle]].map(([label,value,Icon])=><div className="jp-metric-card" key={label}><div className="jp-metric-heading"><span>{label}</span><Icon size={15}/></div><strong>{value}</strong></div>)}
    </section>
    {jobsError&&<div role="alert" className="jp-alert">{jobsError}</div>}
    {!jobsError&&(appError||interviewsError)&&<div role="alert" className="jp-alert">{appError} {interviewsError}</div>}
    <section className="jp-main-card">
      <div className="jp-main-tabs">{[['jobs','Job Postings'],['applicants','Applicants']].map(([key,label])=><button key={key} type="button" className={workspace===key?'active':''} aria-pressed={workspace===key} onClick={()=>changeWorkspace(key)}>{label}</button>)}</div>
      {workspace==='jobs'?<>
        <div className="jp-toolbar"><div className="jp-search"><Search size={15}/><input aria-label="Search job title" placeholder="Search job title" value={searchTerm} onChange={e=>{setSearchTerm(e.target.value);setCurrentPage(1);}}/></div><select className="jp-input jp-filter" aria-label="Posting status" value={activeTab} onChange={e=>{setActiveTab(e.target.value);setCurrentPage(1);}}><option value="all">All statuses</option><option value="active">Open ({activeCount})</option><option value="closed">Closed ({closedCount})</option></select><select className="jp-input jp-filter" aria-label="Employment type" value={employmentFilter} onChange={e=>{setEmploymentFilter(e.target.value);setCurrentPage(1);}}><option value="all">All employment types</option>{['Full-time','Part-time','Contract','Internship'].map(t=><option key={t}>{t}</option>)}</select>{can('jobs:create')&&<button className="jp-btn-primary" onClick={()=>openJobForm()}><Plus size={15}/> Create Job Posting</button>}</div>
        <div className="jp-table-container"><table className="jp-table"><thead><tr><th>Job Title</th><th>Applicants</th><th>Created</th><th>Status</th><th>Action</th></tr></thead><tbody>{loading||jobsError||!paginatedJobs.length?<tr><td colSpan={5} className="jp-empty">{loading?<LoadingPanel label="Loading postings"/>:jobsError?'Postings unavailable.':'No matching postings.'}</td></tr>:paginatedJobs.map(job=><tr key={job.id}><td><div className="jp-cell-title">{job.title}</div><div className="jp-cell-sub">{job.employment_type||'—'}</div></td><td>{Number(job.applicant_count)||0}</td><td>{formatDateTime(job.created_at,true)}</td><td><Status value={job.status}/></td><td><button className="jp-btn-view" onClick={()=>setJobDetail(job)}>View</button></td></tr>)}</tbody></table></div>
        <Pager page={currentPage} setPage={setCurrentPage} total={jobsError||loading?0:filteredJobs.length} size={itemsPerPage}/>
      </>:<>
        <div className="jp-subbar"><div className="jp-subtabs">{[['all','All Applications'],['interviews','Interviews'],['onboarding','Onboarding']].map(([key,label])=><button key={key} type="button" aria-pressed={appView===key} className={appView===key?'active':''} onClick={()=>{setAppView(key);setInterviewDateFilter('');setApplicantTab('all');setApplicantsPage(1);}}>{label}</button>)}</div></div>
        {appView!=='all'&&<div className="jp-view-metrics">{(appView==='interviews' ? [['Upcoming',upcoming],['For Assessment',applicants.filter(a=>a.status==='shortlisted'&&interviews[a.id]?.status==='scheduled'&&interviewTime(interviews[a.id])<=Date.now()).length],['Completed',Object.values(interviews).filter(i=>i?.status==='completed').length]] : [['Hired Applicants',applicants.filter(a=>a.status==='hired').length],['Onboarding Pending',applicants.filter(a=>a.status==='hired'&&verifiedCount(a)<3).length],['Completed',applicants.filter(a=>a.status==='hired'&&verifiedCount(a)===3).length]]).map(([label,value])=><div className="jp-view-metric" key={label}><span>{label}</span><strong>{(appView==='interviews'?interviewReady:applicantReady)?value:'—'}</strong></div>)}</div>}
        <div className="jp-toolbar"><div className="jp-search"><Search size={15}/><input aria-label="Search applicants" placeholder="Search name or position" value={applicantSearch} onChange={e=>{setApplicantSearch(e.target.value);setApplicantsPage(1);}}/></div><select className="jp-input jp-filter" aria-label="Applied position" value={positionFilter} onChange={e=>{setPositionFilter(e.target.value);setApplicantsPage(1);}}><option value="all">All positions</option>{jobs.map(j=><option key={j.id} value={String(j.id)}>{j.title} · #{j.id}</option>)}</select><select className="jp-input jp-filter" aria-label="Application status" value={applicantTab} onChange={e=>{setApplicantTab(e.target.value);setApplicantsPage(1);}}><option value="all">All statuses</option>{statusOptions.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select>{appView==='interviews'&&<input className="jp-input jp-filter" aria-label="Interview date" type="date" value={interviewDateFilter} onChange={e=>{setInterviewDateFilter(e.target.value);setApplicantsPage(1);}}/>}<button className="jp-btn-cancel" onClick={()=>{setPositionFilter('all');setInterviewDateFilter('');setApplicantTab('all');setApplicantSearch('');setApplicantsPage(1);}}>Clear filters</button></div>
        <div className="jp-table-container"><table className="jp-table"><thead><tr><th>Applicant</th><th>Applied Position</th><th>{appView==='interviews'?'Interview Schedule':appView==='onboarding'?'Requirements':'Date Applied'}</th><th>Status</th><th>Action</th></tr></thead><tbody>{loading||appLoading||jobsError||(appView==='interviews'&&interviewsLoading)||!visibleApplicants.length?<tr><td colSpan={5} className="jp-empty">{jobsError?'Applications unavailable.':loading||appLoading||(appView==='interviews'&&interviewsLoading)?'Loading records…':appError||(appView==='interviews'&&interviewsError)?'No matching records in loaded data.':'No matching applicants.'}</td></tr>:visibleApplicants.slice((applicantsPage-1)*applicantsPerPage,applicantsPage*applicantsPerPage).map(a=><tr key={a.id}><td className="jp-cell-title">{a.full_name}</td><td>{a.job_title}</td><td>{appView==='interviews'?interviewLabel(interviews[a.id]):appView==='onboarding'?<div className="jp-progress"><span>{verifiedCount(a)} of 3 verified</span><progress value={verifiedCount(a)} max={3}/></div>:formatDateTime(a.applied_at,true)}</td><td>{appView==='interviews'?<Status value={interviews[a.id]?.status} label={interviewStage(interviews[a.id],a)}/>:appView==='onboarding'?<Status value={verifiedCount(a)===3?'completed':'pending'} label={verifiedCount(a)===3?'Completed':'Pending'}/>:<Status value={a.status}/>}</td><td><button className="jp-btn-view" onClick={()=>openApplicantDetails(a)}>View</button></td></tr>)}</tbody></table></div>
        <Pager page={applicantsPage} setPage={setApplicantsPage} total={loading||appLoading||jobsError||(appView==='interviews'&&interviewsLoading)?0:visibleApplicants.length} size={applicantsPerPage}/>
      </>}
    </section>
    <FormalModal show={!!jobDetail&&!showStatusConfirm} onClose={()=>setJobDetail(null)} title="Job Posting Details" wide footer={<><button className="jp-btn-cancel" onClick={()=>setJobDetail(null)}>Close</button>{jobDetail&&<button className="jp-btn-cancel" onClick={()=>viewApplicants(jobDetail)}>View Applicants</button>}{jobDetail&&can('jobs:edit')&&<><button className="jp-btn-cancel" onClick={()=>handleToggleClick(jobDetail)}>{jobDetail.status==='open'?'Close Posting':'Reopen Posting'}</button><button className="jp-btn-primary" onClick={()=>openJobForm(jobDetail)}>Edit</button></>}</>}>
      {jobDetail&&<div className="jp-modal-scope jp-detail-wide"><div className="jp-detail-heading"><h3>{jobDetail.title}</h3><Status value={jobDetail.status}/></div><div className="jp-info-grid"><Field label="Department">{jobDetail.department||'—'}</Field><Field label="Employment Type">{jobDetail.employment_type||'—'}</Field><Field label="Work Arrangement">{jobDetail.location_type||'—'}</Field><Field label="Location">{jobDetail.location||'—'}</Field><Field label="Salary Range">{currency(jobDetail.salary_min)} – {currency(jobDetail.salary_max)}</Field><Field label="Created">{formatDateTime(jobDetail.created_at)}</Field><Field label="Applications">{Number(jobDetail.applicant_count)||0}</Field><Field label="PRC Required">{verified(jobDetail.requires_prc)?'Yes':'No'}</Field><Field label="Description" wide>{jobDetail.description||'—'}</Field><Field label="Qualifications" wide>{jobDetail.requirements||'—'}</Field></div></div>}
    </FormalModal>
    <FormalModal show={showJobModal} onClose={closeJobForm} title={editingJob?'Edit Job Posting':'Create Job Posting'} wide footer={<><button className="jp-btn-cancel" disabled={saving} onClick={closeJobForm}>Cancel</button><button className="jp-btn-primary" disabled={saving} onClick={handleSaveJob}>{saving?'Saving…':editingJob?'Save Changes':'Publish'}</button></>}>
        <div className="jp-form jp-modal-scope jp-form-wide">
          <h3>Position Information</h3>
          <div className="jp-form-group">
            <label>Job Title <span className="text-danger">*</span></label>
            <input type="text" className="jp-input" value={jobForm.title} onChange={e => setJobForm({ ...jobForm, title: e.target.value })} placeholder="e.g. Senior Instructor" />
          </div>

          <div className="jp-form-row">
            <div className="jp-form-group">
              <label>Department</label>
              <input type="text" className="jp-input" value={jobForm.department} onChange={e => setJobForm({ ...jobForm, department: e.target.value })} placeholder="e.g. Academics" />
            </div>
            <div className="jp-form-group">
              <label>Employment Type</label>
              <select className="jp-input select" value={jobForm.employment_type} onChange={e => setJobForm({ ...jobForm, employment_type: e.target.value })}>
                <option>Full-time</option><option>Part-time</option><option>Contract</option><option>Internship</option>
              </select>
            </div>
          </div>

          <div className="jp-form-row">
            <div className="jp-form-group">
              <label>Location Type</label>
              <select className="jp-input select" value={jobForm.location_type} onChange={e => setJobForm({ ...jobForm, location_type: e.target.value })}>
                <option>On-site</option><option>Remote</option><option>Hybrid</option>
              </select>
            </div>
            <div className="jp-form-group">
              <label>Specific Location</label>
              <input type="text" className="jp-input" value={jobForm.location} onChange={e => setJobForm({ ...jobForm, location: e.target.value })} placeholder="e.g. Main Campus" />
            </div>
          </div>

          <h3>Compensation</h3>
          <div className="jp-form-row">
            <div className="jp-form-group">
              <label>Min Salary (₱) <span className="text-danger">*</span></label>
              <input type="number" className="jp-input" value={jobForm.salary_min} onChange={e => setJobForm({ ...jobForm, salary_min: e.target.value })} placeholder="0.00" required />
            </div>
            <div className="jp-form-group">
              <label>Max Salary (₱) <span className="text-danger">*</span></label>
              <input type="number" className="jp-input" value={jobForm.salary_max} onChange={e => setJobForm({ ...jobForm, salary_max: e.target.value })} placeholder="0.00" required />
            </div>
          </div>

          <h3>Requirements</h3>
          <div className="jp-form-group">
            <label className="jp-checkbox-label">
              <input
                type="checkbox"
                checked={!!jobForm.requires_prc}
                onChange={e => setJobForm({ ...jobForm, requires_prc: e.target.checked })}
              />
              <span>Requires PRC License</span>
            </label>
            <span className="jp-field-hint">
              Requires a PRC license number on the application.
            </span>
          </div>

          <div className="jp-form-group"><label>Posting Status</label><select className="jp-input" value={jobForm.status} onChange={e=>setJobForm({...jobForm,status:e.target.value})}><option value="open">Open</option><option value="closed">Closed</option></select></div>
          <div className="jp-form-group">
            <label>Job Description <span className="text-danger">*</span></label>
            <textarea className="jp-input jp-textarea" rows="4" value={jobForm.description} onChange={e => setJobForm({ ...jobForm, description: e.target.value })} placeholder="Detail the core responsibilities..." />
          </div>
          <div className="jp-form-group">
            <label>Requirements & Qualifications</label>
            <textarea className="jp-input jp-textarea" rows="3" value={jobForm.requirements} onChange={e => setJobForm({ ...jobForm, requirements: e.target.value })} placeholder="Detail required skills and experience..." />
          </div>
        </div>
    </FormalModal>
    <FormalModal show={showApplicantDetailsModal&&!showInterviewModal&&!showCandidateDecision&&!showInterviewResultModal} onClose={closeApplicant} title="Applicant Details" wide footer={<><button className="jp-btn-cancel" onClick={closeApplicant} disabled={saving||savingOnboarding}>Close</button>{canChange&&actions.includes('rejected')&&<button className="jp-btn-cancel jp-destructive" onClick={()=>requestStatusChange('rejected')}>Reject</button>}{canChange&&actions.includes('reviewed')&&<button className="jp-btn-primary" onClick={()=>requestStatusChange('reviewed')}>Mark as Reviewed</button>}{canChange&&actions.includes('shortlisted')&&<button className="jp-btn-primary" onClick={()=>requestStatusChange('shortlisted')}>Shortlist</button>}{canChange&&actions.includes('hired')&&selectedInterview?.outcome==='passed'&&<button className="jp-btn-primary" onClick={()=>requestStatusChange('hired')}>Hire</button>}</>}>
      {selectedApplicant&&<div className="jp-modal-scope jp-applicant-drawer">{interviewsLoading&&<p role="status">Loading recruitment records…</p>}<div className="jp-detail-heading"><div><h3>{selectedApplicant.full_name}</h3><div className="jp-cell-sub">{selectedApplicant.job_title}</div></div><Status value={selectedApplicant.status}/></div><div className="jp-main-tabs jp-detail-tabs">{[['profile','Profile'],['documents','Documents'],['interview','Interview'],['history','History'],...(selectedApplicant.status==='hired'?[['onboarding','Onboarding']]:[])].map(([key,label])=><button type="button" key={key} aria-pressed={profileTab===key} className={profileTab===key?'active':''} onClick={()=>setProfileTab(key)}>{label}</button>)}</div>
      {profileTab==='profile'&&<div className="jp-info-grid"><Field label="Full Name">{selectedApplicant.full_name}</Field><Field label="Applied Position">{selectedApplicant.job_title}</Field><Field label="Email Address">{selectedApplicant.email||'—'}</Field><Field label="Contact Number">{selectedApplicant.phone||'—'}</Field><Field label="Date Applied">{formatDateTime(selectedApplicant.applied_at)}</Field><Field label="Status"><Status value={selectedApplicant.status}/></Field>{selectedApplicant.cover_letter&&<Field wide label="Cover Letter / Notes">{selectedApplicant.cover_letter}</Field>}</div>}
      {profileTab==='documents'&&<div className="jp-stack"><Field label="PRC License Number">{selectedApplicant.prc_license_no||'Not provided'}</Field>{[['Resume / CV','resume_path'],['Transcript of Records','tor_path']].map(([label,key])=><div className="jp-doc-row" key={key}><FileText size={16}/><span>{label}</span>{selectedApplicant[key]?<a className="jp-btn-view" href={`${staticBase}${selectedApplicant[key]}`} target="_blank" rel="noreferrer">View Document</a>:<span className="jp-cell-sub">Not provided</span>}</div>)}</div>}
      {profileTab==='interview'&&<div className="jp-stack">{loadingInterview?<p>Loading interview…</p>:interviewError?<div className="jp-alert">{interviewError} <button className="jp-btn-cancel" onClick={()=>loadApplicantInterview(selectedApplicant.id)}>Retry</button></div>:selectedInterview?<><div className="jp-info-grid"><Field label="Schedule">{interviewLabel(selectedInterview)}</Field><Field label="Status">{titleCase(selectedInterview.status)}</Field><Field label="Outcome">{selectedInterview.outcome?titleCase(selectedInterview.outcome):'Awaiting assessment'}</Field><Field label="Notes" wide>{selectedInterview.notes||'—'}</Field>{selectedInterview.assessment_notes&&<Field label="Assessment" wide>{selectedInterview.assessment_notes}</Field>}</div>{canChange&&selectedApplicant.status==='shortlisted'&&selectedInterview.status==='scheduled'&&<div className="jp-inline-actions"><button className="jp-btn-cancel" onClick={resendInterviewInvitation}>Resend Invitation</button>{interviewTime(selectedInterview)<=Date.now()&&<button className="jp-btn-primary" onClick={()=>{setInterviewOutcome('passed');setInterviewNotes('');setShowInterviewResultModal(true);}}>Record Assessment</button>}</div>}</>:<><p>No interview scheduled.</p>{canChange&&selectedApplicant.status==='shortlisted'&&<button className="jp-btn-primary" onClick={()=>openScheduleInterview(selectedApplicant)}>Schedule Interview</button>}</>}</div>}
      {profileTab==='history'&&<div className="jp-stack"><Field label="Application Submitted">{formatDateTime(selectedApplicant.applied_at)}</Field><Field label="Current Status"><Status value={selectedApplicant.status}/></Field><p></p></div>}
      {profileTab==='onboarding'&&selectedApplicant.status==='hired'&&<div className="jp-stack"><div className="jp-progress jp-progress-large"><span>{verifiedCount(selectedApplicant)} of 3 requirements verified</span><progress max={3} value={verifiedCount(selectedApplicant)}/></div>{checklist.map(([key,label])=><label className="jp-doc-row" key={key}><input type="checkbox" checked={verified(selectedApplicant[key])} disabled={!canChange} onChange={e=>handleOnboardingToggle(key,e.target.checked)}/><span>{label}</span><Status value={verified(selectedApplicant[key])?'completed':'pending'} label={verified(selectedApplicant[key])?'Verified':'Pending'}/></label>)}<p>{verifiedCount(selectedApplicant)===3?'201 file complete.':'Verify all three requirements to complete the 201 file.'}</p></div>}
      </div>}
    </FormalModal>
    <FormalModal show={showInterviewModal} onClose={closeInterview} title="Schedule Interview" footer={<><button className="jp-btn-cancel" disabled={saving} onClick={closeInterview}>Cancel</button><button className="jp-btn-primary" disabled={saving} onClick={scheduleInterview}>{saving?'Saving…':'Schedule Interview'}</button></>}><div className="jp-form jp-modal-scope"><Field label="Applicant">{interviewApplicant?.full_name}</Field><div className="jp-form-row"><div className="jp-form-group"><label htmlFor="jp-interview-date">Date *</label><input id="jp-interview-date" type="date" className="jp-input" value={interviewForm.date} onChange={e=>setInterviewForm({...interviewForm,date:e.target.value})} min={new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}/></div><div className="jp-form-group"><label>Time (PHT) *</label><div className="jp-time"><select aria-label="Hour" className="jp-input" value={interviewForm.time?String(Number(interviewForm.time.slice(0,2))%12||12):''} onChange={e=>{const h=Number(e.target.value)%12+(Number(interviewForm.time.slice(0,2))>=12?12:0);setInterviewForm({...interviewForm,time:`${String(h).padStart(2,'0')}:${interviewForm.time.slice(3,5)||'00'}`});}}><option value="" disabled>Hour</option>{Array.from({length:12},(_,i)=><option key={i+1}>{i+1}</option>)}</select><select aria-label="Minute" className="jp-input" disabled={!interviewForm.time} value={interviewForm.time.slice(3,5)||'00'} onChange={e=>setInterviewForm({...interviewForm,time:`${interviewForm.time.slice(0,2)}:${e.target.value}`})}>{Array.from({length:60},(_,i)=>String(i).padStart(2,'0')).map(v=><option key={v}>{v}</option>)}</select><select aria-label="AM or PM" className="jp-input" disabled={!interviewForm.time} value={Number(interviewForm.time.slice(0,2))>=12?'PM':'AM'} onChange={e=>setInterviewForm({...interviewForm,time:`${String(Number(interviewForm.time.slice(0,2))%12+(e.target.value==='PM'?12:0)).padStart(2,'0')}:${interviewForm.time.slice(3,5)}`})}><option>AM</option><option>PM</option></select></div></div></div><div className="jp-form-group"><label htmlFor="jp-notes">Notes / Meeting Link</label><textarea id="jp-notes" className="jp-input jp-textarea" maxLength={500} value={interviewForm.notes} onChange={e=>setInterviewForm({...interviewForm,notes:e.target.value})}/></div><p>An invitation email will be attempted after scheduling.</p></div></FormalModal>
    <FormalModal show={showCandidateDecision} onClose={closeDecision} title={candidateDecisionStatus==='hired'?'Confirm Hiring':'Reject Application'} footer={<><button className="jp-btn-cancel" disabled={saving} onClick={closeDecision}>Cancel</button><button className={`jp-btn-primary ${candidateDecisionStatus==='rejected'?'danger':''}`} disabled={saving} onClick={()=>updateApplicantStatus(selectedApplicant.id,candidateDecisionStatus,candidateDecisionReason)}>{saving?'Saving…':candidateDecisionStatus==='hired'?'Hire':'Reject'}</button></>}><div className="jp-form jp-modal-scope"><Field label="Applicant">{selectedApplicant?.full_name}</Field><div className="jp-form-group"><label htmlFor="jp-reason">{candidateDecisionStatus==='rejected'?'Rejection Reason *':'Decision Notes (Optional)'}</label><textarea id="jp-reason" className="jp-input jp-textarea" maxLength={500} value={candidateDecisionReason} onChange={e=>setCandidateDecisionReason(e.target.value)}/></div></div></FormalModal>
    <FormalModal show={showInterviewResultModal} onClose={closeAssessment} title="Record Interview Assessment" footer={<><button className="jp-btn-cancel" disabled={saving} onClick={closeAssessment}>Cancel</button><button className="jp-btn-primary" disabled={saving} onClick={recordInterviewOutcome}>Save Assessment</button></>}><div className="jp-form jp-modal-scope"><div className="jp-form-group"><label htmlFor="jp-outcome">Outcome *</label><select id="jp-outcome" className="jp-input" value={interviewOutcome} onChange={e=>setInterviewOutcome(e.target.value)}><option value="passed">Passed</option><option value="failed">Did Not Pass</option></select></div><div className="jp-form-group"><label htmlFor="jp-assessment">Assessment / Remarks *</label><textarea id="jp-assessment" className="jp-input jp-textarea" maxLength={2000} value={interviewNotes} onChange={e=>setInterviewNotes(e.target.value)}/></div></div></FormalModal>
    <FormalModal show={showStatusConfirm} onClose={()=>!saving&&setShowStatusConfirm(false)} title={jobToToggle?.status==='open'?'Close Posting':'Reopen Posting'} footer={<><button className="jp-btn-cancel" disabled={saving} onClick={()=>setShowStatusConfirm(false)}>Cancel</button><button className={`jp-btn-primary ${jobToToggle?.status==='open'?'danger':''}`} disabled={saving} onClick={confirmToggleStatus}>{jobToToggle?.status==='open'?'Close Posting':'Reopen Posting'}</button></>}><div className="jp-modal-scope"><p>{jobToToggle?.status==='open'?'New applications will no longer be accepted.':'Allow new applications for this posting?'}</p></div></FormalModal>
    {confirmation}
  </div>;
};
export default JobPostings;
