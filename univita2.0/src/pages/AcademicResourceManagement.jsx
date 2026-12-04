import React, { useState } from 'react';
import { MapPin, Layers3, BookOpen } from 'lucide-react';
import LocationsManagement from './LocationsManagement';
import ProgramManagement from './ProgramManagement';
import CoursesManagement from './CoursesManagement';
import './AcademicResourceManagement.css';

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

  return (
    <section className="arm-workspace" aria-label="Academic Resource Management">
      <header className="arm-introduction">
        <p>Manage institution locations, academic programs, and their associated courses.</p>
      </header>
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
        {activeTab === 'locations' && <LocationsManagement />}
        {activeTab === 'programs' && <ProgramManagement />}
        {activeTab === 'courses' && <CoursesManagement />}
      </div>
    </section>
  );
};

export default AcademicResourceManagement;
