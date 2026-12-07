import { one, query, closeDatabase } from '../src/server/database.js';
import { normalizeEmail, validEmail } from '../src/server/auth.js';
const email = normalizeEmail(process.argv[2] || '');
try {
  if (!validEmail(email)) throw Error('Uso: node scripts/promote-admin.mjs correo-de-la-cuenta');
  const user = await one('SELECT id FROM users WHERE email=?', [email]);
  if (!user) throw Error('Primero registra esa cuenta con una contraseña propia.');
  await query("UPDATE users SET role='admin', status='active' WHERE id=?", [user.id]);
  console.log('Rol administrador asignado. Vuelve a iniciar sesión.');
} finally { await closeDatabase(); }
