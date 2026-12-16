import { needsEmailVerification } from '../../server/account-security.js';
import { currentUser, json } from '../../server/auth.js';
import { query, database } from '../../server/database.js';
import { dashboardData } from '../../server/movements.js';
import { monthlyBudgets } from '../../server/budgets.js';
import { CATEGORIES } from '../../lib/finance.js';
import { privacyMode } from '../../server/finance-http.js';

export async function GET(context) {
  const user = await currentUser(context);
  if (!user) return json({ message: 'Inicia sesión.' }, 401);
  if (context.url.searchParams.get('identity') === '1') return json({ userId: user.id, sessionExpiresAt:user.sessionExpiresAt });
  if(needsEmailVerification(user))return json({message:'Verifica tu correo antes de continuar.'},403);
  if(user.role==='admin')return json({message:'La cuenta de administración no accede a información financiera.'},403);
  if (privacyMode(context.cookies)) return json({ message: 'Muestra los montos antes de descargar la copia.' }, 403);

  const connection=await (await database()).getConnection();
  try {
  await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  const accounts = {};
  for (const account of ['personal', 'profesional']) {
    const [summary, rows, budgets] = await Promise.all([
      dashboardData(user.id, account, connection),
      query(
        'SELECT id, account, kind, amount, concept, category, date FROM movements WHERE user_id = ? AND account = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC LIMIT 300',
        [user.id, account], connection,
      ),
      monthlyBudgets(user.id, account, connection),
    ]);
    const [{ total }] = await query('SELECT COUNT(*) AS total FROM movements WHERE user_id = ? AND account = ? AND deleted_at IS NULL', [user.id, account], connection);
    accounts[account] = {
      historyComplete: Number(total) === rows.length,
      historyTotal: Number(total),
      summary: {
        balance: summary.balance,
        income: summary.income,
        expenses: summary.expenses,
        available: summary.available,
        limit: summary.limit,
        todaySpent: summary.todaySpent,
        date: summary.date,
        groups: summary.groups,
      },
      rows,
      budgets,
    };
  }

  return json({
    userId: user.id,
    sessionExpiresAt:user.sessionExpiresAt,
    name: user.name,
    downloadedAt: Date.now(),
    categories: CATEGORIES,
    accounts,
  });
  } finally { await connection.rollback(); connection.release(); }
}
