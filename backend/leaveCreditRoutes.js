'use strict';
// Uses existing employee_leave_balances, leave_types, leave_requests and audit_logs tables.
const isCto = name => /compensatory|cto|cpo/i.test(String(name || ''));
const validYear = y => Number.isInteger(Number(y)) && Number(y) >= 2000 && Number(y) <= 2100;
const validId = v => /^\d+$/.test(String(v ?? '')) && Number.isSafeInteger(Number(v)) && Number(v)>0;
const moneyDays = v => {
  if (v === null || v === undefined || String(v).trim()==='' || !/^\d+(\.\d{1,2})?$/.test(String(v).trim())) return null;
  const n=Number(v); return Number.isFinite(n)&&n>=0&&n<=999.99 ? Math.round(n*100) : null;
};
const fail=(message,httpStatus=400)=>Object.assign(new Error(message),{httpStatus});
function adjustment(current,mode,amount) {
  const before=moneyDays(current), units=moneyDays(amount);
  if(before===null||units===null||!['add','deduct','set'].includes(mode)||(mode!=='set'&&units===0)) throw fail('Enter valid leave credits (up to two decimal places).');
  const after=mode==='add'?before+units:mode==='deduct'?before-units:units;
  if(after<0||after>99999) throw fail('Resulting balance must be between 0 and 999.99 days.');
  if(after===before) throw fail('The adjustment does not change the balance.');
  return {before:before/100,delta:(after-before)/100,after:after/100};
}
const jsonValue = v => { try {return typeof v==='string'?JSON.parse(v):v;}catch{return null;} };
function registerLeaveCreditRoutes(app,{db,authenticateToken,allowRoles,requireAction,getPHDateTime}) {
  const pool=db.promise();
  const read=allowRoles('admin','hr_admin');
  const sendError=(res,e)=>{if(!e.httpStatus)console.error('Leave credit workspace:',e.message);return res.status(e.httpStatus||500).json({success:false,message:e.httpStatus?e.message:'Unable to complete the leave credit operation.'});};
  // Read-only annual overview. No auto-initialization or quota fabrication.
  app.get('/api/leave-credit-overview',authenticateToken,read,async(req,res)=>{
    const year=Number(req.query.year);
    if(!validYear(year))return res.status(400).json({message:'Invalid leave year.'});
    try {
      const [types]=await pool.query('SELECT id,name,annual_quota,is_active FROM leave_types ORDER BY id');
      const [employees]=await pool.query("SELECT id,employee_id,full_name,position,position_level FROM users WHERE role='instructor' AND status='active' AND (employment_status IS NULL OR employment_status='active') ORDER BY full_name");
      const [balances]=await pool.query(`SELECT b.user_id,b.leave_type_id,b.remaining_days,DATE_FORMAT(b.last_updated,'%Y-%m-%d') AS last_updated FROM employee_leave_balances b JOIN users u ON u.id=b.user_id WHERE b.year=? AND u.role='instructor' AND u.status='active' AND (u.employment_status IS NULL OR u.employment_status='active')`,[year]);
      return res.json({year,types,employees,balances});
    }catch(e){return sendError(res,e);}
  });
  // Use exact employee_id (not mixed numeric coercion) for request review and details.
  app.get('/api/leave-credit-details',authenticateToken,read,async(req,res)=>{
    const year=Number(req.query.year), employeeId=String(req.query.employee_id||'').trim();
    if(!validYear(year)||!employeeId||employeeId.length>20)return res.status(400).json({message:'Employee ID and valid leave year are required.'});
    try {
      const [people]=await pool.query('SELECT id,employee_id,full_name,position,position_level,role,status,employment_status FROM users WHERE employee_id=?',[employeeId]);
      if(people.length!==1)throw fail('Employee not found.',404);
      const employee=people[0];
      const [types]=await pool.query(`SELECT t.id AS leave_type_id,t.name AS leave_type,t.annual_quota,t.is_active,b.remaining_days,DATE_FORMAT(b.last_updated,'%Y-%m-%d') AS last_updated FROM leave_types t LEFT JOIN employee_leave_balances b ON b.leave_type_id=t.id AND b.user_id=? AND b.year=? WHERE t.is_active=1 OR b.id IS NOT NULL ORDER BY t.id`,[employee.id,year]);
      const start=`${year}-01-01`, end=`${year+1}-01-01`;
      const [usage]=await pool.query(`SELECT id,type,duration,DATE_FORMAT(request_date,'%Y-%m-%d') AS request_date FROM leave_requests WHERE (user_id=? OR user_id=?) AND status='Approved' AND is_hidden=0 AND request_date>=? AND request_date<? ORDER BY request_date DESC,id DESC`,[employee.employee_id,String(employee.id),start,end]);
      const [audit]=await pool.query(`SELECT a.id,a.old_value,a.new_value,DATE_FORMAT(a.created_at,'%Y-%m-%d %H:%i:%s') AS created_at,COALESCE(u.full_name,'Former user') AS adjusted_by FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id WHERE a.action='LEAVE_CREDIT_ADJUSTMENT' AND a.target_type='employee_leave_balances' AND a.target_id=? AND JSON_UNQUOTE(JSON_EXTRACT(a.new_value,'$.year'))=? ORDER BY a.id DESC LIMIT 100`,[String(employee.id),String(year)]);
      const adjustments=audit.map(a=>({id:a.id,created_at:a.created_at,adjusted_by:a.adjusted_by,...(jsonValue(a.new_value)||{}),previous_balance:jsonValue(a.old_value)?.remaining_days??null}));
      return res.json({year,employee,balances:types,usage,adjustments});
    }catch(e){return sendError(res,e);}
  });
  async function update(req,res,legacy=false) {
    const userId=req.params.userId, body=req.body||{}, year=Number(body.year), typeId=body.leave_type_id;
    const mode=legacy?'set':body.adjustment_type, amount=legacy?body.remaining_days:body.amount;
    const reason=typeof body.reason==='string'?body.reason.trim():'';
    if((legacy?(!String(userId||'').trim()||String(userId).length>20):!validId(userId))||!validId(typeId)||!validYear(year)||moneyDays(amount)===null||(!legacy&&!['add','deduct'].includes(mode))||(!legacy&&(reason.length<5||reason.length>500))||(legacy&&reason.length>500))return res.status(400).json({message:'Invalid adjustment parameters. A reason of 5–500 characters is required for additions or deductions.'});
    let conn;
    try {
      conn=await pool.getConnection(); await conn.beginTransaction();
      // Match approval lock order: owner first, then balance. Lock type while validating.
      const [owners]=await conn.query(legacy?'SELECT id,employee_id,role,status,employment_status FROM users WHERE CAST(id AS CHAR)=? OR employee_id=? FOR UPDATE':'SELECT id,employee_id,role,status,employment_status FROM users WHERE id=? FOR UPDATE',legacy?[String(userId),String(userId)]:[Number(userId)]);
      if(owners.length!==1)throw fail('Employee not found or identifier is ambiguous.',404);
      const owner=owners[0];
      if(owner.role!=='instructor'||owner.status!=='active'||owner.employment_status==='separated')throw fail('Only active clinical instructors may receive a leave credit adjustment.',409);
      const [types]=await conn.query('SELECT id,name,annual_quota,is_active FROM leave_types WHERE id=? FOR UPDATE',[Number(typeId)]);
      const type=types[0];
      if(!type||Number(type.is_active)!==1||type.annual_quota==null)throw fail('Leave type is not an active quota-based type.',409);
      if(isCto(type.name))throw fail('Adjust CTO using the existing CTO ledger.',409);
      const [rows]=await conn.query('SELECT remaining_days FROM employee_leave_balances WHERE user_id=? AND leave_type_id=? AND year=? FOR UPDATE',[owner.id,type.id,year]);
      if(!rows.length&&!legacy)throw fail('No initialized balance exists for this year. Initialize missing annual balances before adjusting.',409);
      const current=rows[0]?.remaining_days??null;
      // Optimistic confirmation: never apply a stale adjustment preview.
      if(!legacy&&(moneyDays(body.expected_balance)===null||moneyDays(body.expected_balance)!==moneyDays(current)))throw fail('The leave balance changed. Refresh and review the adjustment again.',409);
      const change=current===null?{before:null,delta:null,after:moneyDays(amount)/100}:adjustment(current,mode,amount);
      if(current===null)await conn.query('INSERT INTO employee_leave_balances (user_id,leave_type_id,remaining_days,year,last_updated) VALUES (?,?,?,?,CURDATE())',[owner.id,type.id,change.after,year]);
      else await conn.query('UPDATE employee_leave_balances SET remaining_days=?,last_updated=CURDATE() WHERE user_id=? AND leave_type_id=? AND year=?',[change.after,owner.id,type.id,year]);
      const record={employee_id:owner.employee_id,leave_type_id:type.id,leave_type:type.name,year,adjustment_type:mode,adjustment_days:change.delta,remaining_days:change.after,reason:reason||'Legacy balance replacement (no reason supplied)'};
      const ip=String(req.headers?.['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].trim().slice(0,45)||null;
      await conn.query(`INSERT INTO audit_logs (user_id,action,target_type,target_id,old_value,new_value,ip_address,user_agent,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,[req.user.id,'LEAVE_CREDIT_ADJUSTMENT','employee_leave_balances',String(owner.id),JSON.stringify({remaining_days:change.before}),JSON.stringify(record),ip,req.headers?.['user-agent']||null,getPHDateTime()]);
      await conn.commit();return res.json({success:true,message:'Leave credit adjustment recorded.',previous_balance:change.before,adjustment_days:change.delta,remaining_days:change.after});
    }catch(e){if(conn)try{await conn.rollback();}catch{}return sendError(res,e);}finally{conn?.release();}
  }
  app.post('/api/leave-credit-initialize/:userId',authenticateToken,requireAction('leave-balances:write'),async(req,res)=>{
    const id=req.params.userId,year=Number(req.body?.year);
    if(!validId(id)||!validYear(year))return res.status(400).json({message:'Invalid employee ID or leave year.'});
    let conn;
    try{
      conn=await pool.getConnection();await conn.beginTransaction();
      const [people]=await conn.query('SELECT id,employee_id,role,status,employment_status FROM users WHERE id=? FOR UPDATE',[Number(id)]);
      const owner=people[0];
      if(!owner||owner.role!=='instructor'||owner.status!=='active'||owner.employment_status==='separated')throw fail('Employee is not an active clinical instructor.',409);
      const [types]=await conn.query('SELECT id,name,annual_quota FROM leave_types WHERE is_active=1 ORDER BY id FOR UPDATE');
      let initialized=0;
      for(const type of types){
        if(isCto(type.name)||moneyDays(type.annual_quota)===null)continue;
        const [r]=await conn.query('INSERT IGNORE INTO employee_leave_balances (user_id,leave_type_id,remaining_days,year,last_updated) VALUES (?,?,?,?,CURDATE())',[owner.id,type.id,type.annual_quota,year]);
        if(r.affectedRows!==1)continue;
        initialized++;
        const record={employee_id:owner.employee_id,leave_type_id:type.id,leave_type:type.name,year,adjustment_type:'initialize',adjustment_days:Number(type.annual_quota),remaining_days:Number(type.annual_quota),reason:'Initialized missing annual balance using configured default quota.'};
        await conn.query('INSERT INTO audit_logs (user_id,action,target_type,target_id,old_value,new_value,created_at) VALUES (?,?,?,?,?,?,?)',[req.user.id,'LEAVE_CREDIT_ADJUSTMENT','employee_leave_balances',String(owner.id),null,JSON.stringify(record),getPHDateTime()]);
      }
      await conn.commit();return res.json({success:true,initialized});
    }catch(e){if(conn)try{await conn.rollback();}catch{}return sendError(res,e);}finally{conn?.release();}
  });
  app.post('/api/leave-credit-adjustments/:userId',authenticateToken,requireAction('leave-balances:write'),(req,res)=>update(req,res));
  // Retain the old API shape for authorized legacy clients, while auditing their replacements.
  app.put('/api/leave-balances/:userId',authenticateToken,requireAction('leave-balances:write'),(req,res)=>update(req,res,true));
}
module.exports={registerLeaveCreditRoutes,adjustment,validYear,moneyDays,isCto};
