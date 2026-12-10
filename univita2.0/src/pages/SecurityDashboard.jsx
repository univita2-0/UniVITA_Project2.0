import React from 'react';
import { CalendarCheck, Clock3, Users, CheckCircle2 } from 'lucide-react';
import { Shell, Metrics, Panel, Rows, Distribution, ActivityTable, LinkButton, useOverview, collect, getRows, activityRows, visitSummary, equipmentSummary, timeLabel, show } from './DashboardShared';

async function loadSecurity(day) {
  const d=await collect({visits:()=>getRows('/visitor-requests',{date:day}),tags:()=>getRows('/ble-tags'),scanners:()=>getRows('/scanners'),activities:activityRows});
  return {...d,day,visit:visitSummary(d.visits),equipment:equipmentSummary(d.tags,d.scanners)};
}
const securityScope=key=>/VISITOR|APPOINTMENT|VISIT_REASON|BLE|SCANNER|TRACKING/.test(key)&&!/INSTRUCTOR|PAYROLL|LOGIN/.test(key);
export default function SecurityDashboard({setView}) {
  const state=useOverview(loadSecurity,true),d=state.data,navigate=route=>setView?.(route);
  const visit=d?.visit,e=d?.equipment;
  return <Shell state={state} role="Security Personnel" description="Visitor arrivals, active visits and tracking equipment." auto warning={!!d&&[d.visits,d.tags,d.scanners,d.activities].some(x=>x==null)}>
    {d&&<>
      <Metrics navigate={navigate} items={[{label:'Approved Appointments',value:visit?.approved,icon:CalendarCheck,route:'today-visitors'},{label:'Awaiting Arrival',value:visit?.awaiting,icon:Clock3,route:'today-visitors'},{label:'Active Visits Today',value:visit?.active.length,icon:Users,route:'track-visitor'},{label:'Completed Visits',value:visit?.completed,icon:CheckCircle2,route:'completed-visits'}]}/>
      <div className="uv-dash-grid"><Panel title="Today's Visits" aside="Appointments" action={<LinkButton onClick={()=>navigate('today-visitors')}>View Today's Visitors</LinkButton>}><Distribution total={visit?.total} items={[['Awaiting Arrival',visit?.awaiting,'#D97706'],['Active Visits',visit?.active.length,'#0D9488'],['Completed Visits',visit?.completed,'#64748B'],['No-show',visit?.noShow,'#C65B60'],['Pending Approval',visit?.pending,'#E3B45D'],['Rejected',visit?.rejected,'#B45353'],['Other Statuses',visit?.other,'#CBD5E1']].map(([label,value,color])=>({label,value,color}))}/></Panel>
      <Panel title="Tracking Equipment" action={<LinkButton onClick={()=>navigate('manage-ble')}>View Hardware Management</LinkButton>}><div className="uv-dash-equipment">{[['Available Tags',e.available,'manage-ble'],['Tags In Use',e.inUse,'manage-ble'],['Online Scanners',e.online,'manage-scanners'],['Offline Scanners',e.offline,'manage-scanners'],['Unknown Scanner Status',e.unknown,'manage-scanners']].map(([label,value,route])=><div key={label}><span>{label}</span><strong>{show(value)}</strong><button type="button" className="uv-dash-link" onClick={()=>navigate(route)}>View</button></div>)}</div></Panel></div>
      <div className="uv-dash-grid uv-dash-grid-wide uv-security-operations"><Panel title="Active Visits" aside={visit==null?'Unavailable':`${visit.active.length} today`} action={<LinkButton onClick={()=>navigate('track-visitor')}>View Visitor Tracking</LinkButton>}>
        {visit==null?<div className="uv-dash-empty">Visit records unavailable.</div>:!visit.active.length?<div className="uv-dash-empty">No active visits scheduled today.</div>:<div className="uv-dash-table-wrap uv-dash-active-table"><table className="uv-dash-table"><thead><tr><th>Visitor / Representative</th><th>Destination</th><th>Check-in (PHT)</th><th>Action</th></tr></thead><tbody>{visit.active.map((r,i)=><tr key={r.id??i}><td>{`${r.first_name||''} ${r.last_name||''}`.trim()||'Not recorded'}{Number(r.companion_count)>0&&<small className="uv-dash-subline">Group representative</small>}</td><td>{r.destination||r.approved_room||'Not assigned'}</td><td>{timeLabel(r.arrived_at)}</td><td><button type="button" className="uv-dash-button uv-dash-small" onClick={()=>navigate('track-visitor')}>View</button></td></tr>)}</tbody></table></div>}
      </Panel>
      <Panel title="Monitoring Alerts" aside={e.complete?`${e.alerts.length} alerts`:'Incomplete information'}>{e.alerts.length?<div className="uv-dash-alert-list"><Rows items={e.alerts} navigate={navigate}/></div>:<div className="uv-dash-empty">{e.complete?'No equipment alerts.':'Equipment information unavailable.'}</div>}</Panel></div><ActivityTable records={d.activities} title="Recent Visitor Activity" day={d.day} navigate={navigate} scope={securityScope}/>
    </>}
  </Shell>;
}
