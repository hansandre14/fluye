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

let backupTimer,backupRunning=false,backupAgain=false;
export async function exportPortableBackup(pool,currentConfig){
 const cfg=currentConfig||databaseConfig();
 if(cfg.database.endsWith('_pruebas')||loadEnvironment().NODE_ENV==='production')return;
 if(backupRunning){backupAgain=true;return;}
 backupRunning=true;
 try{const {writeFullBackup}=await import('./backup.js');await writeFullBackup(pool,{databaseName:cfg.database,current:true});}
 catch(error){console.error('Fluye: private backup failed.',error.code||'BACKUP');}
 finally{backupRunning=false;if(backupAgain){backupAgain=false;scheduleBackup(pool);}}
}
function scheduleBackup(pool){
 const cfg=databaseConfig();if(cfg.database.endsWith('_pruebas')||loadEnvironment().NODE_ENV==='production')return;
 clearTimeout(backupTimer);backupTimer=setTimeout(()=>{void exportPortableBackup(pool,cfg);},3000);backupTimer.unref?.();
}

export function databaseConfig() {
  if (loadEnvironment().FLUYE_QA_ONLY === '1' && (!/^fluye_(eval|funcional)_20261214(?:_retry[0-9]+)?_pruebas$/.test(loadEnvironment().FLUYE_MYSQL_DATABASE || '') || !['127.0.0.1','localhost'].includes(loadEnvironment().FLUYE_MYSQL_HOST))) throw Error('QA database isolation guard');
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
      const pool = mysql.createPool({ ...config, connectionLimit: Math.min(20,Math.max(2,Number(loadEnvironment().FLUYE_MYSQL_POOL_SIZE)||10)), queueLimit: Math.min(512,Math.max(64,Number(loadEnvironment().FLUYE_MYSQL_QUEUE_LIMIT)||256)), waitForConnections:true });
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
        for (const [column,definition] of Object.entries({email_verified_at:'BIGINT NULL',verification_required:'TINYINT UNSIGNED NOT NULL DEFAULT 0',is_demo:'TINYINT UNSIGNED NOT NULL DEFAULT 0'})) {
          await pool.query(`ALTER TABLE users ADD COLUMN ${column} ${definition}`).catch(error=>{if(error.code!=='ER_DUP_FIELDNAME')throw error;});
        }
        for (const [column, definition] of Object.entries({version:'INT UNSIGNED NOT NULL DEFAULT 1',last_mutation:'CHAR(36) NULL'})) {
          await pool.query(`ALTER TABLE movements ADD COLUMN ${column} ${definition}`).catch(error => { if(error.code!=='ER_DUP_FIELDNAME') throw error; });
        }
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
  if(!connection && /^\s*(INSERT|UPDATE|DELETE)\s+/i.test(sql))scheduleBackup(db);
  return result;
}

export async function one(sql, parameters = [], connection) {
  return (await query(sql, parameters, connection))[0];
}

export async function transaction(work,{backup=true,isolation,retries=2}={}) {
  const db = await database();
  const connection = await db.getConnection();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        if(isolation){if(isolation!=='READ COMMITTED')throw Error('Unsupported transaction isolation');await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');}
        await connection.beginTransaction();
        const result = await work(connection);
        await connection.commit();
        if(backup)scheduleBackup(db);
        return result;
      } catch (error) {
        await connection.rollback().catch(() => {});
        // Solo repetir transacciones SQL cuya ejecucion se ha revertido por bloqueo.
        if (attempt >= Math.min(5,Math.max(0,retries)) || !['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) throw error;
        await new Promise(resolve => setTimeout(resolve, 25 * (2 ** attempt) + Math.floor(Math.random() * 25)));
      }
    }
  } finally { connection.release(); }
}

export async function closeDatabase() {
  if (ready) await (await ready).end();
  ready = undefined;
}
