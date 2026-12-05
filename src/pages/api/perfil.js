import {financeForm} from '../../server/finance-http.js';
import {json} from '../../server/auth.js';
import {transaction,query,one} from '../../server/database.js';
export async function POST(context){
 const {response,user,data}=await financeForm(context);if(response)return response;
 const first=String(data.get('first_name')||'').trim(),last=String(data.get('last_name')||'').trim(),phone=String(data.get('phone')||'').trim();
 const theme=data.get('theme'),locale=data.get('locale'),alerts=data.get('budget_alerts')==='1';
 if(first.length<2||first.length>80||(first+' '+last).trim().length>80||!/^[-+() 0-9]{0,30}$/.test(phone)||!['light','dark'].includes(theme)||!['es','qu'].includes(locale))return json({message:'Revisa tu nombre, teléfono y preferencias.'},400);
 const rawPhoto=String(data.get('photo')||'');let photo=null;
 if(rawPhoto){if(!/^data:image\/(webp|png|jpeg);base64,[a-zA-Z0-9+/=]+$/.test(rawPhoto)||rawPhoto.length>5500)return json({message:'La foto debe ser una imagen pequeña de hasta 5 KB.'},400);
  const bytes=Buffer.from(rawPhoto.split(',')[1],'base64');const isImage=bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'||bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes[0]===255&&bytes[1]===216;
  if(!isImage)return json({message:'La foto no tiene un formato válido.'},400);photo=rawPhoto;
 }
 const expected=Number(data.get('version')||0),now=Date.now();
 const saved=await transaction(async connection=>{
  await one('SELECT id FROM users WHERE id=? FOR UPDATE',[user.id],connection);
  const old=await one('SELECT updated_at FROM user_profiles WHERE user_id=?',[user.id],connection);
  if(Number(old?.updated_at||0)!==expected)return false;
  await query('INSERT INTO user_profiles (user_id,first_name,last_name,phone,photo,theme,locale,budget_alerts,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE first_name=VALUES(first_name),last_name=VALUES(last_name),phone=VALUES(phone),photo=VALUES(photo),theme=VALUES(theme),locale=VALUES(locale),budget_alerts=VALUES(budget_alerts),updated_at=VALUES(updated_at)',[user.id,first,last,phone,photo,theme,locale,alerts,now],connection);
  await query('UPDATE users SET name=? WHERE id=?',[(first+' '+last).trim(),user.id],connection);return true;
 });
 if(!saved)return json({message:'Tu perfil cambió en otra ventana. Recarga antes de guardar.'},409);
 return json({ok:true,theme,locale});
}
