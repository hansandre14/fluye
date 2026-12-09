import { createHash, randomUUID } from 'node:crypto';
import { one, query, transaction } from './database.js';
import { emailAttemptKey } from './auth.js';
import { googleClientId } from './env.js';
import { mailConfig, checkMailConfiguration } from './mail.js';
import { validDate } from '../lib/finance.js';

export const ADMIN_ACTIONS = ['unlock-all', 'unlock', 'revoke-sessions', 'suspend', 'reactivate', 'check-smtp', 'check-mail'];
export const AUDIT_ACTIONS = ['DESBLOQUEO_GLOBAL', 'DESBLOQUEO_CUENTA', 'CIERRE_SESIONES', 'RESTRINGIR_CUENTA', 'SUSPENDER_CUENTA', 'REACTIVAR_CUENTA', 'SMTP_VERIFICADO', 'SMTP_ERROR', 'CORREO_VERIFICADO', 'CORREO_ERROR'];
const PAGE_SIZE = 10;
const text = (params, key, max = 100) => String(params.get(key) || '').trim().slice(0, max);
const like = (value) => '%' + value.replace(/[=%_]/g, '=$&') + '%';
const lockJoin = "LEFT JOIN login_attempts l ON l.attempt_key = SHA2(CONCAT('email:', LOWER(TRIM(u.email))), 256) AND l.blocked_until > ?";
const stamp = (date) => Date.parse(date + 'T00:00:00-05:00');

