import {randomBytes} from 'node:crypto';
import {createUser,currentUser,startSession,json,normalizeEmail,validEmail} from './auth.js';
import {one,query,transaction} from './database.js';
import {verifiedEmail,productionDemoBlocked} from './account-security.js';
export function validGoogleProfile(profile){return typeof profile?.sub==='string' && profile.sub.length>0 && profile.sub.length<=255 && profile.email_verified===true && typeof profile.email==='string' && validEmail(profile.email);}
export async function signInGoogle(context,profile,{link=false}={}){
 if(!validGoogleProfile(profile))return json({message:'No pudimos verificar tu cuenta de Google.'},401);
 let user=await one('SELECT u.* FROM google_identities g JOIN users u ON u.id=g.user_id WHERE g.subject=?',[profile.sub]);
 const email=normalizeEmail(profile.email);
 if(!user){
  const existing=await one('SELECT * FROM users WHERE email=?',[email]);
  if(existing){
   const active=await currentUser(context);
   if(!link||active?.id!==existing.id||!verifiedEmail(existing))return json({message:'Para vincular Google, ingresa primero con tu contraseña y verifica tu correo. Después elige Vincular Google en Configuración → Seguridad. Si no conoces tu contraseña, recupérala.'},409);
   try{await transaction(async connection=>{const locked=await one('SELECT status,email_verified_at FROM users WHERE id=? FOR UPDATE',[existing.id],connection);if(locked?.status!=='active'||!verifiedEmail(locked))throw Error('Account changed');await query('INSERT INTO google_identities (subject,user_id,linked_at) VALUES (?,?,?)',[profile.sub,existing.id,Date.now()],connection);});}
   catch{return json({message:'No se pudo vincular esta identidad. Actualiza la página y revisa la cuenta seleccionada.'},409);}
   user=existing;
  }else{
   const name=String(profile.name||profile.given_name||email.split('@')[0]).trim().replace(/\s+/g,' ').slice(0,80);
   const created=await createUser({name:name.length>=2?name:'Usuario',email,password:randomBytes(32).toString('base64url'),verifiedAt:Date.now()});
   if(!created)return json({message:'La cuenta cambió. Inicia sesión con tu contraseña para vincular Google.'},409);
   await query('INSERT INTO google_identities (subject,user_id,linked_at) VALUES (?,?,?)',[profile.sub,created.id,Date.now()]);
   user=await one('SELECT * FROM users WHERE id=?',[created.id]);
  }
 }
 if(user.status!=='active'||productionDemoBlocked(user))return json({message:'Esta cuenta no está habilitada para este entorno.'},403);
 if(!await startSession(context,user,true))return json({message:'Tu sesión cambió. Vuelve a iniciar sesión.'},409);
 return json({ok:true,next:user.role==='admin'?'/admin':link?'/configuracion':'/dashboard'});
}
