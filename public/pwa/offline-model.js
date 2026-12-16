export function computeOfflineData(record, account, todayStr) {
  const base = record.snapshot.accounts[account];
  const pending = (record.pending || []).filter((p) => p.account === account);
  const monthPrefix = todayStr.slice(0, 7);

  const snapshotDate = String(base.summary.date || '');
  const sameDay = snapshotDate === todayStr;
  const sameMonth = snapshotDate.slice(0, 7) === monthPrefix;
  const complete = base.historyComplete === true;
  let deltaBalance = 0;
  let deltaIncome = 0;
  let deltaExpenses = 0;
  let deltaToday = 0;
  const groupMap = new Map((base.summary.groups || []).map((g) => [g.category, Number(g.amount || 0)]));
  const budgetMap = new Map((base.budgets?.rows || []).map((b) => [b.category, { ...b }]));

  const pendingNormalized = pending.map((p) => {
    const cents = Math.round(Number(String(p.amount).replace(',', '.')) * 100);
    const isIncome = p.kind === 'ingreso';
    deltaBalance += isIncome ? cents : -cents;
    if (String(p.date || '').startsWith(monthPrefix)) {
      if (isIncome) deltaIncome += cents;
      else {
        deltaExpenses += cents;
        groupMap.set(p.category, (groupMap.get(p.category) || 0) + cents);
        if (budgetMap.has(p.category)) {
          budgetMap.get(p.category).spent += cents;
        }
      }
    }
    if (!isIncome && p.date === todayStr) deltaToday += cents;
    return { ...p, amount: cents, pending: true };
  });

  const limit = Number(base.summary.limit || 0);
  const currentRows = base.rows || [];
  const sum = (kind, prefix) => currentRows.filter(r => r.kind === kind && String(r.date).startsWith(prefix)).reduce((n,r) => n + Number(r.amount), 0);
  const todaySpent = sameDay ? Number(base.summary.todaySpent || 0) + deltaToday : complete ? sum('gasto', todayStr) + deltaToday : null;
  const available = todaySpent === null ? null : Math.max(0, limit - todaySpent);
  const balance = Number(base.summary.balance || 0) + deltaBalance;
  const income = sameMonth ? Number(base.summary.income || 0) + deltaIncome : complete ? sum('ingreso', monthPrefix) + deltaIncome : null;
  const expenses = sameMonth ? Number(base.summary.expenses || 0) + deltaExpenses : complete ? sum('gasto', monthPrefix) + deltaExpenses : null;

  const groups = [...groupMap.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  const allMovements = [...pendingNormalized.reverse(), ...(base.rows || [])];

  return {
    snapshotDate, sameDay, sameMonth, historyComplete: complete,
    pendingCount: pending.length,
    limit,
    todaySpent,
    available,
    balance,
    income,
    expenses,
    groups: sameMonth ? groups : [],
    budgets: sameMonth ? [...budgetMap.values()] : [],
    allMovements,
  };
}
