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
  const microtasks = [];
  const context = {queueMicrotask:fn=>microtasks.push(fn),w, campaigns:()=>[w.Campaign,w.currentPlayer?.d20?.Campaign,w.d20?.Campaign].filter(Boolean), gm:()=>isGM, active:()=>page, document:doc, URL, window:{localStorage:{
    getItem:k=>store.get(k) || null,setItem:(k,v)=>store.set(k,v)
  }}, setInterval:()=>0, requestAnimationFrame:()=>1};
  const api = vm.runInNewContext(script.replace('return {run};',
    'return {run,life,depth,art,images,tablesForCampaign,poolFor,nativeAttrs,foregroundLink,runNative,watchNativeChanges,unlit,load,compute,cleanup,publish,consume,received:()=>received};'),context);
  const p = (id,tokens,extra={})=>Object.assign(model(id,{dynamic_lighting_enabled:false,showdarkness:false,...extra}),{
    thegraphics:{models:tokens}
  });
  function token(id,extra={}) {
    return model(id,{type:'image',layer:'objects',bar1_value:10,bar1_max:10,tint_color:'transparent',...extra});
  }
  return {api,store,c,models,p,token,w,microtasks,active:v=>{page=v;}};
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

test('native masks stage on GM layer, move below darkness, follow geometry and never touch decor',()=>{
  const {api,w,p,token}=setup();
  w.currentPlayer={id:'gm-id'};
  const original=token('unit',{left:300,top:405,width:140,height:70,rotation:15,bar1_value:0});
  const decor=token('roof',{name:'Roof',layer:'foreground'});
  const page=p('p',[original,decor]);
  const list=page.thegraphics.models;
  decor.save=decor.destroy=()=>assert.fail('ordinary decor touched');
  page.thegraphics.create=(data,opts)=>{
    const m=model('generated',data);
    m.destroy=(options)=>{list.splice(list.indexOf(m),1);options.success();};
    const save=m.save;
    m.save=(data,options)=>{save.call(m,data);options.success();};
    list.push(m); opts.success(m); return m;
  };
  const state=api.load(); state.bar='1'; state.strength=42;
  const tick=(enabled=true)=>api.runNative([page],api.compute([page],[one]),enabled);
  tick();
  const mask=list[2];
  assert.equal(mask.get('layer'),'gmlayer');
  assert.equal(mask.get('baseOpacity'),0);
  assert.equal(mask.get('renderAsScenery'),true);
  assert.equal(mask.get('renderAsDarkness'),false);
  tick();
  assert.equal(mask.get('layer'),'foreground');
  assert.equal(mask.get('baseOpacity'),0.42);
  assert.equal(mask.get('controlledby'),'');
  assert.equal(mask.get('fadeOnOverlap'),false);
  assert.equal(mask.get('lockMovement'),true);
  original.save({left:600,width:210,rotation:30});
  tick();
  assert.equal(mask.get('left'),600);
  assert.equal(mask.get('width'),210);
  assert.equal(mask.get('rotation'),30);
  original.save({layer:'gmlayer'});
  tick();
  assert.deepEqual(list,[original,decor]);
  original.save({layer:'objects'});
  tick(); tick();
  assert.equal(list.length,3);
  tick(false);
  assert.deepEqual(list,[original,decor]);
});
test('native refuses promotion without scenery flag and ignores foreign masks',()=>{
  const {api,w,p,token}=setup();
  w.currentPlayer={id:'owner'};
  const a=token('a',{left:44,top:55,width:70,height:70,bar1_value:0});
  const marker=(id,owner,flag)=>token(id,{name:'R20zim · Маска ранений',layer:'gmlayer',
    gmnotes:'R20ZIMFG1:'+owner+':a',baseOpacity:0,renderAsScenery:flag});
  const mask=marker('mask','owner',false);
  const foreign=marker('foreign','other',true);
  foreign.save=foreign.destroy=()=>assert.fail('another GM’s mask touched');
  const state=api.load(); state.bar='1';
  const page=p('p',[a,mask]);
  api.runNative([page],api.compute([page],[one]),true);
  assert.equal(mask.get('layer'),'gmlayer');
  assert.equal(mask.get('baseOpacity'),0);
  api.runNative([p('p',[a,foreign])],new Map(),false);
});
test('native removes the old-map mask before staging at the destination',()=>{
  const {api,w,p,token}=setup();
  w.currentPlayer={id:'gm'};
  const order=[];
  const old=token('mask',{name:'R20zim · Маска ранений',layer:'foreground',
    gmnotes:'R20ZIMFG1:gm:unit',renderAsScenery:true});
  const from=p('from',[old]);
  old.destroy=opts=>{order.push('remove');from.thegraphics.models.length=0;opts.success();};
  const unit=token('unit',{left:70,top:70,width:70,height:70,bar1_value:0});
  const to=p('to',[unit]);
  to.thegraphics.create=(attrs,opts)=>{
    order.push('stage'); assert.equal(attrs.page_id,'to');
    assert.equal(attrs.layer,'gmlayer'); opts.success();
  };
  const state=api.load(); state.bar='1';
  api.runNative([to,from],api.compute([to,from],[one]),true);
  assert.deepEqual(order,['remove','stage']);
});

