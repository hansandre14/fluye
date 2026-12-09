import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile,rename,chmod} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
const transient=new Set(['sessions','password_resets','password_recovery_codes','email_verifications','request_limits','login_attempts','mail_delivery_jobs']);
const name=value=>{if(!/^[A-Za-z0-9_]+$/.test(value))throw Error('Invalid database identifier');return '`'+value+'`';};
const checksum=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export async function createFullBackup(pool,databaseName){
 const connection=await pool.getConnection();
 try{
  await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
  const [tableList]=await connection.query('SHOW FULL TABLES WHERE Table_type = ?',['BASE TABLE']);
  const tables=[];
  for(const item of tableList){
   const tableName=Object.values(item)[0];name(tableName);
   const [ddl]=await connection.query('SHOW CREATE TABLE '+name(tableName));
   const [columnRows]=await connection.query('SHOW COLUMNS FROM '+name(tableName));
   const columns=columnRows.map(column=>column.Field);
   const primary=columnRows.filter(column=>column.Key==='PRI').map(column=>name(column.Field));
   const [rows]=transient.has(tableName)?[[]]:await connection.query('SELECT * FROM '+name(tableName)+(primary.length?' ORDER BY '+primary.join(','):''));
   tables.push({name:tableName,createSQL:ddl[0]['Create Table'],columns,rows,checksum:checksum(rows),transient:transient.has(tableName)});
  }
  await connection.commit();
  const payload={format:'fluye-full-backup',version:1,createdAt:new Date().toISOString(),database:databaseName,temporaryDataPolicy:'Temporary sessions, challenges, limits and mail jobs are not restored.',tables};
  return {payload,checksum:checksum(payload)};
 }catch(error){await connection.rollback().catch(()=>{});throw error;}finally{connection.release();}
}
export async function writeFullBackup(pool,{databaseName,directory='.tools/private-backups',current=false}={}){
 const backup=await createFullBackup(pool,databaseName);
 const folder=resolve(directory);await mkdir(folder,{recursive:true,mode:0o700});
 const stamp=backup.payload.createdAt.replace(/[:.]/g,'-');
 const target=resolve(folder,current?'latest-full.json':`fluye-full-${stamp}-${randomUUID().slice(0,8)}.json`);
 const temp=target+'.'+randomUUID()+'.tmp';
 await writeFile(temp,JSON.stringify(backup),{encoding:'utf8',mode:0o600,flag:'wx'});await rename(temp,target);await chmod(target,0o600);
 return {path:target,tables:backup.payload.tables.length,rows:backup.payload.tables.reduce((sum,table)=>sum+table.rows.length,0),checksum:backup.checksum};
}
export function validateBackup(backup){
 if(backup?.payload?.format!=='fluye-full-backup'||backup.payload.version!==1||checksum(backup.payload)!==backup.checksum)throw Error('El respaldo no supera la comprobación de integridad.');
 for(const table of backup.payload.tables){
  name(table.name);if(!Array.isArray(table.columns)||table.columns.some(column=>!(/^[A-Za-z0-9_]+$/.test(column))))throw Error('Invalid columns');
  if(!table.createSQL.startsWith('CREATE TABLE '+name(table.name)+' (')||table.createSQL.includes(';')||checksum(table.rows)!==table.checksum)throw Error('Invalid backup table');
 }
 return backup.payload;
}
export async function restoreBackupToEmptyQa(pool,backup,targetDatabase,{mainDatabase}={}){
 if(!targetDatabase.endsWith('_pruebas')||targetDatabase===mainDatabase)throw Error('Solo se permite restaurar en una base independiente terminada en _pruebas.');
 name(targetDatabase);const payload=validateBackup(backup);
 const connection=await pool.getConnection();
 try{
  const [identity]=await connection.query('SELECT DATABASE() AS db');if(identity[0].db!==targetDatabase)throw Error('La conexión no corresponde a la base de restauración.');
  const [existing]=await connection.query('SHOW TABLES');if(existing.length)throw Error('La base de restauración debe estar completamente vacía.');
  await connection.query('SET FOREIGN_KEY_CHECKS=0');
  for(const table of payload.tables)await connection.query(table.createSQL);
  await connection.beginTransaction();
  for(const table of payload.tables){
   if(transient.has(table.name)||table.transient)continue;
   const sql='INSERT INTO '+name(table.name)+' ('+table.columns.map(name).join(',')+') VALUES ('+table.columns.map(()=>'?').join(',')+')';
   for(const row of table.rows)await connection.execute(sql,table.columns.map(column=>row[column]??null));
   const [columns]=await connection.query('SHOW COLUMNS FROM '+name(table.name));
   const primary=columns.filter(column=>column.Key==='PRI').map(column=>name(column.Field));
   const [restored]=await connection.query('SELECT * FROM '+name(table.name)+(primary.length?' ORDER BY '+primary.join(','):''));
   if(checksum(restored)!==table.checksum)throw Error('La restauración no coincide con el respaldo: '+table.name);
  }
  await connection.commit();await connection.query('SET FOREIGN_KEY_CHECKS=1');
  return {tables:payload.tables.length,rows:payload.tables.filter(table=>!table.transient).reduce((sum,table)=>sum+table.rows.length,0)};
 }catch(error){await connection.rollback().catch(()=>{});throw error;}finally{await connection.query('SET FOREIGN_KEY_CHECKS=1').catch(()=>{});connection.release();}
}
export async function readBackup(path){return validateBackup(JSON.parse(await readFile(path,'utf8')));}
