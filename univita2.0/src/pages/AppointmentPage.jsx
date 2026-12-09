// src/pages/AppointmentPage.jsx
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import axios from 'axios';
import { Mail, Phone, MapPin, Clock, Calendar, User, Award, Users, Plus, Trash2, ShieldCheck, X, Stethoscope, GraduationCap, Building2, Check, ArrowRight, Briefcase, FileText, Upload, Camera, BookOpen, DollarSign, Menu, AlertCircle, Download, ChevronLeft, ChevronRight, Sparkles, ExternalLink, Search } from 'lucide-react';
import { API_BASE } from '../api';
import './AppointmentPage.css';

const publicApi = axios.create({ baseURL: API_BASE, timeout: 12000 });
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s()]{7,15}$/;
const OTHER_VISIT_REASON = '__other_visit_reason__';
const MAX_CUSTOM_REASON_LENGTH = 200;

const phFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
const getPHBookingNow = () => {
  const parts = phFormatter.formatToParts(new Date());
  const get = type => parts.find(p => p.type === type)?.value || '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
};

const getBackendBaseUrl = () => {
  if (API_BASE && (API_BASE.startsWith('http://') || API_BASE.startsWith('https://'))) {
    return API_BASE.replace(/\/api\/?$/, '');
  }
  if (typeof window !== 'undefined') {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return 'http://localhost:5000';
    }
  }
  return 'https://api.univitahct.tech';
};

const resolveMediaUrl = (img) => {
  if (typeof img !== 'string' || !img.trim()) return '';
  try {
    const u = new URL(img, `${getBackendBaseUrl()}/`);
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
};

const sortCourseModules = (cats) => {
  return (cats || []).filter(cat => cat && typeof cat.title === 'string').map(cat => ({
    ...cat,
    courses: Array.isArray(cat.courses)
      ? cat.courses.filter(c => typeof c === 'string').sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'accent', numeric: true }))
      : []
  }));
};

const DEFAULT_COURSES = sortCourseModules([
  {
    title: "Enhancement Courses (E-Learning)",
    badge: "Flexible Self-Paced",
    subtitle: "Self-paced digital modules designed for healthcare professionals.",
    description: "Enhance clinical expertise with interactive case studies, evidence-based practices, and flexible digital modules.",
    courses: [
      "Nursing", "Disease Epidemiology", "Sexual and Reproductive Health Education",
      "Statistics and Data Analysis Simplified", "Emergency Preparedness and Response",
      "Mental Health and Stress Management", "Sports Medicine", "Telemedicine",
      "Mindfulness for well-being", "Food as Medicine"
    ]
  },
  {
    title: "AHA BLS & ACLS Training",
    badge: "AHA Programs",
    subtitle: "American Heart Association certified life support programs.",
    description: "Master life-saving resuscitation techniques with hands-on high-fidelity simulation and course completion credentials, according to program.",
    courses: [
      "AHA HeartCode Basic Life Support (BLS)",
      "AHA Traditional Advanced Cardiovascular Life Support (ACLS)",
      "AHA Combined HeartCode BLS & Traditional ACLS"
    ]
  },
  {
    title: "AHA Heartsaver | First Aid Training",
    badge: "Emergency Certification",
    subtitle: "Emergency response and life-saving first aid certification.",
    description: "Equip yourself or your team with essential first aid, CPR, and AED response skills covering American Heart Association training topics.",
    courses: [
      "AHA Heartsaver First Aid & CPR with AED (HS-CPRFA)",
      "AHA Heartsaver Basic Life Support (HS-BLS)",
      "AHA Heartsaver First Aid (HS-FA)"
    ]
  },
  {
    title: "PRC - CPD Courses",
    badge: "PRC-CPD Programs",
    subtitle: "Continuing professional development for licensed medical practitioners.",
    description: "Fulfill regulatory commission requirements with accredited CPD units and advanced clinical seminars.",
    courses: [
      "Early Recognition of Patient Deterioration",
      "Patient Safety Systems & Error Prevention in Acute Care",
      "Advanced Nursing Assessment & Rapid Clinical Decision-Making"
    ]
  }
]);

const DEFAULT_FACILITIES = [
  { name: 'Simulation Lab', images: [] },
  { name: 'Classrooms', images: [] }
];

const DEFAULT_CONTACT = {
  address: '3rd and 5th Floors, Westar Building, 611 Shaw Boulevard, Pasig City, Metro Manila',
  phone_secondary: '+63 917 106 4106',
  email_admissions: 'inquiries@hct.edu.ph',
  hours_weekday: 'Monday–Friday: 9:00 AM–5:00 PM',
  hours_weekend: 'Saturday: Closed',
  hours_sunday: 'Sunday: Closed',
  hero_eyebrow: 'Healthcare education and simulation-based training',
  hero_line1: 'Shaping Tomorrow’s',
  hero_line2: 'Healthcare Professionals',
  hero_description: 'Explore hands-on training, professional development, and healthcare learning opportunities at HCT Academy.',
  about_title: 'Practical Training for Healthcare Professionals',
  about_description: 'Founded in 2007 as Healthcare Advantage Institute, HCT Academy supports healthcare professionals through simulation-based training, life-support education, and continuing professional development.',
  privacy_url: '/privacy'
};

// Accepts both 0/1 (from MySQL) and true/false (from JS)
const jobRequiresPrc = (job) => !!(job && (job.requires_prc === 1 || job.requires_prc === true || job.requires_prc === '1'));

// Parse a single-column UTF-8 CSV while supporting quoted values and line endings.
const parseCompanionCSV = (source) => {
  const rows = [];
  let fields = [], value = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') { value += '"'; i++; }
      else if (quoted) quoted = false;
      else if (!value.trim()) quoted = true;
      else throw new Error('Invalid CSV quoting.');
    } else if (c === ',' && !quoted) {
      fields.push(value); value = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && source[i + 1] === '\n') i++;
      fields.push(value); value = '';
      if (fields.some(f => f.trim())) rows.push(fields);
      fields = [];
    } else {
      value += c;
    }
  }
  if (quoted) throw new Error('CSV has an unclosed quoted value.');
  fields.push(value);
  if (fields.some(f => f.trim())) rows.push(fields);
  return rows;
};

