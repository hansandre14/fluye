import { randomUUID } from 'node:crypto';
import { emailAttemptKey } from './auth.js';
import { one, query } from './database.js';
import { loadEnvironment } from './env.js';
import { mailConfig } from './mail.js';

async function logAdminAction(admin, action, targetEmail = '', detail = '') {
  await query(
    `INSERT INTO admin_audit_logs (id, admin_id, admin_email, action, target_email, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [randomUUID(), admin.id, admin.email, action, targetEmail, detail.slice(0, 255), Date.now()],
  );
}

export async function getAdminDashboardData() {
  const now = Date.now();
  const dbStart = Date.now();
  await one('SELECT 1 AS ok');
  const dbLatencyMs = Math.max(1, Date.now() - dbStart);

  const env = loadEnvironment();
  const smtpReady = mailConfig() !== null;
  const googleReady = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_ID.trim().length > 10);

  const userRows = await query(
    `SELECT u.id, u.name, u.email, u.role, u.status, u.created_at,
            (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions,
            (SELECT COUNT(*) FROM movements m WHERE m.user_id = u.id AND m.deleted_at IS NULL) AS movement_count
     FROM users u
     ORDER BY u.created_at DESC`,
    [now],
  );

  const activeLocks = await query(
    'SELECT attempt_key, blocked_until FROM login_attempts WHERE blocked_until > ?',
    [now],
  );
  const lockMap = new Map(activeLocks.map((r) => [r.attempt_key, Number(r.blocked_until)]));

  const users = userRows.map((u) => {
    const blockedUntil = lockMap.get(emailAttemptKey(u.email)) || 0;
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role === 'admin' ? 'admin' : 'user',
      status: u.status === 'suspended' ? 'suspended' : 'active',
      createdAt: Number(u.created_at),
      activeSessions: Number(u.active_sessions || 0),
      movementCount: Number(u.movement_count || 0),
      blockedSeconds: blockedUntil > now ? Math.ceil((blockedUntil - now) / 1000) : 0,
    };
  });

  const movStats = await one(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN account = 'personal' THEN 1 ELSE 0 END) AS personal_count,
            SUM(CASE WHEN account = 'profesional' THEN 1 ELSE 0 END) AS pro_count,
            SUM(CASE WHEN LOWER(CONCAT(note, ' ', concept)) REGEXP 'comando de voz|\\\\[voz\\\\]|dictado por voz' THEN 1 ELSE 0 END) AS voice_count,
            SUM(CASE WHEN LOWER(CONCAT(note, ' ', concept)) REGEXP 'yape|plin|escanead|ocr|comprobante|boleta|recibo' THEN 1 ELSE 0 END) AS ocr_count
     FROM movements
     WHERE deleted_at IS NULL`,
  );

  const profileStats = await one(
    `SELECT COUNT(*) AS configured_profiles,
            SUM(CASE WHEN locale = 'qu' THEN 1 ELSE 0 END) AS quechua_users,
            SUM(CASE WHEN theme = 'dark' THEN 1 ELSE 0 END) AS dark_users
     FROM user_profiles`,
  );

  const budgetStats = await one('SELECT COUNT(*) AS total_budgets FROM category_budgets');
  const auditLogs = await query(
    `SELECT id, admin_email, action, target_email, detail, created_at
     FROM admin_audit_logs
     ORDER BY created_at DESC
     LIMIT 20`,
  );

  const totalMovements = Number(movStats?.total || 0);
  const voiceCount = Number(movStats?.voice_count || 0);
  const ocrCount = Number(movStats?.ocr_count || 0);
  const manualCount = Math.max(0, totalMovements - voiceCount - ocrCount);

  return {
    infra: {
      mysqlOk: true,
      dbLatencyMs,
      smtpReady,
      googleReady,
    },
    kpis: {
      totalUsers: users.length,
      activeUsers: users.filter((u) => u.status === 'active').length,
      suspendedUsers: users.filter((u) => u.status === 'suspended').length,
      adminCount: users.filter((u) => u.role === 'admin').length,
      activeSessions: users.reduce((acc, u) => acc + u.activeSessions, 0),
      lockedAccounts: users.filter((u) => u.blockedSeconds > 0).length,
      totalLocks: activeLocks.length,
      totalMovements,
      personalMovements: Number(movStats?.personal_count || 0),
      proMovements: Number(movStats?.pro_count || 0),
      totalBudgets: Number(budgetStats?.total_budgets || 0),
      configuredProfiles: Number(profileStats?.configured_profiles || 0),
      quechuaUsers: Number(profileStats?.quechua_users || 0),
      darkUsers: Number(profileStats?.dark_users || 0),
      channels: {
        manual: manualCount,
        voice: voiceCount,
        ocr: ocrCount,
      },
    },
    users,
    auditLogs: auditLogs.map((l) => ({
      id: l.id,
      adminEmail: l.admin_email,
      action: l.action,
      targetEmail: l.target_email,
      detail: l.detail,
      createdAt: Number(l.created_at),
    })),
  };
}

export async function performAdminAction({ admin, action, targetUserId }) {
  if (action === 'unlock-all') {
    const result = await query('DELETE FROM login_attempts');
    await logAdminAction(admin, 'DESBLOQUEO_GLOBAL', 'todos', `Se habilitaron ${result.affectedRows || 0} cuentas con bloqueo temporal.`);
    return { ok: true, code: 'desbloqueado', message: 'Se habilitaron todas las cuentas bloqueadas.' };
  }

  if (!targetUserId || typeof targetUserId !== 'string') {
    return { ok: false, status: 400, message: 'Usuario objetivo no válido.' };
  }

  const target = await one('SELECT id, name, email, role, status FROM users WHERE id = ?', [targetUserId]);
  if (!target) {
    return { ok: false, status: 404, message: 'No se encontró el usuario seleccionado.' };
  }

  if (action === 'unlock') {
    await query('DELETE FROM login_attempts WHERE attempt_key = ?', [emailAttemptKey(target.email)]);
    await logAdminAction(admin, 'DESBLOQUEO_CUENTA', target.email, 'Se levantó el bloqueo temporal por intentos fallidos.');
    return { ok: true, code: 'desbloqueado', message: `Acceso habilitado para ${target.email}.` };
  }

  if (action === 'revoke-sessions') {
    const res = await query('DELETE FROM sessions WHERE user_id = ?', [target.id]);
    await logAdminAction(admin, 'CIERRE_SESIONES', target.email, `Se cerraron ${res.affectedRows || 0} sesiones abiertas.`);
    return { ok: true, code: 'sesiones-cerradas', message: `Sesiones cerradas para ${target.email}.` };
  }

  if (action === 'toggle-status') {
    if (target.id === admin.id || target.role === 'admin') {
      return { ok: false, status: 400, message: 'No puedes restringir la cuenta de administración.' };
    }
    const nextStatus = target.status === 'suspended' ? 'active' : 'suspended';
    await query('UPDATE users SET status = ? WHERE id = ?', [nextStatus, target.id]);
    if (nextStatus === 'suspended') {
      await query('DELETE FROM sessions WHERE user_id = ?', [target.id]);
    }
    await logAdminAction(
      admin,
      nextStatus === 'suspended' ? 'RESTRINGIR_CUENTA' : 'REACTIVAR_CUENTA',
      target.email,
      `Estado cambiado a ${nextStatus === 'suspended' ? 'Restringido' : 'Activo'}.`,
    );
    return {
      ok: true,
      code: nextStatus === 'suspended' ? 'suspendido' : 'reactivado',
      message: nextStatus === 'suspended' ? `Cuenta ${target.email} restringida.` : `Cuenta ${target.email} reactivada.`,
    };
  }

  return { ok: false, status: 400, message: 'Acción administrativa no reconocida.' };
}
