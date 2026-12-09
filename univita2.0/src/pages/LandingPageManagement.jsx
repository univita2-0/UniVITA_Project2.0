import React,{useEffect,useState} from 'react';
import axios from 'axios';
import {toast} from 'react-toastify';
import {API_BASE} from '../api';
import ManageReasons from './ManageReasons';
import {auth,errorText,Button,Field,State,Modal,Confirm,normalize,equal,useUnsaved,NavigationConfirm} from './AdministrationUI';
import './LandingPageManagement.css';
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

const resolveImageSrc = (imgUrl) => {
  if (!imgUrl) return '';
  if (typeof imgUrl !== 'string') return '';
  if (imgUrl.startsWith('http://') || imgUrl.startsWith('https://') || imgUrl.startsWith('data:') || imgUrl.startsWith('blob:')) {
    return imgUrl;
  }
  const clean = imgUrl.startsWith('/') ? imgUrl : `/${imgUrl}`;
  return `${getBackendBaseUrl()}${clean}`;
};

const sortCourseModules = (cats) => {
  return (cats || []).map(cat => ({
    ...cat,
    courses: Array.isArray(cat.courses)
      ? [...cat.courses].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'accent', numeric: true }))
      : []
  }));
};

const DEFAULT_COURSES = sortCourseModules([
  {
    title: "Enhancement Courses (E-Learning)",
    badge: "Flexible Self-Paced",
    subtitle: "Self-paced digital modules designed for modern healthcare professionals.",
    description: "Enhance your clinical expertise with comprehensive online lectures, interactive case studies, and evidence-based practice guidelines.",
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
    description: "Master life-saving resuscitation techniques with hands-on high-fidelity simulation and official AHA certification upon completion.",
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
    description: "Equip yourself or your team with essential first aid, CPR, and AED response skills certified by the American Heart Association.",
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
    description: "Fulfill your professional regulatory commission requirements with accredited CPD units and advanced clinical seminars.",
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
  careers_title: 'Find Your Place in Healthcare Education',
  careers_description: 'Explore career opportunities across our clinical, instructional, administrative, and support teams.'
};

const sections={contact:'contact_details',courses:'courses_catalog',facilities:'facilities_gallery'};
const tabs=[['contact','Contact & Hours'],['courses','Training Catalog'],['facilities','Facility Gallery'],['reasons','Visit Reasons']];
const contactFields=[['address','Campus address',500],['email_admissions','Admissions email',254],['phone_secondary','Contact number',40],['hours_weekday','Monday – Friday',120],['hours_weekend','Saturday',120],['hours_sunday','Sunday',120]];
const clone=x=>JSON.parse(JSON.stringify(x));
const defaults={contact_details:DEFAULT_CONTACT,courses_catalog:DEFAULT_COURSES,facilities_gallery:DEFAULT_FACILITIES};
const unique=items=>new Set(items.map(normalize)).size===items.length;
const textOK=(v,max,required=false)=>typeof v==='string'&&v.trim().length<=max&&(!required||!!v.trim());
const trackError=t=>!textOK(t.title,120,true)?'Enter a training title (1–120 characters).':!textOK(t.badge||'',120)||!textOK(t.subtitle||'',300)||!textOK(t.description||'',2000)?'Training text exceeds the permitted length.':!Array.isArray(t.courses)||t.courses.some(x=>!textOK(x,200,true))||!unique(t.courses)?'Module names must be nonempty and unique (maximum 200 characters).':'';
const facError=f=>!textOK(f.name,100,true)||!textOK(f.description||'',250)?'Facility name is required; description must be at most 250 characters.':'';
function Photo({src,alt}){const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[src]);return failed?<div className="ua-photo-placeholder">Image unavailable</div>:<img src={resolveImageSrc(src)} alt={alt} loading="lazy" onError={()=>setFailed(true)}/>}
export default function LandingPageManagement({initialTab='contact'}){
 const [tab,setTab]=useState(initialTab),[saved,setSaved]=useState(null),[draft,setDraft]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(null),[track,setTrack]=useState(null),[gallery,setGallery]=useState(null),[moduleName,setModuleName]=useState(''),[search,setSearch]=useState(''),[progress,setProgress]=useState(null);
 const dirty=!!saved&&!!draft&&!equal(saved,draft);const guard=useUnsaved(dirty||!!track||!!gallery,busy);
 const key=sections[tab],sectionDirty=key&&saved&&draft&&!equal(saved[key],draft[key]);
 const update=(k,val)=>setDraft(p=>({...p,[k]:val}));
 const load=async()=>{setLoading(true);setError('');try{const {data}=await axios.get(`${API_BASE}/public/landing-content`,auth());if(!data||typeof data!=='object'||Array.isArray(data))throw Error();if(data.contact_details!=null&&(typeof data.contact_details!=='object'||Array.isArray(data.contact_details)))throw Error();if(data.courses_catalog!=null&&(!Array.isArray(data.courses_catalog)||data.courses_catalog.some(t=>!t||typeof t.title!=='string'||(t.courses!=null&&(!Array.isArray(t.courses)||t.courses.some(x=>typeof x!=='string'))))))throw Error();if(data.facilities_gallery!=null&&(!Array.isArray(data.facilities_gallery)||data.facilities_gallery.some(f=>!f||typeof f.name!=='string'||(f.images!=null&&(!Array.isArray(f.images)||f.images.some(x=>typeof x!=='string'))))))throw Error();const next={contact_details:{...DEFAULT_CONTACT,...(data.contact_details||{})},courses_catalog:sortCourseModules(data.courses_catalog??DEFAULT_COURSES),facilities_gallery:clone(data.facilities_gallery??DEFAULT_FACILITIES).map(f=>({...f,images:f.images||[]}))};setSaved(clone(next));setDraft(clone(next))}catch(e){setError(errorText(e,'Unable to load published website content. Editing is disabled.'))}finally{setLoading(false)}};useEffect(()=>{load()},[]);
 const validate=(k,val)=>{if(k==='contact_details'){for(const [field,label,max] of contactFields){if(!textOK(val[field]||'',max,field==='address'))return `${label} is invalid or too long.`}if(val.email_admissions&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.email_admissions))return 'Enter a valid admissions email.';if(val.phone_secondary&&!/^[+0-9() .\-]+$/.test(val.phone_secondary))return 'Enter a valid contact number.'}if(k==='courses_catalog'&&(!unique(val.map(t=>t.title))||val.some(t=>trackError(t))))return 'Training titles must be unique and every track must be valid.';if(k==='facilities_gallery'&&(!unique(val.map(f=>f.name))||val.some(f=>facError(f))))return 'Facility names must be unique and valid.';return ''};
 const publish=async()=>{if(!key||busy||!sectionDirty)return;const invalid=validate(key,draft[key]);if(invalid){toast.error(invalid);return}setBusy(true);try{const data=key==='contact_details'?(({privacy_url,...rest})=>rest)(draft[key]):draft[key];const r=await axios.put(`${API_BASE}/admin/landing-content/${key}`,{data},auth());if(r.data?.success!==true)throw Error();const actual=r.data.data??data;setSaved(p=>({...p,[key]:clone(actual)}));update(key,clone(actual));setConfirm(null);toast.success('Changes saved and published.')}catch(e){toast.error(errorText(e,'Publication failed. Your edits remain unsaved.'));setConfirm(null)}finally{setBusy(false)}};
 const applyTrack=()=>{if(!track)return;const err=trackError(track.value);if(err)return toast.error(err);if(draft.courses_catalog.some((t,i)=>i!==track.index&&normalize(t.title)===normalize(track.value.title)))return toast.error('A training track with that title already exists.');const next=clone(draft.courses_catalog);const v={...track.value,title:track.value.title.trim(),courses:track.value.courses.map(x=>x.trim()).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}))};if(track.index<0)next.push(v);else next[track.index]=v;update('courses_catalog',next);setTrack(null);setModuleName('')};
 const addModule=()=>{const n=moduleName.trim();if(!n||n.length>200)return toast.error('Enter a module name of 1–200 characters.');if(track.value.courses.some(x=>normalize(x)===normalize(n)))return toast.error('Module already exists.');setTrack(p=>({...p,value:{...p.value,courses:[...p.value.courses,n]}}));setModuleName('')};
 const applyGallery=()=>{const err=facError(gallery.value);if(err)return toast.error(err);if(draft.facilities_gallery.some((f,i)=>i!==gallery.index&&normalize(f.name)===normalize(gallery.value.name)))return toast.error('A facility with that name already exists.');const next=clone(draft.facilities_gallery);const v={...gallery.value,name:gallery.value.name.trim()};if(gallery.index<0)next.push(v);else next[gallery.index]=v;update('facilities_gallery',next);setGallery(null)};
 const upload=async(files)=>{if(!files.length||busy)return;if(files.length>20||files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>10*1024*1024||!f.size))return toast.error('Select up to 20 nonempty JPEG, PNG or WebP images, maximum 10 MB each.');setBusy(true);setProgress(0);try{const fd=new FormData();files.forEach(f=>fd.append('images',f));const {data}=await axios.post(`${API_BASE}/admin/landing/facilities/upload`,fd,{...auth(),onUploadProgress:e=>setProgress(e.total?Math.round(100*e.loaded/e.total):null)});const urls=data?.urls;if(!Array.isArray(urls)||!urls.length||urls.some(x=>typeof x!=='string'))throw Error();setGallery(p=>({...p,value:{...p.value,images:[...new Set([...(p.value.images||[]),...urls])]}}));toast.info('Photos uploaded. Apply to draft, then publish the gallery.')}catch(e){toast.error(errorText(e,'Image upload failed.'))}finally{setProgress(null);setBusy(false)}};
 const dismissModal=kind=>{const item=kind==='track'?track:gallery;if(item&&!item.readonly&&!equal(item.original,item.value)){setConfirm({kind:'closeEditor',editor:kind})}else{kind==='track'?setTrack(null):setGallery(null)}};
 const doConfirm=()=>{const c=confirm;if(c.kind==='publish'){publish();return}if(c.kind==='reload'){load()}if(c.kind==='discard'){update(key,clone(saved[key]))}if(c.kind==='defaults'){const next=key==='contact_details'?{...draft[key],...Object.fromEntries(contactFields.map(([k])=>[k,DEFAULT_CONTACT[k]]))}:clone(defaults[key]);update(key,next)}if(c.kind==='removeTrack')update('courses_catalog',draft.courses_catalog.filter((_,i)=>i!==c.index));if(c.kind==='removeFacility')update('facilities_gallery',draft.facilities_gallery.filter((_,i)=>i!==c.index));if(c.kind==='removeModule')setTrack(p=>({...p,value:{...p.value,courses:p.value.courses.filter((_,i)=>i!==c.index)}}));if(c.kind==='removePhoto')setGallery(p=>({...p,value:{...p.value,images:p.value.images.filter((_,i)=>i!==c.index)}}));if(c.kind==='closeEditor'){c.editor==='track'?setTrack(null):setGallery(null)}setConfirm(null)};
 const openTrack=(index,readonly=false)=>{const value=index<0?{title:'',badge:'',subtitle:'',description:'',courses:[]}:clone(draft.courses_catalog[index]);setModuleName('');setTrack({index,readonly,value,original:clone(value)})};
 const openGallery=index=>{const value=index<0?{name:'',description:'',images:[]}:clone(draft.facilities_gallery[index]);value.images=value.images||[];setGallery({index,value,original:clone(value)})};
 return <div className="ua-workspace ua-cms"><div className="ua-header"><p className="ua-subtitle">Manage public contact information, training listings, facility galleries and visit reasons.</p><div className="ua-actions"><Button disabled={busy||loading} onClick={()=>dirty?setConfirm({kind:'reload'}):load()}>Refresh</Button><Button onClick={()=>window.open(`${window.location.origin}/?public=1`,'_blank','noopener,noreferrer')}>View Website</Button></div></div><section className="ua-card"><div className="ua-tabs">{tabs.map(([id,label])=><button className="ua-tab" type="button" key={id} aria-pressed={tab===id} disabled={busy} onClick={()=>{setTab(id);setSearch('')}}>{label}{sections[id]&&draft&&saved&&!equal(draft[sections[id]],saved[sections[id]])?' •':''}</button>)}</div><div className="ua-pad ua-stack">{tab==='reasons'?<ManageReasons embedded/>:loading||error||!draft?<State loading={loading} error={error} onRetry={load}/>:<><p className="ua-notice">Edits remain local until published. Public homepage and Careers introduction text, scheduling, and booking rules remain separate.</p>{tab==='contact'&&<><section className="ua-card"><div className="ua-card-head"><h2>Contact Information</h2></div><div className="ua-pad ua-grid">{contactFields.slice(0,3).map(([k,label,max])=><div className={k==='address'?'ua-wide':''} key={k}><Field label={label+(k==='address'?' *':'')}><input type={k==='email_admissions'?'email':'text'} value={draft[key][k]||''} maxLength={max} onChange={e=>update(key,{...draft[key],[k]:e.target.value})}/></Field></div>)}</div></section><section className="ua-card"><div className="ua-card-head"><h2>Operating Hours</h2></div><div className="ua-pad ua-stack">{contactFields.slice(3).map(([k,label,max])=><Field key={k} label={label}><input value={draft[key][k]||''} maxLength={max} onChange={e=>update(key,{...draft[key],[k]:e.target.value})}/></Field>)}<small>These are public information labels, not booking or work schedule settings.</small></div></section></>}{tab==='courses'&&<><div className="ua-header"><div><h2>Training Catalog</h2><small>{draft[key].length} training tracks</small></div><Button primary onClick={()=>openTrack(-1)}>+ Add Training Track</Button></div><section className="ua-card"><div className="ua-filters"><div className="ua-search"><Field label="Search"><input value={search} placeholder="Search training tracks" onChange={e=>setSearch(e.target.value)}/></Field></div></div><div className="ua-table-wrap"><table className="ua-table"><thead><tr><th>Training Track</th><th>Curriculum Label</th><th>Modules</th><th>Action</th></tr></thead><tbody>{draft[key].map((t,i)=>({t,i})).filter(({t})=>normalize(t.title).includes(normalize(search))).map(({t,i})=><tr key={i}><td><strong>{t.title}</strong><small>{t.subtitle}</small></td><td>{t.badge||'—'}</td><td>{t.courses?.length||0}</td><td><div className="ua-actions"><Button onClick={()=>openTrack(i,true)}>View</Button><Button onClick={()=>openTrack(i)}>Edit</Button><Button danger onClick={()=>setConfirm({kind:'removeTrack',index:i})}>Remove</Button></div></td></tr>)}</tbody></table></div>{!draft[key].some(t=>normalize(t.title).includes(normalize(search)))&&<State empty="No training tracks found."/>}</section></>}{tab==='facilities'&&<><div className="ua-header"><div><h2>Facility Gallery</h2><small>{draft[key].length} facility groups</small></div><Button primary onClick={()=>openGallery(-1)}>+ Add Facility Group</Button></div><div className="ua-grid">{draft[key].map((f,i)=><section key={i} className="ua-card ua-pad ua-stack"><div className="ua-facility">{f.images?.[0]?<Photo src={f.images[0]} alt={f.name}/>:<div className="ua-photo-placeholder">No photo</div>}<div className="ua-grow"><h3>{f.name}</h3><small>{f.images?.length||0} photos</small><p className="ua-muted">{f.description}</p></div></div><div className="ua-actions"><Button onClick={()=>openGallery(i)}>Manage Photos</Button><Button danger onClick={()=>setConfirm({kind:'removeFacility',index:i})}>Remove</Button></div></section>)}</div>{!draft[key].length&&<State empty="No facility groups."/>}</>}<div className="ua-header ua-section-footer"><span className={sectionDirty?'ua-muted':'ua-status'}>{sectionDirty?'Unpublished changes':'No unsaved changes'}</span><div className="ua-actions"><Button disabled={busy} onClick={()=>setConfirm({kind:'defaults'})}>Restore Section Defaults</Button><Button disabled={!sectionDirty||busy} onClick={()=>setConfirm({kind:'discard'})}>Discard</Button><Button primary disabled={!sectionDirty||busy} onClick={()=>{const err=validate(key,draft[key]);if(err)toast.error(err);else setConfirm({kind:'publish'})}}>Save & Publish</Button></div></div></>}</div></section>{track&&!confirm&&<Modal title={track.readonly?'Training Track Details':track.index<0?'Add Training Track':'Edit Training Track'} width={680} onClose={()=>dismissModal('track')} footer={<><Button onClick={()=>dismissModal('track')}>{track.readonly?'Close':'Cancel'}</Button>{!track.readonly&&<Button primary onClick={applyTrack}>Apply to Draft</Button>}</>}><div className="ua-grid">{[['title','Track title *',120],['badge','Curriculum label',120],['subtitle','Short description',300],['description','Detailed description',2000]].map(([k,label,max])=><div key={k} className={k==='subtitle'||k==='description'?'ua-wide':''}><Field label={label}>{track.readonly?<p className="ua-break">{track.value[k]||'—'}</p>:k==='description'?<textarea maxLength={max} value={track.value[k]||''} onChange={e=>setTrack(p=>({...p,value:{...p.value,[k]:e.target.value}}))}/>:<input maxLength={max} value={track.value[k]||''} onChange={e=>setTrack(p=>({...p,value:{...p.value,[k]:e.target.value}}))}/>}</Field></div>)}</div><section className="ua-card ua-pad ua-stack"><div className="ua-header"><h3>Included Modules</h3><small>{track.value.courses.length} modules</small></div><div className="ua-module-list">{track.value.courses.map((m,i)=><div className="ua-row" key={i}><span className="ua-grow">{m}</span>{!track.readonly&&<Button danger onClick={()=>setConfirm({kind:'removeModule',index:i})}>Remove</Button>}</div>)}</div>{!track.readonly&&<div className="ua-row"><div className="ua-grow"><Field label="Module name"><input maxLength={200} value={moduleName} onChange={e=>setModuleName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addModule()}}}/></Field></div><Button onClick={addModule}>Add Module</Button></div>}</section></Modal>}{gallery&&!confirm&&<Modal title={gallery.index<0?'Add Facility Group':'Manage Facility Photos'} width={900} busy={busy} onClose={()=>dismissModal('gallery')} footer={<><Button disabled={busy} onClick={()=>dismissModal('gallery')}>Cancel</Button><Button primary disabled={busy} onClick={applyGallery}>Apply to Draft</Button></>}><div className="ua-grid"><Field label="Facility name *"><input maxLength={100} value={gallery.value.name} onChange={e=>setGallery(p=>({...p,value:{...p.value,name:e.target.value}}))}/></Field><Field label="Public gallery description"><input maxLength={250} value={gallery.value.description||''} onChange={e=>setGallery(p=>({...p,value:{...p.value,description:e.target.value}}))}/></Field></div><div className="ua-header"><h3>Photos ({gallery.value.images.length})</h3><label className="ua-btn ua-upload">Upload Photos<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';upload(files)}}/></label></div>{busy&&<p role="status">Uploading {progress==null?'…':`${progress}%`}</p>}<small>JPEG, PNG or WebP. Up to 20 photos per upload; 10 MB each. The first photo is the thumbnail.</small><div className="ua-photo-grid">{gallery.value.images.map((url,i)=><div className="ua-photo" key={`${url}-${i}`}><Photo src={url} alt={`${gallery.value.name} photo ${i+1}`}/><small>{i===0?'Thumbnail':`Photo ${i+1}`}</small><Button danger disabled={busy} onClick={()=>setConfirm({kind:'removePhoto',index:i})}>Remove</Button></div>)}</div>{!gallery.value.images.length&&<State empty="No photos in this gallery."/>}</Modal>}{confirm&&<Confirm title={{publish:'Publish Website Changes',defaults:'Restore Section Defaults',reload:'Discard Unsaved Changes',discard:'Discard Section Changes',closeEditor:'Discard Editor Changes',removeTrack:'Remove Training Track',removeFacility:'Remove Facility Group',removeModule:'Remove Module',removePhoto:'Remove Photo'}[confirm.kind]} label={confirm.kind==='publish'?'Publish Changes':confirm.kind==='defaults'?'Load Defaults':'Confirm'} danger={confirm.kind.startsWith('remove')} busy={busy} onClose={()=>setConfirm(null)} onConfirm={doConfirm}><p>{confirm.kind==='publish'?'Publish the current section to the public website? Other sections remain unchanged.':confirm.kind==='defaults'?'Load defaults for this section only. They are not published until you save.':confirm.kind.startsWith('remove')?'Remove the selected item from the draft? Published content is unchanged until you save.':'Unsaved edits will be discarded.'}</p>{confirm.kind==='removePhoto'&&<small>The physical file is not deleted automatically.</small>}</Confirm>}<NavigationConfirm guard={guard}/></div>}
