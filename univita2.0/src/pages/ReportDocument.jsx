import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

// Shared styles are used in both the screen preview and isolated print document.
export const documentStyles = `
.ur-doc,.ur-doc *{box-sizing:border-box}
.ur-doc{font:12px/1.5 Arial,Helvetica,sans-serif;color:#17232d;background:#fff;overflow-wrap:anywhere;text-align:left;letter-spacing:normal}
.ur-doc h1,.ur-doc h2,.ur-doc h3,.ur-doc p,.ur-doc dl,.ur-doc dd{margin:0;padding:0;line-height:1.45}
.ur-doc .ur-letterhead{text-align:center;padding-bottom:12px;border-bottom:2px solid #334155;margin-bottom:14px}
.ur-doc .ur-institution{font-size:22px;font-weight:700;letter-spacing:.65px;color:#142535}
.ur-doc .ur-institution-line{font-size:11px;color:#475569;line-height:1.5}
.ur-doc .ur-title{text-align:center;font-size:16px;font-weight:700;margin:0 0 12px;color:#142535;line-height:1.35;text-transform:uppercase}
.ur-doc .ur-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 20px;border-top:1px solid #ccd5db;border-bottom:1px solid #ccd5db;padding:9px 0;margin:0 0 14px}
.ur-doc .ur-meta>div{display:grid;grid-template-columns:minmax(90px,auto) minmax(0,1fr);gap:8px;align-items:start}
.ur-doc .ur-meta dt{font-size:11px;font-weight:700;color:#445566}.ur-doc .ur-meta dd{font-size:11px;min-width:0}
.ur-doc .ur-section{margin:12px 0}.ur-doc .ur-section-title{font-size:12px;font-weight:700;margin:0 0 6px;color:#142535;break-after:avoid}
.ur-doc .ur-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px;margin:0 0 12px}
.ur-doc .ur-summary>div{border:1px solid #ccd5db;padding:8px 10px;display:grid;gap:3px;min-width:0;break-inside:avoid}.ur-doc .ur-summary span{font-size:10px;color:#475569}.ur-doc .ur-summary strong{font-size:15px;font-variant-numeric:tabular-nums}
.ur-doc .ur-table{width:100%;border-collapse:collapse;border-spacing:0;font-size:11px;line-height:1.4;margin:0;table-layout:auto;max-width:100%}
.ur-doc .ur-table th,.ur-doc .ur-table td{border:1px solid #cbd5dc;padding:7px 8px;text-align:left;vertical-align:top;white-space:normal;overflow-wrap:anywhere;position:static;max-width:none;min-width:0;font:inherit;color:inherit}
.ur-doc .ur-table th{background:#eaf0f3;font-size:10.5px;font-weight:700;color:#263846;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.ur-doc .ur-table td.ur-num,.ur-doc .ur-table th.ur-num{text-align:right;font-variant-numeric:tabular-nums}
.ur-doc .ur-table.ur-dense td,.ur-doc .ur-table.ur-dense th{padding:5px 4px;font-size:10px}
.ur-doc .ur-table.ur-request-table{table-layout:fixed}.ur-doc .ur-table thead{display:table-header-group}.ur-doc .ur-table tr{break-inside:avoid;page-break-inside:avoid}
.ur-doc .ur-fields{display:grid;grid-template-columns:minmax(130px,30%) minmax(0,1fr);border:1px solid #cbd5dc;margin:0}
.ur-doc .ur-fields dt,.ur-doc .ur-fields dd{padding:7px 10px;border-bottom:1px solid #cbd5dc;font-size:11px;min-width:0;white-space:pre-wrap}
.ur-doc .ur-fields dt{background:#eaf0f3;font-weight:700;color:#263846;print-color-adjust:exact;-webkit-print-color-adjust:exact}.ur-doc .ur-fields dd{border-left:1px solid #cbd5dc}.ur-doc .ur-fields> :nth-last-child(-n+2){border-bottom:0}
.ur-doc .ur-note{font-size:10.5px;color:#435261;line-height:1.5;margin:8px 0;white-space:pre-wrap}.ur-doc .ur-observation{border:1px solid #cbd5dc;padding:10px;white-space:pre-wrap}
.ur-doc .ur-signatures{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;margin:14px 0 16px;padding-top:32px;break-inside:avoid;page-break-inside:avoid;text-align:center}
.ur-doc .ur-signatures>div{border-top:1px solid #475569;padding:6px 2px 0;display:flex;flex-direction:column;gap:2px;min-width:0}.ur-doc .ur-signatures strong{font-size:10.5px}.ur-doc .ur-signatures small{font-size:9px;color:#475569}
.ur-doc .ur-footer{border-top:1px solid #94a3b8;padding-top:8px;display:grid;gap:3px;font-size:10px;line-height:1.45;break-inside:avoid;page-break-inside:avoid}.ur-doc .ur-footer strong{font-size:10px;letter-spacing:.2px}
.ur-doc .ur-empty{text-align:center!important;color:#64748b;padding:18px!important}
@media print{.ur-doc{font-size:10pt;line-height:1.4;color:#111}.ur-doc .ur-institution{font-size:17pt}.ur-doc .ur-title{font-size:12pt}.ur-doc .ur-table td,.ur-doc .ur-table th{font-size:8.5pt;padding:5px 5px}.ur-doc .ur-table.ur-dense td,.ur-doc .ur-table.ur-dense th{font-size:7.5pt;padding:4px 3px}.ur-doc .ur-fields dt,.ur-doc .ur-fields dd{font-size:9pt}.ur-doc .ur-letterhead,.ur-doc .ur-meta,.ur-doc .ur-summary{break-inside:avoid}.ur-doc .ur-section-title{break-after:avoid}.ur-doc .ur-letterhead{padding-bottom:8px;margin-bottom:9px}.ur-doc .ur-title{margin-bottom:8px}.ur-doc .ur-meta{padding:6px 0;margin-bottom:9px}.ur-doc .ur-summary{margin-bottom:8px}.ur-doc .ur-summary>div{padding:6px 8px}.ur-doc .ur-section{margin:8px 0}.ur-doc .ur-signatures{padding-top:24px;margin:10px 0}.ur-doc .ur-note{margin:5px 0}.ur-doc .ur-note,.ur-doc .ur-footer{font-size:8pt}}
`;
const previewStyles = `
.ur-overlay{position:fixed;inset:0;z-index:1800;background:rgba(15,30,45,.58);display:flex;justify-content:center;align-items:center;padding:16px;backdrop-filter:blur(2px);box-sizing:border-box}
.ur-dialog{width:min(900px,100%);max-height:92vh;display:flex;flex-direction:column;background:#fff;border:1px solid #dfe6eb;border-radius:10px;overflow:hidden;color:#172b3b;font:13px/1.4 Arial,Helvetica,sans-serif;box-shadow:0 18px 55px #14263733;min-width:0}
.ur-dialog.ur-landscape{width:min(1180px,100%)}.ur-dialog>header,.ur-dialog>footer{display:flex;align-items:center;justify-content:space-between;padding:12px 18px;gap:10px;flex-shrink:0;background:#fff}.ur-dialog>header{border-bottom:1px solid #e2e8ee}.ur-dialog>footer{border-top:1px solid #e2e8ee;background:#f8fafb;justify-content:flex-end}.ur-dialog>header h2{font-size:17px;font-weight:650;line-height:1.4;margin:0}.ur-dialog .ur-subtitle{font-size:11px;color:#64748b;margin:3px 0 0}.ur-dialog .ur-paper-scroll{overflow:auto;min-height:0;background:#eef2f5;padding:16px 20px;overscroll-behavior:contain}.ur-dialog .ur-doc{width:100%;max-width:760px;min-width:600px;margin:0 auto;padding:24px 28px;border:1px solid #dce3e8;box-shadow:0 1px 4px #1426370b}.ur-dialog.ur-landscape .ur-doc{max-width:1100px;min-width:940px;padding:22px 24px}.ur-dialog button{font:600 12px/1.3 Arial,Helvetica,sans-serif;min-height:36px;padding:7px 12px;border:1px solid #d7e1e7;border-radius:6px;background:#fff;color:#25394a;cursor:pointer;white-space:nowrap}.ur-dialog button.ur-primary{background:#087f75;border-color:#087f75;color:white}.ur-dialog button:disabled{opacity:.5;cursor:not-allowed}.ur-dialog button:focus-visible{outline:2px solid #0d9488;outline-offset:2px}.ur-dialog .ur-close{border:0;padding:5px 9px;font-size:20px}.ur-dialog .ur-error{font-size:12px;color:#a82424;padding:8px 18px;margin:0;background:#fff4f4}.ur-dialog .ur-format{margin-right:auto;color:#64748b;font-size:11px}@media(max-width:600px){.ur-overlay{padding:8px}.ur-dialog .ur-paper-scroll{padding:10px}.ur-dialog>header,.ur-dialog>footer{padding:10px 12px}.ur-dialog .ur-format{display:none}}
`;
const display = v => v == null || String(v).trim()==='' ? 'Not recorded' : v;
export const reportTimestamp = value => { const raw=String(value??'');const d=value instanceof Date?value:new Date(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(raw)&&!/(Z|[+-]\d{2}:?\d{2})$/i.test(raw)?raw.replace(' ','T')+'+08:00':raw);return Number.isNaN(d.getTime())?'Not recorded':new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).format(d); };
export const reportDate = value => { const s=String(value||'').slice(0,10);const d=new Date(`${s}T00:00:00Z`);return Number.isNaN(d.getTime())?'Not recorded':d.toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}); };
export function ReportTable({headers,rows,dense=false,numeric=[]}){const requestColumns=headers.length===9&&headers.includes('Review Remarks')?[8,14,11,11,8,18,13,9,8]:null;return <table className={`ur-table${dense?' ur-dense':''}${requestColumns?' ur-request-table':''}`}>{requestColumns&&<colgroup>{requestColumns.map((w,i)=><col key={i} style={{width:`${w}%`}}/>)}</colgroup>}<thead><tr>{headers.map((h,i)=><th key={i} scope="col" className={numeric.includes(i)?'ur-num':undefined}>{h}</th>)}</tr></thead><tbody>{rows.length?rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j} className={numeric.includes(j)?'ur-num':undefined}>{display(v)}</td>)}</tr>):<tr><td className="ur-empty" colSpan={headers.length}>No records for this period.</td></tr>}</tbody></table>;}
export function ReportFields({fields}){return <dl className="ur-fields">{fields.map(([k,v],i)=><React.Fragment key={i}><dt>{k}</dt><dd>{display(v)}</dd></React.Fragment>)}</dl>;}
export function ReportSection({title,children}){return <section className="ur-section"><h3 className="ur-section-title">{title}</h3>{children}</section>;}
export function ReportDocument({title,metadata=[],summary=[],children,signatures=['Prepared By','Reviewed By','Authorized Signatory'],confidential='CONFIDENTIAL — AUTHORIZED INTERNAL USE ONLY',footer='Handle according to institutional records-management and data privacy requirements.'}){return <article className="ur-doc" data-report-document="true"><header className="ur-letterhead"><h1 className="ur-institution">HCT ACADEMY</h1><p className="ur-institution-line">Healthcare Training Center &amp; Clinical Simulation Laboratories</p><p className="ur-institution-line">611 Shaw Boulevard, Pasig City, Metro Manila</p><p className="ur-institution-line">UniVITA · Institutional Reports</p></header><h2 className="ur-title">{title}</h2>{metadata.length>0&&<dl className="ur-meta">{metadata.map(([k,v],i)=><div key={i}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</dl>}{summary.length>0&&<div className="ur-summary">{summary.map(([k,v],i)=><div key={i}><span>{k}</span><strong>{display(v)}</strong></div>)}</div>}{children}{signatures.length>0&&<div className="ur-signatures">{signatures.map(s=><div key={s}><strong>{s}</strong><small>Name / Signature / Date</small></div>)}</div>}<footer className="ur-footer"><strong>{confidential}</strong><p>{footer}</p></footer></article>;}

// Print only the rendered report, without application layout, scrolling containers,
// global print rules, or modal overlays. No network requests or HTML from records.
export async function printReportDocument(element,orientation='portrait',guard=()=>true){
 if(!element||!guard())throw new Error('Report unavailable');
 const frame=document.createElement('iframe');frame.title='Printable report';frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;
 Object.assign(frame.style,{position:'fixed',left:'-10000px',top:'0',width:orientation==='landscape'?'1123px':'794px',height:orientation==='landscape'?'794px':'1123px',border:'0',opacity:'0',pointerEvents:'none'});
 document.body.appendChild(frame);
 const cleanup=()=>{frame.remove();window.removeEventListener('pagehide',cleanup);};
 try{const doc=frame.contentDocument,win=frame.contentWindow;if(!doc||!win)throw new Error('Print unavailable');
 doc.open();doc.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>UniVITA Report</title></head><body></body></html>');doc.close();
 const style=doc.createElement('style');style.textContent=documentStyles+`\n@page{size:A4 ${orientation==='landscape'?'landscape':'portrait'};margin:12mm 14mm}html,body{margin:0!important;padding:0!important;background:white;color:#111}body>.ur-doc{margin:0!important;padding:0!important;width:100%!important;min-width:0!important;max-width:none!important;border:0!important;box-shadow:none!important}`;doc.head.appendChild(style);
 doc.body.appendChild(doc.importNode(element,true));
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 if(!guard()||!element.isConnected)throw new Error('Report unavailable');
 win.addEventListener('afterprint',cleanup,{once:true});window.addEventListener('pagehide',cleanup,{once:true});
 win.focus();win.print();
 }catch(err){cleanup();throw err;}
}
export function ReportPreview({children,onClose,orientation='portrait',subtitle,preparePrint,canPrint=true,guard=()=>true,title='Report Preview'}){
 const body=useRef(null),busy=useRef(false),active=useRef(true),latestGuard=useRef(guard),closeRef=useRef(onClose);latestGuard.current=guard;closeRef.current=onClose;
 const [printing,setPrinting]=useState(false),[error,setError]=useState('');
 useEffect(()=>{active.current=true;const esc=e=>{if(e.key==='Escape'&&!busy.current)closeRef.current();};document.addEventListener('keydown',esc);return()=>{active.current=false;document.removeEventListener('keydown',esc);};},[]);
 const handlePrint=async()=>{if(busy.current||!canPrint||!latestGuard.current())return;busy.current=true;setPrinting(true);setError('');try{if(preparePrint)await preparePrint();if(!active.current||!latestGuard.current())return;await printReportDocument(body.current?.querySelector('[data-report-document]'),orientation,()=>active.current&&latestGuard.current());}catch(e){if(active.current)setError('Unable to prepare report for printing. Please try again.');}finally{busy.current=false;if(active.current)setPrinting(false);}};
 return createPortal(<div className="ur-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy.current)onClose();}}><style>{documentStyles+previewStyles}</style><section className={`ur-dialog ${orientation==='landscape'?'ur-landscape':''}`} role="dialog" aria-modal="true" aria-label={title}><header><div><h2>{title}</h2>{subtitle&&<p className="ur-subtitle">{subtitle}</p>}</div><button className="ur-close" type="button" onClick={onClose} disabled={printing} aria-label="Close">×</button></header><div className="ur-paper-scroll" ref={body}>{children}</div>{error&&<p className="ur-error" role="alert">{error}</p>}<footer>{canPrint&&<span className="ur-format">A4 · {orientation==='landscape'?'Landscape':'Portrait'}</span>}<button type="button" onClick={onClose} disabled={printing}>Close</button>{canPrint&&<button className="ur-primary" type="button" disabled={printing} onClick={handlePrint}>{printing?'Preparing…':'Print / Save as PDF'}</button>}</footer></section></div>,document.body);
}
