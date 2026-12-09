import {createTranslator,dictionaries} from './index.js';
export function flattenMessages(object,prefix='',result={}){for(const [key,value]of Object.entries(object)){const path=prefix?prefix+'.'+key:key;if(typeof value==='string')result[path]=value;else if(value&&typeof value==='object')flattenMessages(value,path,result);}return result;}
const spanish=flattenMessages(dictionaries.es),exact=new Map();for(const [key,value]of Object.entries(spanish))if(!exact.has(value))exact.set(value,key);
const templates=Object.entries(spanish).filter(([,value])=>value.includes('{')&&value.replace(/\{\w+\}/g,'').trim().length>=4);
export function translateLiteral(message,locale='es'){
 if(!message||locale!=='qu')return message||'';const t=createTranslator(locale),key=exact.get(message);if(key)return t(key);
 for(const [key,template]of templates){const names=[];const pattern=template.split(/(\{\w+\})/).map(part=>{if(/^\{\w+\}$/.test(part)){names.push(part.slice(1,-1));return '(.+?)';}return part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}).join('');const match=new RegExp('^'+pattern+'$').exec(message);if(match)return t(key,Object.fromEntries(names.map((name,index)=>[name,match[index+1]])));}
 return message;
}