export function adminFilters(params = new URLSearchParams()) {
  const role = text(params, 'rol'); const state = text(params, 'estado'); const action = text(params, 'accion');
  const from = text(params, 'desde', 10); const to = text(params, 'hasta', 10);
  return { q: text(params, 'q'), role: ['admin', 'user'].includes(role) ? role : '',
    state: ['active', 'suspended', 'locked'].includes(state) ? state : '',
    auditQ: text(params, 'historial'), action: AUDIT_ACTIONS.includes(action) ? action : '',
    from: validDate(from) ? from : '', to: validDate(to) ? to : '',
    invalidRange: Boolean(from && !validDate(from) || to && !validDate(to) || from && to && from > to) };
}
function pagination(total, requested) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(requested)) || 1));
  return { total: Number(total), page, pages, offset: (page - 1) * PAGE_SIZE };
}
export async function getAdminDashboardData(params = new URLSearchParams()) {
  const filters = adminFilters(params); const now = Date.now(); const start = Date.now();
  await one('SELECT 1 AS ok'); const dbLatencyMs = Date.now() - start;
  const clauses = ['1=1']; const args = [now];
  if (filters.q) { clauses.push("CONCAT_WS(' ',u.name,u.email) LIKE ? ESCAPE '='"); args.push(like(filters.q)); }
  if (filters.role) { clauses.push('u.role=?'); args.push(filters.role); }
  if (filters.state === 'locked') clauses.push('l.attempt_key IS NOT NULL');
  else if (filters.state) { clauses.push('u.status=?'); args.push(filters.state); }
  const where = clauses.join(' AND ');
  const total = await one(`SELECT COUNT(*) AS total FROM users u ${lockJoin} WHERE ${where}`, args);
  const usersPage = pagination(total.total, params.get('pagina'));
  const users = await query(`SELECT u.id,u.name,u.email,u.role,u.status,u.created_at,l.blocked_until,
    (SELECT COUNT(*) FROM sessions s WHERE s.user_id=u.id AND s.expires_at>?) AS active_sessions,
    (SELECT COUNT(*) FROM movements m WHERE m.user_id=u.id AND m.deleted_at IS NULL) AS movement_count
    FROM users u ${lockJoin} WHERE ${where} ORDER BY u.created_at DESC,u.id LIMIT ${PAGE_SIZE} OFFSET ${usersPage.offset}`, [now,...args]);
  const userStats = await one(`SELECT COUNT(*) AS totalUsers,COALESCE(SUM(u.status='active'),0) AS enabledUsers,
    COALESCE(SUM(u.status='suspended'),0) AS suspendedUsers,COALESCE(SUM(l.attempt_key IS NOT NULL),0) AS lockedAccounts
    FROM users u ${lockJoin}`, [now]);
  const sessions = await one('SELECT COUNT(*) AS total FROM sessions WHERE expires_at>?',[now]);
  const locks = await one('SELECT COUNT(*) AS total FROM login_attempts WHERE blocked_until>?',[now]);
  const movements = await one(`SELECT COUNT(*) AS total,COALESCE(SUM(capture_source='manual'),0) AS manual,
    COALESCE(SUM(capture_source='voice'),0) AS voice,COALESCE(SUM(capture_source='ocr'),0) AS ocr,
    COALESCE(SUM(capture_source='unknown'),0) AS unknown FROM movements WHERE deleted_at IS NULL`);
  const budgets = await one('SELECT COUNT(*) AS total FROM category_budgets');
  const logClauses = ['1=1']; const logArgs = [];
  if (filters.auditQ) { logClauses.push("CONCAT_WS(' ',admin_email,target_email) LIKE ? ESCAPE '='");logArgs.push(like(filters.auditQ)); }
  if (filters.action) { logClauses.push('action=?');logArgs.push(filters.action); }
  if (filters.invalidRange) logClauses.push('1=0');
  else { if (filters.from) { logClauses.push('created_at>=?');logArgs.push(stamp(filters.from)); }
    if (filters.to) { logClauses.push('created_at<?');logArgs.push(stamp(filters.to)+86400000); } }
  const logWhere = logClauses.join(' AND ');
  const count = await one(`SELECT COUNT(*) AS total FROM admin_audit_logs WHERE ${logWhere}`,logArgs);
  const auditPage = pagination(count.total, params.get('histPagina'));
  const auditLogs = await query(`SELECT id,admin_email,action,target_email,detail,created_at FROM admin_audit_logs WHERE ${logWhere}
    ORDER BY created_at DESC,id DESC LIMIT ${PAGE_SIZE} OFFSET ${auditPage.offset}`,logArgs);
  const mailQueue=await one("SELECT COALESCE(SUM(state IN ('pending','processing')),0) AS pending,COALESCE(SUM(state='accepted'),0) AS accepted,COALESCE(SUM(state='failed'),0) AS failed FROM mail_delivery_jobs");
  const config = mailConfig();
  const check = config ? await one('SELECT state,checked_at FROM admin_service_checks WHERE service=? AND config_hash=?',[config.provider,configHash(config)]) : null;
  return { filters,usersPage,auditPage,checkedAt:now,
    users: users.map(u=>({...u,activeSessions:Number(u.active_sessions),movementCount:Number(u.movement_count),
      blockedSeconds:Math.max(0,Math.ceil((Number(u.blocked_until||0)-now)/1000))})),auditLogs,
    infra:{dbLatencyMs,mailQueue,mailConfigured:Boolean(config),mailCheck:check,mailProvider:config?.provider,
      googleConfigured:/^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleClientId())},
    kpis:{...userStats,activeSessions:sessions.total,totalLocks:locks.total,
      otherLocks:Math.max(0,Number(locks.total)-Number(userStats.lockedAccounts)),totalMovements:movements.total,totalBudgets:budgets.total,
      channels:{manual:Number(movements.manual),voice:Number(movements.voice),ocr:Number(movements.ocr),unknown:Number(movements.unknown)}} };
}
const configHash = (config) => createHash('sha256').update(JSON.stringify([config.provider,config.transport,config.apiKey,config.from,config.name,String(config.origin)])).digest('hex');
const failure = (code,status=400) => ({ok:false,code,status});
async function logAction(connection,admin,action,target,detail) {
  await query('INSERT INTO admin_audit_logs (id,admin_id,admin_email,action,target_email,detail,created_at) VALUES (?,?,?,?,?,?,?)',
    [randomUUID(),admin.id,admin.email,action,target,detail.slice(0,255),Date.now()],connection);
}
export async function performAdminAction({admin,action,targetUserId,expectedStatus}) {
  if (!ADMIN_ACTIONS.includes(action)) return failure('invalidAction');
  if (action === 'check-smtp' || action === 'check-mail') {
    const config = mailConfig(); if (!config) return failure('smtpMissing',503);
    let state='ok';
    try { await checkMailConfiguration(config); } catch { state='error'; }
    return transaction(async connection=>{
      const actor=await one('SELECT role,status FROM users WHERE id=? FOR UPDATE',[admin.id],connection);
      if (actor?.role!=='admin'||actor.status!=='active') return failure('forbidden',403);
      await query(`INSERT INTO admin_service_checks (service,config_hash,state,checked_at) VALUES (?,?,?,?)
        ON DUPLICATE KEY UPDATE config_hash=VALUES(config_hash),state=VALUES(state),checked_at=VALUES(checked_at)`,[config.provider,configHash(config),state,Date.now()],connection);
      await logAction(connection,admin,state==='ok'?'CORREO_VERIFICADO':'CORREO_ERROR','',state==='ok'?'Mail configuration checked.':'Mail verification failed.');
      return {ok:state==='ok',code:state==='ok'?'smtpVerified':'smtpFailed',status:state==='ok'?200:502};
    });
  }
  return transaction(async connection=>{
    const actor=await one('SELECT id,role,status FROM users WHERE id=? FOR UPDATE',[admin.id],connection);
    if(actor?.role!=='admin'||actor.status!=='active')return failure('forbidden',403);
    if(action==='unlock-all'){
      const result=await query('DELETE FROM login_attempts WHERE blocked_until>?',[Date.now()],connection);
      await logAction(connection,admin,'DESBLOQUEO_GLOBAL','',`${result.affectedRows} access lock records cleared.`);
      return {ok:true,code:'unlockedAll'};
    }
    const target=await one('SELECT id,email,role,status FROM users WHERE id=? FOR UPDATE',[targetUserId||''],connection);
    if(!target)return failure('notFound',404);
    if(action==='unlock'){
      await query('DELETE FROM login_attempts WHERE attempt_key=?',[emailAttemptKey(target.email)],connection);
      await logAction(connection,admin,'DESBLOQUEO_CUENTA',target.email,'Account lock cleared.');
      return {ok:true,code:'unlocked'};
    }
    if(action==='revoke-sessions'){
      const result=await query('DELETE FROM sessions WHERE user_id=?',[target.id],connection);
      await logAction(connection,admin,'CIERRE_SESIONES',target.email,`${result.affectedRows} sessions revoked.`);
      return {ok:true,code:'revoked'};
    }
    if(target.role==='admin'||target.id===admin.id)return failure('protectedAdmin');
    const next=action==='suspend'?'suspended':'active';
    if(target.status===next)return {ok:true,code:'unchanged'};
    if(!['active','suspended'].includes(expectedStatus)||expectedStatus!==target.status)return failure('stale',409);
    await query('UPDATE users SET status=? WHERE id=?',[next,target.id],connection);
    if(next==='suspended')await query('DELETE FROM sessions WHERE user_id=?',[target.id],connection);
    await logAction(connection,admin,next==='suspended'?'RESTRINGIR_CUENTA':'REACTIVAR_CUENTA',target.email,`Status: ${target.status} -> ${next}.`);
    return {ok:true,code:next==='suspended'?'suspended':'reactivated'};
  });
}
