import mysql from 'mysql2/promise';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnvironment } from './env.js';

const schemaPath = existsSync('docs/esquema-fluye.sql')
  ? 'docs/esquema-fluye.sql'
  : new URL('../../docs/esquema-fluye.sql', import.meta.url);
const schemaText = readFileSync(schemaPath, 'utf8');
const schema = schemaText.match(/CREATE TABLE IF NOT EXISTS[\s\S]+?;/g) || [];

const JSON_BACKUP_PATH = 'data/respaldo-fluye.json';
const SQL_BACKUP_PATH = 'docs/respaldo-fluye.sql';

function sqlValue(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return String(val);
  return "'" + String(val).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\r/g, '\\r').replace(/\n/g, '\\n') + "'";
}

async function copyRowsIntoPool(pool, users = [], movements = [], daily_limits = []) {
  for (const u of users) {
    const role = u.role === 'admin' ? 'admin' : 'user';
    const status = u.status === 'suspended' ? 'suspended' : 'active';
    await pool.execute(
      'INSERT IGNORE INTO users (id, name, email, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [u.id, u.name, String(u.email).trim().toLowerCase(), u.password_hash, role, status, u.created_at],
    );
  }
  for (const m of movements) {
    await pool.execute(
      'INSERT IGNORE INTO movements (id, user_id, account, kind, amount, concept, category, date, note, created_at, deleted_at, capture_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [m.id, m.user_id, m.account, m.kind, m.amount, m.concept, m.category, m.date, m.note || '', m.created_at, m.deleted_at ?? null, ['manual','voice','ocr'].includes(m.capture_source) ? m.capture_source : 'unknown'],
    );
  }
  for (const l of daily_limits) {
    await pool.execute(
      'INSERT IGNORE INTO daily_limits (user_id, account, amount) VALUES (?, ?, ?)',
      [l.user_id, l.account, l.amount],
    );
  }
}

async function importLegacyAndBackup(pool, config) {
  const env = loadEnvironment();
  // Importar respaldos requiere una accion explicita y solo se permite fuera de produccion.
  if (env.NODE_ENV === 'production' || env.FLUYE_SKIP_DEMO_IMPORT === '1'
      || env.FLUYE_IMPORT_LOCAL_BACKUP !== '1' || config.database.endsWith('_pruebas')) return;
  if (existsSync(JSON_BACKUP_PATH)) {
    const backup = JSON.parse(readFileSync(JSON_BACKUP_PATH, 'utf8'));
    await copyRowsIntoPool(pool, backup.users, backup.movements, backup.daily_limits);
  }
}

export async function exportPortableBackup(pool, currentConfig) {
  const cfg = currentConfig || databaseConfig();
  if (cfg.database.endsWith('_pruebas') || loadEnvironment().NODE_ENV === 'production') return;
  try {
    const [users] = await pool.query('SELECT id, name, email, password_hash, role, status, created_at FROM users ORDER BY created_at ASC');
    const [movements] = await pool.query('SELECT id, user_id, account, kind, amount, concept, category, date, note, created_at, deleted_at, capture_source FROM movements ORDER BY created_at ASC');
    const [daily_limits] = await pool.query('SELECT user_id, account, amount FROM daily_limits ORDER BY user_id ASC, account ASC');

    mkdirSync('data', { recursive: true });
    mkdirSync('docs', { recursive: true });
    writeFileSync(JSON_BACKUP_PATH, JSON.stringify({ updatedAt: new Date().toISOString(), users, movements, daily_limits }, null, 2), 'utf8');

    const lines = [
      '-- Respaldo automático portable de Fluye (Cuentas y Movimientos)',
      '-- Compatible con tu PC (puerto 3307) y la PC de tu compañero (puerto 3306).',
      'CREATE DATABASE IF NOT EXISTS fluye CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;',
      'USE fluye;',
      '',
      schemaText.trim(),
      '',
    ];

    if (users.length) {
      lines.push('-- Cuentas de usuario registradas');
      for (const u of users) {
        lines.push(
          `INSERT INTO users (id, name, email, password_hash, created_at) VALUES (${[u.id, u.name, u.email, u.password_hash, u.created_at].map(sqlValue).join(', ')}) ON DUPLICATE KEY UPDATE name=VALUES(name), password_hash=VALUES(password_hash);`,
        );
      }
      lines.push('');
    }

    if (movements.length) {
      lines.push('-- Movimientos registrados');
      for (const m of movements) {
        lines.push(
          `INSERT INTO movements (id, user_id, account, kind, amount, concept, category, date, note, created_at, deleted_at, capture_source) VALUES (${[m.id, m.user_id, m.account, m.kind, m.amount, m.concept, m.category, m.date, m.note || '', m.created_at, m.deleted_at ?? null, m.capture_source || 'unknown'].map(sqlValue).join(', ')}) ON DUPLICATE KEY UPDATE account=VALUES(account), kind=VALUES(kind), amount=VALUES(amount), concept=VALUES(concept), category=VALUES(category), date=VALUES(date), note=VALUES(note), deleted_at=VALUES(deleted_at), capture_source=VALUES(capture_source);`,
        );
      }
      lines.push('');
    }

    if (daily_limits.length) {
      lines.push('-- Límites diarios por cuenta');
      for (const l of daily_limits) {
        lines.push(
          `INSERT INTO daily_limits (user_id, account, amount) VALUES (${[l.user_id, l.account, l.amount].map(sqlValue).join(', ')}) ON DUPLICATE KEY UPDATE amount=VALUES(amount);`,
        );
      }
      lines.push('');
    }

    lines.push('SELECT * FROM users;');
    lines.push('SELECT * FROM movements;');
    writeFileSync(SQL_BACKUP_PATH, lines.join('\n') + '\n', 'utf8');
  } catch {}
}