// Public-only in-memory cache; booking availability is always fetched fresh.
const publicCache = new Map();
const EMPTY_LIST = Object.freeze([]);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isLanding = v => isObject(v) && !v.error && (!('contact_details' in v) || isObject(v.contact_details)) && (!('courses_catalog' in v) || Array.isArray(v.courses_catalog)) && (!('facilities_gallery' in v) || Array.isArray(v.facilities_gallery));
const isReasons = v => Array.isArray(v) && v.every(r => r && typeof r.reason_text === 'string');
const isJobs = v => Array.isArray(v) && v.every(j => j && j.id != null && typeof j.title === 'string');
const isSlots = v => Array.isArray(v) && v.every(r => typeof r?.visit_date === 'string' && /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(r.visit_date) && typeof r.visit_time === 'string' && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(r.visit_time));
function usePublicResource(path, validate, enabled = true, ttl = 0) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState({ key: '', status: 'loading', data: null });
  const key = `${path}|${revision}`;
  const retry = useCallback(() => { const cached = publicCache.get(path); if (cached) publicCache.set(path, {...cached, at: 0}); setRevision(x => x + 1); }, [path]);
  useEffect(() => {
    if (!enabled) return;
    const cached = ttl ? publicCache.get(path) : null;
    let active = true;
    const controller = new AbortController();
    if (cached && Date.now() - cached.at < ttl) {
      setResult({ key, status: 'ready', data: cached.data });
      return;
    }
    setResult({ key, status: 'loading', data: cached?.data || null });
    publicApi.get(path, { signal: controller.signal }).then(({ data }) => {
      if (!validate(data)) throw new Error('Unexpected response');
      if (!active) return;
      if (ttl) publicCache.set(path, { data, at: Date.now() });
      setResult({ key, status: 'ready', data });
    }).catch(() => {
      if (active) setResult({ key, status: 'error', data: cached?.data || null });
    });
    return () => { active = false; controller.abort(); };
  }, [path, validate, enabled, ttl, key]);
  useEffect(() => {
    if (!enabled || !ttl) return;
    const refreshIfStale = () => { const cached = publicCache.get(path); if (document.visibilityState === 'visible' && cached && Date.now() - cached.at >= ttl) retry(); };
    document.addEventListener('visibilitychange', refreshIfStale);
    return () => document.removeEventListener('visibilitychange', refreshIfStale);
  }, [enabled, ttl, path, retry]);
  return { data: enabled ? (result.key === key ? result.data : ttl ? publicCache.get(path)?.data || null : null) : null, status: enabled && result.key === key ? result.status : 'loading', retry };
}
const time24 = (hour, minute, period) => `${String(Number(hour) % 12 + (period === 'PM' ? 12 : 0)).padStart(2,'0')}:${minute}`;
const weekdayOf = date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return -1;
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === date ? d.getUTCDay() : -1;
};
const availableTimes = (date, slots, now = getPHBookingNow()) => {
  const weekday = weekdayOf(date);
  if (weekday <= 0 || date < now.date) return [];
  const booked = new Set(slots.filter(slot => slot.visit_date.slice(0,10) === date).map(slot => slot.visit_time.slice(0,5)));
  const result = [];
  for (let n = 480; n < (weekday === 6 ? 720 : 1020); n++) {
    const t = `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
    if ((date !== now.date || t > now.time) && !booked.has(t)) result.push(t);
  }
  return result;
};
const formatVisitTime = time => { const [h,m] = time.split(':').map(Number); return `${h%12 || 12}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`; };
const salaryText = job => {
  const money = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? `₱${Number(v).toLocaleString('en-PH')}` : '';
  const lo = money(job.salary_min), hi = money(job.salary_max);
  return lo && hi ? `${lo} – ${hi}` : lo ? `From ${lo}` : hi ? `Up to ${hi}` : 'Not specified';
};
const safeText = (v, fallback) => typeof v === 'string' && v.trim() ? v : fallback;
const cleanName = v => v.trim().replace(/\s+/g, ' ');
const scrollBehavior = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
const routeSection = () => ['home','about','courses','facilities','contact','careers'].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'home';
function ResourceNotice({ status, loading, error, onRetry }) {
  if (status === 'ready') return null;
  return <div className={`ap-resource-notice ${status === 'error' ? 'is-error' : ''}`} role={status === 'error' ? 'alert' : 'status'}>{status === 'error' ? <AlertCircle size={16}/> : <span className="ap-loading-dot" aria-hidden="true"/>}<span>{status === 'error' ? error : loading}</span>{status === 'error' && <button type="button" onClick={onRetry}>Try again</button>}</div>;
}
const FacilityImage = React.memo(function FacilityImage({ src, alt, className }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <div className="ap-facility-placeholder"><Camera size={30} aria-hidden="true"/><span>{src ? 'Photo temporarily unavailable' : 'No photo available'}</span></div>;
  return <img src={src} alt={alt} className={className} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
});

const AppointmentPage = ({ onAdminLogin }) => {
  const [activePage, setActivePage] = useState(() => routeSection() === 'careers' ? 'careers' : 'home');
  const [activeNav, setActiveNav] = useState(routeSection);
  useEffect(() => { const title = document.title; const meta = document.querySelector('meta[name=description]'); const original = meta?.content; return () => { document.title = title; if (meta) meta.content = original || ''; }; }, []);

  const landing = usePublicResource('/public/landing-content', isLanding, true, 60000);
  const courseCategories = useMemo(() => sortCourseModules(landing.data?.courses_catalog ?? DEFAULT_COURSES), [landing.data]);
  const facilities = useMemo(() => (landing.data?.facilities_gallery ?? DEFAULT_FACILITIES).filter(f => f && typeof f.name === 'string').map(f => {
    const images = Array.isArray(f.images) ? f.images.map(resolveMediaUrl).filter(Boolean) : [];
    return { ...f, images, thumbnail: images[0] || '' };
  }), [landing.data]);
  const contactInfo = useMemo(() => Object.fromEntries(Object.entries(DEFAULT_CONTACT).map(([k,v]) => { const published = landing.data?.contact_details?.[k]; return [k, /^(hero_|about_)/.test(k) ? safeText(published,v) : typeof published === 'string' ? published.trim() : v]; })), [landing.data]);
  const [companionCSV, setCompanionCSV] = useState(null);
  const [csvCompanionCount, setCsvCompanionCount] = useState(0);
  const [csvNames, setCsvNames] = useState([]);
  const [csvReading, setCsvReading] = useState(false);
  const csvGeneration = useRef(0);
  const csvInputRef = useRef(null);
  const pendingScroll = useRef(routeSection());
  const [heroVisible, setHeroVisible] = useState(true);
  useEffect(() => {
    if (activePage !== 'home') { setActiveNav('careers'); return; }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const offset = window.scrollY + 120;
      const sections = ['home','about','courses','facilities','contact'];
      let current = 'home';
      for (const id of sections) { const el = document.getElementById(id); if (el && offset >= el.offsetTop) current = id; }
      setActiveNav(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    window.addEventListener('scroll', onScroll, { passive: true });
    measure();
    const hero = document.getElementById('home');
    const observer = typeof IntersectionObserver !== 'undefined' && hero ? new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting)) : null;
    if (observer) observer.observe(hero);
    return () => { window.removeEventListener('scroll', onScroll); if (frame) cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [activePage]);

  const [currentCourseIndex, setCurrentCourseIndex] = useState(0);
  const [selectedCourseModal, setSelectedCourseModal] = useState(null);

  const [selectedFacility, setSelectedFacility] = useState(null);
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [customVisitReason, setCustomVisitReason] = useState('');
  const [visitConfirmation, setVisitConfirmation] = useState(null);
  const [formData, setFormData] = useState({ name: '', email: '', phone: '', date: '', time: '', message: '' });

  const [showTimeDropdown, setShowTimeDropdown] = useState(false);
  const [selectedHour, setSelectedHour] = useState('09');
  const [selectedMinute, setSelectedMinute] = useState('00');
  const [selectedPeriod, setSelectedPeriod] = useState('AM');
  const timePickerRef = useRef(null);

  const [isMultipleVisitors, setIsMultipleVisitors] = useState(false);
  const [additionalVisitors, setAdditionalVisitors] = useState([]);
  const [bookingNow, setBookingNow] = useState(getPHBookingNow);
  const reasonsResource = usePublicResource('/visit-reasons', isReasons, showAppointmentModal);
  const visitReasons = reasonsResource.data || EMPTY_LIST;
  const validDate = weekdayOf(formData.date) > 0 && formData.date >= bookingNow.date;
  const slotsResource = usePublicResource(`/appointments/booked-slots?date=${encodeURIComponent(formData.date)}`, isSlots, showAppointmentModal && validDate);
  const bookedSlots = slotsResource.data || EMPTY_LIST;
  const times = useMemo(() => validDate && slotsResource.status === 'ready' ? availableTimes(formData.date, slotsResource.data || [], bookingNow) : [], [validDate, slotsResource.status, slotsResource.data, formData.date, bookingNow]);
  const timeSet = useMemo(() => new Set(times), [times]);
  const slotReady = validDate && slotsResource.status === 'ready';
  useEffect(() => {
    if (!showAppointmentModal) return;
    setBookingNow(getPHBookingNow());
    const timer = setInterval(() => { const next = getPHBookingNow(); setBookingNow(prev => prev.date === next.date && prev.time === next.time ? prev : next); }, 15000);
    return () => clearInterval(timer);
  }, [showAppointmentModal]);
  useEffect(() => { if (formData.time && slotReady && !timeSet.has(formData.time)) setFormData(prev => ({...prev,time:''})); }, [formData.time, slotReady, timeSet]);
  const [toastMessage, setToastMessage] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [applicationError, setApplicationError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const jobsResource = usePublicResource('/public/jobs', isJobs, activePage === 'careers', 30000);
  const jobs = jobsResource.data || EMPTY_LIST;
  const [jobSearchTerm, setJobSearchTerm] = useState('');
  const [jobDepartmentFilter, setJobDepartmentFilter] = useState('All');
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [selectedJob, setSelectedJob] = useState(null);
  const [showJobDetailsModal, setShowJobDetailsModal] = useState(false);
  const [selectedJobDetails, setSelectedJobDetails] = useState(null);

  // Removed TOR from state
  const [applicationForm, setApplicationForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    cover_letter: '',
    prc_license_no: '',
    resume: null
  });
  const [submittingApplication, setSubmittingApplication] = useState(false);
  const [applicationConfirmation, setApplicationConfirmation] = useState(null);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const bookingLock = useRef(false), applicationLock = useRef(false);
  const [resumeReading, setResumeReading] = useState(false);
  const resumeGeneration = useRef(0), resumeInputRef = useRef(null);
  const toastTimer = useRef(null);
  const openBooking = () => { reasonsResource.retry(); slotsResource.retry(); setBookingNow(getPHBookingNow()); setBookingError(''); setShowTimeDropdown(false); setShowAppointmentModal(true); };
  const closeBooking = () => { if (bookingLock.current) return; csvGeneration.current++; setCsvReading(false); setShowTimeDropdown(false); setShowAppointmentModal(false); };
  const closeApplication = () => { if (applicationLock.current) return; resumeGeneration.current++; setResumeReading(false); setShowApplyModal(false); };

  useEffect(() => {
    if (!showTimeDropdown) return;
    const handleClickOutside = (event) => {
      if (timePickerRef.current && !timePickerRef.current.contains(event.target)) {
        setShowTimeDropdown(false);
      }
    };
    document.addEventListener('pointerdown', handleClickOutside);
    return () => document.removeEventListener('pointerdown', handleClickOutside);
  }, [showTimeDropdown]);

  const applyTimeSelection = (hour, minute, period) => {
    const target = time24(hour, minute, period);
    const candidate = timeSet.has(target) ? target : times.find(t => t.slice(0,2) === target.slice(0,2));
    if (!candidate) return;
    const h = Number(candidate.slice(0,2));
    setSelectedHour(String(h % 12 || 12).padStart(2,'0'));
    setSelectedMinute(candidate.slice(3));
    setSelectedPeriod(h >= 12 ? 'PM' : 'AM');
    setBookingError('');
  };
  const handleHourClick = h => applyTimeSelection(h, selectedMinute, selectedPeriod);
  const handleMinuteClick = m => applyTimeSelection(selectedHour, m, selectedPeriod);
  const handlePeriodClick = p => {
    const candidate = times.find(t => (Number(t.slice(0,2)) >= 12) === (p === 'PM'));
    if (!candidate) return;
    const preferred = time24(selectedHour, selectedMinute, p);
    if (times.some(t => t.slice(0,2) === preferred.slice(0,2))) applyTimeSelection(selectedHour, selectedMinute, p);
    else applyTimeSelection(String(Number(candidate.slice(0,2)) % 12 || 12).padStart(2,'0'), candidate.slice(3), p);
  };
  const openTimePicker = () => {
    if (!slotReady || !times.length) return;
    if (!showTimeDropdown) {
      const t = timeSet.has(formData.time) ? formData.time : times[0], h = Number(t.slice(0,2));
      applyTimeSelection(String(h%12 || 12).padStart(2,'0'), t.slice(3), h>=12?'PM':'AM');
    }
    setShowTimeDropdown(v => !v);
  };

  const handleCompanionCheckboxToggle = (e) => {
    const checked = e.target.checked;
    setIsMultipleVisitors(checked);
    if (!checked) {
      csvGeneration.current++; setCsvReading(false); setCsvNames([]);
      setAdditionalVisitors([]);
      setCompanionCSV(null);
      setCsvCompanionCount(0);
    } else if (!companionCSV && additionalVisitors.length === 0) {
      setAdditionalVisitors([{ name: '' }]);
    }
  };

  useEffect(() => {
    setCurrentCourseIndex(i => Math.min(i, Math.max(0, courseCategories.length - 1)));
  }, [courseCategories.length]);

  const filteredJobs = useMemo(() => {
    const query = jobSearchTerm.trim().toLowerCase();
    return jobs.filter(job => {
      const matchesSearch = !query || [job.title, job.description, job.requirements, job.department, job.location, job.location_type, job.employment_type]
        .some(value => String(value ?? '').toLowerCase().includes(query));

      const matchesDept = jobDepartmentFilter === 'All' ||
        (job.department || 'General').toLowerCase() === jobDepartmentFilter.toLowerCase();

      return matchesSearch && matchesDept;
    });
  }, [jobs, jobSearchTerm, jobDepartmentFilter]);

  const uniqueDepartments = useMemo(() => {
    const depts = new Set(jobs.map(j => j.department || 'General'));
    return ['All', ...Array.from(depts)];
  }, [jobs]);

  useEffect(() => { if (jobsResource.status === 'ready' && !uniqueDepartments.includes(jobDepartmentFilter)) setJobDepartmentFilter('All'); }, [jobsResource.status, uniqueDepartments, jobDepartmentFilter]);
  const showToast = (message, isError = false) => {
    setToastMessage({ message, isError });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(null), 4000);
  };

  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const handleChange = (e) => {
    const { name, value } = e.target;
    setBookingError('');
    setFormData(prev => ({ ...prev, [name]: value, ...(name === 'date' ? {time:''} : {}) }));
    if (name === 'date') setShowTimeDropdown(false);
  };

  const navigate = (id, push = true) => {
    pendingScroll.current = id;
    if (push && window.location.hash !== `#${id}`) window.history.pushState(null, '', `#${id}`);
    setActiveNav(id);
    const targetPage = id === 'careers' ? 'careers' : 'home';
    if (activePage === targetPage) {
      if (id === 'careers' || id === 'home') window.scrollTo({top:0, behavior:scrollBehavior()});
      else document.getElementById(id)?.scrollIntoView({block:'start',behavior:scrollBehavior()});
      pendingScroll.current = null;
    } else setActivePage(targetPage);
    setMobileMenuOpen(false);
  };
  const scrollToSection = id => navigate(id);
  const navigateToCareers = () => navigate('careers');
  useEffect(() => {
    const handleHistory = () => navigate(routeSection(), false);
    window.addEventListener('popstate', handleHistory);
    return () => window.removeEventListener('popstate', handleHistory);
  }, [activePage]);
  useEffect(() => {
    document.title = activePage === 'careers' ? 'Careers | HCT Academy' : 'HCT Academy | Healthcare Training & Campus Visits';
    const meta = document.querySelector('meta[name=description]');
    if (meta) meta.content = activePage === 'careers' ? 'Explore published career opportunities at HCT Academy and submit a job application.' : 'Explore healthcare training, facilities and campus visits at HCT Academy.';
    const id = pendingScroll.current;
    if (!id) return;
    const frame = requestAnimationFrame(() => {
      if (id === 'home' || id === 'careers') window.scrollTo({top:0,behavior:'auto'});
      else document.getElementById(id)?.scrollIntoView({block:'start',behavior:scrollBehavior()});
      pendingScroll.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [activePage]);

  const nextCourse = () => {
    if (courseCategories.length === 0) return;
    setCurrentCourseIndex(prev => (prev + 1) % courseCategories.length);
  };

  const prevCourse = () => {
    if (courseCategories.length === 0) return;
    setCurrentCourseIndex(prev => (prev - 1 + courseCategories.length) % courseCategories.length);
  };

  const addVisitorRow = () => {
    if (additionalVisitors.length >= 5) {
      showToast('Maximum of 5 companions allowed manually. For more than 5, please download the template and upload your CSV list.', true);
      return;
    }
    setAdditionalVisitors([...additionalVisitors, { name: '' }]);
  };

  const removeVisitorRow = (index) => {
    setAdditionalVisitors(additionalVisitors.filter((_, i) => i !== index));
  };

  const updateVisitorField = (index, field, value) => {
    setAdditionalVisitors(prev => prev.map((v,i) => i === index ? {...v,[field]:value} : v));
  };

  const downloadCompanionTemplate = () => {
    const content = "Companion Full Name\nJuan Dela Cruz\nMaria Santos\n";
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "Companion_Template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // CSV is kept as an attachment; names are not rendered as manual fields.
  const handleCompanionCSVUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const generation = ++csvGeneration.current;
    setCsvReading(true); setCompanionCSV(null); setCsvCompanionCount(0); setCsvNames([]); setAdditionalVisitors(prev => prev.length ? prev : [{name:''}]);
    try {
      if (!/\.csv$/i.test(file.name) || !file.size || file.size > 100 * 1024) {
        showToast('Upload a nonempty CSV file of 100 KB or less.', true);
        return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (generation !== csvGeneration.current) return;
      if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || bytes.includes(0)) {
        showToast('Excel files are not CSV. Please export the template as CSV UTF-8.', true);
        return;
      }
      const csvText = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
      const rows = parseCompanionCSV(csvText);
      if (rows.length < 7 || rows.length > 51) {
        showToast('CSV attachment must contain 6–50 companion names.', true);
        return;
      }
      if (rows[0].length !== 1 || rows[0][0].trim().toLowerCase() !== 'companion full name') {
        showToast('CSV must start with the header "Companion Full Name".', true);
        return;
      }
      const names = rows.slice(1).map((row) => {
        if (row.length !== 1) throw new Error('Use exactly one column for companion names.');
        return row[0].trim().replace(/\s+/g, ' ');
      });
      if (names.some(n => !n || n.length > 100)) throw new Error('Each companion name must be 1–100 characters.');
      const normalized = names.map(n => n.toLocaleLowerCase());
      if (new Set(normalized).size !== normalized.length) throw new Error('CSV contains duplicate companion names.');
      if (normalized.includes(formData.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase())) {
        throw new Error('The main visitor cannot also be a companion.');
      }
      if (generation !== csvGeneration.current) return;
      setCompanionCSV(file);
      setCsvNames(names);
      setCsvCompanionCount(names.length);
      setAdditionalVisitors([]);
      showToast(`CSV attached: ${names.length} companions. Submit the visit request to save it.`);
    } catch (err) {
      if (generation === csvGeneration.current) { const msg = err.message || 'Invalid CSV. Save the template as CSV UTF-8.'; setBookingError(msg); showToast(msg,true); }
    } finally { if (generation === csvGeneration.current) setCsvReading(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (bookingLock.current || csvReading) return;
    setBookingError('');
    const { name, email, phone, date, time, message } = formData;

    if (!name.trim() || !email.trim() || !phone.trim() || !date || !time || !message) {
      setBookingError('Please fill out all required appointment fields.');
      showToast('Please fill out all required appointment fields.', true);
      return;
    }

    if (message === OTHER_VISIT_REASON) {
      const customReason = customVisitReason.trim().replace(/\s+/g, ' ');
      if (customReason.length < 5 || customReason.length > MAX_CUSTOM_REASON_LENGTH) {
        setBookingError('Specify your visit purpose in 5–200 characters.');
        showToast('Specify your visit purpose in 5–200 characters.', true);
        return;
      }
    }

    if (!EMAIL_REGEX.test(email.trim())) {
      setBookingError('Please provide a valid email address.');
      showToast('Please provide a valid email address.', true);
      return;
    }

    if (!PHONE_REGEX.test(phone.trim())) {
      setBookingError('Please provide a valid phone number.');
      showToast('Please provide a valid phone number.', true);
      return;
    }

    const { date: localToday, time: currentTimeStr } = getPHBookingNow();

    if (date < localToday) {
      setBookingError('You cannot book an appointment for a past date.');
      showToast('You cannot book an appointment for a past date.', true);
      return;
    }

    if (date === localToday && time <= currentTimeStr) {
      setBookingError('You cannot select a time that has already passed earlier today.');
      showToast('You cannot select a time that has already passed earlier today.', true);
      return;
    }

    // Align public form with the backend's HCT Academy appointment schedule.
    const [yy, mm, dd] = date.split('-').map(Number);
    const weekday = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
    const mins = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    if (weekday === 0 || mins < 480 || (weekday === 6 ? mins >= 720 : mins >= 1020)) {
      const scheduleMessage = weekday === 0 ? 'Appointments are not available on Sundays.' :
        weekday === 6 ? 'Saturday appointments: 8:00 AM–11:59 AM.' :
          'Weekday appointments: 8:00 AM–4:59 PM.';
      setBookingError(scheduleMessage);
      showToast(scheduleMessage, true);
      return;
    }

    if (slotsResource.status !== 'ready' || !validDate) { setBookingError('Verify availability before submitting.'); return; }
    if (message !== OTHER_VISIT_REASON && (reasonsResource.status !== 'ready' || !visitReasons.some(r => r.reason_text === message))) { setBookingError('Select a currently available visit reason.'); return; }
    const isConflict = bookedSlots.some(slot => {
      const slotDate = slot.visit_date ? slot.visit_date.split('T')[0] : '';
      const slotTime = slot.visit_time ? slot.visit_time.substring(0, 5) : '';
      return slotDate === date && slotTime === time;
    });

    if (isConflict) {
      setBookingError('This date and time slot is already booked. Please choose another time.');
      showToast('This date and time slot is already booked. Please choose another time.', true);
      return;
    }

    if (name.trim().split(/\s+/).length < 2) {
      setBookingError('Please enter your first and last name.');
      showToast('Please enter your first and last name.', true);
      return;
    }
    if (isMultipleVisitors) {
      if (companionCSV) {
        if (csvNames.some(n => cleanName(n).toLowerCase() === cleanName(name).toLowerCase())) { setBookingError('The main visitor cannot also be a companion.'); return; }
        if (csvCompanionCount < 6 || csvCompanionCount > 50) {
          setBookingError('The CSV must contain 6–50 companions.');
          return;
        }
      } else {
        const normalizedNames = [name, ...additionalVisitors.map(v => v.name || '')]
          .map(v => v.trim().replace(/\s+/g, ' ').toLowerCase());
        if (additionalVisitors.length < 1 || additionalVisitors.length > 5 ||
            additionalVisitors.some(v => !v.name.trim() || v.name.trim().length > 100) ||
            new Set(normalizedNames).size !== normalizedNames.length) {
          setBookingError('Enter 1–5 unique companion names, or upload a CSV for 6–50 companions.');
          return;
        }
      }
    }

    bookingLock.current = true;
    setIsSubmitting(true);
    try {
      const nameParts = cleanName(name).split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';

      const isCustomReason = message === OTHER_VISIT_REASON;
      const reasonText = isCustomReason
        ? `Other: ${customVisitReason.trim().replace(/\s+/g, ' ')}`
        : message;

      const payload = {
        firstName, lastName,
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        date,
        time,
        reason: reasonText,
        reason_type: isCustomReason ? 'other' : 'predefined',
        custom_reason: isCustomReason ? customVisitReason.trim().replace(/\s+/g, ' ') : null,
        additionalVisitors: isMultipleVisitors ? additionalVisitors.filter(v => v.name.trim()) : []
      };

      // Send multipart only for CSV bookings; preserve the existing JSON contract otherwise.
      let response;
      if (isMultipleVisitors && companionCSV) {
        const multipart = new FormData();
        Object.entries(payload).forEach(([key, value]) => {
          if (key === 'additionalVisitors') multipart.append(key, JSON.stringify([]));
          else if (value !== null && value !== undefined) multipart.append(key, value);
        });
        multipart.append('companion_csv', companionCSV, companionCSV.name);
        response = await publicApi.post('/appointments/book', multipart, {timeout: 60000});
      } else {
        response = await publicApi.post('/appointments/book', payload, {timeout: 60000});
      }
      if (response.data?.success !== true) throw new Error('Request not confirmed');
      setVisitConfirmation({ id: response.data?.appointmentId || null, name, date, time, reason: reasonText });
      showToast('Visit request received and awaiting staff approval.');
      setFormData({ name: '', email: '', phone: '', date: '', time: '', message: '' });
      setCustomVisitReason('');
      setIsMultipleVisitors(false);
      setAdditionalVisitors([]);
      setCompanionCSV(null);
      setCsvCompanionCount(0); setCsvNames([]); setShowTimeDropdown(false);
      setShowAppointmentModal(false);
    } catch (err) {
      const message = err.response?.data?.message || (err.response ? 'Unable to submit your visit request.' : 'Submission could not be confirmed. Contact HCT Academy before submitting again.');
      setBookingError(message);
      showToast(message, true);
      if (err.response?.status === 409) slotsResource.retry();
    } finally {
      bookingLock.current = false; setIsSubmitting(false);
    }
  };

  // ============================================================
  // JOB APPLICATION HANDLERS (PRC aware, TOR removed)
  // ============================================================
  const openApplyModal = (job) => {
    resumeGeneration.current++; setResumeReading(false);
    setSelectedJob(job);
    setPrivacyAccepted(false);
    setApplicationError('');
    setApplicationForm({
      full_name: '',
      email: '',
      phone: '',
      cover_letter: '',
      prc_license_no: '',
      resume: null
    });
    setShowApplyModal(true);
  };

  const handleApplicationChange = (e) => {
    setApplicationError('');
    const { name, value } = e.target;
    setApplicationForm(prev => ({ ...prev, [name]: value }));
  };

  const handleResumeChange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const generation = ++resumeGeneration.current;
    setResumeReading(true); setApplicationError('');
    setApplicationForm(prev => ({ ...prev, resume: null }));
    try {
      if (!file.size || file.size > 5 * 1024 * 1024) throw new Error('Upload a nonempty PDF of 5 MB or less.');
      if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')) throw new Error('Please upload a PDF resume.');
      const signature = await file.slice(0,5).text();
      if (signature !== '%PDF-') throw new Error('The selected file is not a valid PDF.');
      if (generation === resumeGeneration.current) setApplicationForm(prev => ({...prev,resume:file}));
    } catch(err) {
      if (generation === resumeGeneration.current) { setApplicationError(err.message); if (resumeInputRef.current) resumeInputRef.current.value = ''; }
    } finally { if (generation === resumeGeneration.current) setResumeReading(false); }
  };

  const submitApplication = async (e) => {
    e.preventDefault();
    if (applicationLock.current || resumeReading) return;
    setApplicationError('');
    const { full_name, email, phone, resume, prc_license_no } = applicationForm;
    const prcRequired = jobRequiresPrc(selectedJob);

    if (!full_name.trim() || !email.trim() || !phone.trim() || !resume) {
      setApplicationError('Please fill in all required fields and attach your resume.');
      showToast('Please fill in all required fields and attach your resume.', true);
      return;
    }

    if (!EMAIL_REGEX.test(email.trim())) {
      setApplicationError('Please provide a valid email address.');
      showToast('Please provide a valid email address.', true);
      return;
    }

    if (!PHONE_REGEX.test(phone.trim())) {
      setApplicationError('Please provide a valid phone number.');
      showToast('Please provide a valid phone number.', true);
      return;
    }

    if (!privacyAccepted) {
      setApplicationError('Please acknowledge the applicant privacy notice.');
      showToast('Please acknowledge the applicant privacy notice.', true);
      return;
    }

    if (prcRequired && !prc_license_no.trim()) {
      setApplicationError('This position requires a PRC License Number. Please provide it.');
      showToast('This position requires a PRC License Number. Please provide it.', true);
      return;
    }

    applicationLock.current = true; setSubmittingApplication(true);
    try {
      const fd = new FormData();
      fd.append('job_id', selectedJob.id);
      fd.append('full_name', full_name.trim());
      fd.append('email', email.trim().toLowerCase());
      fd.append('phone', phone.trim());
      fd.append('cover_letter', applicationForm.cover_letter ? applicationForm.cover_letter.trim() : '');
      if (prc_license_no && prc_license_no.trim()) {
        fd.append('prc_license_no', prc_license_no.trim());
      }
      fd.append('resume', resume);

      const res = await publicApi.post('/jobs/apply', fd, {timeout: 60000});
      if (res.data.success) {
        setApplicationConfirmation({ position: selectedJob.title, reference: res.data?.id || res.data?.applicationId || null });
        showToast('Application received for HR screening.');
        setShowApplyModal(false);
        setApplicationForm({
          full_name: '',
          email: '',
          phone: '',
          cover_letter: '',
          prc_license_no: '',
          resume: null
        });
      } else {
        setApplicationError(res.data.message || res.data.error || 'Failed to submit application.');
        showToast(res.data.message || res.data.error || 'Failed to submit application.', true);
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.error || (err.response ? 'Unable to submit your application.' : 'Submission could not be confirmed. Contact HR before applying again.');
      if ([404,409,410].includes(err.response?.status)) jobsResource.retry();
      setApplicationError(msg);
      showToast(`Submission failed: ${msg}`, true);
    } finally {
      applicationLock.current = false; setSubmittingApplication(false);
    }
  };

  const activeCourse = courseCategories[currentCourseIndex] || courseCategories[0] || null;
  const applyRequiresPrc = jobRequiresPrc(selectedJob);

  const dialogOpen = Boolean(selectedCourseModal || selectedFacility || showAppointmentModal || showApplyModal || showJobDetailsModal || visitConfirmation || applicationConfirmation || mobileMenuOpen);
  const dialogKey = showAppointmentModal ? 'booking' : showApplyModal ? 'apply' : selectedCourseModal ? 'course' : selectedFacility ? 'gallery' : showJobDetailsModal ? 'job' : visitConfirmation ? 'visit-result' : applicationConfirmation ? 'apply-result' : mobileMenuOpen ? 'menu' : '';
  const rootRef = useRef(null), restoreFocusRef = useRef(null);
  const dismissRef = useRef(null);
  dismissRef.current = () => {
    if (bookingLock.current || applicationLock.current) return;
    if (showTimeDropdown) { setShowTimeDropdown(false); rootRef.current?.querySelector('.ap-chrome-time-input')?.focus(); return; }
    if (showAppointmentModal) closeBooking();
    else if (showApplyModal) closeApplication();
    else { setSelectedCourseModal(null); setSelectedFacility(null); setShowJobDetailsModal(false); setVisitConfirmation(null); setApplicationConfirmation(null); setMobileMenuOpen(false); }
  };
  useEffect(() => {
    if (!dialogOpen) return;
    restoreFocusRef.current = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; const previous = restoreFocusRef.current; requestAnimationFrame(() => { if (previous?.isConnected && previous.getClientRects().length) previous.focus(); else rootRef.current?.querySelector('.ap-mobile-toggle')?.focus(); }); };
  }, [dialogOpen]);
  useEffect(() => {
    if (!dialogKey) return;
    const root = rootRef.current;
    const panel = root?.querySelector(dialogKey === 'menu' ? '.ap-mobile-nav' : '.ap-modal-overlay [role="dialog"]');
    if (!panel) return;
    const background = Array.from(root.querySelectorAll(':scope > header, :scope > main, :scope > footer, :scope > .ap-skip-link'));
    background.forEach(el => el.inert = true);
    const frame = requestAnimationFrame(() => panel.focus());
    const keyboard = e => {
      if (e.key === 'Escape') { e.preventDefault(); dismissRef.current?.(); return; }
      if (e.key !== 'Tab') return;
      const nodes = Array.from(panel.querySelectorAll('button,a[href],input,select,textarea,[tabindex="0"]')).filter(el => el.getClientRects().length && el.tabIndex >= 0 && !el.matches(':disabled'));
      if (!nodes.length) { e.preventDefault(); panel.focus(); return; }
      const first = nodes[0], last = nodes[nodes.length-1];
      if (e.shiftKey && (document.activeElement === first || !nodes.includes(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !nodes.includes(document.activeElement))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keyboard);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('keydown', keyboard); background.forEach(el => el.inert = false); };
  }, [dialogKey]);
  useEffect(() => { if (bookingError || applicationError) { const error = rootRef.current?.querySelector('.ap-form-error'); error?.focus(); } }, [bookingError,applicationError]);
  return (
    <div className="ap-landing" ref={rootRef}>
      <a className="ap-skip-link" href="#ap-main-content" onClick={e => { e.preventDefault(); document.getElementById('ap-main-content')?.focus(); }}>Skip to main content</a>
      {/* MODERN FLOATING HEADER */}
      <header className="ap-header">
        <div className="ap-header-container">
          <a href="#home" className="ap-brand" onClick={e => { e.preventDefault(); scrollToSection('home'); }}>
            <div className="ap-brand-icon-wrapper">
              <Stethoscope size={22} />
            </div>
            <span className="ap-brand-name">HCT Academy</span>
          </a>

          <nav className="ap-nav-desktop" aria-label="Main navigation">
            <a
              href="#home"
              className={`ap-nav-link ${activePage === 'home' && activeNav === 'home' ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); scrollToSection('home'); }}
            >
              Home
            </a>
            <a
              href="#about"
              className={`ap-nav-link ${activePage === 'home' && activeNav === 'about' ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); scrollToSection('about'); }}
            >
              About
            </a>
            <a
              href="#courses"
              className={`ap-nav-link ${activePage === 'home' && activeNav === 'courses' ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); scrollToSection('courses'); }}
            >
              Courses
            </a>
            <a
              href="#facilities"
              className={`ap-nav-link ${activePage === 'home' && activeNav === 'facilities' ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); scrollToSection('facilities'); }}
            >
              Facilities
            </a>
            <a
              href="#careers"
              className={`ap-nav-link ${activePage === 'careers' || activeNav === 'careers' ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); navigateToCareers(); }}
            >
              Careers
            </a>
          </nav>

          <div className="ap-header-actions">
            <div className="ap-header-actions-desktop">
              <button className="btn-ap-nav-primary" onClick={() => openBooking()}>Book Visit</button>
              <button className="btn-ap-nav-icon" onClick={onAdminLogin} title="Admin Portal" aria-label="Admin Portal">
                <User size={18} />
              </button>
            </div>
            <button className="ap-mobile-toggle" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu" aria-expanded={mobileMenuOpen} aria-controls="ap-mobile-nav">
              <Menu size={22} />
            </button>
          </div>
        </div>
      </header>

      {/* MOBILE MENU */}
      <div className={`ap-mobile-menu ${mobileMenuOpen ? 'open' : ''}`} onClick={() => setMobileMenuOpen(false)}>
        <nav id="ap-mobile-nav" className="ap-mobile-nav" role="dialog" aria-modal={mobileMenuOpen ? true : undefined} aria-label="Navigation menu" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
          <div className="ap-nav-header">
            <h3 className="ap-mobile-brand">Menu</h3>
            <button className="ap-nav-close" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">
              <X size={22} />
            </button>
          </div>

          <div className="ap-nav-body">
            <div className="ap-nav-list">
              <a href="#home" className={`ap-mobile-nav-link ${activePage === 'home' && activeNav === 'home' ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); scrollToSection('home'); }}>Home</a>
              <a href="#about" className={`ap-mobile-nav-link ${activePage === 'home' && activeNav === 'about' ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); scrollToSection('about'); }}>About</a>
              <a href="#courses" className={`ap-mobile-nav-link ${activePage === 'home' && activeNav === 'courses' ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); scrollToSection('courses'); }}>Courses</a>
              <a href="#facilities" className={`ap-mobile-nav-link ${activePage === 'home' && activeNav === 'facilities' ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); scrollToSection('facilities'); }}>Facilities</a>
              <a href="#careers" className={`ap-mobile-nav-link ${activePage === 'careers' ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); navigateToCareers(); }}>Careers</a>
            </div>
            <div className="ap-nav-divider"></div>
            <div className="ap-nav-actions-mobile">
              <button className="btn-ap-primary-mobile" onClick={() => { openBooking(); setMobileMenuOpen(false); }}>Book Visit</button>
              <button className="btn-ap-outline-mobile" onClick={onAdminLogin} title="Admin Portal">
                <User size={18} /> Admin Portal
              </button>
            </div>
          </div>
        </nav>
      </div>

      <main id="ap-main-content" tabIndex={-1}>
        {/* HOME PAGE */}
        {activePage === 'home' && (
          <>
            {/* HERO SECTION */}
            <section id="home" className="ap-hero-section">
              <div className="ap-hero-grid">
                <div className="ap-hero-text">
                  <span className="ap-hero-badge">
                    <Sparkles size={16} /> {contactInfo.hero_eyebrow}
                  </span>
                  <h1 className="ap-hero-title">
                    <span className="text-white">{contactInfo.hero_line1}</span><br />
                    <span className="text-accent">{contactInfo.hero_line2}</span>
                  </h1>
                  <p className="ap-hero-subtitle">
                    {contactInfo.hero_description}
                  </p>
                  <div className="ap-hero-actions">
                    <button type="button" className="btn-ap-primary-large" onClick={() => openBooking()}>Book an Appointment<ArrowRight size={20}/></button>
                    
                    <button className="btn-ap-secondary-large" onClick={() => scrollToSection('about')}>
                      Learn More <ArrowRight size={20} />
                    </button>
                  </div>
                </div>

                <div className="ap-hero-visual">
                  <div className={`ap-floating-panel ${heroVisible ? '' : 'ap-paused'}`}>
                    <div className="ap-floating-item float-1">
                      <div className="ap-float-icon"><ShieldCheck size={30} /></div>
                      <div>
                        <h2>Campus Visit Management</h2>
                        <p>Visitor requests, registration, and monitored facility access</p>
                      </div>
                    </div>
                    <div className="ap-floating-item float-2">
                      <div className="ap-float-icon"><Users size={30} /></div>
                      <div>
                        <h2>Healthcare-Focused Programs</h2>
                        <p>Life-support training and continuing professional education</p>
                      </div>
                    </div>
                    <div className="ap-floating-item float-3">
                      <div className="ap-float-icon"><GraduationCap size={30} /></div>
                      <div>
                        <h2>Simulation-Based Learning</h2>
                        <p>Skills-focused instruction and practical training facilities</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ABOUT */}
            <section id="about" className="ap-section ap-bg-white">
              <div className="ap-container">
                <div className="ap-section-header">
                  <span className="ap-tag">Why HCT Academy</span>
                  <h2>{contactInfo.about_title}</h2>
                  <p>{contactInfo.about_description}</p>
                </div>
                <div className="ap-features-grid">
                  <div className="ap-feature-card stagger-1">
                    <div className="ap-feature-icon"><Award size={24} /></div>
                    <h3>Healthcare Training Programs</h3>
                    <p>Life support, continuing professional development, enhancement courses, and related learning pathways.</p>
                  </div>
                  <div className="ap-feature-card stagger-2">
                    <div className="ap-feature-icon"><Users size={24} /></div>
                    <h3>Professional Development</h3>
                    <p>Learning options for nurses, healthcare practitioners, and organizations seeking skills development.</p>
                  </div>
                  <div className="ap-feature-card stagger-3">
                    <div className="ap-feature-icon"><Building2 size={24} /></div>
                    <h3>Modern Facilities</h3>
                    <p>Simulation-based and practical learning, including healthcare training laboratories and educational technology.</p>
                  </div>
                </div>
              </div>
            </section>

            {/* COURSES DIRECTORY */}
            <section id="courses" className="ap-section ap-bg-gray">
              <div className="ap-container">
                <div className="ap-section-header">
                  <span className="ap-tag">Educational Programs</span>
                  <h2>Clinical Education & Certification</h2>
                  <p>Explore accredited clinical certifications, life support programs, and continuing professional development modules.</p>
                </div>

                <ResourceNotice status={landing.status} loading="Loading published programs…" error="Published information could not be refreshed. Reference information is shown." onRetry={landing.retry}/>
                <div className="ap-course-track-tabs" role="group" aria-label="Training programs">
                  {courseCategories.map((category, index) => (
                    <button key={index} type="button" aria-pressed={currentCourseIndex === index} className={`ap-course-track-tab ${currentCourseIndex === index ? 'active' : ''}`} onClick={() => setCurrentCourseIndex(index)}>{category.title}</button>
                  ))}
                </div>
                {courseCategories.length > 0 && activeCourse && (
                  <div className="ap-clean-showcase-wrap">
                    <button className="ap-arrow-ctrl prev" onClick={prevCourse} aria-label="Previous Program">
                      <ChevronLeft size={22} />
                    </button>

                    <div className="ap-clean-course-card">
                      <div className="ap-clean-card-meta">
                        <span className="ap-clean-card-badge">{activeCourse.badge || 'Training Program'}</span>
                        <span className="ap-clean-card-count">{(activeCourse.courses || []).length} Courses / Modules</span>
                      </div>

                      <div className="ap-clean-card-body">
                        <h3 className="ap-clean-card-title">{activeCourse.title}</h3>
                        <p className="ap-clean-card-sub">{activeCourse.subtitle}</p>
                        <p className="ap-clean-card-desc">{activeCourse.description}</p>
                      </div>

                      <div className="ap-clean-card-footer">
                        <button
                          type="button"
                          className="btn-ap-clean-curriculum"
                          onClick={() => setSelectedCourseModal(activeCourse)}
                        >
                          View Course Modules
                        </button>
                      </div>
                    </div>

                    <button className="ap-arrow-ctrl next" onClick={nextCourse} aria-label="Next Program">
                      <ChevronRight size={22} />
                    </button>
                  </div>
                )}

                {landing.status === 'ready' && courseCategories.length === 0 && <p className="ap-content-empty">No training programs are currently published.</p>}
                {courseCategories.length > 1 && (
                  <div className="ap-carousel-dots">
                    {courseCategories.map((_, idx) => (
                      <button
                        key={idx}
                        className={`ap-dot ${idx === currentCourseIndex ? 'active' : ''}`}
                        onClick={() => setCurrentCourseIndex(idx)}
                        aria-label={`Program ${idx + 1}`} aria-pressed={idx === currentCourseIndex}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* FACILITIES */}
            <section id="facilities" className="ap-section ap-bg-white">
              <div className="ap-container">
                <div className="ap-section-header">
                  <span className="ap-tag">Campus</span>
                  <h2>World-Class Facilities</h2>
                  <p>Explore our modern learning environments specifically designed for hands-on healthcare education.</p>
                </div>

                <ResourceNotice status={landing.status} loading="Loading facility information…" error="Facility information could not be loaded." onRetry={landing.retry}/>
                {landing.status === 'ready' && facilities.length === 0 && <p className="ap-content-empty">No facilities are currently published.</p>}
                <div className="ap-facilities-grid">
                  {facilities.map((fac, idx) => {
                    const hasImages = Array.isArray(fac.images) && fac.images.length > 0;
                    const thumbnailSrc = fac.thumbnail || (hasImages ? fac.images[0] : '');
                    const totalCount = hasImages ? fac.images.length : 0;

                    return (
                      <div key={idx} className={`ap-facility-card stagger-${idx + 1}`} role="button" tabIndex={0} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedFacility(fac); } }} onClick={() => setSelectedFacility(fac)}>
                        <div className="ap-facility-img-wrapper">
                          {landing.status !== 'ready' && !thumbnailSrc ? <div className="ap-facility-placeholder">{landing.status === 'loading' ? 'Loading photos…' : 'Gallery unavailable'}</div> : <FacilityImage src={thumbnailSrc} alt={fac.name} className="ap-facility-img"/>}
                          <div className="ap-facility-overlay">
                            <Camera size={26} color="white" />
                            <span>{totalCount > 0 ? `View ${totalCount} Photo${totalCount === 1 ? '' : 's'}` : 'View Gallery'}</span>
                          </div>
                        </div>
                        <div className="ap-facility-name">
                          <span>{fac.name}</span>{fac.description && <small>{fac.description}</small>}<small className="ap-gallery-action">View gallery <ArrowRight size={14}/></small>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* TRAINING AND ADMISSIONS FAQ */}
            <section className="ap-section ap-bg-white ap-training-faq" aria-labelledby="ap-training-faq-title">
              <div className="ap-container ap-training-faq-layout">
                <div className="ap-training-faq-intro">
                  <span className="ap-tag">Training &amp; Admissions</span>
                  <h2 id="ap-training-faq-title">Frequently Asked Questions</h2>
                  <p>Find helpful information about choosing a course, preparing for enrollment, and continuing your professional development at HCT Academy.</p>
                  <button type="button" className="ap-training-faq-contact" onClick={() => scrollToSection('contact')}>
                    <Mail size={17} aria-hidden="true" /> Contact Admissions <ArrowRight size={17} aria-hidden="true" />
                  </button>
                </div>
                <div className="ap-training-faq-list">
                  <details className="ap-training-faq-item">
                    <summary><span>What training programs are available?</span><Plus size={19} aria-hidden="true" /></summary>
                    <div className="ap-training-faq-answer">
                      <p>Explore the Courses section for the academy's current published programs and their individual course modules.</p>
                      <button type="button" className="ap-training-faq-link" onClick={() => scrollToSection('courses')}>Explore courses <ArrowRight size={15} aria-hidden="true" /></button>
                    </div>
                  </details>
                  <details className="ap-training-faq-item">
                    <summary><span>How can I enroll in a training program?</span><Plus size={19} aria-hidden="true" /></summary>
                    <div className="ap-training-faq-answer"><p>Contact the admissions team for enrollment instructions, eligibility requirements, and the documents needed for your chosen program.</p></div>
                  </details>
                  <details className="ap-training-faq-item">
                    <summary><span>Where can I inquire about course fees and schedules?</span><Plus size={19} aria-hidden="true" /></summary>
                    <div className="ap-training-faq-answer"><p>Get in touch with admissions to confirm current training schedules, course fees, and available slots before making arrangements.</p></div>
                  </details>
                  <details className="ap-training-faq-item">
                    <summary><span>Do courses have specific qualifications or prerequisites?</span><Plus size={19} aria-hidden="true" /></summary>
                    <div className="ap-training-faq-answer"><p>Requirements may depend on the program. Ask admissions to confirm any professional qualifications, prerequisites, or certification requirements before enrolling.</p></div>
                  </details>
                </div>
              </div>
            </section>

            {/* CONTACT SECTION */}
            <section id="contact" className="ap-section ap-bg-gray">
              <div className="ap-container">
                <div className="ap-section-header">
                  <span className="ap-tag">Contact</span>
                  <h2>Get in Touch</h2>
                  <p>Have questions about training schedules or admissions? Reach out to our team directly.</p>
                </div>

                <ResourceNotice status={landing.status} loading="Loading contact details…" error="Published contact details could not be refreshed. Please confirm reference information before visiting." onRetry={landing.retry}/>
                <div className="ap-modern-contact-grid">
                  <div className="ap-modern-contact-card">
                    <div className="ap-card-icon-bubble"><MapPin size={20} /></div>
                    <h3 className="ap-card-contact-title">Campus Location</h3>
                    <p className="ap-card-contact-desc">
                      {contactInfo.address || 'Address not configured in CMS.'}
                    </p>
                    {contactInfo.address && (
                      <a
                        href={`https://maps.google.com/?q=${encodeURIComponent(contactInfo.address)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ap-card-action-link"
                      >
                        <span>Get directions</span> <ExternalLink size={13} />
                      </a>
                    )}
                  </div>

                  <div className="ap-modern-contact-card">
                    <div className="ap-card-icon-bubble"><Phone size={20} /></div>
                    <h3 className="ap-card-contact-title">Contact Number</h3>
                    <p className="ap-card-contact-desc">
                      {contactInfo.phone_secondary || 'Contact number not set'}
                    </p>
                    {contactInfo.phone_secondary && (
                      <a
                        href={`tel:${contactInfo.phone_secondary.replace(/[^0-9+]/g, '')}`}
                        className="ap-card-action-link"
                      >
                        <span>Call mobile</span> <ArrowRight size={13} />
                      </a>
                    )}
                  </div>

                  <div className="ap-modern-contact-card">
                    <div className="ap-card-icon-bubble"><Mail size={20} /></div>
                    <h3 className="ap-card-contact-title">Admissions Email</h3>
                    <p className="ap-card-contact-desc">
                      {contactInfo.email_admissions || 'Email not set'}
                    </p>
                    {EMAIL_REGEX.test(contactInfo.email_admissions) && (
                      <a
                        href={`mailto:${contactInfo.email_admissions}`}
                        className="ap-card-action-link"
                      >
                        <span>Send message</span> <ArrowRight size={13} />
                      </a>
                    )}
                  </div>

                  <div className="ap-modern-contact-card">
                    <div className="ap-card-icon-bubble"><Clock size={20} /></div>
                    <h3 className="ap-card-contact-title">Hours</h3>
                    <p className="ap-card-contact-desc">
                      {contactInfo.hours_weekday}<br />
                      {contactInfo.hours_weekend}<br />
                      {contactInfo.hours_sunday}
                    </p>
                    <span className="ap-hours-subtext">Posted admissions hours · Philippine Time. Contact admissions to confirm holiday or special closures.</span>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {/* CAREERS — compact public recruitment directory */}
        {activePage === 'careers' && (
          <div className="ap-careers-redesign ap-careers-compact">
            <section className="ap-careers-banner" aria-labelledby="ap-careers-title">
              <div className="ap-container ap-careers-banner-grid">
                <div className="ap-careers-banner-copy">
                  <span className="ap-careers-kicker"><Briefcase size={15} aria-hidden="true"/> CAREERS AT HCT ACADEMY</span>
                  <h1 id="ap-careers-title">Build your career at HCT Academy</h1>
                  <p>Explore opportunities in healthcare education, clinical training, administration, and support services.</p>
                </div>
                <button type="button" className="ap-careers-explore" onClick={() => document.getElementById('ap-open-positions')?.scrollIntoView({behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'start'})}>
                  View open positions <ArrowRight size={17} aria-hidden="true"/>
                </button>
              </div>
            </section>

            <section id="ap-open-positions" className="ap-careers-main-section" aria-labelledby="ap-open-positions-title">
              <div className="ap-container">
                <div className="ap-careers-section-heading">
                  <div>
                    <h2 id="ap-open-positions-title">Open Positions</h2>
                    <p>Find a role that matches your skills and experience.</p>
                  </div>
                  <span className="ap-careers-count" role="status"><Briefcase size={16} aria-hidden="true"/>{jobsResource.status === 'ready' ? `${filteredJobs.length} ${filteredJobs.length === 1 ? 'position' : 'positions'}${filteredJobs.length !== jobs.length ? ` of ${jobs.length}` : ''}` : jobsResource.status === 'loading' ? 'Loading…' : 'Unavailable'}</span>
                  <button type="button" className="ap-careers-clear" disabled={jobsResource.status === 'loading'} onClick={jobsResource.retry}>Refresh</button>
                </div>
                <div className="ap-careers-toolbar">
                  <label className="ap-careers-filter-label">
                    <span>Search positions</span>
                    <span className="ap-careers-search">
                      <Search size={18} aria-hidden="true"/>
                      <input aria-label="Search job postings" type="search" placeholder="Job title, skills, or location" value={jobSearchTerm} onChange={e => setJobSearchTerm(e.target.value)}/>
                    </span>
                  </label>
                  <label className="ap-careers-filter-label"><span>Department</span><select aria-label="Filter by department" value={jobDepartmentFilter} onChange={e => setJobDepartmentFilter(e.target.value)}>{uniqueDepartments.map(dept => <option key={dept} value={dept}>{dept}</option>)}</select></label>
                  {(jobSearchTerm || jobDepartmentFilter !== 'All') && <button type="button" className="ap-careers-clear" onClick={() => {setJobSearchTerm('');setJobDepartmentFilter('All');}}>Clear filters</button>}
                </div>
                <div className="ap-careers-list">
                  {jobsResource.status === 'loading' ? <div className="ap-job-skeleton" role="status"><span>Loading open positions…</span>{[1,2].map(i => <div className="ap-skeleton-card" key={i}><i/><i/><i/></div>)}</div> : jobsResource.status === 'error' ? <ResourceNotice status="error" error="Unable to load job postings. Please check your connection." onRetry={jobsResource.retry}/> : filteredJobs.length === 0 ? (
                    <div className="ap-careers-no-results"><Briefcase size={28} aria-hidden="true"/><h3>{jobs.length ? 'No matching positions' : 'No open positions'}</h3><p>{jobs.length ? 'Try another search or department.' : 'There are no published openings at the moment.'}</p>{jobs.length > 0 && <button type="button" onClick={() => {setJobSearchTerm('');setJobDepartmentFilter('All');}}>Clear filters</button>}</div>
                  ) : filteredJobs.map(job => (
                    <article key={job.id} className="ap-careers-position">
                      <div className="ap-careers-position-content">
                        <div className="ap-careers-position-top"><span className="ap-careers-department">{job.department || 'General'}</span></div>
                        <h3>{job.title}</h3>
                        <div className="ap-careers-position-meta">
                          <span><Briefcase size={15} aria-hidden="true"/>{job.employment_type || 'Not specified'}</span>
                          {(job.location_type || job.location) && <span><MapPin size={15} aria-hidden="true"/>{[job.location_type, job.location].filter(Boolean).join(' · ')}</span>}
                          {jobRequiresPrc(job) && <span><ShieldCheck size={15} aria-hidden="true"/>PRC required</span>}
                        </div>
                        {job.description && <p className="ap-careers-position-description">{job.description.length > 190 ? `${job.description.slice(0,190).trim()}…` : job.description}</p>}
                        {job.requirements && <div className="ap-careers-qualification"><strong>Key qualifications</strong><span>{job.requirements.length > 125 ? `${job.requirements.slice(0,125).trim()}…` : job.requirements}</span></div>}
                      </div>
                      <div className="ap-careers-position-aside">
                        <div className="ap-careers-salary"><small>Monthly salary</small><strong>{salaryText(job)}</strong></div>
                        <div className="ap-careers-card-actions">
                          <button type="button" className="ap-careers-details-btn" onClick={() => {setSelectedJobDetails(job);setShowJobDetailsModal(true);}}>View details</button>
                          <button type="button" className="ap-careers-apply-btn" onClick={() => openApplyModal(job)}>Apply now <ArrowRight size={16} aria-hidden="true"/></button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                <section className="ap-careers-process" aria-labelledby="ap-careers-process-title">
                  <div className="ap-careers-process-heading"><h2 id="ap-careers-process-title">Application Process</h2><p>What to expect after applying.</p></div>
                  <ol className="ap-careers-process-grid">
                    {[['01','Submit application','Complete the form and attach your resume.'],['02','HR screening','HR reviews your qualifications.'],['03','Interview','Shortlisted candidates are contacted.'],['04','Hiring decision','HR records the application outcome.']].map(([number,title,desc]) => <li className="ap-careers-process-item" key={number}><span aria-hidden="true">{number}</span><div><strong>{title}</strong><p>{desc}</p></div></li>)}
                  </ol>
                  <p className="ap-careers-process-note"><AlertCircle size={16} aria-hidden="true"/> Submission does not guarantee an interview or job offer. Please keep your contact information accurate.</p>
                </section>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* FOOTER */}
      <footer className="ap-footer">
        <div className="ap-footer-grid">
          <div className="ap-footer-brand">
            <div className="ap-footer-logo">
              <Stethoscope size={28} />
              <h3>HCT Academy</h3>
            </div>
            <p>Healthcare education, simulation-based training, and professional skills development.</p>
          </div>
          <div className="ap-footer-links">
            <h3>Quick Links</h3>
            <a href="#home" onClick={(e) => { e.preventDefault(); scrollToSection('home'); }}>Home</a>
            <a href="#about" onClick={(e) => { e.preventDefault(); scrollToSection('about'); }}>About</a>
            <a href="#courses" onClick={(e) => { e.preventDefault(); scrollToSection('courses'); }}>Courses</a>
            <a href="#facilities" onClick={(e) => { e.preventDefault(); scrollToSection('facilities'); }}>Facilities</a>
          </div>
          <div className="ap-footer-links">
            <h3>Portal & Info</h3>
            <a href="#book" onClick={(e) => { e.preventDefault(); openBooking(); }}>Book Appointment</a>
            <a href="#careers" onClick={(e) => { e.preventDefault(); navigateToCareers(); }}>Careers</a>
            <a href="/privacy">Privacy Policy &amp; Terms</a>
          </div>
          <div className="ap-footer-contact">
            <h3>Connect With Us</h3>
            <p><Mail size={15} /> {contactInfo.email_admissions || 'Email not listed'}</p>
            <p><Phone size={15} /> {contactInfo.phone_secondary || 'Phone not listed'}</p>
          </div>
        </div>
        <div className="ap-footer-bottom">
          <p>© {new Date().getFullYear()} HCT Academy. All rights reserved.</p>
          <a href="/privacy" style={{ color: '#94A3B8', textDecoration: 'underline', marginTop: '10px', display: 'inline-block' }}>
            Privacy Policy & Terms
          </a>
        </div>
      </footer>

      {/* COURSE SUB-COURSES MODAL */}
      {selectedCourseModal && (
        <div className="ap-modal-overlay" onClick={() => setSelectedCourseModal(null)}>
          <div className="ap-modal-content" role="dialog" aria-modal="true" aria-label="Course modules" tabIndex={-1} onClick={e => e.stopPropagation()}>
            <div className="ap-modal-header">
              <div>
                <h2>{selectedCourseModal.title}</h2>
                <span className="ap-modal-badge">{selectedCourseModal.badge || 'Course Modules'}</span>
              </div>
              <button className="ap-btn-close" onClick={() => setSelectedCourseModal(null)} aria-label="Close modal">
                <X size={20} />
              </button>
            </div>
            <p className="ap-time-modal-subtitle">{selectedCourseModal.description}</p>

            <div className="ap-modal-section-title">Course Modules:</div>
            <div className="ap-subcourses-list">
              {(selectedCourseModal.courses || []).map((course, i) => (
                <div key={i} className="ap-subcourse-item">
                  <div className="ap-subcourse-item-left">
                    <BookOpen size={16} className="ap-subcourse-icon" />
                    <span>{course}</span>
                  </div>

                </div>
              ))}
            </div>
            <div className="ap-modal-footer" style={{ marginTop: '2rem' }}>
              <button type="button" className="btn-ap-primary" onClick={() => { setSelectedCourseModal(null); openBooking(); }}>
                Inquire & Book Visit
              </button>
              <button type="button" className="btn-ap-cancel" onClick={() => setSelectedCourseModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* APPOINTMENT BOOKING MODAL */}
      {showAppointmentModal && (
        <div className="ap-modal-overlay" onClick={closeBooking}>
          <div className="ap-modal-content ap-booking-modal" role="dialog" aria-modal="true" aria-labelledby="ap-booking-title" tabIndex={-1} onClick={e => e.stopPropagation()}>
            <div className="ap-modal-header ap-booking-modal-header">
              <div className="ap-booking-heading"><div><h2 id="ap-booking-title">Book an Appointment</h2><p>Provide your details and preferred visit schedule.</p></div></div>
              <button className="ap-btn-close" onClick={closeBooking} disabled={isSubmitting} aria-label="Close modal">
                <X size={20} />
              </button>
            </div>
            <div className="ap-booking-notice"><ShieldCheck size={17}/><span>Your preferred schedule is subject to approval.</span></div>
            {bookingError && <div className="ap-form-error" role="alert" tabIndex={-1}><AlertCircle size={16}/>{bookingError}</div>}
            <form className="ap-form" onSubmit={handleSubmit} aria-busy={isSubmitting}>
               <fieldset className="ap-form-fields" disabled={isSubmitting}>
              <div className="ap-booking-section-heading"><strong>Visitor details</strong></div>
              <div className="ap-form-row">
                <div className="ap-form-group">
                  <label htmlFor="ap-visit-name">Full Name <span className="text-danger">*</span></label>
                  <input type="text" autoComplete="name" id="ap-visit-name" name="name" placeholder="e.g. Juan Dela Cruz" value={formData.name} onChange={handleChange} required />
                </div>
                <div className="ap-form-group">
                  <label htmlFor="ap-visit-email">Email Address <span className="text-danger">*</span></label>
                  <input type="email" autoComplete="email" id="ap-visit-email" name="email" placeholder="e.g. juan@example.com" value={formData.email} onChange={handleChange} required />
                </div>
              </div>
              <div className="ap-form-row">
                <div className="ap-form-group">
                  <label htmlFor="ap-visit-phone">Phone Number <span className="text-danger">*</span></label>
                  <input type="tel" autoComplete="tel" id="ap-visit-phone" name="phone" placeholder="e.g. +63 912 345 6789" value={formData.phone} onChange={handleChange} required />
                </div>
                <div className="ap-form-group">
                  <label htmlFor="ap-visit-message">Reason for Visit <span className="text-danger">*</span></label>
                  <select
                    id="ap-visit-message" name="message"
                    value={formData.message}
                    onChange={e => {
                      handleChange(e);
                      setBookingError('');
                      if (e.target.value !== OTHER_VISIT_REASON) setCustomVisitReason('');
                    }}
                    required
                  >
                    <option value="">{reasonsResource.status === 'loading' ? 'Loading reasons…' : 'Select a reason…'}</option>
                    {visitReasons.filter(r => r && r.reason_text && r.reason_text.trim().toLowerCase() !== 'other (please specify)').map(r => (
                      <option key={r.id} value={r.reason_text}>{r.reason_text}</option>
                    ))}
                    <option value={OTHER_VISIT_REASON}>Other (Please Specify)</option>
                  </select>
                  <ResourceNotice status={reasonsResource.status} loading="Loading visit reasons…" error="Visit reasons could not be loaded. You may specify another purpose." onRetry={reasonsResource.retry}/>
                </div>
              </div>

              {formData.message === OTHER_VISIT_REASON && (
                <div className="ap-custom-visit-reason">
                  <label htmlFor="ap-custom-visit-reason">Specify Your Reason <span className="text-danger">*</span></label>
                  <textarea
                    id="ap-custom-visit-reason"
                    rows="3"
                    value={customVisitReason}
                    onChange={e => { setCustomVisitReason(e.target.value); setBookingError(''); }}
                    placeholder="Briefly describe the purpose of your visit..."
                    maxLength={MAX_CUSTOM_REASON_LENGTH}
                    aria-describedby="ap-custom-visit-reason-hint"
                    required
                  />
                  <div className="ap-custom-visit-reason-footer" id="ap-custom-visit-reason-hint">
                    <span>5–200 characters. Provide a clear, brief description.</span>
                    <span>{customVisitReason.length}/{MAX_CUSTOM_REASON_LENGTH}</span>
                  </div>
                </div>
              )}

              <div className="ap-booking-section-heading"><strong>Preferred schedule</strong></div>
              <div className="ap-form-row">
                <div className="ap-form-group">
                  <label htmlFor="ap-visit-date">Preferred Date <span className="text-danger">*</span></label>
                  <input
                    type="date"
                    id="ap-visit-date" name="date"
                    value={formData.date}
                    onChange={handleChange}
                    min={bookingNow.date}
                    required
                  />
                </div>

                <div className="ap-form-group" ref={timePickerRef}>
                  <label htmlFor="ap-visit-time">Preferred Time <span className="text-danger">*</span></label>
                  <div className="ap-chrome-time-wrapper">
                    <button type="button" id="ap-visit-time" aria-expanded={showTimeDropdown} aria-label="Choose visit time" disabled={!slotReady || !times.length || isSubmitting}
                      className={`ap-chrome-time-input ${showTimeDropdown ? 'focused' : ''} ${!slotReady || !times.length ? 'disabled' : ''}`}
                      onClick={openTimePicker}>
                      <span className="ap-chrome-time-display">
                        {formData.time || showTimeDropdown ? (
                          <>
                            <span className="ap-time-active-chunk">{showTimeDropdown ? `${selectedHour}:${selectedMinute} ${selectedPeriod}` : formatVisitTime(formData.time)}</span>
                          </>
                        ) : (
                          <span className="ap-time-placeholder">-- : --  --</span>
                        )}
                      </span>
                      <Clock size={18} className="ap-chrome-clock-icon" />
                    </button>

                    {showTimeDropdown && slotReady && times.length > 0 && (
                      <div className="ap-chrome-time-dropdown-popover" role="group" aria-label="Select hour, minute and AM or PM">
                        <div className="ap-time-picker-header"><strong>Choose preferred time</strong><span>Philippine Time (PHT)</span></div>
                        <div className="ap-time-picker-columns">
                        <div className="ap-time-col"><span className="ap-time-column-label">Hour</span>
                          {['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((h) => (
                            <button
                              key={h}
                              type="button"
                              className={`ap-time-item ${selectedHour === h ? 'selected' : ''}`}
                              disabled={!times.some(t => t.slice(0,2) === time24(h,'00',selectedPeriod).slice(0,2))} aria-pressed={selectedHour === h} onClick={() => handleHourClick(h)}
                            >
                              {h}
                            </button>
                          ))}
                        </div>

                        <div className="ap-time-col"><span className="ap-time-column-label">Minute</span>
                          {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')).map((m) => (
                            <button
                              key={m}
                              type="button"
                              className={`ap-time-item ${selectedMinute === m ? 'selected' : ''}`}
                              disabled={!timeSet.has(time24(selectedHour,m,selectedPeriod))} aria-pressed={selectedMinute === m} onClick={() => handleMinuteClick(m)}
                            >
                              {m}
                            </button>
                          ))}
                        </div>

                        <div className="ap-time-col period-col"><span className="ap-time-column-label">Period</span>
                          {['AM', 'PM'].map((p) => (
                            <button
                              key={p}
                              type="button"
                              className={`ap-time-item ${selectedPeriod === p ? 'selected' : ''}`}
                              disabled={!times.some(t => (Number(t.slice(0,2)) >= 12) === (p === 'PM'))} aria-pressed={selectedPeriod === p} onClick={() => handlePeriodClick(p)}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                        </div>
                        <button type="button" className="ap-time-picker-done" disabled={!timeSet.has(time24(selectedHour, selectedMinute, selectedPeriod))} onClick={() => { setFormData(prev => ({...prev,time:time24(selectedHour,selectedMinute,selectedPeriod)})); setShowTimeDropdown(false); }}>Done <Check size={15}/></button>
                      </div>
                    )}
                  </div>
                  {formData.date && !validDate && <p className="ap-slot-warning" role="status">{weekdayOf(formData.date) === 0 ? 'Sunday appointments are unavailable.' : 'Choose a valid current or future date.'}</p>}
                  {formData.date && validDate && <ResourceNotice status={slotsResource.status} loading="Checking available times…" error="Availability could not be verified." onRetry={slotsResource.retry}/>}
                  {slotReady && !times.length && <p className="ap-slot-warning" role="status">No available time remains for this date.</p>}
                  {slotReady && times.length > 0 && <span className="ap-input-hint">Availability verified against approved appointments. Final approval is required.</span>}
                  <span className="ap-input-hint">Booking hours: Monday–Friday 8:00 AM–4:59 PM; Saturday 8:00–11:59 AM. No Sunday bookings.</span>
                </div>
              </div>

              <div className="ap-booking-section-heading"><strong>Additional visitors <em>Optional</em></strong></div>
              <div className="ap-checkbox-field">
                <label>
                  <input
                    type="checkbox"
                    checked={isMultipleVisitors}
                    onChange={handleCompanionCheckboxToggle}
                  />
                  I will be accompanied by other visitors
                </label>
              </div>

              {isMultipleVisitors && (
                <div className="ap-companions-box">
                  <div className="ap-companions-header">
                    <div>
                      <h4 className="ap-companions-title">Accompanying Visitors Clearance</h4>
                      <p className="ap-companions-subtitle">
                        Enter up to 5 companions manually, or upload a CSV for 6–50 companions. Export the template as CSV UTF-8.
                      </p>
                    </div>
                    <div className="ap-companions-actions">
                      <button
                        type="button"
                        className="btn-ap-companion-action"
                        onClick={downloadCompanionTemplate}
                        title="Download CSV Template"
                      >
                        <Download size={14} /> Template
                      </button>
                      <button type="button" className="btn-ap-companion-action upload" onClick={() => csvInputRef.current?.click()} disabled={csvReading}><Upload size={14}/> {csvReading ? 'Checking CSV…' : 'Upload CSV'}</button>
                      <input type="file" ref={csvInputRef} accept=".csv" onChange={handleCompanionCSVUpload} hidden />
                    </div>
                  </div>

                  {companionCSV ? (
                    <div className="ap-csv-summary" role="status">
                      <FileText size={22} />
                      <div className="ap-csv-summary-info">
                        <strong>{companionCSV.name}</strong>
                        <span>{csvCompanionCount} companion names · CSV ready to submit</span>
                      </div>
                      <button type="button" className="ap-csv-remove" onClick={() => {
                         csvGeneration.current++; setCsvReading(false); setCsvNames([]);
                        setCompanionCSV(null);
                        setCsvCompanionCount(0);
                        setAdditionalVisitors([{ name: '' }]);
                      }} aria-label="Remove companion CSV">Remove</button>
                    </div>
                  ) : (
                    <>
                      <div className="ap-companions-list">
                        {additionalVisitors.map((v, idx) => (
                          <div key={idx} className="ap-companion-row">
                            <span className="ap-companion-index">{idx + 1}</span>
                            <input type="text" placeholder="Companion Full Name (e.g. Maria Santos)"
                              aria-label={`Companion ${idx + 1} full name`} maxLength={100} value={v.name} onChange={e => updateVisitorField(idx, 'name', e.target.value)} required />
                            {additionalVisitors.length > 1 && (
                              <button type="button" className="btn-ap-companion-delete"
                                onClick={() => removeVisitorRow(idx)} title="Remove Companion" aria-label="Remove Companion">
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      {additionalVisitors.length < 5 && (
                        <button type="button" className="btn-ap-add-companion" onClick={addVisitorRow}>
                          <Plus size={15} /> Add Companion ({additionalVisitors.length}/5)
                        </button>
                      )}
                      {additionalVisitors.length >= 5 && (
                        <div className="ap-companion-limit-notice"><AlertCircle size={16} className="limit-icon" />
                          <span>Maximum of 5 manual companions. For 6–50 companions, upload a CSV file.</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <p className="ap-form-privacy-note">Your details are used to process this visit request and security registration. <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy and data handling policy</a>.</p>
              </fieldset>
              <div className="ap-modal-footer">
                <button type="button" className="btn-ap-cancel" onClick={closeBooking} disabled={isSubmitting}>Cancel</button>
                <button type="submit" className="btn-ap-primary" disabled={isSubmitting || csvReading || showTimeDropdown || !slotReady || !timeSet.has(formData.time)}>
                  {isSubmitting ? 'Submitting Request...' : 'Submit Visit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* JOB DETAILS MODAL - FORMAL DESIGN */}
      {showJobDetailsModal && selectedJobDetails && (
        <div className="ap-modal-overlay" onClick={() => setShowJobDetailsModal(false)}>
          <div className="ap-job-modal-content" role="dialog" aria-modal="true" aria-label="Job details" tabIndex={-1} onClick={e => e.stopPropagation()}>
            <div className="ap-job-modal-header-formal">
              <div className="ap-job-header-text">
                <h2>{selectedJobDetails.title}</h2>
                <div className="ap-job-meta-light">
                  <span><Building2 size={15} /> {selectedJobDetails.department || 'General'}</span>
                  <span><Clock size={15} /> {selectedJobDetails.employment_type}</span>
                  {jobRequiresPrc(selectedJobDetails) && (
                    <span className="ap-job-prc-badge">
                      <ShieldCheck size={15} /> PRC Required
                    </span>
                  )}
                </div>
              </div>
              <button className="ap-btn-close" onClick={() => setShowJobDetailsModal(false)} aria-label="Close modal">
                <X size={20} />
              </button>
            </div>

            <div className="ap-job-modal-body">
              <div className="ap-job-stats-grid">
                <div className="ap-stat-box">
                  <span className="ap-stat-label">Work Arrangement</span>
                  <span className="ap-stat-val"><MapPin size={16} /> {selectedJobDetails.location_type || 'Not specified'}</span>
                </div>
                {selectedJobDetails.location && (
                  <div className="ap-stat-box">
                    <span className="ap-stat-label">Campus</span>
                    <span className="ap-stat-val"><Building2 size={16} /> {selectedJobDetails.location}</span>
                  </div>
                )}
                <div className="ap-stat-box">
                  <span className="ap-stat-label">Monthly Salary</span>
                  <span className="ap-stat-val">
                    <DollarSign size={16} />
                    {salaryText(selectedJobDetails)}
                  </span>
                </div>
              </div>

              {jobRequiresPrc(selectedJobDetails) && (
                <div className="ap-job-prc-inline-notice">
                  <ShieldCheck size={18} />
                  <span>
                    <strong>Notice:</strong> This position requires a valid PRC License. You will be asked to provide your PRC License Number during the application process.
                  </span>
                </div>
              )}

              <div className="ap-job-section">
                <h4>Role Description</h4>
                <p>{selectedJobDetails.description}</p>
              </div>

              {selectedJobDetails.requirements && (
                <div className="ap-job-section">
                  <h4>Requirements & Qualifications</h4>
                  <p>{selectedJobDetails.requirements}</p>
                </div>
              )}
            </div>

            <div className="ap-job-modal-footer">
              <button type="button" className="btn-ap-cancel" onClick={() => setShowJobDetailsModal(false)}>Close</button>
              <button type="button" className="btn-ap-primary" onClick={() => { setShowJobDetailsModal(false); openApplyModal(selectedJobDetails); }}>
                <FileText size={16} /> Apply for this Position
              </button>
            </div>
          </div>
        </div>
      )}

      {/* JOB APPLICATION FORM MODAL - TOR REMOVED */}
      {showApplyModal && selectedJob && (
        <div className="ap-modal-overlay" onClick={closeApplication}>
          <div className="ap-modal-content" role="dialog" aria-modal="true" aria-label="Job application" tabIndex={-1} onClick={e => e.stopPropagation()}>
            <div className="ap-modal-header">
              <div>
                <h2>Apply: {selectedJob.title}</h2>
                <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: '#64748B' }}>Please fill out the form below.</p>
              </div>
              <button className="ap-btn-close" onClick={closeApplication} disabled={submittingApplication} aria-label="Close modal">
                <X size={20} />
              </button>
            </div>
            {applicationError && <div className="ap-form-error" role="alert" tabIndex={-1}><AlertCircle size={16}/>{applicationError}</div>}
            <form onSubmit={submitApplication} className="ap-form" aria-busy={submittingApplication}>
              <fieldset className="ap-form-fields" disabled={submittingApplication}>
              <div className="ap-form-group">
                <label htmlFor="ap-application-full_name">Full Name <span className="text-danger">*</span></label>
                <input type="text" autoComplete="name" id="ap-application-full_name" name="full_name" value={applicationForm.full_name} onChange={handleApplicationChange} placeholder="e.g. Maria Santos" required />
              </div>

              <div className="ap-form-row">
                <div className="ap-form-group">
                  <label htmlFor="ap-application-email">Email Address <span className="text-danger">*</span></label>
                  <input type="email" autoComplete="email" id="ap-application-email" name="email" value={applicationForm.email} onChange={handleApplicationChange} placeholder="e.g. maria@email.com" required />
                </div>
                <div className="ap-form-group">
                  <label htmlFor="ap-application-phone">Phone Number <span className="text-danger">*</span></label>
                  <input type="tel" autoComplete="tel" id="ap-application-phone" name="phone" value={applicationForm.phone} onChange={handleApplicationChange} placeholder="e.g. +63 912 345 6789" required />
                </div>
              </div>

              {/* PRC License Number — only when the job requires it */}
              {applyRequiresPrc && (
                <div className="ap-form-group">
                  <label htmlFor="ap-application-prc_license_no">PRC License Number <span className="text-danger">*</span></label>
                  <input
                    type="text"
                    id="ap-application-prc_license_no" name="prc_license_no"
                    value={applicationForm.prc_license_no}
                    onChange={handleApplicationChange}
                    placeholder="e.g. 0012345"
                    required={applyRequiresPrc}
                  />
                  <span className="ap-input-hint" style={{ color: '#0F766E', fontWeight: 500 }}>
                    This position requires a valid PRC License.
                  </span>
                </div>
              )}

              <div className="ap-form-group">
                <label htmlFor="ap-application-cover">Cover Letter (Optional)</label>
                <textarea id="ap-application-cover" name="cover_letter" rows="3" value={applicationForm.cover_letter} onChange={handleApplicationChange} placeholder="Introduce yourself and your clinical or instructional experience..." />
              </div>

              <div className="ap-form-group">
                <label htmlFor="resume-upload">Resume / CV <span className="text-danger">*</span></label>
                <div className="ap-file-upload-box">
                  <input type="file" id="resume-upload" ref={resumeInputRef} accept=".pdf,application/pdf" onChange={handleResumeChange} className="ap-file-input-hidden" aria-label="Upload PDF resume" />
                  <label htmlFor="resume-upload" className="ap-file-upload-label">
                    <div className="ap-file-icon">
                      <Upload size={24} />
                    </div>
                    <div className="ap-file-text">
                      {resumeReading ? <span>Checking PDF…</span> : applicationForm.resume ? (
                        <span className="ap-file-name-success"><Check size={16} /> {applicationForm.resume.name}</span>
                      ) : (
                        <span><span className="text-accent font-semibold">Click to attach file</span> from your device</span>
                      )}
                    </div>
                    <span className="ap-input-hint">Maximum size: 5 MB. PDF only.</span>
                  </label>
                </div>
               {applicationForm.resume && <button type="button" className="ap-remove-resume" onClick={() => {resumeGeneration.current++; setApplicationForm(prev=>({...prev,resume:null})); if(resumeInputRef.current) resumeInputRef.current.value='';}}>Remove attachment</button>}
              </div>

              <label className="ap-applicant-consent"><input type="checkbox" checked={privacyAccepted} onChange={e => setPrivacyAccepted(e.target.checked)} required /> I have read the <a href="/privacy" target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>privacy and data handling policy</a> and understand that my application will be reviewed by HCT Academy HR.</label>
              </fieldset>
              <div className="ap-modal-footer">
                <button type="button" className="btn-ap-cancel" onClick={closeApplication} disabled={submittingApplication}>Cancel</button>
                <button type="submit" className="btn-ap-primary" disabled={submittingApplication || resumeReading}>
                  {submittingApplication ? 'Submitting Application...' : 'Submit Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SOLID WHITE CARD MODAL FOR ALL FACILITY IMAGES */}
      {selectedFacility && (
        <div className="ap-modal-overlay" onClick={() => setSelectedFacility(null)}>
          <div className="ap-gallery-modal" role="dialog" aria-modal="true" aria-label="Facility gallery" tabIndex={-1} onClick={e => e.stopPropagation()}>
            <div className="ap-modal-header">
              <h2>{selectedFacility.name} Gallery</h2>
              <button className="ap-btn-close" onClick={() => setSelectedFacility(null)} aria-label="Close modal">
                <X size={20} />
              </button>
            </div>
            <div className="ap-gallery-grid">
              {(selectedFacility.images && selectedFacility.images.length > 0) ? (
                selectedFacility.images.map((img, idx) => (
                  <div key={idx} className="ap-gallery-img-box">
                    <FacilityImage src={img} alt={`${selectedFacility.name} ${idx+1}`}/>
                  </div>
                ))
              ) : (
                <div className="ap-gallery-empty">
                  <Camera size={44} className="text-gray" />
                  <p>No photos uploaded yet for {selectedFacility.name}.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

       {visitConfirmation && (
         <div className="ap-modal-overlay" role="presentation" onClick={() => setVisitConfirmation(null)}>
           <div className="ap-modal-content ap-result-modal" role="dialog" aria-modal="true" aria-label="Visit request received" tabIndex={-1} onClick={e => e.stopPropagation()}>
             <Check size={36} className="ap-result-icon" />
             <h2>Visit Request Received</h2>
             <p>Your preferred campus visit has been submitted for staff review. This is <strong>not yet an approved appointment</strong>.</p>
             {visitConfirmation.id && <div className="ap-result-row"><span>Request ID</span><strong>#{visitConfirmation.id}</strong></div>}
             <div className="ap-result-row"><span>Visitor</span><strong>{visitConfirmation.name}</strong></div>
             <div className="ap-result-row"><span>Requested date and time</span><strong>{visitConfirmation.date} · {formatVisitTime(visitConfirmation.time)} PHT</strong></div>
             <p className="ap-result-footnote">Please await confirmation from HCT Academy. Email delivery may be delayed or unavailable.</p>
             <button type="button" className="btn-ap-primary" onClick={() => setVisitConfirmation(null)}>Done</button>
           </div>
         </div>
       )}
       {applicationConfirmation && (
         <div className="ap-modal-overlay" role="presentation" onClick={() => setApplicationConfirmation(null)}>
           <div className="ap-modal-content ap-result-modal" role="dialog" aria-modal="true" aria-label="Application received" tabIndex={-1} onClick={e => e.stopPropagation()}>
             <Check size={36} className="ap-result-icon" />
             <h2>Application Received</h2>
             <p>Your application for <strong>{applicationConfirmation.position}</strong> has been received for HR screening.</p>
             {applicationConfirmation.reference && <div className="ap-result-row"><span>Application reference</span><strong>#{applicationConfirmation.reference}</strong></div>}
             <p className="ap-result-footnote">Qualified candidates may be contacted by HR. Submission does not guarantee an interview.</p>
             <button type="button" className="btn-ap-primary" onClick={() => setApplicationConfirmation(null)}>Done</button>
           </div>
         </div>
       )}
      {/* TOAST NOTIFICATION */}
      {toastMessage && (
        <div role={toastMessage.isError ? 'alert' : 'status'} className={`ap-toast fade-in-up ${toastMessage.isError ? 'error' : 'success'}`}>
          {toastMessage.isError ? <AlertCircle size={18} /> : <Check size={18} />}
          <span>{toastMessage.message}</span>
        </div>
      )}
    </div>
  );
};

export default AppointmentPage;