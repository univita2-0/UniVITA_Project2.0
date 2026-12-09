// Presentation helpers. The server remains authoritative for every decision.
export const statusOf = value => {
  const s = String(value ?? '').trim().toLowerCase();
  return ['pending', 'approved', 'rejected', 'cancelled'].includes(s) ? s : 'unknown';
};
export const dateOnly = value => {
  const match = String(value ?? '').match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
};
export const timeLabel = value => {
  const raw=String(value ?? '').trim();
  const m=raw.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:\s*(AM|PM))?$/i);
  if(!m) return '—';
  let h=Number(m[1]); const minute=Number(m[2]);
  if(minute>59) return '—';
  if(m[3]) {if(h<1||h>12)return '—'; return `${h}:${m[2]} ${m[3].toUpperCase()}`;}
  return h<24 ? `${h%12||12}:${m[2]} ${h<12?'AM':'PM'}` : '—';
};
export const dateLabel = value => {
  const d = dateOnly(value);
  return d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric', timeZone:'UTC' }) : '—';
};
// SQL DATETIME values are already Philippine local time. Convert only explicit offsets.
export const timestampLabel = value => {
  const raw=String(value ?? '').trim();
  if(!raw||raw==='—') return '—';
  if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return dateLabel(raw);
  const local=raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*(?:AM|PM))?)$/i);
  if(local){const t=timeLabel(local[2]);return t==='—'?'—':`${dateLabel(local[1])} · ${t}`;}
  if(/^\d{4}-\d{2}-\d{2}[ T]/.test(raw)&&/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)){
    const instant=new Date(raw.replace(' ','T'));if(Number.isNaN(instant.getTime()))return '—';
    const opts={timeZone:'Asia/Manila'};
    return `${instant.toLocaleDateString('en-US',{...opts,month:'short',day:'numeric',year:'numeric'})} · ${instant.toLocaleTimeString('en-US',{...opts,hour:'numeric',minute:'2-digit',hour12:true})}`;
  }
  return '—';
};
export const dateRange = (start, end) => dateOnly(start) === dateOnly(end) ? dateLabel(start) : `${dateLabel(start)} – ${dateLabel(end)}`;
export const label = value => String(value ?? '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || '—';
export function uniqueRows(rows) {
  if (!Array.isArray(rows) || rows.some(r => !r || r.id == null || String(r.id).trim() === '')) throw new Error('Unexpected server response.');
  // SQL joins can repeat a request; never count or submit the same ID twice.
  return [...new Map(rows.map(r => [String(r.id), r])).values()];
}
export function groupLeave(rows) {
  const groups = new Map();
  for (const r of uniqueRows(rows)) {
    // No submission-group identifier exists. Group only matching, contiguous
    // rows with identical submission timestamp, evidence and review state.
    const key = JSON.stringify([r.user_id, r.employee_id, r.type, r.reason, r.submitted_at || `row:${r.id}`, r.image_url, statusOf(r.status), r.admin_remarks, r.reviewed_at, r.reviewed_by ?? null, r.reviewer_name ?? r.reviewed_by_name ?? null, r.is_paid]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const result = [];
  for (const items of groups.values()) {
    items.sort((a,b) => dateOnly(a.request_date).localeCompare(dateOnly(b.request_date)));
    let g;
    for (const row of items) {
      const day = dateOnly(row.request_date);
      const adjacent = g && day && (Date.parse(day) - Date.parse(g.end_date) === 86400000);
      if (!adjacent || g.ids.length >= 30) {
        g = {...row, ids: [], entries: [], start_date: day, end_date: day, days: 0};
        result.push(g);
      }
      g.ids.push(row.id); g.entries.push(row); g.end_date = day;
      g.days += row.duration === 'Whole Day' ? 1 : /half/i.test(row.duration || '') ? 0.5 : 0;
    }
  }
  return result;
}
export const rangeOf = (kind, r) => kind === 'leave' ? [r.start_date, r.end_date] : [dateOnly(kind === 'correction' ? r.attendance_date : r.date), dateOnly(kind === 'correction' ? r.attendance_date : r.date)];
export const matchesRange = (kind, r, from, to) => {
  if (!from && !to) return true;
  const [start, end] = rangeOf(kind, r);
  return !!start && !!end && (!from || end >= from) && (!to || start <= to);
};
export const correctionLabel = r => r.correction_type ? label(r.correction_type) : r.requested_clock_in ? 'Clock In' : r.requested_clock_out ? 'Clock Out' : 'Correction';
export const durationLabel = (start, end) => {
  const minutes = v => { const m = String(v ?? '').match(/^(\d{2}):(\d{2})/); return m ? Number(m[1])*60+Number(m[2]) : NaN; };
  const total = minutes(end) - minutes(start);
  return Number.isFinite(total) && total > 0 ? `${Math.floor(total/60)}h ${total%60}m` : '—';
};
export function overtimeEnded(r, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Manila', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'}).formatToParts(now);
  const get = k => parts.find(p => p.type === k)?.value;
  const stamp = `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
  const d = dateOnly(r.date), t = String(r.end_time ?? '').slice(0,8);
  return !!d && /^\d{2}:\d{2}(?::\d{2})?$/.test(t) && `${d} ${t.length === 5 ? t+':00' : t}` <= stamp;
}
export const evidencePath = r => r.image_url || r.selfie_url || r.attachment || '';
export const permissionFor = (kind, decision) => kind === 'leave' ? `leaves:${decision === 'approved' ? 'approve' : 'reject'}` : kind === 'overtime' ? `overtime:${decision === 'approved' ? 'approve' : 'reject'}` : kind === 'correction' ? 'corrections:review' : 'appeals:review';
export function decisionRequest(kind, r, decision, remarks, verified) {
  const body = { status: decision, admin_remarks: remarks.trim() || null };
  if (kind === 'leave') return { path:'/leave-requests/batch-status', body:{...body, ids:r.ids, status:label(decision)} };
  if (kind === 'correction') return { path:`/attendance/corrections/${r.id}/review`, body };
  if (kind === 'appeal') return { path:`/attendance-appeals/${r.id}/status`, body };
  return { path:`/overtime-requests/${r.id}/status`, body:{...body, evidence_verified: decision === 'approved' && verified} };
}

// Navigation aliases preserve existing dashboard and notification destinations.
const REQUEST_ROUTES = Object.freeze({
  'employee-requests': ['leave', 'pending'],
  'leave-management': ['leave', 'pending'],
  'leave-balances': ['leave', 'balances'],
  'attendance-correction': ['correction', 'pending'],
  'attendance-correction-audit': ['correction', 'pending'], // legacy link only
  'attendance-appeals': ['appeal', 'pending'],
  'overtime-requests': ['overtime', 'pending']
});
export const isRequestRoute = route => Object.prototype.hasOwnProperty.call(REQUEST_ROUTES, route);
export const requestRouteOptions = route => {
  const [initialTab, initialView] = isRequestRoute(route) ? REQUEST_ROUTES[route] : REQUEST_ROUTES['employee-requests'];
  return {initialTab, initialView};
};
export const requestViews = kind => [
  ['pending', 'Pending'], ['history', 'History'],
  ...(kind === 'leave' ? [['balances', 'Leave Balances']] : [])
];
export const normalizeRequestView = (kind, view) => requestViews(kind).some(([id]) => id === view) ? view : 'pending';

// Mirror the existing approval rule: each request date consumes its own calendar year's balance.
export function leaveCostsByYear(entries) {
  const totals=new Map();
  for(const row of entries||[]) {
    const d=dateOnly(row.request_date);
    const cost=row.duration==='Whole Day'?1:['1st Half','2nd Half'].includes(row.duration)?0.5:null;
    if(!d||cost===null)throw new Error('Invalid leave date or duration.');
    const y=Number(d.slice(0,4));
    totals.set(y,(totals.get(y)||0)+cost);
  }
  if(!totals.size)throw new Error('No requested leave dates.');
  return [...totals].sort(([a],[b])=>a-b).map(([year,requested])=>({year,requested}));
}
export function leaveBalancePreview(cost, balances, type) {
  const row=Array.isArray(balances)?balances.find(b=>b.leave_type===type):null;
  const available=row?.remaining_days==null?null:Number(row.remaining_days);
  const known=available!==null&&Number.isFinite(available)&&available>=0;
  return {...cost,available:known?available:null,projected:known?Math.round((available-cost.requested)*100)/100:null,sufficient:known&&available>=cost.requested};
}

// Show recorded reviewer names only; never present database IDs as names.
export function reviewerLabel(row) {
  const name = [row.reviewer_name, row.reviewed_by_name].find(v => typeof v === 'string' && v.trim() && !/^(?:User\s*#\s*)?\d+$/i.test(v.trim()));
  if (name) return name.trim() + (row.reviewer_employee_id ? ` · ${row.reviewer_employee_id}` : '');
  return row.reviewed_by != null || row.resolved_reviewer_id != null ? 'Name unavailable' : 'Not recorded';
}
export function decisionRemarks(row) {
  const remarks = String(row.admin_remarks ?? '').trim();
  if (statusOf(row.status) === 'cancelled') {
    return remarks.replace(/^\[Cancelled by User\]\s*(?:Reason:\s*)?/i, '').trim() || 'No reason recorded.';
  }
  return remarks || 'No remarks recorded.';
}
