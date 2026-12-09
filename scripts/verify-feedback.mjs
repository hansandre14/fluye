import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function harness({muted=false,hapticMuted=false,storageBlocked=false,unsupported=false}={}){
 const calls={notes:0,vibrations:[],waits:[],listeners:{},resumes:0};
 const param=()=>({setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}});
 const node=()=>({connect(){},disconnect(){},frequency:param(),Q:param(),gain:param(),start(){calls.notes++;},stop(){}});
 class Audio{constructor(){this.state='suspended';this.currentTime=0;this.destination={};}createOscillator(){return node();}createGain(){return node();}createBiquadFilter(){return node();}createDynamicsCompressor(){return {...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()};}async resume(){this.state='running';calls.resumes++;}}
 const context={window:{AudioContext:Audio},document:{documentElement:{dataset:{audioMuted:String(muted)}},addEventListener(type,fn){calls.listeners[type]=fn;}},localStorage:{getItem(key){if(storageBlocked)throw Error('storage blocked');return key==='fluye_mute_audio'?(muted?'1':'0'):(hapticMuted?'1':'0');}},navigator:unsupported?{}:{vibrate(pattern){calls.vibrations.push(pattern);return true;}},setTimeout(fn,ms){calls.waits.push(ms);fn();},fetch:async()=>({ok:true,status:200})};
 const source=readFileSync('src/lib/feedback/audioFeedback.js','utf8').replaceAll('export ','');
 vm.runInNewContext(source+'\nglobalThis.api={triggerSignature,finishSignature,feedbackFetch,isSoundAllowed};',context);
 return {context,calls,api:context.api};
}
test('Las cuatro firmas generan audio distinto y su patron de vibracion',async()=>{const h=harness();h.calls.listeners.pointerdown();await Promise.resolve();for(const type of ['progreso','exito','error','cancelacion'])await h.api.finishSignature(type);assert.equal(h.calls.notes,8);assert.equal(h.calls.vibrations.length,4);assert.equal(new Set(h.calls.vibrations.map(JSON.stringify)).size,4);assert.ok(h.calls.waits.includes(380));assert.ok(h.calls.resumes>0);});
test('Silenciar audio se respeta y la vibracion tiene su propio control',async()=>{const muted=harness({muted:true});await muted.api.finishSignature('exito');assert.equal(muted.calls.notes,0);assert.equal(muted.calls.vibrations.length,1);const noHaptic=harness({hapticMuted:true});await noHaptic.api.finishSignature('exito');assert.equal(noHaptic.calls.vibrations.length,0);assert.ok(noHaptic.calls.notes>0);});
test('Almacenamiento bloqueado y navegador sin vibracion no rompen acciones',async()=>{const h=harness({storageBlocked:true,unsupported:true});assert.doesNotThrow(()=>h.api.triggerSignature('error'));await Promise.resolve();assert.ok(h.calls.notes>0);});
test('Peticiones mutantes senalan carga y resultado; GET no produce ruido',async()=>{const h=harness();await h.api.feedbackFetch('/api/a',{method:'POST'});assert.equal(h.calls.vibrations.length,2);assert.equal(h.calls.waits.at(-1),380);const count=h.calls.vibrations.length;await h.api.feedbackFetch('/api/a');assert.equal(h.calls.vibrations.length,count);h.context.fetch=async()=>({ok:false,status:400});await h.api.feedbackFetch('/api/a',{method:'POST'});assert.equal(h.calls.waits.at(-1),420);});
test('Fallo de red conserva el error original y emite alerta',async()=>{const h=harness();h.context.fetch=async()=>{throw Error('network fixture');};await assert.rejects(h.api.feedbackFetch('/api/a',{method:'POST'}),/network fixture/);assert.equal(h.calls.vibrations.length,2);});
