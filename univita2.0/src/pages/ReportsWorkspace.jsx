import { LoadingPanel } from '../components/WorkspaceLoading';
import React,{useState,lazy,Suspense} from 'react';




import {getUserRole} from '../permissions';
import './ReportsWorkspace.css';
const Reports = lazy(() => import('./Reports'));
const ComplianceReports = lazy(() => import('./ComplianceReports'));
const IncidentReports = lazy(() => import('./IncidentReports'));
const VisitorIncidentReports = lazy(() => import('./VisitorIncidentReports'));
const todayMonth=()=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit'}).formatToParts(new Date());return `${parts.find(x=>x.type==='year').value}-${parts.find(x=>x.type==='month').value}`;};
export default function ReportsWorkspace({initialTab='analytics'}){
 const role=getUserRole(),hr=role==='hr_admin',admin=role==='admin',security=role==='security';
 const [tab,setTab]=useState(initialTab==='formal'?'formal':'analytics'),[section,setSection]=useState(hr?'compliance':'tracking'),[month,setMonth]=useState(todayMonth);
 if(!hr&&!admin&&!security)return <p>Access restricted.</p>;
 const options=[...(hr||admin?[['compliance','Attendance Compliance']]:[]),['tracking','Tracking Reports'],...(admin||security?[['visitor','Visitor Incident Reports']]:[])];
 const selected=options.some(([k])=>k===section)?section:options[0][0];
 return <main className="rw-page"><nav className="rw-tabs" aria-label="Reports workspace">{[['analytics','Analytics'],['formal','Formal Reports']].map(([k,l])=><button type="button" key={k} className={tab===k?'active':''} aria-pressed={tab===k} onClick={()=>setTab(k)}>{l}</button>)}</nav><section className="rw-content">{tab==='analytics'?<Suspense fallback={<LoadingPanel label="Loading analytics"/>}><Reports/></Suspense>:<><nav className="rw-formal-subnav" aria-label="Formal report types">{options.map(([k,l])=><button type="button" key={k} className={selected===k?'active':''} aria-pressed={selected===k} onClick={()=>setSection(k)}>{l}</button>)}</nav>{selected==='compliance'?<Suspense fallback={<LoadingPanel label="Loading report"/>}><ComplianceReports/></Suspense>:selected==='tracking'?<Suspense fallback={<LoadingPanel label="Loading report"/>}><IncidentReports/></Suspense>:<><div className="rw-month"><label>Reporting Period<input type="month" value={month} max={todayMonth()} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label></div><Suspense fallback={<LoadingPanel label="Loading report"/>}><VisitorIncidentReports month={month} canExport={security}/></Suspense></>}</>}</section></main>;
}
