import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {databaseConfig} from '../src/server/database.js';
import {restoreBackupToEmptyQa} from '../src/server/backup.js';
const [file,target]=process.argv.slice(2);const config=databaseConfig();
if(!file||!target||!target.endsWith('_pruebas')||target===config.database)throw Error('Uso: npm run restore:qa -- ARCHIVO BASE_VACIA_pruebas. Nunca se restaura sobre la principal.');
const pool=mysql.createPool({...config,database:target,connectionLimit:1});
try{const result=await restoreBackupToEmptyQa(pool,JSON.parse(await readFile(file,'utf8')),target,{mainDatabase:config.database});console.log('Restauración de prueba verificada:',result);}finally{await pool.end();}
