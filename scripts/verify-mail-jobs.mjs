import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {encryptMailPayload,processNextMailJob} from '../src/server/mail-jobs.js';
export async function verifyMailJobs({query,one,userId}){
 const secret='qa-mail-'+randomUUID(),hash=createHash('sha256').update(secret).digest('hex'),expiry=Date.now()+600000;
 await query('INSERT INTO email_verifications (user_id,challenge_hash,code_hash,expires_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE challenge_hash=VALUES(challenge_hash),expires_at=VALUES(expires_at)',[userId,hash,hash,expiry]);
 const id=randomUUID(),message={to:'mail-job-qa@example.invalid',subject:'QA verification',text:'Private QA code 123456'},payload=encryptMailPayload({challengeHash:hash,expiresAt:expiry,message});assert.ok(!payload.includes('123456'));assert.ok(!payload.includes(message.to));
 await query('INSERT INTO mail_delivery_jobs (id,user_id,kind,payload_cipher,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',[id,userId,'verification',payload,Date.now(),Date.now(),Date.now()]);
 const config={provider:'smtp'},error=Object.assign(Error('simulated'),{code:'ECONNREFUSED'});
 await processNextMailJob({config,deliver:async()=>{throw error;}});let row=await one('SELECT * FROM mail_delivery_jobs WHERE id=?',[id]);assert.equal(row.state,'pending');assert.equal(row.attempts,1);
 await query('UPDATE mail_delivery_jobs SET available_at=? WHERE id=?',[Date.now()-1,id]);let delivered=0;await processNextMailJob({config,deliver:async(_config,value)=>{assert.equal(value.text,message.text);delivered++;}});row=await one('SELECT * FROM mail_delivery_jobs WHERE id=?',[id]);assert.equal(row.state,'accepted');assert.equal(row.attempts,2);assert.equal(row.payload_cipher,'');assert.equal(delivered,1);
 await processNextMailJob({config,deliver:async()=>{delivered++;}});assert.equal(delivered,1);
 const uncertain=randomUUID();await query('INSERT INTO mail_delivery_jobs (id,user_id,kind,payload_cipher,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',[uncertain,userId,'verification',payload,Date.now(),Date.now(),Date.now()]);
 await processNextMailJob({config,deliver:async()=>{throw Object.assign(Error('simulated'),{code:'ETIMEDOUT'});}});assert.equal((await one('SELECT state FROM mail_delivery_jobs WHERE id=?',[uncertain])).state,'failed','Una entrega incierta no se reintenta automáticamente');
 console.log('OK cola de correo: contenido cifrado, pendiente/aceptado/fallido, reintento acotado de fallo seguro y ausencia de reenvío tras aceptación o timeout ambiguo.');
}
