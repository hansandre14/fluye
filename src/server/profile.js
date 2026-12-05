import {one} from './database.js';
export async function getProfile(user){
 const row=await one('SELECT first_name,last_name,phone,photo,theme,locale,budget_alerts,updated_at FROM user_profiles WHERE user_id=?',[user.id]);
 const [first,...last]=user.name.trim().split(/\s+/);
 return row||{first_name:first,last_name:last.join(' '),phone:'',photo:null,theme:'light',locale:'es',budget_alerts:1,updated_at:0};
}
