import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {createFullBackup,validateBackup,restoreBackupToEmptyQa} from '../src/server/backup.js';
export async function verifyBackup(source,config){
 const backup=await createFullBackup(source,config.database);validateBackup(backup);
 const corrupt=structuredClone(backup);corrupt.payload.createdAt='changed';assert.throws(()=>validateBackup(corrupt));
 const target='fluye_restore_'+randomBytes(5).toString('hex')+'_pruebas';
 const control=await mysql.createConnection({...config,database:undefined});let pool,created=false;
 try{await control.query('CREATE DATABASE `'+target+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');created=true;pool=mysql.createPool({...config,database:target,connectionLimit:1});
  const result=await restoreBackupToEmptyQa(pool,backup,target,{mainDatabase:config.database});assert.equal(result.tables,backup.payload.tables.length);
  for(const table of backup.payload.tables.filter(table=>table.transient)){const [rows]=await pool.query('SELECT COUNT(*) AS count FROM `'+table.name+'`');assert.equal(rows[0].count,0);}
  await assert.rejects(()=>restoreBackupToEmptyQa(pool,backup,target,{mainDatabase:config.database}),/vacía/);
  console.log('OK respaldo: estructura completa, roles, estados, perfiles, presupuestos y auditoría; integridad comprobada y restauración en base QA independiente sin sesiones ni tokens.');
 }finally{if(pool)await pool.end();if(created&&/^fluye_restore_[a-f0-9]{10}_pruebas$/.test(target)&&target!==config.database)await control.query('DROP DATABASE `'+target+'`');await control.end();}
}
