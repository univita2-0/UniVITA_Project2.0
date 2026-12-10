import React from 'react';
import { Users, UserPlus, CalendarClock, MapPin } from 'lucide-react';
import { Shell, Metrics, Panel, Rows, Distribution, AttendancePanel, ActivityTable, LinkButton, useOverview, collect, getRows, attendanceRows, attendanceSummary, activityRows, employmentActive, visitSummary, count, norm, lengthOf, sumKnown } from './DashboardShared';
import './AdminDashboard.css';

async function loadAdmin(day) {
  const data=await collect({accounts:()=>getRows('/accounts'),employees:()=>getRows('/employees'),visits:()=>getRows('/visitor-requests',{date:day}),pending:()=>getRows('/appointments/pending'),attendance:()=>attendanceRows(day),activities:activityRows});
  const active=data.employees?.filter(employmentActive)??null;
  const accounts=data.accounts?.filter(employmentActive)??null;
  const roles=[['Clinical Instructors','instructor','#0D9488'],['HR Personnel','hr admin','#64748B'],['Security Personnel','security','#4578A9'],['System Administrators','admin','#334155']];
  const distribution=roles.map(([label,role,color])=>({label,value:count(active,r=>norm(r.role)===role),color}));
  distribution.push({label:'Other / Unassigned',value:count(active,r=>!roles.some(([,role])=>norm(r.role)===role)),color:'#CBD5E1'});
  return {...data,day,active:lengthOf(active),provision:count(accounts,r=>norm(r.account_status)==='not provisioned'),assign:count(accounts,r=>norm(r.account_status)==='pending role'),distribution,visit:visitSummary(data.visits),att:attendanceSummary(data.attendance),pendingCount:data.pending==null?null:new Set(data.pending.map(r=>r.id)).size};
}
const adminScope=key=>/ACCOUNT|ROLE|EMPLOYEE|EMPLOYMENT|PERSONNEL|APPOINTMENT|CONFIG|SETTING|AUDIT|ANNOUNCEMENT|VISIT_REASON|LANDING|WEBSITE|PROVISION|SEPARAT|REACTIVAT|DEACTIVAT|PASSWORD_RESET|BLE|SCANNER/.test(key)&&!/PAYROLL|SALARY|PIN|LOGIN/.test(key);
export default function AdminDashboard({setView}) {
  const state=useOverview(loadAdmin),d=state.data,navigate=route=>setView?.(route);
  const tasks=[{label:'Account Provisioning',value:d?.provision,route:'account-management'},{label:'Role Assignment',value:d?.assign,route:'role-management'},{label:'Visitor Appointment Review',value:d?.pendingCount,route:'manage-request'}];
  const total=sumKnown(tasks.map(r=>r.value));
  return <Shell state={state} role="System Administrator" description="Personnel, accounts and visitor operations." warning={!!d&&[d.accounts,d.employees,d.visits,d.pending,d.attendance,d.activities].some(x=>x==null)}>
    {d&&<>
      <Metrics navigate={navigate} items={[{label:'Active Personnel',value:d.active,route:'employee-management',icon:Users},{label:'Accounts to Provision',value:d.provision,route:'account-management',icon:UserPlus},{label:'Pending Appointments',value:d.pendingCount,route:'manage-request',icon:CalendarClock},{label:'Active Visits Today',value:d.visit?.active.length,route:'manage-request',icon:MapPin}]}/>
      <div className="uv-dash-grid uv-dash-grid-triple"><Panel title="Administrative Tasks" aside={total==null?'Count unavailable':`${total} pending`}><Rows items={tasks} navigate={navigate}/></Panel><Panel title="Personnel Distribution" aside="Active employment"><Distribution items={d.distribution} total={d.active}/></Panel><AttendancePanel summary={d.att} navigate={navigate}/></div>
      <div className="uv-dash-grid uv-dash-grid-wide"><Panel title="Visitor Overview" aside="Today" action={<LinkButton onClick={()=>navigate('manage-request')}>View Appointment Requests</LinkButton>}><Distribution total={d.visit?.total} items={[['Awaiting Arrival',d.visit?.awaiting,'#D97706'],['Active Visits',d.visit?.active.length,'#0D9488'],['Completed Visits',d.visit?.completed,'#64748B'],['No-show',d.visit?.noShow,'#C65B60'],['Pending Approval',d.visit?.pending,'#94A3B8'],['Rejected',d.visit?.rejected,'#B45353'],['Other Statuses',d.visit?.other,'#CBD5E1']].map(([label,value,color])=>({label,value,color}))}/></Panel>
      <ActivityTable records={d.activities} title="Recent Administrative Activity" day={d.day} navigate={navigate} audit scope={adminScope}/></div>
    </>}
  </Shell>;
}
