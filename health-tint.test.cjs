'use strict';
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');

const script=readFileSync(require('node:path').join(__dirname,'R20zim.user.js'),'utf8');
const init=script.slice(script.indexOf('  const tintTick ='),script.indexOf('  const pendingMaps ='));
const storage=new Map();
const writes=[];
function token(id, props) {
  const state = {id, layer:'objects', tint_color:'transparent', bar2_value:'20',bar2_max:'20',...props};
  return {id,get:k=>state[k],set:(k,v)=>{state[k]=v;},save(next){writes.push({id,...next});Object.assign(state,next);return true;}};
}
const m1=token('1',{tint_color:'#112233'}), m2=token('2',{layer:'gmlayer'});
const page={id:'test-page',thegraphics:new Map([['1',m1],['2',m2]])};
let selected=[{model:m1},{_model:m2}], gm=true, result, fn, option=true;
const calls=[];
const menu={style:{},getClientRects:()=>[{}],querySelector:s=>s.includes('icon')?(option?{}:null):result,
  append:el=>{result=el;}};
const ctx={
  w:{campaign_id:'test-campaign',d20:{engine:{selected:()=>selected}}}, gm:()=>gm,
  active:()=>page, document:{querySelectorAll:()=>[menu]},
  window:{localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},prompt:()=>choice,alert:t=>calls.push(t)},
  action:()=>({style:{},addEventListener:(_,cb)=>{fn=cb;},remove:()=>{result=undefined;}}),
  setInterval:cb=>{ctx.tick=cb;},
};
let choice='2';
const click=()=>fn({preventDefault(){},stopPropagation(){}});
vm.createContext(ctx);
vm.runInContext(init+'\nthis.mount=tintTick.mount;',ctx);
ctx.tick(); assert.equal(writes.length,0);
option=false; ctx.mount();assert.equal(result,undefined);
option=true;ctx.mount(); assert.equal(result.textContent,'ХП: включить окраску');
click();ctx.mount();assert.equal(result.textContent,'ХП: убрать окраску');
assert.equal(writes.length,0);
m1.set('bar2_value','13');ctx.tick();assert.equal(m1.get('tint_color'),'#ffdf8a');
m1.set('bar2_value','10');ctx.tick();assert.equal(m1.get('tint_color'),'#ffb180');
m1.set('bar2_value','5');ctx.tick();assert.equal(m1.get('tint_color'),'#ff7777');
m1.set('bar2_value','0');ctx.tick();assert.equal(m1.get('tint_color'),'#9e9e9e');
gm=false;m1.set('bar2_value','14');ctx.tick();assert.equal(m1.get('tint_color'),'#9e9e9e');
gm=true;ctx.tick();assert.equal(m1.get('tint_color'),'#ffdf8a');
m1.set('bar2_max','');ctx.tick();assert.equal(m1.get('tint_color'),'#112233');
m1.set('bar2_max','20');ctx.tick();assert.equal(m1.get('tint_color'),'#ffdf8a');
click();assert.equal(m1.get('tint_color'),'#112233');
assert.equal(m2.get('tint_color'),'transparent');
ctx.mount();click();m1.set('tint_color','#123456');ctx.tick();ctx.mount();
assert.equal(result.textContent,'ХП: включить окраску');assert.equal(m1.get('tint_color'),'#123456');
choice='bogus';click();assert.match(calls.at(-1),/номер бара/);
assert.ok(writes.every(x=>Object.keys(x).sort().join(',')==='id,tint_color'));
console.log('HP tint: opt-in, effective bar, thresholds, healing, GM/layer guard, restoration, manual tint and HP privacy passed');
