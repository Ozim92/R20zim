'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const ver = fs.readFileSync(require('node:path').join(__dirname,'R20zim.user.js'),'utf8');
const code = ver.slice(ver.indexOf('  const hpSettings ='),ver.indexOf('  const pendingMaps ='));
const data = new Map(), writes=[];
function token(id, attrs={}) {
  const s = {layer:'objects',tint_color:'#112233',bar1_value:'16',bar1_max:'20',
    bar2_value:'5',bar2_max:'20',bar3_value:'0',bar3_max:'20',bar4_value:'16',bar4_max:'20',...attrs};
  return {id,get:k=>s[k],set:(k,v)=>s[k]=v,save(p){writes.push(p);Object.assign(s,p);return true;}};
}
const pc=token('a'), npc=token('b',{bar2_value:'8'}), wall=token('gm',{layer:'gmlayer'}),
  noHp=token('no',{bar2_max:''}), manual=token('manual');
const one={id:'p1',thegraphics:{models:[pc,noHp,manual]}}, two={id:'p2',thegraphics:{models:[npc,wall]}};
function start(gm=true,campaign='test') {
  let mounted, tick, setting, chooser;
  const events={};
  function el(tag) {
    const node={tag,style:{},children:[],append(...children){this.children.push(...children);},
      addEventListener(e,fn){events[tag+e]=fn;}, remove(){if(this===mounted)mounted=null;},
      querySelector:t=>t==='input'?setting:chooser};
    if(tag==='input')setting=node;
    if(tag==='select')chooser=node;
    return node;
  }
  const group={after(node){mounted=node;}}; const heading={children:[],textContent:'Цвета полосок токена',closest:()=>group};
  const panel={contains:()=>true,querySelectorAll:()=>[heading]};
  const ctx={gm:()=>gm,w:{campaign_id:campaign,d20:{Campaign:{pages:{models:[one,two]}}}},active:()=>one,
    window:{localStorage:{getItem:key=>data.get(key)??null,setItem:(key,val)=>data.set(key,val)}},
    document:{getElementById:()=>mounted,querySelector:()=>panel,createElement:el},setInterval:fn=>{tick=fn;}};
  vm.createContext(ctx); vm.runInContext(code,ctx);tick();
  return {tick,chooser,bar(v){chooser.value=v;events.selectchange();},setGM(v){gm=v;}};
}
const gm=start(), player=start(false);
assert.equal(player.chooser,undefined);
assert.equal(gm.chooser.value,'off');assert.equal(gm.chooser.children.length,5);assert.equal(writes.length,0);
gm.bar('2');
assert.equal(pc.get('tint_color'),'#ff7777');assert.equal(npc.get('tint_color'),'#ffb180');
for(const t of [wall,noHp])assert.equal(t.get('tint_color'),'#112233');
const newcomer=token('new');two.thegraphics.models.push(newcomer);gm.tick();assert.equal(newcomer.get('tint_color'),'#ff7777');
const num=writes.length;gm.tick();assert.equal(writes.length,num);
npc.set('bar2_value','20');gm.tick();assert.equal(npc.get('tint_color'),'#112233');
manual.set('tint_color','#aabbcc');gm.tick();assert.equal(manual.get('tint_color'),'#aabbcc');
gm.bar('3');assert.equal(pc.get('tint_color'),'#9e9e9e');
pc.set('bar4_value','10');gm.bar('4');assert.equal(pc.get('tint_color'),'#ffb180');
gm.bar('3');
const reloaded=start();assert.equal(reloaded.chooser.value,'3');
gm.setGM(false);newcomer.set('bar3_value','20');gm.tick();assert.equal(newcomer.get('tint_color'),'#9e9e9e');
reloaded.bar('off');assert.equal(newcomer.get('tint_color'),'#112233');assert.equal(pc.get('tint_color'),'#112233');
assert.equal(manual.get('tint_color'),'#aabbcc');
assert.ok(writes.every(p=>Object.keys(p).join(',')==='tint_color'));
console.log('Campaign settings, all loaded pages, new tokens, changes to HP/bar, restore, GM guard and write privacy passed');
