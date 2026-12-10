import { LoadingPanel } from '../components/WorkspaceLoading';
import React, { useState, lazy, Suspense } from 'react';
import { Bluetooth, RadioTower } from 'lucide-react';


import './HardwareManagement.css';

const BLETagsPanel = lazy(() => import('./BLETagsPanel'));
const ManageScanners = lazy(() => import('./ManageScanners'));
const ManageBLETags = ({initialTab="tags"}) => {
  const [activeTab, setActiveTab] = useState(initialTab === 'scanners' ? 'scanners' : 'tags');
  const [actionsTarget, setActionsTarget] = useState(null);

  return (
    <section className="uv-hardware-root uv-hardware-refined" aria-label="Tracking Devices">
      <div className="uv-hardware-toolbar">
      <div className="uv-hardware-tabs" role="tablist" aria-label="Hardware type">
        <button
          type="button"
          id="uv-hardware-tab-tags"
          className={`uv-hardware-tab ${activeTab === 'tags' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'tags'}
          aria-controls="uv-hardware-panel-tags"
          tabIndex={activeTab === 'tags' ? 0 : -1}
          onClick={() => setActiveTab('tags')}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') {
              event.preventDefault();
              setActiveTab('scanners');
              document.getElementById('uv-hardware-tab-scanners')?.focus();
            }
          }}
        >
          <Bluetooth size={16} aria-hidden="true" />
          <span>BLE Tags</span>
        </button>
        <button
          type="button"
          id="uv-hardware-tab-scanners"
          className={`uv-hardware-tab ${activeTab === 'scanners' ? 'is-active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'scanners'}
          aria-controls="uv-hardware-panel-scanners"
          tabIndex={activeTab === 'scanners' ? 0 : -1}
          onClick={() => setActiveTab('scanners')}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              setActiveTab('tags');
              document.getElementById('uv-hardware-tab-tags')?.focus();
            }
          }}
        >
          <RadioTower size={16} aria-hidden="true" />
          <span>Scanners</span>
        </button>
      </div>
        <div className="uv-hardware-toolbar-actions" ref={setActionsTarget} />
      </div>

      <div
        id="uv-hardware-panel-tags"
        role="tabpanel"
        aria-labelledby="uv-hardware-tab-tags"
        hidden={activeTab !== 'tags'}
      >
        {activeTab === 'tags' && <Suspense fallback={<LoadingPanel label="Loading records"/>}><BLETagsPanel actionsTarget={actionsTarget} /></Suspense>}
      </div>
      <div
        id="uv-hardware-panel-scanners"
        role="tabpanel"
        aria-labelledby="uv-hardware-tab-scanners"
        hidden={activeTab !== 'scanners'}
      >
        {activeTab === 'scanners' && <Suspense fallback={<LoadingPanel label="Loading records"/>}><ManageScanners actionsTarget={actionsTarget} /></Suspense>}
      </div>
    </section>
  );
};

export default ManageBLETags;
