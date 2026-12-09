import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { MapPin, Layers3, BookOpen } from 'lucide-react';



import './AcademicResourceManagement.css';
import axios from 'axios';
import { API_BASE } from '../api';

const LocationsManagement = lazy(() => import('./LocationsManagement'));
const ProgramManagement = lazy(() => import('./ProgramManagement'));
const CoursesManagement = lazy(() => import('./CoursesManagement'));
const TABS = [
  { id: 'locations', title: 'Locations', Icon: MapPin },
  { id: 'programs', title: 'Programs', Icon: Layers3 },
  { id: 'courses', title: 'Courses', Icon: BookOpen }
];

/** Tabs share one workspace, while each existing screen keeps its API and permissions. */
const AcademicResourceManagement = ({ initialTab = 'locations' }) => {
  const [activeTab, setActiveTab] = useState(
    TABS.some(tab => tab.id === initialTab) ? initialTab : 'locations'
  );

  useEffect(()=>{if(TABS.some(t=>t.id===initialTab))setActiveTab(initialTab);},[initialTab]);
  const [counts,setCounts] = useState(null);
  const [countError,setCountError] = useState(false);
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{try{const data=await Promise.all(['school-locations','programs','courses'].map(p=>axios.get(`${API_BASE}/${p}`,{headers:{Authorization:`Bearer ${localStorage.getItem('auth_token')}`}})));if(active){setCounts(data.map(r=>r.data.length));setCountError(false);}}catch(e){if(active){setCounts(null);setCountError(true);}}};
    refresh(); window.addEventListener('univita:resources-changed',refresh);
    return ()=>{active=false;window.removeEventListener('univita:resources-changed',refresh);};
  },[]);
  return (
    <section className="arm-workspace" aria-label="Academic Resource Management">
      <header className="arm-introduction">
        <p>Manage scheduling reference data.</p>
      </header>
      <div className="arm-summary">{TABS.map(({id,title,Icon},i)=><div key={id} className="arm-summary-card"><span>{title}</span><Icon size={16}/><strong>{counts?.[i] ?? "—"}</strong></div>)}</div>
      {countError&&<p role="alert">Resource totals unavailable.</p>}
      <div className="arm-tabs" role="tablist" aria-label="Academic resource categories">
        {TABS.map(({ id, title, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`arm-tab-${id}`}
            aria-selected={activeTab === id}
            aria-controls={`arm-panel-${id}`}
            className={`arm-tab ${activeTab === id ? 'is-active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>{title}</span>
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`arm-panel-${activeTab}`}
        aria-labelledby={`arm-tab-${activeTab}`}
        className="arm-panel"
      >
        {activeTab === 'locations' && <Suspense fallback={<LoadingPanel label="Loading records"/>}><LocationsManagement /></Suspense>}
        {activeTab === 'programs' && <Suspense fallback={<LoadingPanel label="Loading records"/>}><ProgramManagement /></Suspense>}
        {activeTab === 'courses' && <Suspense fallback={<LoadingPanel label="Loading records"/>}><CoursesManagement /></Suspense>}
      </div>
    </section>
  );
};

export default AcademicResourceManagement;
