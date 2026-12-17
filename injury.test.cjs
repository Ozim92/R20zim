const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const script = fs.readFileSync('R20zim.user.js','utf8').split('  const hpSettings = ')[1].split('  const pendingMaps')[0];
function model(id,a) {
  const handlers = [];
  return {id,a,get(k){return a[k];},on(_e,f){handlers.push(f);},save(p){Object.assign(a,p);handlers.forEach(f=>f());}};
}
function setup(isGM=true) {
  const store = new Map(), doc = {querySelector(){return null;}};
  const models = {models:[]};
  const c = Object.assign(model('campaign',{playerpageid:'p'}),{handouts:models, pages:{models:[]}});
  const w = {d20:{Campaign:c}};
  let page;
  const context = {w, campaigns:()=>[w.Campaign,w.currentPlayer?.d20?.Campaign,w.d20?.Campaign].filter(Boolean), gm:()=>isGM, active:()=>page, document:doc, URL, window:{localStorage:{
    getItem:k=>store.get(k) || null,setItem:(k,v)=>store.set(k,v)
  }}, setInterval:()=>0, requestAnimationFrame:()=>1};
  const api = vm.runInNewContext(script.replace('return {run};',
    'return {run,life,depth,art,images,tablesForCampaign,poolFor,unlit,load,compute,cleanup,publish,consume,received:()=>received};'),context);
  const p = (id,tokens,extra={})=>Object.assign(model(id,{dynamic_lighting_enabled:false,showdarkness:false,...extra}),{
    thegraphics:{models:tokens}
  });
  function token(id,extra={}) {
    return model(id,{type:'image',layer:'objects',bar1_value:10,bar1_max:10,tint_color:'transparent',...extra});
  }
  return {api,store,c,models,p,token,w,active:v=>{page=v;}};
}
const one='https://img.example/1.png', two='https://img.example/2.png';
test('opacity endpoints, dead at full configured strength and invalid HP ignored',()=>{
  const {api}=setup();
  assert.equal(api.depth(api.life(10,10)),0);
  assert.ok(api.depth(api.life(5,10)) < 8);
  assert.equal(api.depth(api.life(0,10)),16);
  assert.equal(api.depth(api.life(-3,10)),16);
  assert.equal(api.life('',10),null);
  assert.equal(api.life(5,0),null);
});
test('mask sticks on damage/heal; clearing HP invalidates; rerolls into selected pool',()=>{
  const {api,p,token}=setup();
  const a=token('a');
  const pages=[p('p',[a])];
  const state=api.load(); state.bar='1';
  assert.equal(api.compute(pages,[one]).get('p').size,0);
  assert.equal(state.picks.get('a'),one);
  a.save({bar1_value:0}); assert.equal(api.compute(pages,[one,two]).get('p').get('a')[0],one);
  a.save({bar1_max:''}); assert.equal(state.picks.has('a'),false);
  a.save({bar1_max:20}); assert.equal(api.compute(pages,[two]).get('p').get('a')[0],two);
  state.bar='off'; assert.equal(api.compute(pages,[two]).size,0);
});
test('legacy tint clears across page revisit without touching unrelated manual color',()=>{
  const {api,p,token,store}=setup();
  const a=token('a',{tint_color:'#ff7777'});
  const b=token('b',{tint_color:'#451234'});
  store.set('r20zim-health-tint-v2:campaign',JSON.stringify({enabled:true,bar:'1',records:[['a',{page:'p',applied:'#ff7777'}]]}));
  api.load(); api.cleanup([p('q',[b])]);
  assert.equal(a.get('tint_color'),'#ff7777');
  api.cleanup([p('p',[a,b])]);
  assert.equal(a.get('tint_color'),'transparent');
  assert.equal(b.get('tint_color'),'#451234');
});
test('player payload contains only visual stages on assigned fog-free pages; ignores GM layer',()=>{
  const {api,p,token,models}=setup();
  const rec=model('shared',{name:'R20zim • Маски ранений (служебная запись)',inplayerjournals:'all'});
  rec.updateBlobs=o=>{rec.blob=o.notes;}; models.models.push(rec);
  const s=api.load(); Object.assign(s,{bar:'1',configured:true});
  const pages=[
    p('p',[token('public',{bar1_value:27,bar1_max:61}),token('secret',{layer:'gmlayer',bar1_value:0})]),
    p('unassigned',[token('npc-other',{bar1_value:0})]),
    p('lit',[token('npc-lit',{bar1_value:0})],{dynamic_lighting_enabled:true})
  ];
  api.publish(api.compute(pages,[one,two]),pages);
  const raw=decodeURIComponent(rec.blob.split(':').slice(1).join(':'));
  assert.ok(raw.includes('"public"'));
  for (const value of ['27','61','secret','unassigned','npc-other','npc-lit']) assert.ok(!raw.includes(value),value);
  assert.equal(api.unlit(p('f',[],{showdarkness:true})),false);
  assert.equal(api.unlit(p('u',[],{dynamic_lighting_enabled:undefined})),false);
  assert.equal(api.art('javascript:alert(1)'),'');
});
test('reads a shared visual state in the player client',()=>{
  const {api,models}=setup(false);
  api.load();
  const rec=model('shared',{name:'R20zim • Маски ранений (служебная запись)',inplayerjournals:'all',notes:123});
  rec._getLatestBlob=(_key,fn)=>fn('R20ZIMMASK1:'+encodeURIComponent(JSON.stringify({
    strength:42,art:[one],pages:[['p',[['target',0,12]]]]
  })));
  models.models.push(rec);
  api.consume();
  assert.equal(api.received().strength,42);
  assert.equal(api.received().pages.get('p').get('target')[0],one);
});
test('finds Roll20 tables before betteR20 publishes its d20 alias',()=>{
  const {api,w}=setup();
  delete w.d20;
  w.Campaign={rollabletables:{models:[]}};
  const row={attributes:{id:'t',name:'Masks'},tableitems:{
    length:1,at:()=>({attributes:{avatar:one}})
  }};
  w.currentPlayer={d20:{Campaign:{rollabletables:{length:1,at:()=>row}}}};
  const tables=api.tablesForCampaign();
  assert.equal(tables.ready,true);
  assert.equal(tables.rows[0],row);
  assert.equal(api.images(row)[0],one);
});
test('fresh campaigns use all 30 published masks, without any table; custom rows still resolve',()=>{
  const {api}=setup();
  const state=api.load();
  assert.equal(state.bar,'off');
  const masks=api.poolFor([],state.table);
  assert.equal(masks.length,30);
  assert.match(masks[0],/mask-01\.png$/);
  assert.match(masks[29],/mask-30\.png$/);
  assert.equal(api.poolFor([{id:'custom',tableitems:[{avatar:two}]}],'custom')[0],two);
});
test('Jumpgate mask follows the live camera through pan, zoom, and different canvas offsets',()=>{
  const script=fs.readFileSync('R20zim.user.js','utf8');
  const cameraLib=script.slice(script.indexOf('  function mapPlanePoint('),script.indexOf('  function rememberPoint('));
  const renderer={getHardwareScalingLevel:()=>0.5,getRenderWidth:()=>1200,getRenderHeight:()=>800};
  let pan=[15,25], zoom=2;
  const scene={activeCamera:{},getEngine:()=>renderer,createPickingRay(x,y){
    return {origin:{x:pan[0]+x/zoom,y:-pan[1]-y/zoom,z:10},direction:{x:0,y:0,z:-1}};
  }};
  const campaigns=()=>[{view:{model:{engine:{scene}}}}];
  const project=vm.runInNewContext(cameraLib+'\njumpgateProjection',{campaigns});
  const canvas={getBoundingClientRect:()=>({width:600,height:400,left:115,top:70})};
  const overlay={getBoundingClientRect:()=>({width:800,height:500,left:100,top:50})};
  const actual=()=>{
    const [a,b,c,d,e,f]=project(canvas,overlay,800,500);
    return [a*100+c*200+e,b*100+d*200+f,a*70,d*140].map(Math.round);
  };
  assert.deepEqual(actual(),[185,370,140,280]);
  pan=[40,75];
  assert.deepEqual(actual(),[135,270,140,280]);
  zoom=1;
  assert.deepEqual(actual(),[75,145,70,140]);
});
