import {currentUser,json,sameOrigin} from '../../../server/auth.js';
import {EMAIL_COOKIE,sendEmailVerification,verifyEmailCode} from '../../../server/email-verification.js';
import {takeRequest} from '../../../server/request-limits.js';
export async function POST(context){
 if(!sameOrigin(context.request,context.url))return json({message:'Solicitud no permitida.'},403);
 const user=await currentUser(context);if(!user)return json({message:'Inicia sesión para verificar tu correo.'},401);
 if(!await takeRequest('verification-ip',context.clientAddress,120,900000))return json({message:'Demasiadas solicitudes. Espera unos minutos.'},429);
 let data;try{data=await context.request.formData();}catch{return json({message:'Revisa los datos.'},400);}
 if(data.get('action')==='send'){const result=await sendEmailVerification(context,user);return json(result,result.ok?200:result.status);}
 if(!await verifyEmailCode(user,String(data.get('code')||'').trim(),context.cookies.get(EMAIL_COOKIE)?.value))return json({message:'Código inválido o vencido. Revisa los 6 dígitos o solicita otro.'},400);
 context.cookies.delete(EMAIL_COOKIE,{path:'/'});
 return json({ok:true,next:user.role==='admin'?'/admin':'/dashboard'});
}
