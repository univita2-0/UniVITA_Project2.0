'use strict';
// Explicit transaction metadata is required for new writes. Historical rows stay unclassified.
const fail=(message,httpStatus=400)=>Object.assign(new Error(message),{httpStatus});
const validYear=y=>Number.isInteger(y)&&y>=2000&&y<=2100;
const validId=x=>/^\d+$/.test(String(x))&&Number.isSafeInteger(Number(x))&&Number(x)>0;
const isCto=n=>/^(compensatory paid off|compensatory time off(?: \(cto\))?|compensatory leave|cto|cpo)$/i.test(String(n||'').trim());
const cents=n=>Math.round(Number(n)*100);
const numeric=x=>x!==null&&x!==undefined&&String(x).trim()!==''&&Number.isFinite(Number(x));
function calculateAdjustment(current,rawDays,rawHours){
  if(!numeric(current)||!numeric(rawDays)||!numeric(rawHours))throw fail('Valid credit amounts are required.');
  const days=Number(rawDays),hours=Number(rawHours),before=cents(current);
  if(days===0||hours===0||Math.sign(days)!==Math.sign(hours)||Math.abs(days-hours/8)>0.001001||Math.abs(days)>999.99)throw fail('Enter consistent, nonzero CTO days and hours.');
  const delta=Math.sign(days)*Math.round(Math.abs(days)*100+1e-9),after=before+delta;
  if(!delta||after<0||after>99999)throw fail('Resulting CTO balance must be between 0 and 999.99 days.');
  return {before:before/100,delta:delta/100,after:after/100,hours:Math.round(hours*100)/100};
}
function summarize(logs,leaves,balance){
  const ledger=logs.map(r=>({...r,id:`credit-${r.id}`,kind:r.transaction_type==='EARNED'?'earned':r.transaction_type==='ADJUSTMENT'?'adjustment':'legacy',days:Number(r.days),credit_hours:Number(r.credit_hours)}));
  const used=leaves.filter(r=>['Whole Day','1st Half','2nd Half'].includes(r.duration)).map(r=>({id:`leave-${r.id}`,kind:'used',days:r.duration==='Whole Day'?-1:-0.5,description:'Approved CTO leave',created_at:r.request_date,date_basis:'Leave date',duration:r.duration}));
  const earned=ledger.filter(r=>r.kind==='earned'),adjustments=ledger.filter(r=>r.kind==='adjustment');
  const sum=(items,k)=>items.reduce((n,r)=>n+Number(r[k]||0),0);
  const summary={earned_hours:sum(earned,'credit_hours'),earned_days:sum(earned,'days'),used_days:-sum(used,'days'),adjustment_days:sum(adjustments,'days'),available_days:balance==null?null:Number(balance),legacy_count:ledger.filter(r=>r.kind==='legacy').length,unrecognized_usage_count:leaves.length-used.length};
  const transactions=[...ledger,...used].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||String(b.id).localeCompare(String(a.id),undefined,{numeric:true}));
  return {summary,transactions};
}
function registerCtoLedgerRoutes(app,{db,authenticateToken,allowRoles,requireAction,getPHDateTime}){
 const pool=db.promise();
 const respond=(res,e)=>{if(!e.httpStatus)console.error('CTO ledger:',e.message);return res.status(e.httpStatus||500).json({success:false,message:e.httpStatus?e.message:'Unable to complete CTO ledger operation.'});};
 const yearNow=()=>Number(String(getPHDateTime()).slice(0,4));
 const typeSql=`SELECT id,name,is_active FROM leave_types WHERE LOWER(TRIM(name)) IN ('compensatory paid off','compensatory time off','compensatory time off (cto)','compensatory leave','cto','cpo') ORDER BY id`;
 const pickType=rows=>{if(rows.length!==1)throw fail('Configure exactly one compensatory leave type before using this ledger.',409);return rows[0];};
 app.get('/api/cto-ledger/:userId',authenticateToken,allowRoles('admin','hr_admin'),async(req,res)=>{
  const year=Number(req.query.year),id=req.params.userId;if(!validId(id)||!validYear(year))return res.status(400).json({message:'Valid employee and leave year required.'});
  let conn;
  try{
   conn=await pool.getConnection();await conn.beginTransaction();
   const [owners]=await conn.query('SELECT id,employee_id FROM users WHERE id=?',[Number(id)]);if(owners.length!==1)throw fail('Employee not found.',404);const owner=owners[0];
   const [types]=await conn.query(typeSql);const type=pickType(types);
   const [balances]=await conn.query('SELECT remaining_days FROM employee_leave_balances WHERE user_id=? AND leave_type_id=? AND year=?',[owner.id,type.id,year]);
   const [logs]=await conn.query(`SELECT c.id,c.credit_hours,c.adjustment_days AS days,c.reason AS description,c.transaction_type,c.leave_year,DATE_FORMAT(c.created_at,'%Y-%m-%d %H:%i:%s') AS created_at,u.full_name AS adjusted_by FROM cto_credits c LEFT JOIN users u ON u.id=c.adjusted_by WHERE c.user_id=? AND COALESCE(c.leave_year,YEAR(c.created_at))=? ORDER BY c.created_at DESC,c.id DESC`,[owner.id,year]);
   const [leaves]=await conn.query(`SELECT id,type,duration,DATE_FORMAT(request_date,'%Y-%m-%d') AS request_date FROM leave_requests WHERE (user_id=? OR user_id=?) AND status='Approved' AND request_date>=? AND request_date<?`,[owner.employee_id,String(owner.id),`${year}-01-01`,`${year+1}-01-01`]);
   const data=summarize(logs,leaves.filter(r=>isCto(r.type)),balances[0]?.remaining_days??null);
   await conn.commit();return res.json({...data,year,adjustable:Number(type.is_active)===1});
  }catch(e){if(conn)try{await conn.rollback();}catch{}return respond(res,e);}finally{conn?.release();}
 });
 async function adjust(req,res,mode){
  const b=req.body||{},year=Number(b.year??yearNow()),identifier=mode==='manual'?String(b.employee_id||'').trim():String(req.params.userId||'').trim();
  const reason=typeof b.reason==='string'?b.reason.trim():'',rawHours=mode==='legacy'&&b.credit_hours==null&&numeric(b.adjustment_days)?Number(b.adjustment_days)*8:b.credit_hours,rawDays=mode==='manual'?(numeric(rawHours)?Number(rawHours)/8:null):b.adjustment_days;
  const strict=mode==='workspace',key=strict?String(b.adjustment_key||''):null;
  if(!identifier||identifier.length>50||!validYear(year)||!numeric(rawDays)||!numeric(rawHours)||reason.length<(strict?5:1)||reason.length>500||(mode==='manual'&&Number(rawDays)<=0)||(strict&&(!validId(identifier)||!numeric(b.expected_balance)||Number(b.expected_balance)<0||Number(b.expected_balance)>999.99||!/^[-a-zA-Z0-9]{16,80}$/.test(key))))return res.status(400).json({message:'Valid employee, year, credit amount, reason and confirmation are required.'});
  let conn;
  try{
   conn=await pool.getConnection();await conn.beginTransaction();
   const [owners]=await conn.query(strict?'SELECT id,employee_id,role,status,employment_status FROM users WHERE id=? FOR UPDATE':'SELECT id,employee_id,role,status,employment_status FROM users WHERE CAST(id AS CHAR)=? OR employee_id=? FOR UPDATE',strict?[Number(identifier)]:[identifier,identifier]);
   if(owners.length!==1)throw fail('Employee not found or identifier is ambiguous.',404);const owner=owners[0];
   if(owner.role!=='instructor'||owner.status!=='active'||(owner.employment_status!=null&&owner.employment_status!=='active'))throw fail('Only active clinical instructors may receive CTO adjustments.',409);
   // A repeated confirmation must return the original result, never add the credits twice.
   if(strict){const [existing]=await conn.query('SELECT id,user_id,leave_year,adjustment_days,credit_hours,reason,adjusted_by FROM cto_credits WHERE adjustment_key=?',[key]);if(existing.length){const r=existing[0],intended=calculateAdjustment(b.expected_balance,rawDays,rawHours);if(Number(r.user_id)!==Number(owner.id)||Number(r.adjusted_by)!==Number(req.user.id)||Number(r.leave_year)!==year||Number(r.adjustment_days)!==intended.delta||Number(r.credit_hours)!==intended.hours||r.reason!==reason)throw fail('This confirmation was already used for another adjustment.',409);await conn.commit();return res.json({success:true,duplicate:true,message:'CTO adjustment already recorded.'});}}
   const [types]=await conn.query(`${typeSql} FOR UPDATE`);const type=pickType(types);if(Number(type.is_active)!==1)throw fail('Compensatory leave type is inactive.',409);
   await conn.query('INSERT IGNORE INTO employee_leave_balances (user_id,leave_type_id,remaining_days,year,last_updated) VALUES (?,?,0,?,CURDATE())',[owner.id,type.id,year]);
   const [rows]=await conn.query('SELECT remaining_days FROM employee_leave_balances WHERE user_id=? AND leave_type_id=? AND year=? FOR UPDATE',[owner.id,type.id,year]);if(rows.length!==1)throw fail('Unable to initialize CTO balance.',409);
   const current=Number(rows[0].remaining_days);if(strict&&cents(b.expected_balance)!==cents(current))throw fail('CTO balance changed. Refresh and confirm again.',409);
   const change=calculateAdjustment(current,rawDays,rawHours);
   await conn.query('UPDATE employee_leave_balances SET remaining_days=?,last_updated=CURDATE() WHERE user_id=? AND leave_type_id=? AND year=?',[change.after,owner.id,type.id,year]);
   const [insert]=await conn.query(`INSERT INTO cto_credits (user_id,employee_id,credit_hours,adjustment_days,reason,created_at,leave_year,transaction_type,adjusted_by,adjustment_key) VALUES (?,?,?,?,?,?,?,'ADJUSTMENT',?,?)`,[owner.id,owner.employee_id,change.hours,change.delta,reason,getPHDateTime(),year,req.user.id,key]);
   const audit={ledger_id:insert.insertId,employee_id:owner.employee_id,year,adjustment_days:change.delta,credit_hours:change.hours,remaining_days:change.after,reason};
   await conn.query('INSERT INTO audit_logs (user_id,action,target_type,target_id,old_value,new_value,created_at) VALUES (?,?,?,?,?,?,?)',[req.user.id,'ADJUST_CTO_CREDIT','cto_credits',String(insert.insertId),JSON.stringify({remaining_days:change.before}),JSON.stringify(audit),getPHDateTime()]);
   await conn.commit();return res.json({success:true,message:'CTO adjustment recorded.',remaining_days:change.after});
  }catch(e){if(conn)try{await conn.rollback();}catch{}return respond(res,e);}finally{conn?.release();}
 }
 const write=requireAction('cto:write');
 app.post('/api/cto-ledger/:userId/adjust',authenticateToken,write,(req,res)=>adjust(req,res,'workspace'));
 app.post('/api/cto-credits/:userId/adjust',authenticateToken,write,(req,res)=>adjust(req,res,'legacy'));
 app.post('/api/leave-balances/manual-cto',authenticateToken,write,(req,res)=>adjust(req,res,'manual'));
}
module.exports={registerCtoLedgerRoutes,calculateAdjustment,summarize,isCto};
