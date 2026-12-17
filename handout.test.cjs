const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const s = fs.readFileSync('R20zim.user.js','utf8');
const first = s.slice(s.indexOf('(() => {'),s.indexOf('\n})();')+6);

test('mounts only in a known GM editor; export uses that editor model', async () => {
  let downloads=[], editorList=[];
  let timer, observer;
  const handouts = new Map();
  for (const id of ['one','two','three','service']) handouts.set(id,{
    get:()=>id==='service'?'R20zim • Маски ранений (служебная запись)':id,
    _getLatestBlob:(k,cb)=>cb(id+':'+k)
  });
  function makeEditor(id,native=false) {
    const ed={
      isConnected:true, getAttribute:()=>id, bar:null, nodeType:1,
      closest(sel){ if(sel==='[data-handoutid]' || sel==='.handouteditor') return this; },
      querySelector(sel) {
        if(sel==='.ozim-handout-json') return this.bar;
        if(sel==='input.tags') return {parentElement:{},after:el=>{this.bar=el;el.remove=()=>{this.bar=null;};}};
        if(sel==='.handout-json-export, .handout-json-import') return native?{}:null;
        throw new Error(sel);
      }
    };
    editorList.push(ed);
    return ed;
  }
  const one=makeEditor('one'), native=makeEditor('two',true),
    service=makeEditor('service'), bad=makeEditor('missing');
  const window={is_gm:true, Campaign:{handouts}, alert:msg=>{throw new Error(msg);}};
  const doc={
    body:{append(){}},
    querySelectorAll(sel){ if(sel==='.handouteditor') return editorList;
      if(sel==='.ozim-handout-json') return editorList.map(x=>x.bar).filter(Boolean);
      throw new Error(sel); },
    createElement(tag){
      return {style:{},children:[],append(...items){this.children.push(...items);},
        addEventListener(event,fn){this[event]=fn;},
        ...(tag==='a'?{click(){downloads.push(this.download);},remove(){}}:{})};
    }
  };
  vm.runInNewContext(first,{window,document:doc,Blob,
    URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},
    MutationObserver:class{constructor(cb){observer=cb;} observe(){}},
    setInterval:f=>{timer=f;},setTimeout:(f,ms)=>{if(ms===80) f();return 0;}, clearTimeout(){}});
  assert.equal(one.bar.children.length,2);
  assert.equal(native.bar,null); assert.equal(service.bar,null); assert.equal(bad.bar,null);
  const original=one.bar;
  timer();
  assert.equal(one.bar,original);
  const three=makeEditor('three');
  observer([{target:three,addedNodes:[]}]);
  const click={preventDefault(){},stopPropagation(){}};
  three.bar.children[0].click(click);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(downloads,['three.json']);
  window.is_gm=false;
  timer();
  assert.equal(one.bar,null); assert.equal(three.bar,null);
});
