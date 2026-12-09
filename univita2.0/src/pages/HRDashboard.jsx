import React from 'react';
import { Users, CalendarOff, UserX, Clock3 } from 'lucide-react';
import { Shell, Metrics, Panel, Rows, AttendancePanel, ActivityTable, LinkButton, useOverview, collect, getRows, attendanceRows, attendanceSummary, activityRows, employmentActive, leaveToday, requestSummary, recoveryCount, recruitmentSummary, count, norm, sumKnown } from './DashboardShared';

const requestRoutes=[['Leave Requests','leave-management'],['Corrections','attendance-correction'],['Appeals','attendance-appeals'],['Overtime Requests','overtime-requests']];
async function loadHR(day) {
  const d=await collect({employees:()=>getRows('/employees'),requests:requestSummary,attendance:()=>attendanceRows(day),recovery:()=>recoveryCount(day),recruitment:()=>recruitmentSummary(day),activities:activityRows});
  const instructors=d.employees?.filter(r=>employmentActive(r)&&norm(r.role)==='instructor')??null;
  return {...d,day,instructors:count(instructors,()=>true),leave:leaveToday(d.requests?.leaves,day,instructors),att:attendanceSummary(d.attendance),tasks:d.requests?.tasks??requestRoutes.map(([label,route])=>({label,route,value:null}))};
}
const hrScope=key=>/ATTENDANCE|CLOCK_IN|CLOCK_OUT|LEAVE|CORRECTION|APPEAL|OVERTIME|SCHEDULE|PAYROLL|SALARY|APPLICANT|APPLICATION|RECRUIT|INTERVIEW|JOB|EMPLOYEE|EMPLOYMENT|PERSONNEL|CTO|CALENDAR/.test(key)&&!/LOGIN|PIN|VISITOR|APPOINTMENT|BLE|SCANNER/.test(key);
export default function HRDashboard({setView}) {
  const state=useOverview(loadHR),d=state.data,navigate=route=>setView?.(route);
  const pending=sumKnown(d?.tasks.map(r=>r.value)??[null]);
  const warning=!!d&&([d.employees,d.attendance,d.recovery,d.activities,d.recruitment?.newApplications,d.recruitment?.interviews].some(x=>x==null)||d.tasks.some(r=>r.value==null));
  return <Shell state={state} role="HR Personnel" description="Attendance, employee requests and workforce operations." warning={warning}>
    {d&&<>
      <Metrics navigate={navigate} items={[{label:'Active Instructors',value:d.instructors,route:'employee-management',icon:Users},{label:'On Leave Today',value:d.leave,route:'leave-management',icon:CalendarOff},{label:'Absent / Missed Shifts',value:d.att?.absent,route:'attendance',icon:UserX},{label:'Late Arrivals',value:d.att?.late,route:'attendance',icon:Clock3}]}/>
      <div className="uv-dash-grid"><Panel title="Pending Requests" aside={pending==null?'Count unavailable':`${pending} pending`} action={<LinkButton onClick={()=>navigate('leave-management')}>View Employee Requests</LinkButton>}><Rows items={d.tasks} navigate={navigate}/></Panel><AttendancePanel summary={d.att} navigate={navigate}/></div>
      <div className="uv-dash-grid"><Panel title="Requires Attention"><Rows navigate={navigate} items={[{label:'Missing Clock-Out',detail:'Last 7 days',value:d.recovery,route:'attendance'},{label:'New Applications',detail:'Awaiting initial review',value:d.recruitment?.newApplications??null,route:'job-postings'},{label:'Upcoming Interviews',detail:'Today and next 6 days',value:d.recruitment?.interviews??null,route:'job-postings'},{label:'Payroll Records',detail:'Unlock payroll to review payment status.',route:'payroll-history'}]}/></Panel>
      <ActivityTable records={d.activities} title="Recent HR Activity" day={d.day} navigate={navigate} scope={hrScope}/></div>
    </>}
  </Shell>;
}
