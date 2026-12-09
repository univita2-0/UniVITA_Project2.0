export const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export const adjustmentFields = [ ['transport_allowance','Transport allowance'], ['meal_allowance','Meal allowance'], ['housing_allowance','Housing allowance'], ['bonus','Bonus / 13th month'], ['mbf_deduction','MBF'], ['loan_deduction','Loans / advances'], ['other_deduction','Other deductions'] ];
export const blankAdjustments = () => Object.fromEntries(adjustmentFields.map(([k]) => [k,'0']));
export const normalize = v => String(v ?? '').trim().toLowerCase();
export const canPrepare = p => normalize(p?.role)==='instructor' && normalize(p?.status)==='active' && normalize(p?.employment_status)==='active';
export const allowanceEligible = p => normalize(p?.contract_type)==='regular' || normalize(p?.employment_type)==='part-time';
export const money = v => v == null || v === '' || !Number.isFinite(Number(v)) ? '—' : `₱${Number(v).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
export const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
export const phToday = (date=new Date()) => { const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(p=>[p.type,p.value])); return `${parts.year}-${parts.month}-${parts.day}`; };
export const periodFor = (year,month,cutoff) => { const mm=String(month).padStart(2,'0'); const previous=new Date(Date.UTC(year,month-2,26)); return {label:`${months[month-1]} ${year} | ${cutoff}`, start:cutoff==='11-25'?`${year}-${mm}-11`:previous.toISOString().slice(0,10),end:`${year}-${mm}-${cutoff==='11-25'?'25':'10'}`}; };
export const dateText = d => { if(!d)return '—'; const raw=String(d).slice(0,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return '—'; const date=new Date(`${raw}T12:00:00Z`); return Number.isNaN(+date)?'—':date.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}); };
export const statusLabel = s => normalize(s)==='paid'?'Paid':normalize(s)==='pending'?'Awaiting Payment':'Not finalized';
export const parseAdjustments = (values,employee) => Object.fromEntries(adjustmentFields.map(([k,label])=>{ const value=String(values[k]??'0').trim(); if(!/^\d+(?:\.\d{1,2})?$/.test(value)||Number(value)>1000000)throw Error(`${label}: enter 0–1,000,000 (up to 2 decimals).`); if(!allowanceEligible(employee)&&['transport_allowance','meal_allowance','housing_allowance'].includes(k)&&Number(value)>0)throw Error('Allowances are not permitted for this classification.'); return [k,Number(value)]; }));
export const deductionKeys=['tax_deduction','sss_deduction','philhealth_deduction','pagibig_deduction','mbf_deduction','loan_deduction','other_deduction','late_deduction'];
export const deductions = r => r && deductionKeys.every(k=>r[k]!=null && r[k]!=='' && Number.isFinite(Number(r[k]))) ? Math.round(deductionKeys.reduce((sum,k)=>sum+Number(r[k]),0)*100)/100 : null;
export const totalsMismatch = r => deductions(r)!=null && r.gross_pay!=null && r.net_pay!=null && Math.abs(num(r.gross_pay)-deductions(r)-num(r.net_pay))>0.011;
export const totals = rows => rows.reduce((a,r)=>({gross:a.gross+num(r.gross_pay),ded:a.ded+num(deductions(r)),net:a.net+num(r.net_pay)}),{gross:0,ded:0,net:0});
export const matches = (p,q) => [p.full_name,p.employee_id,p.position_level,p.position].some(v=>normalize(v).includes(normalize(q)));
export const csvCell = v => {const s=String(v??'');return `"${(/^[\s]*[=+@\-]/.test(s)?"'":"")+s.replaceAll('"','""')}"`;};
export const salaryBasis = p => { let info={};try{info=typeof p.additional_info==='string'?JSON.parse(p.additional_info||'{}'):p.additional_info||{};}catch{return {basis:'Unavailable',rate:null};} return info?.compensation_basis==='hourly'?{basis:'Hourly',rate:info.hourly_rate}:{basis:'Monthly',rate:null}; };

// MySQL audit timestamps are Philippine wall-clock strings, not UTC.
export const timestampText = value => {if(!value)return 'Not recorded';const m=/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::\d{2})?$/.exec(String(value));if(!m||Number(m[2])>23||Number(m[3])>59||dateText(m[1])==='—')return 'Not recorded';const h=Number(m[2]);return `${dateText(m[1])} · ${h%12||12}:${m[3]} ${h>=12?'PM':'AM'}`;};
