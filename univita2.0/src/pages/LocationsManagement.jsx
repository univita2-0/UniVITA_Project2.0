import { LoadingPanel } from '../components/WorkspaceLoading';
import { useFormalConfirm } from '../components/FormalConfirmModal';
import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { Plus, Edit3, Trash2, MapPin, Search, X, ChevronLeft, ChevronRight, AlertCircle, Crosshair } from 'lucide-react';
import { toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { MapContainer, TileLayer, Marker, Circle, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import FormalModal from '../components/FormalModal';
import { API_BASE } from '../api';
import { useRole } from '../permissions';
import './LocationsManagement.css';

const customMarker = new L.Icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41]
});

const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
});

const MapInteraction = ({ setLocationForm }) => {
  useMapEvents({
    click(e) {
      setLocationForm(prev => ({
        ...prev,
        latitude: parseFloat(e.latlng.lat.toFixed(6)),
        longitude: parseFloat(e.latlng.lng.toFixed(6))
      }));
    },
  });
  return null;
};

const MapUpdater = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (center[0] !== 0 && center[1] !== 0) {
      map.flyTo(center, 16);
    }
  }, [center, map]);
  return null;
};

const LocationsManagement = () => {
  const { ask, confirmation } = useFormalConfirm();
  const [detail,setDetail] = useState(null);
  const [baseline,setBaseline] = useState(null);
  const { can, isAdmin } = useRole();
  const canWrite = can('locations:write');

  const [locations, setLocations] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError,setLoadError]=useState(false);
  const [processing, setProcessing] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const [showModal, setShowModal] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [editingLocation, setEditingLocation] = useState(null);
  const [locationForm, setLocationForm] = useState({ name: '', latitude: 0, longitude: 0, radius: 200 });

  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [deleteTargetName, setDeleteTargetName] = useState('');

  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [searchingMap, setSearchingMap] = useState(false);

  const defaultCenter = [14.5378, 121.0014];

  useEffect(() => { setCurrentPage(1); }, [searchQuery]);

  const loadLocations = useCallback(async () => {
    setLoading(true);setLoadError(false);
    try {
      const res = await axios.get(`${API_BASE}/school-locations`, getAuthHeaders());
      const sorted = (res.data || []).sort((a, b) => b.id - a.id);
      setLocations(sorted);
    } catch (err) {
      setLoadError(true);
      toast.error("Failed to load locations");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadLocations(); }, [loadLocations]);

  const resetForm = () => {
    setLocationForm({ name: '', latitude: 0, longitude: 0, radius: 200 });
    setMapSearchQuery('');
    setEditingLocation(null);
  };

  const handleEdit = (loc) => {
    // FIX 10.9 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to edit locations.');
      return;
    }
    setEditingLocation(loc);
    setLocationForm({ name: loc.name, latitude: loc.latitude, longitude: loc.longitude, radius: loc.radius });
    setMapSearchQuery('');
    setShowModal(true);
  };

  const handleDeleteClick = (id, name) => {
    // FIX 10.9 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to delete locations.');
      return;
    }
    setDeleteTargetId(id);
    setDeleteTargetName(name);
    setShowConfirm(true);
  };

  const confirmDelete = async () => {
    // FIX 10.9 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to delete locations.');
      return;
    }
    if (!deleteTargetId) return;
    setProcessing(true);
    try {
      await axios.delete(`${API_BASE}/school-locations/${deleteTargetId}`, getAuthHeaders());
      toast.success("Location deleted successfully");
      loadLocations();
      window.dispatchEvent(new Event("univita:resources-changed"));
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete location");
    } finally {
      setProcessing(false);
      setShowConfirm(false);
      setDeleteTargetId(null);
      setDeleteTargetName('');
    }
  };

  const snapshot = JSON.stringify(locationForm);
  useEffect(()=>{if(showModal)setBaseline(snapshot);else setBaseline(null);},[showModal]);
  const closeForm = async () => {
    if (processing) return;
    if (baseline !== null && baseline !== snapshot && !(await ask({title:'Discard Changes',message:'Unsaved changes will be lost.',confirmLabel:'Discard',variant:'danger'}))) return;
    setShowModal(false);resetForm();
  };
  const handleSave = async () => {
    if(processing)return;
    // FIX 10.9 — defense-in-depth
    if (!canWrite) {
      toast.error('You do not have permission to save locations.');
      return;
    }
    if (!locationForm.name.trim()) return toast.warning("Location name required");
    if (locationForm.latitude === 0 || locationForm.longitude === 0) return toast.warning("Please pin a valid location on the map.");

    if (!(await ask({title:'Save Location',message:'Confirm resource details.',confirmLabel:'Save'}))) return;
    setProcessing(true);
    try {
      if (editingLocation) {
        await axios.put(`${API_BASE}/school-locations/${editingLocation.id}`, locationForm, getAuthHeaders());
        toast.success("Location updated successfully");
      } else {
        await axios.post(`${API_BASE}/school-locations`, locationForm, getAuthHeaders());
        toast.success("Location added successfully");
      }
      setShowModal(false);
      resetForm();
      loadLocations();
      window.dispatchEvent(new Event("univita:resources-changed"));
    } catch (err) {
      toast.error(err.response?.data?.message || "Error saving location");
    } finally {
      setProcessing(false);
    }
  };

  const searchMapLocation = async (e) => {
    e.preventDefault();
    if (!mapSearchQuery.trim()) return;
    setSearchingMap(true);
    try {
      const res = await axios.get(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(mapSearchQuery)}`, { timeout: 10000 });
      if (res.data && res.data.length > 0) {
        const { lat, lon } = res.data[0];
        setLocationForm(prev => ({
          ...prev,
          latitude: parseFloat(lat),
          longitude: parseFloat(lon)
        }));
        toast.success("Location found!");
      } else {
        toast.warning("Location not found. Try a different search term.");
      }
    } catch (err) {
      toast.error("Failed to search map.");
    } finally {
      setSearchingMap(false);
    }
  };

  const filteredLocations = locations.filter(loc =>
    !searchQuery || loc.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(filteredLocations.length / itemsPerPage));
  useEffect(()=>setCurrentPage(p=>Math.min(p,totalPages)),[totalPages]);
  const currentLocations = filteredLocations.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const mapCenter = locationForm.latitude && locationForm.longitude
    ? [locationForm.latitude, locationForm.longitude]
    : defaultCenter;

  return (
    <div className="expert-container facility-locations">
      {isAdmin && (
        <p className="facility-view-only" role="note">View-only access</p>
      )}

      
      <section className="facility-stat-strip" aria-label="Location inventory summary">
        <div className="facility-stat-card">
          <span>Registered locations</span>
          <strong>{locations.length}</strong>
        </div>
        <div className="facility-stat-card">
          <span>Matching records</span>
          <strong>{filteredLocations.length}</strong>
        </div>
        <div className="facility-stat-card">
          <span>Geofence coverage</span>
          <strong>{locations.filter(loc => Number(loc.radius) > 0).length}</strong>
        </div>
      </section>


      <div className="expert-card arm-resource-card">
      <div className="expert-search-card arm-resource-toolbar">
        <div className="expert-search-row">
          <div className="expert-search-input-group">
            <Search size={18} className="text-muted" />
            <input
              type="text"
              placeholder="Search locations..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="expert-clean-input"
            />
            {searchQuery && <button type="button" className="facility-clear-search" aria-label="Clear location search" onClick={() => setSearchQuery('')}><X size={16} /></button>}
          </div>
          
          <div className="arm-toolbar-actions">
          <div className="expert-stats-badge">
            Showing <strong>{filteredLocations.length}</strong> of {locations.length}
          </div>
            {canWrite && (<button className="expert-btn-primary" onClick={() => { resetForm(); setShowModal(true); }}>
          <Plus size={16} aria-hidden="true" />
            Add Location
          </button>)}
          </div>
        </div>
      </div>
        {loading ? (
          <LoadingPanel label="Loading locations"/>
        ) : loadError ? (<div role="alert" className="arm-load-error">Unable to load locations. <button onClick={loadLocations}>Retry</button></div>) : filteredLocations.length === 0 ? (
          <div className="expert-empty">
            <p>No locations found.</p>
            {searchQuery
              ? <span>Try adjusting your search criteria.</span>
              : (canWrite
                  ? <span>Click "Add Location" to configure options.</span>
                  : <span>No locations configured yet.</span>)}
          </div>
        ) : (
          <>
            <div className="expert-table-wrapper">
              <table className="expert-table">
                <thead>
                  <tr>
                    <th>Location Name</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {currentLocations.map(loc => (
                    <tr key={loc.id}>
                      <td>
                        <span className="font-semibold text-dark">{loc.name}</span>
                      </td>
<td className="text-right"><button className="expert-btn-icon" onClick={()=>setDetail(loc)}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="expert-pagination">
                <span className="expert-page-info">Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredLocations.length)} of {filteredLocations.length} entries</span>
                <div className="expert-page-controls">
                  <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="expert-page-btn"><ChevronLeft size={16} /> Prev</button>
                  <span className="expert-page-current">{currentPage} / {totalPages}</span>
                  <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="expert-page-btn">Next <ChevronRight size={16} /></button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Add/Edit Modal — reachable only via HR-gated openers */}
      <FormalModal
        show={showModal}
        onClose={closeForm}
        title={editingLocation ? 'Edit Campus Location' : 'Add Location'}
        wide
        footer={
          <>
            <button className="expert-btn-secondary" onClick={closeForm} disabled={processing}>Cancel</button>
            <button className="expert-btn-primary" onClick={handleSave} disabled={processing}>
              {processing ? 'Saving...' : (editingLocation ? 'Update Location' : 'Save Location')}
            </button>
          </>
        }
      >
        <div className="loc-modal-split">
          <div className="loc-form-panel">
            <div className="loc-form-group">
              <label>Location Name <span className="text-danger">*</span></label>
              <input
                type="text"
                className="expert-clean-input border"
                value={locationForm.name}
                onChange={e => setLocationForm(prev => ({ ...prev, name: e.target.value }))}
                placeholder="e.g. Main Campus Building"
                disabled={processing}
                maxLength={150}
              />
            </div>

            <div className="loc-form-group">
              <label>Geofence Radius (Meters) <span className="text-danger">*</span></label>
              <input
                type="number"
                className="expert-clean-input border"
                value={locationForm.radius}
                onChange={e => setLocationForm(prev => ({ ...prev, radius: parseInt(e.target.value) || 50 }))}
                min="50"
                max={5000}
                disabled={processing}
              />
              <span className="loc-hint-text">Adjust this to cover the entire campus boundary.</span>
            </div>

            <div className="loc-coordinates-box">
              <div className="loc-form-group">
                <label>Latitude</label>
                <input
                  type="number"
                  className="expert-clean-input border font-mono text-muted"
                  value={Number(locationForm.latitude).toString()}
                  onChange={e => setLocationForm(prev => ({ ...prev, latitude: parseFloat(e.target.value) || 0 }))}
                  step="any"
                  disabled={processing}
                />
              </div>
              <div className="loc-form-group">
                <label>Longitude</label>
                <input
                  type="number"
                  className="expert-clean-input border font-mono text-muted"
                  value={Number(locationForm.longitude).toString()}
                  onChange={e => setLocationForm(prev => ({ ...prev, longitude: parseFloat(e.target.value) || 0 }))}
                  step="any"
                  disabled={processing}
                />
              </div>
            </div>

            <div className="loc-info-alert">
              <span>You can manually edit the coordinates above or simply <strong>click anywhere on the map</strong> to drop a pin.</span>
            </div>
          </div>

          <div className="loc-map-panel">
            <form onSubmit={searchMapLocation} className="loc-map-search">
              <div className="expert-search-input-group" style={{ height: '40px' }}>
                <Search size={16} className="text-muted" />
                <input
                  type="text"
                  placeholder="Search map for address or landmark..."
                  value={mapSearchQuery}
                  onChange={e => setMapSearchQuery(e.target.value)}
                  className="expert-clean-input"
                  style={{ fontSize: '0.875rem' }}
                />
                <button type="submit" className="loc-map-search-btn" disabled={searchingMap}>
                  {searchingMap ? 'Searching...' : 'Find'}
                </button>
              </div>
            </form>

            <div className="loc-map-container">
              <MapContainer
                center={mapCenter}
                zoom={15}
                scrollWheelZoom={true}
                style={{ height: '100%', width: '100%', zIndex: 0 }}
              >
                <TileLayer
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                />
                <MapInteraction setLocationForm={setLocationForm} />
                <MapUpdater center={mapCenter} />

                {locationForm.latitude !== 0 && locationForm.longitude !== 0 && (
                  <>
                    <Marker position={[locationForm.latitude, locationForm.longitude]} icon={customMarker} />
                    <Circle
                      center={[locationForm.latitude, locationForm.longitude]}
                      radius={locationForm.radius || 200}
                      pathOptions={{ color: '#0D9488', fillColor: '#0D9488', fillOpacity: 0.2 }}
                    />
                  </>
                )}
              </MapContainer>
            </div>
          </div>
        </div>
      </FormalModal>

      <FormalModal
        show={showConfirm}
        onClose={() => setShowConfirm(false)}
        title="Delete Campus Location"
        footer={
          <>
            <button className="expert-btn-secondary" onClick={() => setShowConfirm(false)} disabled={processing}>Cancel</button>
            <button className="expert-btn-primary bg-red" onClick={confirmDelete} disabled={processing}>
              {processing ? 'Processing...' : 'Yes, Delete Location'}
            </button>
          </>
        }
      >
        <div className="expert-confirm-body">
          <p className="expert-confirm-title">
            Remove <strong>{deleteTargetName}</strong>?
          </p>
          <div className="expert-confirm-note danger">
            <p>Locations used by schedules cannot be removed.</p>
          </div>
        </div>
      </FormalModal>
      {detail&&<FormalModal show={true} onClose={()=>setDetail(null)} title="Location Details" wide footer={<><button className="expert-btn-secondary" onClick={()=>setDetail(null)}>Close</button>{canWrite&&<><button className="expert-btn-icon danger" onClick={()=>{handleDeleteClick(detail.id,detail.name);setDetail(null);}}>Remove</button><button className="expert-btn-primary" onClick={()=>{handleEdit(detail);setDetail(null);}}>Edit</button></>}</>}><div className="arm-detail-grid"><div><span>Location Name</span><strong>{detail.name || "—"}</strong></div><div><span>Latitude</span><strong>{detail.latitude || "—"}</strong></div><div><span>Longitude</span><strong>{detail.longitude || "—"}</strong></div><div><span>Geofence Radius</span><strong>{`${detail.radius} m` || "—"}</strong></div></div>{Number.isFinite(Number(detail.latitude))&&Number.isFinite(Number(detail.longitude))&&<div className="arm-detail-map"><MapContainer center={[Number(detail.latitude),Number(detail.longitude)]} zoom={15} style={{height:280,width:'100%'}}><TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'/><Marker position={[Number(detail.latitude),Number(detail.longitude)]} icon={customMarker}/><Circle center={[Number(detail.latitude),Number(detail.longitude)]} radius={Number(detail.radius)||0}/></MapContainer></div>}</FormalModal>}
      {confirmation}
    </div>
  );
};

export default LocationsManagement;