test('remote token moves, resize and HP changes reconcile without waiting for a timer',()=>{
  const {api,token,microtasks}=setup();
  const state=api.load(); state.foreground=true;
  let handler;
  api.watchNativeChanges({on(events,fn) {
    for (const name of ['change:left','change:top','change:width','change:bar1_value','remove']) assert.ok(events.includes(name));
    handler=fn;
  }});
  const unit=token('unit');
  handler(unit); handler(unit);
  assert.equal(microtasks.length,1);
  state.foreground=false; handler(unit);
  assert.equal(microtasks.length,1);
});
test('returns keyboard focus from add-on settings only on a map click',()=>{
  const source=fs.readFileSync('R20zim.user.js','utf8');
  const snippet=source.slice(source.indexOf('  function releaseSettingsFocusOnMap'),source.indexOf("  window.addEventListener('pointerdown',releaseSettingsFocusOnMap"));
  let blurs=0;
  const document={activeElement:{closest:()=>true,blur:()=>blurs++}};
  const release=vm.runInNewContext(snippet+'\nreleaseSettingsFocusOnMap',{document});
  release({target:{closest:()=>false}}); assert.equal(blurs,0);
  release({target:{closest:()=>true}}); assert.equal(blurs,1);
  document.activeElement.closest=()=>false;
  release({target:{closest:()=>true}}); assert.equal(blurs,1);
});

function textureAPI() {
  const src=fs.readFileSync('R20zim.user.js','utf8');
  const part=src.slice(src.indexOf('    // Prototype: use one existing token mesh.'),src.indexOf('    function mount(tables,ready)'));
  return vm.runInNewContext(part+'\n({findTokenMaterial,restoreTexture,alphaComposite})',{
    URL, imageToken:t=>t?.get('layer')==='objects',
    value:(t,k)=>t?.get?.(k),idOf:m=>m.id
  });
}
test('probe requires a single identified token mesh with its original texture',()=>{
  const {findTokenMaterial}=textureAPI();
  const scene={meshes:[]};
  const token=model('unit',{layer:'objects',imgsrc:'https://files.d20.io/images/1/thumb.png'});
  const tex={getClassName:()=> 'Texture',url:'https://files.d20.io/images/1/max.png'};
  const mat={getClassName:()=> 'StandardMaterial',clone(){},diffuseTexture:tex};
  const other={id:'other',getScene:()=>scene,material:mat};
  const mesh={id:'unit',getScene:()=>scene,material:mat};
  scene.meshes=[other,mesh];
  assert.equal(findTokenMaterial(scene,token).mesh,mesh);
  tex.uScale=.25;
  assert.equal(findTokenMaterial(scene,token),null);
  tex.uScale=1;
  scene.meshes.push({...mesh});
  assert.equal(findTokenMaterial(scene,token),null);
  scene.meshes=[other];
  assert.equal(findTokenMaterial(scene,token),null);
});
test('prototype restores only its own material and never disposes Roll20 art',()=>{
  const {restoreTexture}=textureAPI();
  let released=0;
  const material={dispose(){assert.fail('original disposed');}};
  const clone={dispose(_forceEffect,forceTextures){assert.equal(forceTextures,false);released++;}};
  const result={dispose(){released++;}};
  const mesh={material:clone};
  restoreTexture({mesh,material,clone,result});
  assert.equal(mesh.material,material);
  assert.equal(released,2);
  const replacement={};
  mesh.material=replacement;
  restoreTexture({mesh,material,clone,result});
  assert.equal(mesh.material,replacement);
});
