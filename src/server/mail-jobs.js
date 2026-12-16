import {createCipheriv,createDecipheriv,randomBytes,randomUUID,createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadEnvironment} from './env.js';
import {databaseConfig,one,query,transaction} from './database.js';
import {mailConfig,sendMail,checkMailConfiguration} from './mail.js';
let keyCache,worker,busy=false,health;
const healthChecks=new Map();
function queueKey(){if(keyCache)return keyCache;const env=loadEnvironment(),configured=(env.FLUYE_MAIL_QUEUE_KEY||'').trim();if(configured){const value=Buffer.from(configured,'base64');if(value.length!==32)throw Object.assign(Error('Configura una clave de cola válida.'),{code:'MAIL_QUEUE_KEY'});return keyCache=value;}if(env.NODE_ENV==='production')throw Object.assign(Error('Configura FLUYE_MAIL_QUEUE_KEY para producción.'),{code:'MAIL_QUEUE_KEY'});
 const folder='.tools/private-mail';mkdirSync(folder,{recursive:true,mode:0o700});const file=join(folder,'key-'+createHash('sha256').update(databaseConfig().database).digest('hex').slice(0,16));try{keyCache=readFileSync(file);}catch(error){if(error.code!=='ENOENT')throw error;const generated=randomBytes(32);try{writeFileSync(file,generated,{mode:0o600,flag:'wx'});keyCache=generated;}catch(e){if(e.code!=='EEXIST')throw e;keyCache=readFileSync(file);}}if(keyCache.length!==32)throw Error('Invalid private mail key');return keyCache;}
export function encryptMailPayload(payload){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',queueKey(),iv),body=Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64');}
function unseal(value){const bytes=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',queueKey(),bytes.subarray(0,12));cipher.setAuthTag(bytes.subarray(12,28));return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8'));}
const fingerprint=config=>createHash('sha256').update(JSON.stringify([config.provider,config.from,config.apiKey,config.transport])).digest('hex');
export async function prepareSecurityMail(config){queueKey();const hash=fingerprint(config);if(health?.hash===hash&&health.until>Date.now()){if(health.error)throw health.error;return;}
 if(healthChecks.has(hash))return healthChecks.get(hash);
 const pending=(async()=>{try{await checkMailConfiguration(config);health={hash,until:Date.now()+5000};}catch(error){health={hash,until:Date.now()+2000,error};throw error;}})();
 healthChecks.set(hash,pending);try{return await pending;}finally{if(healthChecks.get(hash)===pending)healthChecks.delete(hash);}}
export async function enqueueSecurityMail({kind,userId,challengeHash,expiresAt,message}){
 const id=randomUUID(),now=Date.now();await transaction(async connection=>{await query("UPDATE mail_delivery_jobs SET state='canceled',payload_cipher='',updated_at=? WHERE user_id=? AND kind=? AND state='pending'",[now,userId,kind],connection);await query('INSERT INTO mail_delivery_jobs (id,user_id,kind,payload_cipher,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',[id,userId,kind,encryptMailPayload({challengeHash,expiresAt,message}),now,now,now],connection);},{backup:false,isolation:'READ COMMITTED',retries:5});
 startMailWorker();void drainMailJobs();return id;
}
export async function processNextMailJob({deliver=sendMail,config=mailConfig()}={}){
 if(!config)return false;queueKey();
 const job=await transaction(async connection=>{
  const now=Date.now();await query("UPDATE mail_delivery_jobs SET state='failed',error_code='MAIL_DELIVERY_UNCERTAIN',payload_cipher='',updated_at=? WHERE state='processing' AND locked_until<=?",[now,now],connection);
  const row=await one("SELECT * FROM mail_delivery_jobs WHERE state='pending' AND available_at<=? ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",[now],connection);if(!row)return null;
  await query("UPDATE mail_delivery_jobs SET state='processing',attempts=attempts+1,locked_until=?,updated_at=? WHERE id=?",[now+30000,now,row.id],connection);return row;
 },{backup:false,isolation:'READ COMMITTED',retries:5});if(!job)return false;
 let payload;
 try{
  payload=unseal(job.payload_cipher);const table=job.kind==='recovery'?'password_recovery_codes':'email_verifications';
  const current=await one('SELECT challenge_hash,expires_at FROM '+table+' WHERE user_id=?',[job.user_id]);
  if(!current||current.challenge_hash!==payload.challengeHash||Number(current.expires_at)<=Date.now()||payload.expiresAt<=Date.now()){await query("UPDATE mail_delivery_jobs SET state='canceled',payload_cipher='',updated_at=? WHERE id=?",[Date.now(),job.id]);return true;}
  await deliver(config,payload.message);
  await query("UPDATE mail_delivery_jobs SET state='accepted',payload_cipher='',locked_until=0,error_code='',updated_at=? WHERE id=?",[Date.now(),job.id]);
 }catch(error){
  const code=/^[A-Z0-9_]{1,80}$/.test(error.code||'')?error.code:'MAIL_FAILURE';
  const retry=['MAIL_API_LIMIT','ECONNREFUSED','ENOTFOUND','EAI_AGAIN'].includes(code)&&Number(job.attempts)<2&&payload?.expiresAt>Date.now()+60000;
  await query("UPDATE mail_delivery_jobs SET state=?,available_at=?,locked_until=0,error_code=?,payload_cipher=IF(?,'',payload_cipher),updated_at=? WHERE id=?",[retry?'pending':'failed',Date.now()+(code==='MAIL_API_LIMIT'?30000:1000)*Math.max(1,Number(job.attempts)+1),code,!retry,Date.now(),job.id]);
  if(['MAIL_API_AUTH','MAIL_API_UNREACHABLE','MAIL_API_LIMIT','ECONNREFUSED'].includes(code))health=undefined;
  console.error('Fluye: security mail delivery.',code,retry?'retry_scheduled':'failed');
 }
 return true;
}
export async function drainMailJobs(){if(busy)return;busy=true;try{await Promise.all(Array.from({length:3},async()=>{for(let i=0;i<10;i++){if(!await processNextMailJob())break;}}));}catch(error){console.error('Fluye: mail worker.',error.code||'MAIL_WORKER');}finally{busy=false;}}
export function startMailWorker(){if(worker||!mailConfig())return;worker=setInterval(()=>void drainMailJobs(),1000);worker.unref?.();}
