import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import './ComplianceReports.css';
import {ReportDocument,ReportPreview,ReportSection,ReportTable,reportTimestamp} from './ReportDocument';
import { API_BASE } from '../api';
import { getUserRole } from '../permissions';

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const ComplianceReports = () => {
  // ---- Role detection (Fix 10.13) ----
  // The JWT-derived role is the source of truth; do not grant HR access by default.
  const currentUserRole = getUserRole();
  const isAdmin = currentUserRole === 'admin';
  const isHR = currentUserRole === 'hr_admin';
  const canWrite = isHR; // governs PDF generation

  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(false);
  const [lastGenerated, setLastGenerated] = useState(null);
  const [printReport, setPrintReport] = useState(null);


  const [programs, setPrograms] = useState([]);
  const [courses, setCourses] = useState([]);
  const [programId, setProgramId] = useState('');
  const [courseName, setCourseName] = useState('');

  useEffect(() => {
    const saved = localStorage.getItem('last_compliance_report');
    if (saved) setLastGenerated(new Date(parseInt(saved, 10)));
  }, []);

  useEffect(() => {
    const fetchFilterData = async () => {
      try {
        const [progRes, courseRes] = await Promise.all([
          axios.get(`${API_BASE}/programs`, getAuthHeaders()),
          axios.get(`${API_BASE}/courses`, getAuthHeaders())
        ]);
        setPrograms(progRes.data || []);
        setCourses(courseRes.data || []);
      } catch (err) {
        console.error('Failed to load filter data', err);
      }
    };
    fetchFilterData();
  }, []);



  const generateReport = async () => {
    // ---- Defense-in-depth: HR only ----
    if (!canWrite) {
      toast.error('You do not have permission to generate compliance reports.');
      return;
    }

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      toast.warning('Please select a valid month (1–12).');
      return;
    }
    const now = new Date();
    if (
      year > now.getFullYear() ||
      (year === now.getFullYear() && month > now.getMonth() + 1)
    ) {
      toast.warning('Cannot generate reports for future periods.');
      return;
    }

    setLoading(true);
    try {
      const response = await axios.get(`${API_BASE}/reports/compliance/attendance-compliance`, {
        params: { month, year, program_id: programId, course: courseName, format: 'json' },
        ...getAuthHeaders()
      });
      if (!response.data?.success || !Array.isArray(response.data?.records)) {
        throw new Error('Unable to prepare report.');
      }
      setPrintReport(response.data);

      const nowMs = Date.now();
      localStorage.setItem('last_compliance_report', nowMs.toString());
      setLastGenerated(new Date(nowMs));

      toast.info('Report ready for review.');
    } catch (err) {
      console.error(err);
      let errorMsg = 'Unable to prepare report.';
      const status = err.response?.status;

      if (status === 401) errorMsg = 'Session expired. Please log in again.';
      else if (status === 403) errorMsg = 'You do not have permission to generate compliance reports.';
      else if (status === 404) errorMsg = 'No active instructor records found for this period.';
      else if (status === 400) {
        errorMsg = 'Check the report filters.';
      } else if (!err.response) errorMsg = 'Network error. Please check your connection and try again.';

      toast.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  const monthNames = Array.from({ length: 12 }, (_, i) =>
    new Date(2000, i, 1).toLocaleString('default', { month: 'long' })
  );
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 5 }, (_, i) => currentYear - 2 + i);

  const filteredCourses = courses.filter(c => !programId || String(c.program_id) === String(programId));

  return (
    <div className="formal-cr-container">
      <div className="formal-cr-header">
        <div className="formal-cr-title-block">
          
          <p>Prepare internal HR attendance and timekeeping summaries for review and printing.</p>
        </div>
        <span className="formal-cr-security-badge">Internal report</span>
      </div>

      {/* ---- Read-only banner ---- */}
      {isAdmin && (
        <p className="formal-cr-readonly-banner">View-only access</p>
      )}

      <div className="formal-cr-grid">
        {/* Left: Configuration */}
        <div className="formal-cr-card">
          <div className="formal-cr-card-header">
            <h3>Report Filters</h3>
          </div>
          <div className="formal-cr-card-body">
            <div className="formal-cr-form-row">
              <div className="formal-cr-form-group">
                <label>Program</label>
                <div className="formal-cr-input-wrapper">
                  <select value={programId} onChange={e => { setProgramId(e.target.value); setCourseName(''); }} disabled={loading || !canWrite}>
                    <option value="">All Programs</option>
                    {programs.map(p => <option key={p.id} value={p.id}>{p.program_name}</option>)}
                  </select>
                </div>
              </div>

              <div className="formal-cr-form-group">
                <label>Course</label>
                <div className="formal-cr-input-wrapper">
                  <select value={courseName} onChange={e => setCourseName(e.target.value)} disabled={loading || !canWrite}>
                    <option value="">All Courses</option>
                    {filteredCourses.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="formal-cr-form-row">
              <div className="formal-cr-form-group">
                <label>Month</label>
                <div className="formal-cr-input-wrapper">
                  <select value={month} onChange={e => setMonth(parseInt(e.target.value, 10))} disabled={loading || !canWrite}>
                    {monthNames.map((name, idx) => (
                      <option key={idx + 1} value={idx + 1}>{name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="formal-cr-form-group">
                <label>Year</label>
                <div className="formal-cr-input-wrapper">
                  <select value={year} onChange={e => setYear(parseInt(e.target.value, 10))} disabled={loading || !canWrite}>
                    {years.map(y => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="formal-cr-divider"></div>

            <div className="formal-cr-status-area">
              {lastGenerated ? (
                <div className="formal-cr-status success">
                  <span>Last prepared: {lastGenerated.toLocaleString('en-US',{timeZone:'Asia/Manila',hour12:true})}</span>
                </div>
              ) : (
                <div className="formal-cr-status neutral">
                  <span>No recent reports.</span>
                </div>
              )}

              {/* ---- Generate button — HR only ---- */}
              {canWrite && (
                <button className="formal-cr-btn-primary" onClick={generateReport} disabled={loading}>
                  {loading ? (
                    <><span className="formal-cr-spinner"></span> Preparing report…</>
                  ) : (
                    <>Preview Report</>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Output Specifications */}
        <div className="formal-cr-card">
          <div className="formal-cr-card-header">
            <h3>Report Information</h3>
          </div>
          <div className="formal-cr-card-body bg-light">
            <p className="formal-cr-specs-desc">
              The report template includes the following timekeeping and data-handling elements. Confirm statutory compliance with the responsible officer before official use:
            </p>

            <ul className="formal-cr-specs-list">
              <li>
                <div>
                  <strong>Approved Leave Adjustment</strong>
                  <span>Attendance rate uses present shifts and adjusted scheduled shifts. Verify leave units before sign-off.</span>
                </div>
              </li>
              <li>
                <div>
                  <strong>Undertime & Equivalent Days</strong>
                  <span>Review recorded undertime and equivalent days before payroll use.</span>
                </div>
              </li>
              <li>
                <div>
                  <strong>Unexcused Absence Itemization</strong>
                  <span>Separates authorized leaves from unexcused absences and records late arrivals independently.</span>
                </div>
              </li>
              <li>
                <div>
                  <strong>Confidentiality and Review</strong>
                  <span>Includes a confidential handling notice and document review fields; individual employee DTR acknowledgment is recorded separately.</span>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {canWrite && printReport && (
        <ReportPreview orientation="landscape" subtitle="Monthly Attendance and Timekeeping Compliance Summary" onClose={()=>setPrintReport(null)} guard={()=>getUserRole()==='hr_admin'}>
          <ReportDocument title="Monthly Attendance and Timekeeping Compliance Summary" metadata={[
            ['Reference',`ATT-SUM-${printReport.period.year}${String(printReport.period.month).padStart(2,'0')}`],
            ['Reporting Period',new Date(printReport.period.year,printReport.period.month-1,1).toLocaleString('en-US',{month:'long',year:'numeric'})],
            ['Prepared For','Internal HR Review'],['Prepared (PHT)',reportTimestamp(printReport.generated_at)],
            ['Program',programs.find(p=>String(p.id)===String(printReport.filters.program_id))?.program_name||(printReport.filters.program_id?'Selected program':'All Programs')],['Course',printReport.filters.course||'All Courses']
          ]} summary={[
            ['Instructor Records',printReport.records.length],
            ['Scheduled Hours',`${printReport.records.reduce((sum,r)=>sum+Number(r.scheduled_hours||0),0).toFixed(1)} h`],
            ['Rendered Hours',`${printReport.records.reduce((sum,r)=>sum+Number(r.rendered_hours||0),0).toFixed(1)} h`],
            ['Attendance Rate',(()=>{const expected=printReport.records.reduce((sum,r)=>sum+Math.max(0,Number(r.scheduled_shifts||0)-Number(r.leave_days||0)),0);const present=printReport.records.reduce((sum,r)=>sum+Number(r.present_shifts||0),0);return expected>0?`${Math.min(100,present/expected*100).toFixed(1)}%`:'N/A';})()]
          ]} signatures={['Prepared By: HR Representative','Reviewed By: Designated Supervisor','Approved By: Authorized Signatory']} confidential="CONFIDENTIAL — AUTHORIZED HR AND MANAGEMENT USE ONLY" footer="Handle according to HCT Academy records-management policies and the Data Privacy Act of 2012 (RA 10173). Individual daily time records and acknowledgment, when required, are maintained separately.">
            <ReportSection title="Attendance Records"><ReportTable dense numeric={[3,4,5,6,7,8,9,10,11,12,13]} headers={['Employee ID','Instructor','Position','Sched','Pres','Late','UT (min)','Leave','Unexc Abs','Sched Hrs','Rend Hrs','Eqv Days','OT Hrs','Att Rate','Verification Status']} rows={printReport.records.map(r=>[r.employee_id,r.full_name,r.position,r.scheduled_shifts,r.present_shifts,r.late_count,r.total_undertime_mins,r.leave_days,r.unexcused_absences,r.scheduled_hours,r.rendered_hours,r.equivalent_days,r.overtime_hours,r.attendance_rate,Number(r.scheduled_shifts)===0?'No schedule data':'For HR review'])}/></ReportSection>
            <p className="ur-note">Sched = scheduled shifts; Pres = present shifts; UT = undertime minutes; Unexc Abs = derived unexcused absences; Eqv Days = rendered hours ÷ 8; OT Hrs = approved overtime hours; Att Rate = derived attendance rate. Zero may indicate missing records, not verified absence.</p>
            <ReportSection title="Report Basis and Limitations"><p className="ur-note">Based on recorded schedules, attendance, approved leave and overtime. Attendance rate uses present shifts divided by scheduled shifts less approved leave days, where positive. Verify counts and hours before sign-off. This is an internal summary, not a government-prescribed DTR, audited certification or proof of payroll payment.</p></ReportSection>
          </ReportDocument>
        </ReportPreview>
      )}
    </div>
  );
};

export default ComplianceReports;