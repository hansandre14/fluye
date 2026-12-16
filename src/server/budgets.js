import { query } from './database.js';
import { today, CATEGORIES } from '../lib/finance.js';

export async function monthlyBudgets(userId, account, connection) {
  const date = today();
  const period = date.slice(0, 7);
  const [budgets, expenses] = await Promise.all([
    query('SELECT category, amount FROM category_budgets WHERE user_id=? AND account=? AND period=?', [userId, account, period], connection),
    query("SELECT category, SUM(amount) AS spent FROM movements WHERE user_id=? AND account=? AND kind='gasto' AND deleted_at IS NULL AND date BETWEEN ? AND ? GROUP BY category", [userId, account, period + '-01', date], connection),
  ]);
  const limits = new Map(budgets.map(row => [row.category, Number(row.amount)]));
  const spent = new Map(expenses.map(row => [row.category, Number(row.spent)]));
  const primary = ['Alimentación', 'Transporte', 'Vivienda', 'Entretenimiento', 'Servicios', 'Salud'];
  const categories = [...new Set([...primary, ...budgets.map(row => row.category), ...expenses.map(row => row.category)])].filter(category => CATEGORIES.gasto.includes(category));
  const rows = categories.map(category => {
    const limit = limits.get(category) || 0;
    const used = spent.get(category) || 0;
    const percent = limit ? Math.round(used / limit * 100) : 0;
    return { category, limit, spent: used, remaining: limit - used, percent, state: !limit ? 'unset' : percent >= 90 ? 'critical' : percent >= 60 ? 'warning' : 'good' };
  });
  return { date, period, rows, total: budgets.reduce((sum, row) => sum + Number(row.amount), 0), spent: expenses.reduce((sum, row) => sum + Number(row.spent), 0) };
}

export async function saveCategoryBudget(userId, account, category, amount) {
  await query('INSERT INTO category_budgets (user_id, account, period, category, amount) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE amount=VALUES(amount)', [userId, account, today().slice(0, 7), category, amount]);
}
