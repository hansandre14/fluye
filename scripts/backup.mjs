import {database,databaseConfig,closeDatabase} from '../src/server/database.js';
import {writeFullBackup} from '../src/server/backup.js';
try{const result=await writeFullBackup(await database(),{databaseName:databaseConfig().database});console.log('Respaldo privado completo:',result.path);console.log('Tablas:',result.tables,'Registros persistentes:',result.rows);console.log('Integridad SHA-256:',result.checksum);}finally{await closeDatabase();}