export function databaseConfig() {
  const env = loadEnvironment();
  if (env.NODE_ENV === 'production' && ['FLUYE_MYSQL_HOST', 'FLUYE_MYSQL_USER', 'FLUYE_MYSQL_PASSWORD', 'FLUYE_MYSQL_DATABASE'].some((key) => !env[key])) throw Error('Configura las credenciales MySQL de produccion.');
  return {
    host: env.FLUYE_MYSQL_HOST || '127.0.0.1',
    port: Number(env.FLUYE_MYSQL_PORT || 3307),
    user: env.FLUYE_MYSQL_USER || 'root',
    password: env.FLUYE_MYSQL_PASSWORD ?? '',
    database: env.FLUYE_MYSQL_DATABASE || 'fluye',
    charset: 'utf8mb4_0900_ai_ci',
    dateStrings: true,
    decimalNumbers: true,
    connectTimeout: 4000,
    ...(env.FLUYE_MYSQL_SSL_CA ? { ssl: { ca: readFileSync(env.FLUYE_MYSQL_SSL_CA), rejectUnauthorized: true } } : {}),
  };
}

let ready;
export async function database() {
  if (!ready) {
    const config = databaseConfig();
    ready = (async () => {
      try {
        const { database: dbName, ...serverConfig } = config;
        const adminConn = await mysql.createConnection(serverConfig);
        await adminConn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
        await adminConn.end();
      } catch {}
      const pool = mysql.createPool({ ...config, connectionLimit: 6, queueLimit: 24 });
      try {
        for (const statement of schema) await pool.query(statement);
        await pool.query("ALTER TABLE users ADD COLUMN role ENUM('user','admin') NOT NULL DEFAULT 'user'").catch((err) => {
          if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
        });
        await pool.query("ALTER TABLE users ADD COLUMN status ENUM('active','suspended') NOT NULL DEFAULT 'active'").catch((err) => {
          if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
        });
        await pool.query("ALTER TABLE movements ADD COLUMN capture_source ENUM('unknown','manual','voice','ocr') NOT NULL DEFAULT 'unknown'").catch((error) => {
          if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        });
        await importLegacyAndBackup(pool, config);
        return pool;
      } catch (error) {
        await pool.end().catch(() => {});
        throw error;
      }
    })().catch((error) => {
      ready = undefined;
      throw error;
    });
  }
  return ready;
}

export async function query(sql, parameters = [], connection) {
  const db = await database();
  const [result] = await (connection ?? db).execute(sql, parameters);
  if (/^\s*INSERT\s+INTO\s+users\b/i.test(sql)) {
    exportPortableBackup(db).catch(() => {});
  } else if (/^\s*(INSERT|UPDATE|DELETE)\s+/i.test(sql) && /\b(users|movements|daily_limits)\b/i.test(sql)) {
    exportPortableBackup(db).catch(() => {});
  }
  return result;
}

export async function one(sql, parameters = [], connection) {
  return (await query(sql, parameters, connection))[0];
}

export async function transaction(work) {
  const db = await database();
  const connection = await db.getConnection();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await connection.beginTransaction();
        const result = await work(connection);
        await connection.commit();
        exportPortableBackup(db).catch(() => {});
        return result;
      } catch (error) {
        await connection.rollback().catch(() => {});
        // Solo repetir transacciones SQL cuya ejecucion se ha revertido por bloqueo.
        if (attempt >= 2 || !['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) throw error;
        await new Promise(resolve => setTimeout(resolve, 25 * (attempt + 1)));
      }
    }
  } finally { connection.release(); }
}

export async function closeDatabase() {
  if (ready) await (await ready).end();
  ready = undefined;
}
