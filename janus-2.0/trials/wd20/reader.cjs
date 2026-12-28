'use strict';
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const janus='2.0-wd20', MAX=(1n<<256n)-1n, U64=(1n<<64n)-1n, U128=(1n<<128n)-1n;
const ZERO='0'.repeat(64), B=BigInt, S=String;
class Fault extends Error {}
function check(condition,code='E_SCHEMA'){ if(!condition) throw new Fault(code); }
function remap(code,fn) {
  try {return fn()} catch(e) {
    if(e instanceof Fault && e.message.startsWith('E_')) throw new Fault(code);
    throw e;
  }
}
const obj=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const str=x=>typeof x==='string';
const has=(x,k)=>Object.hasOwn(x,k);
const one=(x,words)=>words.split(' ').includes(x);
const cmp=(x,y)=>x<y?-1:x>y?1:0;
const by=(...fields)=>(a,b)=>fields.reduce((v,k)=>v||cmp(a[k],b[k]),0);
const pos=(a,b)=>cmp(B(a.at),B(b.at))||cmp(B(a.index??0),B(b.index??0));
const ordered=(a,f)=>a.every((v,i)=>!i||f(a[i-1],v)<0);
const min=(a,b)=>a<b?a:b, max=(a,b)=>a>b?a:b;
const sum=a=>a.reduce((v,x)=>v+x,0n);
const uniq=a=>[...new Set(a)];
const distinct=a=>a.length===new Set(a).size;
const add=(m,k,x)=>m.set(k,(m.get(k)??0n)+x);
function bucket(m,k,make=()=>[]){if(!m.has(k))m.set(k,make());return m.get(k)}
const keyed=(a,k)=>new Map(a.map(r=>[r[k],r]));
const sha=x=>createHash('sha256').update(x).digest('hex');
function canon(x) {
  if(Array.isArray(x))return '['+x.map(canon).join(',')+']';
  if(obj(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';
  return JSON.stringify(x);
}
const same=(a,b)=>canon(a)===canon(b);
function eligible(x){
  if(Array.isArray(x)||obj(x))return Object.values(x).every(eligible);
  return str(x)||typeof x==='boolean';
}
const hash=x=>eligible(x)?sha(canon(x)):undefined;
function bytes(file) {
  try {
    if(fs.statSync(file).size>64*1024*1024)throw new Fault('limit');
    return fs.readFileSync(file);
  }
  catch(e){if(e instanceof Fault)throw e;throw new Fault(e.code==='ERR_FS_FILE_TOO_LARGE'?'limit':'unavailable')}
}
function decode(data){
  try {return new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(data)}
  catch(e){if(e instanceof RangeError)throw e;throw new Fault('E_JSON')}
}
function parse(data){
  const s=decode(data),stack=[];
  try{
    // Scan string tokens before JSON.parse can discard repeated keys.
    const token=/"(?:[^"\\]|\\[\s\S])*"|[{}\[\]"]/g;
    for(const match of s.matchAll(token)){
      const t=match[0];
      if(t[0]==='"'){
        const value=JSON.parse(t);
        check(value.isWellFormed(),'E_JSON');
        const keys=stack.at(-1);
        if(keys && /^[ \r\n\t]*:/.test(s.slice(match.index+t.length))){
          check(!keys.has(value),'E_JSON');
          keys.add(value);
        }
      }else if(t==='{'||t==='['){
        stack.push(t==='{'?new Set():null);
        check(stack.length<=128,'E_JSON');
      }else stack.pop();
    }
    return JSON.parse(s);
  }catch(e){if(e instanceof SyntaxError)throw new Fault('E_JSON');throw e}
}
function read(path,pin,publication=false){
  try{
    const x=parse(bytes(path));
    if(pin!==undefined)check(hash(x)===pin,'integrity');
    return x;
  }catch(e){
    if((pin!==undefined||publication)&&e instanceof Fault&&e.message==='E_JSON')throw new Fault('integrity');
    throw e;
  }
}
function shape(x,required,optional=''){
  check(obj(x));
  const keys=required.split(' ').filter(Boolean);
  check(keys.every(k=>has(x,k))&&Object.keys(x).every(k=>keys.includes(k)||(k!==''&&one(k,optional))));
}
function array(x,empty=false){check(Array.isArray(x)&&(empty||x.length));return x}
function version(x){if(obj(x)&&has(x,'janus'))check(x.janus===janus,'E_VERSION')}
const text=x=>str(x)&&x.length>0;
const id=x=>str(x)&&/^[a-z][a-z0-9_-]{0,63}$/.test(x);
const dec=x=>str(x)&&/^(0|[1-9][0-9]*)$/.test(x);
const uint=(x,high=MAX,low=0n)=>dec(x)&&x.length<=78&&B(x)<=high&&B(x)>=low;
const positive=x=>uint(x,MAX,1n);
const signed=x=>uint(x)||(str(x)&&x[0]==='-'&&positive(x.slice(1)));
const digest=x=>str(x)&&/^[a-f0-9]{64}$/.test(x);
const wallet=x=>str(x)&&/^0x[a-f0-9]{40}$/.test(x)&&x!=='0x'+'0'.repeat(40);
const principal=x=>digest(x)&&x!==ZERO;
const alias=x=>str(x)&&x.startsWith('x:')&&principal(x.slice(2));
const anyAddress=x=>wallet(x)||principal(x)||alias(x);
const native=x=>str(x)&&x.startsWith('6529:')&&digest(x.slice(5));
const external=x=>str(x)&&x.startsWith('external:')&&principal(x.slice(9));
const chain=x=>positive(x)||native(x)||external(x);
const address=c=>native(c)?principal:external(c)?alias:wallet;
const evmKinds='native erc20 erc721 erc1155';
const monetary='native erc20 coin6529';
function unit(u,c,envelope=false){
  check(obj(u));
  const k=u.kind,n=envelope?dec:uint;
  if(one(k,'spot right')){
    shape(u,'kind id');check(id(u.id));
  }else if(one(k,evmKinds)){
    check(envelope||positive(c));
    if(k==='native')shape(u,'kind decimals');
    else {
      shape(u,k==='erc20'?'kind contract decimals':'kind contract tokenId');
      check(wallet(u.contract));
    }
    if(one(k,monetary))check(uint(u.decimals,255n));
    else check(n(u.tokenId));
  }else{
    check(envelope||native(c));
    if(k==='coin6529'){
      shape(u,'kind assetId decimals');
      check(digest(u.assetId)&&uint(u.decimals,envelope?255n:18n));
    }else{
      check(k==='nft6529');shape(u,'kind workId classIndex serial');
      check(digest(u.workId)&&n(u.classIndex)&&u.classIndex!=='0'&&n(u.serial));
      if(!envelope)check(uint(u.classIndex,255n)&&uint(u.serial,U64));
    }
  }
}
function capacity(u){
  if(u.kind==='erc721')return 1n;
  if(u.kind==='coin6529')return U128;
  if(u.kind==='nft6529')return u.serial==='0'?U64:1n;
  return MAX;
}
function assetKey(c,{decimals,...u}){return canon([c,u])}
const stockKey=x=>assetKey(x.chain,x.unit);
const domain=(p,i)=>i.snapshot?.chain??i.state?.chain??p.chain;
const rowAddress=r=>r.address??r;
const numKinds='balances coin6529 scores metric6529 record';
const holdKinds='holdings nft6529';
const currentKinds=numKinds.replace(' record','')+' '+holdKinds+' list set';
function delivery(rows,c){
  check(!external(c));
  for(const r of array(rows,true)){
    shape(r,'subject wallet');check(address(c)(r.subject)&&wallet(r.wallet));
  }
}
function embedded(r){
  shape(r,'janus chain planHash allocations grants','decision matches deliveries');
  check(r.janus===janus&&chain(r.chain)&&digest(r.planHash));
  const addr=address(r.chain);
  for(const a of array(r.allocations,true)){
    shape(a,'phase recipient amount');check(id(a.phase)&&addr(a.recipient)&&positive(a.amount));
  }
  for(const g of array(r.grants)){
    shape(g,'id awarded unused');check(id(g.id)&&uint(g.awarded)&&uint(g.unused));
  }
  if(has(r,'decision')){
    const d=r.decision;shape(d,'at index','entered');check(uint(d.at)&&uint(d.index));
    if(has(d,'entered'))check(array(d.entered,true).every(addr));
  }
  if(has(r,'matches'))for(const m of array(r.matches)){
    shape(m,'id rows');check(id(m.id));
    for(const row of array(m.rows,true)){
      shape(row,'group recipient');check(id(row.group)&&anyAddress(row.recipient));
    }
  }
  if(has(r,'deliveries'))delivery(r.deliveries,r.chain);
}
function inputShape(p,i){
  check(obj(i)&&id(i.id)&&text(i.source));
  const common='kind id source',k=i.kind;
  if(has(i,'method'))check(text(i.method));
  for(const key of ['bindings','historicalGroups'])if(has(i,key))check(id(i[key]));
  if(k==='record'){
    shape(i,common+' method at result resultHash','index bindings historicalGroups expectedUnit');
    check(uint(i.at)&&digest(i.resultHash)&&(!has(i,'index')||uint(i.index)));
    check(!i.bindings||(has(i,'index')&&!i.historicalGroups));
    embedded(i.result);
    if(has(i,'expectedUnit'))unit(i.expectedUnit,i.result.chain);
    return;
  }
  array(i.rows,true);
  if(k==='bindings'||k==='history'){
    const cal=k==='bindings',fields=common+' method start end rows';
    if(cal){
      shape(i,fields+' network evidence');
      check(chain(i.network)&&!external(i.network)&&digest(i.evidence));
    }else{
      shape(i,fields,'network bindings asset');
      if(has(i,'network'))check(chain(i.network));
      if(has(i,'asset')){
        check(positive(i.network));unit(i.asset,i.network);check(one(i.asset.kind,evmKinds));
      }
    }
    check(uint(i.start)&&uint(i.end)&&B(i.start)<B(i.end));
    const addr=cal||i.bindings||i.asset?wallet:address(p.chain);
    const value=v=>cal?v==='unbound'||address(p.chain)(v):uint(v,i.asset?.kind==='erc721'?1n:MAX);
    for(const r of i.rows){
      shape(r,cal?'address openingSubject changes':'address opening changes');
      check(addr(r.address)&&value(cal?r.openingSubject:r.opening));
      for(const e of array(r.changes,true)){
        shape(e,cal?'at index subject':'at index value');
        check(uint(e.at)&&uint(e.index)&&B(i.start)<=B(e.at)&&B(e.at)<B(i.end)&&value(cal?e.subject:e.value));
      }
      check(ordered(r.changes,pos));
    }
    return;
  }
  check(one(k,currentKinds+' groups'));
  const raw=one(k,'nft6529 coin6529'),state=raw||k==='metric6529',asset=one(k,'balances holdings');
  let req=common+' rows',opt='';
  if(state){
    req+=' method state';
    const v=i.state;
    shape(v,'chain height root at rules','blockTime');
    check(native(v.chain)&&uint(v.height,U64)&&digest(v.root)&&v.at==='finalized'&&text(v.rules));
    if(has(v,'blockTime'))check(uint(v.blockTime));
    if(k==='coin6529'){
      req+=' assetId decimals';check(digest(i.assetId)&&uint(i.decimals,18n));
    }else if(k==='nft6529'){
      req+=' workId classIndex';check(digest(i.workId)&&uint(i.classIndex,255n,1n));
    }else{
      req+=' metric';check(one(i.metric,'tdh level category-rep rep nic'));
      if(one(i.metric,'tdh level')){
        req+=' tdhDay';check(i.tdhDay==='none'||uint(i.tdhDay,(1n<<32n)-1n));
      }else if(i.metric==='category-rep'){
        req+=' category';check(principal(i.category)&&i.category!=='f'.repeat(64));
      }
    }
  }else{
    if(asset){
      req+=' asset snapshot';
      if(k==='balances'){unit(i.asset,'1');check(one(i.asset.kind,'native erc20'))}
      else{
        shape(i.asset,'kind contract');check(one(i.asset.kind,'erc721 erc1155')&&wallet(i.asset.contract));
      }
    }else opt+=' snapshot';
    if(has(i,'snapshot')){
      const v=i.snapshot;check(obj(v));
      if(has(v,'kind')){
        shape(v,'kind chain at evidence');
        check(one(k,'scores list set')&&one(v.kind,'csv sso register')&&chain(v.chain)&&uint(v.at)&&digest(v.evidence));
        check(v.kind!=='sso'||external(v.chain));req+=' method';
      }else{
        shape(v,'chain number hash','blockTime');
        check(positive(v.chain)&&uint(v.number)&&str(v.hash)&&/^0x[0-9a-f]{64}$/.test(v.hash));
        if(has(v,'blockTime'))check(uint(v.blockTime));
      }
    }
    if(one(k,'groups scores'))req+=' method';else opt+=' method';
  }
  if(one(k,'balances coin6529')){
    opt+=' walletMin';if(has(i,'walletMin'))check(uint(i.walletMin));
  }
  const src=domain(p,i),addr=raw?wallet:address(src);
  if(k==='groups')check(src===p.chain);
  if(raw||src!==p.chain){
    req+=' mapping';
    for(const r of array(i.mapping,true)){
      shape(r,'address recipient');check(addr(r.address)&&address(p.chain)(r.recipient));
    }
  }
  shape(i,req,opt);
  for(const r of i.rows){
    if(one(k,'list set')){check(addr(r));continue}
    check(obj(r)&&addr(r.address));
    switch(k){
      case 'groups':shape(r,'address representative');check(addr(r.representative));break;
      case 'holdings':
        shape(r,'address tokenId quantity');
        check(uint(r.tokenId)&&positive(r.quantity)&&(i.asset.kind!=='erc721'||r.quantity==='1'));break;
      case 'nft6529':
        shape(r,'address serial quantity');
        check(uint(r.serial,U64)&&uint(r.quantity,U64,1n)&&(r.serial==='0'||r.quantity==='1'));
        check((r.serial==='0')===(i.rows[0].serial==='0'));break;
      default:{
        shape(r,'address value');const v=r.value;
        if(k==='balances')check(positive(v));
        else if(k==='scores')check(uint(v));
        else if(k==='coin6529')check(uint(v,U128,1n));
        else if(i.metric==='tdh')check(uint(v,i.tdhDay==='none'?0n:U128));
        else if(i.metric==='level')check(uint(v,65535n));
        else check(signed(v)&&B(v)>=-(1n<<127n)&&B(v)<(1n<<127n));
      }
    }
  }
}

// Collect typed references now, then resolve in the E_REF pass.
function stepShape(s){
  check(obj(s)&&id(s.id));
  const op=s.op,refs=[];
  function ref(v,type='seq'){check(id(v));refs.push([v,type])}
  function form(req,opt=''){shape(s,'id op '+req,opt)}
  function from(req='',opt=''){form('from '+req,opt);ref(s.from)}
  function numeric(v){ref(v,'num')}
  switch(op){
    case 'measure':
      form('from metric','tokenIds requireAll');ref(s.from,'hold');
      check(one(s.metric,'copies sets distinct'));
      if(has(s,'tokenIds'))check(array(s.tokenIds).every(v=>uint(v)));
      if(has(s,'requireAll'))check(typeof s.requireAll==='boolean'&&s.tokenIds&&s.metric!=='sets');
      check(s.metric!=='sets'||s.tokenIds);break;
    case 'breadth':case 'union':case 'intersect':case 'portfolio':
      form(op==='portfolio'?'sources policy':'sources');
      if(op==='portfolio')check(text(s.policy));
      for(const v of array(s.sources))ref(v,op==='portfolio'?'balance':'seq');break;
    case 'exclude':from('remove');for(const v of array(s.remove))ref(v);break;
    case 'filter':
      from('input min','max');numeric(s.input);
      check(signed(s.min)&&(!has(s,'max')||signed(s.max)&&B(s.max)>=B(s.min)));break;
    case 'rank':
      from('by','tieSeed');
      if(has(s,'tieSeed'))check(digest(s.tieSeed));
      for(const v of array(s.by)){shape(v,'input direction');numeric(v.input);check(one(v.direction,'asc desc'))}
      break;
    case 'take':case 'draw':
      if(op==='draw'){
        from('seed','count bps weights');check(digest(s.seed));if(has(s,'weights'))numeric(s.weights);
      }else from('','count bps remaining');
      check(['count','bps','remaining'].filter(k=>has(s,k)).length===1);
      check(has(s,'count')?uint(s.count):has(s,'bps')?uint(s.bps,10000n):s.remaining===true);break;
    case 'grant':case 'split':
      if(op==='grant'){
        from('phase cap','amount quantities rounds');check(has(s,'amount')!==has(s,'quantities'));
        if(has(s,'amount'))check(positive(s.amount));else numeric(s.quantities);
        if(has(s,'rounds'))check(typeof s.rounds==='boolean');
      }else{from('phase cap weights');numeric(s.weights)}
      check(id(s.phase)&&uint(s.cap));break;
    case 'calc':{
      from('fn args');
      for(const a of array(s.args)){
        check(obj(a));
        if(has(a,'constant')){shape(a,'constant');check(signed(a.constant))}
        else{shape(a,'input','missing');numeric(a.input);check(!has(a,'missing')||a.missing==='zero')}
      }
      const n=s.args.length;
      check(one(s.fn,'add mul min max')||one(s.fn,'sub div')&&n===2||one(s.fn,'sqrt percentile')&&n===1||s.fn==='clamp'&&n===3);
      break;
    }
    case 'time':
      check(one(s.metric,'min max average duration continuous'));
      if(one(s.metric,'duration continuous')){form('history metric threshold');check(positive(s.threshold))}
      else form('history metric');
      ref(s.history,'history');break;
    case 'participation':
      from('records metric');check(one(s.metric,'entries wins losses'));
      for(const v of array(s.records))ref(v,'record');break;
    case 'account':from('metric');check(one(s.metric,'remaining awarded room'));break;
    case 'match':
      form('groups');for(const g of array(s.groups)){shape(g,'input seats');ref(g.input);check(uint(g.seats))}break;
    default:check(false);
  }
  return refs;
}
const cut=i=>i.snapshot?.at??i.snapshot?.blockTime??i.state?.blockTime??(i.kind==='history'?i.end:'0');
function timely(p,d,times){
  return p.inputs.every(i=>i.kind==='record'?pos(i,d)<0:B(times?.get(view(i))??cut(i))<=B(d.at));
}
function planShape(p){
  version(p);
  shape(p,'janus id chain unit inputs steps','perRecipient budget delivery groups decision successor claim');
  check(id(p.id)&&chain(p.chain));unit(p.unit,p.chain);
  if(p.unit.kind!=='spot'||has(p,'budget'))check(uint(p.budget,capacity(p.unit)));
  if(has(p,'perRecipient'))check(uint(p.perRecipient));
  if(has(p,'delivery'))delivery(p.delivery,p.chain);
  for(const key of ['groups','successor'])if(has(p,key))check(id(p[key]));
  for(const i of array(p.inputs))inputShape(p,i);
  const d=p.decision;
  if(has(p,'decision')){
    shape(d,'at index','population');
    check(uint(d.at)&&uint(d.index)&&(!has(d,'population')||id(d.population))&&timely(p,d));
  }
  if(has(p,'claim')){
    const c=p.claim;shape(c,'chain opens until method');
    check(!p.delivery&&one(p.unit.kind,'spot right')&&chain(c.chain)&&text(c.method)&&uint(c.opens)&&positive(c.until));
    check(B(c.opens)<B(c.until)&&B(c.opens)>=B(d?.at??0)&&p.inputs.every(i=>B(c.opens)>=B(i.at??cut(i))));
  }
  return array(p.steps).map(stepShape);
}
function rawKey(i,r){
  if(i.kind==='nft6529')return r.serial==='0'?r.address:r.serial;
  if(i.kind==='holdings')return i.asset.kind==='erc721'?r.tokenId:r.tokenId+':'+r.address;
  return rowAddress(r);
}
const currency=(p,i)=>i.kind==='coin6529'?{kind:i.kind,assetId:i.assetId,decimals:i.decimals}:i.asset;
function local(p){
  const refs=planShape(p), inputs=keyed(p.inputs,'id'), all=[...p.inputs,...p.steps];
  check(distinct(all.map(i=>i.id)),'E_ID');
  const numeric=new Set(),seq=new Set();
  const records=p.inputs.filter(i=>i.kind==='record');
  const calendars=p.inputs.filter(i=>i.kind==='bindings');
  function need(v){check(v,'E_REF')}
  for(const k of [p.groups,p.successor])if(k)need(inputs.get(k)?.kind==='groups');
  for(const i of p.inputs){
    if(one(i.kind,numKinds))numeric.add(i.id);
    if(numeric.has(i.id)||one(i.kind,'set list'))seq.add(i.id);
    if(i.bindings)need(inputs.get(i.bindings)?.kind==='bindings');
    if(i.historicalGroups)need(inputs.get(i.historicalGroups)?.kind==='groups');
  }
  need(p.steps.some(s=>one(s.op,'grant split')));
  for(const [index,s] of p.steps.entries()){
    for(const [v,type] of refs[index]){
      const k=inputs.get(v)?.kind;
      need(type==='num'?numeric.has(v):type==='seq'?seq.has(v):type==='balance'?one(k,'balances coin6529'):type==='hold'?one(k,holdKinds):k===type);
    }
    if(s.op==='split')need(one(p.unit.kind,monetary));
    if(s.remaining||s.op==='account'&&s.metric==='remaining')need(p.budget);
    if(s.op==='account'&&s.metric==='room')need(p.perRecipient);
    seq.add(s.id);
    if(one(s.op,'measure calc time portfolio participation breadth account'))numeric.add(s.id);
  }
  if(p.decision?.population)need(seq.has(p.decision.population));
  function unique(list){check(distinct(list),'E_DUPLICATE')}
  for(const i of p.inputs){
    if(i.rows)unique(i.rows.map(r=>rawKey(i,r)));
    if(i.mapping)unique(i.mapping.map(r=>r.address));
  }
  if(p.delivery)unique(p.delivery.map(r=>r.subject));
  for(const s of p.steps){
    if(s.tokenIds)unique(s.tokenIds);
    if(one(s.op,'breadth portfolio'))unique(s.sources);
    if(s.groups)unique(s.groups.map(g=>g.input));
  }
  for(const i of p.inputs)if(i.mapping){
    const raw=new Set(i.rows.map(rowAddress));
    check(raw.size===i.mapping.length&&i.mapping.every(r=>raw.has(r.address)),'E_MAP');
  }
  const lookup=new Map([...calendars,...p.inputs.filter(i=>i.kind==='groups')].map(i=>[i.id,keyed(i.rows,'address')]));
  const group=(a,name)=>lookup.get(name)?.get(a)?.representative??a;
  const timeline=(v)=>check(v,'E_TIMELINE');
  timeline(distinct(calendars.map(i=>i.network)));
  const attribution=new Map();
  for(const i of p.inputs){
    const cal=inputs.get(i.bindings),rows=lookup.get(i.bindings);
    if(i.kind==='history'){
      if(i.network)timeline(i.network===(cal?.network??p.chain));
      if(cal)timeline(B(cal.start)<=B(i.start)&&B(i.end)<=B(cal.end)&&i.rows.every(r=>rows.has(r.address)));
    }
    if(i.kind!=='record')continue;
    if(cal)timeline(positive(cal.network)&&cal.network===i.result.chain&&B(cal.start)<=B(i.at)&&B(i.at)<B(cal.end));
    const map=new Map();
    for(const a of i.result.decision?.entered??uniq(i.result.allocations.map(r=>r.recipient))){
      let subject=group(a,i.historicalGroups);
      if(cal){
        const row=rows.get(a);timeline(row);
        subject=row.openingSubject;
        for(const e of row.changes){if(pos(e,i)>0)break;subject=e.subject}
        timeline(subject!=='unbound');
      }
      map.set(a,subject);
    }
    attribution.set(i.id,map);
  }
  const ctx={p,inputs,records,lookup,group,attribution};
  bindings([ctx]);
  const current=new Set(),tables=new Map();
  const grouping=v=>check(v,'E_GROUP');
  for(const i of p.inputs){
    if(i.kind==='groups')grouping(i.rows.every(r=>!lookup.get(i.id).has(r.representative)));
    if(i.kind==='bindings'&&!(records.some(r=>r.bindings===i.id)&&!p.inputs.some(r=>r.kind==='history'&&r.bindings===i.id))){
      for(const r of i.rows)for(const a of [r.openingSubject,...r.changes.map(c=>c.subject)])grouping(a===group(a,p.groups));
    }
    if(!one(i.kind,currentKinds))continue;
    const map=keyed(i.mapping??[],'address'),values=new Map();
    for(const r of i.rows){
      if(i.walletMin&&B(r.value)<B(i.walletMin))continue;
      const a=rowAddress(r),dest=group(map.get(a)?.recipient??a,p.groups);
      current.add(dest);
      if(i.kind==='metric6529')grouping(!values.has(dest));
      if(one(i.kind,holdKinds))add(bucket(values,dest,()=>new Map()),r.serial??r.tokenId,B(r.quantity));
      else if(one(i.kind,numKinds))add(values,dest,B(r.value));
      else values.set(dest,0n);
    }
    const keys=[...values.keys()];
    tables.set(i.id,{values,keys:i.kind==='list'?keys:keys.sort()});
  }
  const historical=new Set();
  for(const i of records){
    const r=i.result,alloc=r.allocations,d=r.decision,match=r.matches??[];
    const winners=uniq(alloc.map(a=>a.recipient)).sort(),entered=new Set(d?.entered??winners);
    const total=sum(alloc.map(a=>B(a.amount)));
    check((i.bindings||r.chain===p.chain)&&hash(r)===i.resultHash&&ordered(alloc,by('phase','recipient'))&&
      (!d||pos(d,i)===0)&&(!d?.entered||ordered(d.entered,cmp))&&winners.every(a=>entered.has(a))&&
      total<=MAX&&total===sum(r.grants.map(g=>B(g.awarded)))&&r.grants.every(g=>B(g.awarded)+B(g.unused)<=MAX)&&
      distinct([...match,...r.grants].map(m=>m.id))&&(!r.deliveries||same(winners,r.deliveries.map(v=>v.subject)))&&
      match.every(m=>distinct(m.rows.map(v=>v.recipient))&&m.rows.every(v=>address(r.chain)(v.recipient))),'E_RECORD');
    const resolve=a=>group(attribution.get(i.id).get(a),p.successor);
    const values=new Map(),entrants=new Set([...entered].map(resolve));
    for(const a of entrants)historical.add(a);
    for(const row of alloc)add(values,resolve(row.recipient),B(row.amount));
    tables.set(i.id,{keys:[...values.keys()].sort(),values,entrants});
  }
  decisions([ctx]);
  for(const s of p.steps)if(s.records){
    const rs=s.records.map(v=>inputs.get(v));
    check(ordered(rs,pos)&&distinct(rs.map(i=>i.result.planHash))&&(s.metric==='wins'||rs.every(i=>i.result.decision?.entered)),'E_RECORD');
  }
  for(const s of p.steps)if(s.op==='portfolio')check(distinct(s.sources.map(v=>{
    const i=inputs.get(v);return assetKey(domain(p,i),currency(p,i));
  })),'E_PORTFOLIO');
  for(const {values} of tables.values())for(const v of values.values())if(typeof v==='bigint')check(v<=MAX,'E_OVERFLOW');
  return Object.assign(ctx,{tables,current,historical,planHash:hash(p)});
}
function view(i){
  const v=i.snapshot??i.state;
  return v&&canon([v.chain,v.kind?'declared':'block',v.number??v.height??v.at]);
}
function segment(r,start,end){
  let val=r.opening??r.openingSubject,opening=val;
  const out=[];
  for(const e of r.changes){
    if(B(e.at)>=end)break;
    const next=e.value??e.subject;
    if(B(e.at)<start)opening=next;
    else if(next!==val)out.push([e.at,e.index,next]);
    val=next;
  }
  return [opening,out];
}
function bindings(contexts){
  const facts=new Map(),times=new Map(),intervals=new Map(),owners=new Map();
  const requireEqual=v=>check(v,'E_BINDING');
  function fact(keys,v){
    const key=canon(keys);
    requireEqual(!facts.has(key)||facts.get(key)===v);facts.set(key,v);
  }
  function scale(c,u){if(u?.decimals)fact(['scale',assetKey(c,u)],u.decimals)}
  for(const {p} of contexts){
    scale(p.chain,p.unit);
    for(const i of p.inputs){
      const k=i.kind,v=i.snapshot??i.state,w=view(i);
      if(k==='bindings'||k==='history'&&i.asset){
        const key=k==='bindings'?canon([p.chain,i.network]):assetKey(i.network,i.asset);
        scale(i.network,i.asset);
        for(const r of i.rows){
          const list=bucket(intervals,canon([key,r.address]));
          for(const [j,b] of list){
            const start=max(B(i.start),B(j.start)),end=min(B(i.end),B(j.end));
            if(start<end)requireEqual(same(segment(r,start,end),segment(b,start,end)));
          }
          list.push([i,r]);
          if(i.asset?.kind==='erc721'){
            const ev=bucket(owners,key);
            ev.push({at:i.start,index:'-1',a:r.address,d:+r.opening});
            let last=+r.opening;
            for(const e of r.changes){ev.push({at:e.at,index:e.index,a:r.address,d:+e.value-last});last=+e.value}
            ev.push({at:i.end,index:'-1',a:r.address,d:-last});
          }
        }
      }
      if(!v)continue;
      for(const m of i.mapping??[])fact(['map',w,p.chain,m.address],m.recipient);
      if(v.kind){
        if(v.kind==='csv')fact(['csv',v.evidence,k,v.chain],canon(i.rows));
        continue;
      }
      fact(['block',w],v.hash??v.root);
      if(v.blockTime){fact(['time',w],v.blockTime);times.set(w,v.blockTime)}
      const u=currency(p,i);
      scale(v.chain,u);
      if(i.tdhDay)fact(['tdh',w],i.tdhDay);
      const key=[k,w,i.asset?.contract??i.assetId??i.workId??i.metric??'',i.asset?.kind??i.classIndex??i.category??''];
      if(k==='nft6529'&&i.rows.length)fact([...key,'mode'],i.rows[0].serial==='0');
      for(const r of i.rows){
        if(one(k,numKinds))fact([...key,r.address],r.value);
        else if(one(k,holdKinds)){
          if(i.asset?.kind==='erc721'||k==='nft6529'&&r.serial!=='0')fact([...key,r.serial??r.tokenId],r.address);
          else fact([...key,r.serial??r.tokenId,r.address],r.quantity);
        }
      }
    }
  }
  for(const ev of owners.values()){
    const live=new Map();ev.sort(pos);
    ev.forEach((e,j)=>{
      const count=(live.get(e.a)??0)+e.d;
      if(count)live.set(e.a,count);else live.delete(e.a);
      if(!ev[j+1]||pos(e,ev[j+1]))requireEqual(live.size<=1);
    });
  }
  for(const {p} of contexts)for(const i of p.inputs){
    const t=times.get(view(i));
    if(t)requireEqual(B(t)<=B(p.decision?.at??MAX)&&B(t)<=B(p.claim?.opens??MAX));
  }
  return times;
}
function decisions(contexts,times){
  const seen=new Map(),all=keyed(contexts,'planHash');
  for(const {p,records,attribution} of contexts)for(const r of records){
    const h=r.result.planHash,parent=all.get(h)?.p;
    if(parent&&!parent.decision)check(timely(parent,r,times)&&B(r.at)<=B(parent.claim?.opens??MAX),'E_RECORD');
    const prior=bucket(seen,h,()=>({record:r,dests:new Map()}));
    check(prior.record.resultHash===r.resultHash&&pos(prior.record,r)===0,'E_RECORD');
    const subjects=canon([...attribution.get(r.id)]);
    check(!prior.dests.has(p.chain)||subjects===prior.dests.get(p.chain),'E_RECORD');
    prior.dests.set(p.chain,subjects);
  }
}

// Compile wallet histories into simultaneous net changes by subject.
function historyValues(ctx,s){
  const i=ctx.inputs.get(s.history),cal=ctx.lookup.get(i.bindings);
  const data=new Map(),threshold=B(s.threshold??0),start=B(i.start),end=B(i.end);
  function adjust(a,event,delta){
    if(a==='unbound')return;
    const row=bucket(data,a,()=>({opening:0n,events:new Map()}));
    if(!event)row.opening+=delta;
    else bucket(row.events,event.at+':'+event.index,()=>({at:event.at,index:event.index,delta:0n})).delta+=delta;
  }
  for(const r of i.rows){
    const timeline=cal?.get(r.address);
    let a=timeline?.openingSubject??ctx.group(r.address,ctx.p.groups),v=B(r.opening);
    const events=[...r.changes];
    for(const e of timeline?.changes??[]){
      if(B(e.at)<start)a=e.subject;
      else if(B(e.at)<end)events.push(e);
    }
    adjust(a,null,v);
    events.sort(pos);
    for(let j=0;j<events.length;){
      const first=events[j];
      adjust(a,first,-v);
      do {
        const e=events[j++];
        if(e.subject)a=e.subject;else v=B(e.value);
      }while(j<events.length&&!pos(first,events[j]));
      adjust(a,first,v);
    }
  }
  const result=new Map();
  for(const [a,row] of data){
    let v=row.opening,low=v,high=v,last=start,area=0n,duration=0n,continuous=0n;
    function sample(at){
      const dt=at-last;
      area+=dt*v;
      if(v>=threshold){duration+=dt;continuous+=dt}else continuous=0n;
      last=at;
    }
    for(const e of [...row.events.values()].sort(pos)){
      sample(B(e.at));v+=e.delta;low=min(low,v);high=max(high,v);
    }
    sample(end);check(high<=MAX,'E_OVERFLOW');
    result.set(a,({min:low,max:high,average:area/(end-start),duration,continuous})[s.metric]);
    ctx.current.add(a);
  }
  return result;
}
function calculate(fn,args){
  const [x,y,z]=args;
  switch(fn){
    case 'min':return args.reduce(min);
    case 'max':return args.reduce(max);
    case 'add':return sum(args);
    case 'mul':return args.reduce((a,b)=>a*b);
    case 'sub':return x-y;
    case 'div':check(y>0n,'E_DOMAIN');return x/y-(x%y<0n?1n:0n);
    case 'clamp':check(y<=z,'E_DOMAIN');return max(y,min(x,z));
    case 'sqrt':{
      check(x>=0n,'E_DOMAIN');
      if(x<2n)return x;
      let a=x,b=(a+1n)/2n;
      while(b<a){a=b;b=(a+x/a)/2n}
      return a;
    }
    case 'percentile':return x;
  }
}
function percentiles(map){
  const sorted=[...map.keys()].sort((a,b)=>cmp(map.get(a),map.get(b))),n=sorted.length;
  for(let j=0;j<n;){
    let k=j+1;
    while(k<n&&map.get(sorted[k])===map.get(sorted[j]))k++;
    const val=n===1?10000n:5000n*B(j+k-1)/B(n-1);
    while(j<k)map.set(sorted[j++],val);
  }
}
function match(s,keys){
  const seats=[],held=new Map();
  function attempt(group){
    const newSeat={group},path=new Map([[newSeat,null]]),queue=[newSeat];
    for(let seat of queue){
      for(let a of keys(seat.group)){
        if(held.has(a)){
          const owner=held.get(a);
          if(!path.has(owner)){path.set(owner,seat);queue.push(owner)}
        }else{
          while(seat){
            held.set(a,seat);
            [a,seat.recipient]=[seat.recipient,a];
            seat=path.get(seat);
          }
          seats.push(newSeat);return true;
        }
      }
    }
    return false;
  }
  for(const g of s.groups)for(let j=0;j<keys(g.input).length&&j<B(g.seats);j++)if(!attempt(g.input))break;
  return {id:s.id,rows:seats};
}
function draw(s,from,k,weight,total){
  const pool=[...from].sort(),out=[];
  let counter=0n;
  while(out.length<k){
    const x=B('0x'+sha('janus:2:draw:'+s.seed+':'+s.id+':'+counter++));
    if(x>=(MAX+1n)/total*total)continue;
    let t=x%total;
    for(let j=0;j<pool.length;j++){
      const w=weight(pool[j]);
      if(t<w){out.push(pool.splice(j,1)[0]);total-=w;break}
      t-=w;
    }
  }
  return out;
}
function split(from,cap,weight,total,room,limited){
  const shares=new Map();
  let active=from;
  while(active.length){
    const full=limited?active.filter(a=>cap*weight(a)>=room(a)*total):[];
    if(full.length){
      for(const a of full){shares.set(a,room(a));cap-=room(a);total-=weight(a)}
      active=active.filter(a=>!shares.has(a));
    }else{
      let left=cap;
      const rem=new Map();
      for(const a of active){
        const q=cap*weight(a)/total;
        shares.set(a,q);left-=q;rem.set(a,cap*weight(a)%total);
      }
      const order=[...active].sort((a,b)=>cmp(rem.get(b),rem.get(a))||cmp(a,b));
      for(let j=0;j<left;j++)add(shares,order[j],1n);
      break;
    }
  }
  return shares;
}
function rounds(demand,cap){
  const values=[...demand.values()];
  let lo=0n,hi=values.reduce(max,0n);
  while(lo<hi){
    const n=(lo+hi+1n)/2n;
    if(sum(values.map(v=>min(v,n)))<=cap)lo=n;else hi=n-1n;
  }
  let extra=cap-sum(values.map(v=>min(v,lo)));
  for(const [a,v] of demand)if(v>lo){
    demand.set(a,lo+(extra>0n?1n:0n));
    if(extra>0n)extra--;
  }
}
function execute(p){
  const ctx=local(p),{planHash,tables,inputs}=ctx;
  const keys=v=>tables.get(v).keys,values=v=>tables.get(v).values;
  const awards=new Map(),totals=new Map(),grants=[],matches=[];
  const won=a=>totals.get(a)??0n,room=a=>B(p.perRecipient??MAX)-won(a);
  let spent=0n;
  for(const s of p.steps){
    const from=s.from?keys(s.from):[],remaining=B(p.budget??MAX)-spent;
    const val=(id,a)=>values(id).get(a);
    const required=[s.input,s.weights,s.quantities,...(s.by??[]).map(v=>v.input),
      ...(s.args??[]).filter(a=>!a.missing).map(a=>a.input)].filter(Boolean);
    for(const v of required)check(from.every(a=>values(v).has(a)),'E_MISSING');
    const weight=a=>s.weights?val(s.weights,a):1n;
    let total=0n;
    if(one(s.op,'draw split')){
      check(from.every(a=>weight(a)>0n),'E_WEIGHT');total=sum(from.map(weight));check(total<=MAX,'E_OVERFLOW');
    }
    let out,numbers=new Map();
    switch(s.op){
      case 'union':out=uniq(s.sources.flatMap(keys));break;
      case 'intersect':{
        const rest=s.sources.slice(1).map(v=>new Set(keys(v)));
        out=keys(s.sources[0]).filter(a=>rest.every(set=>set.has(a)));break;
      }
      case 'exclude':{
        const remove=new Set(s.remove.flatMap(keys));out=from.filter(a=>!remove.has(a));break;
      }
      case 'filter':out=from.filter(a=>val(s.input,a)>=B(s.min)&&val(s.input,a)<=B(s.max??MAX));break;
      case 'rank':{
        const tie=a=>sha('janus:2:tie:'+s.tieSeed+':'+s.id+':'+a);
        out=[...from].sort((a,b)=>{
          for(const {input,direction} of s.by){
            const c=cmp(val(input,a),val(input,b));if(c)return direction==='asc'?c:-c;
          }
          return (s.tieSeed&&cmp(tie(a),tie(b)))||cmp(a,b);
        });break;
      }
      case 'take':case 'draw':{
        const n=B(from.length),k=Number(min(n,s.remaining?remaining:s.bps?n*B(s.bps)/10000n:B(s.count)));
        out=s.op==='draw'?draw(s,from,k,weight,total):from.slice(0,k);break;
      }
      case 'match':{
        const report=match(s,keys);matches.push(report);out=report.rows.map(v=>v.recipient);break;
      }
      case 'measure':{
        const ids=s.tokenIds&&new Set(s.tokenIds);
        for(const [a,map] of values(s.from)){
          const q=[...map].filter(([id])=>!ids||ids.has(id)).map(([,q])=>q);
          if(!q.length||((s.requireAll||s.metric==='sets')&&q.length!==ids.size))continue;
          numbers.set(a,s.metric==='sets'?q.reduce(min):s.metric==='distinct'?B(q.length):sum(q));
        }
        break;
      }
      case 'breadth':
        for(const v of s.sources)for(const a of keys(v))add(numbers,a,1n);break;
      case 'portfolio':{
        const scale=v=>B(currency(p,inputs.get(v)).decimals);
        const d=s.sources.map(scale).reduce(max);
        for(const v of s.sources)for(const [a,x] of values(v))add(numbers,a,x*10n**(d-scale(v)));
        break;
      }
      case 'time':numbers=historyValues(ctx,s);break;
      case 'calc':
        out=from;
        for(const a of from)numbers.set(a,calculate(s.fn,s.args.map(v=>v.input?val(v.input,a)??0n:B(v.constant))));
        if(s.fn==='percentile')percentiles(numbers);break;
      case 'participation':
        out=from;
        for(const a of from){
          let entries=0n,losses=0n,wins=0n;
          for(const v of s.records){
            if(tables.get(v).entrants.has(a)){entries++;if(values(v).has(a)){wins++;losses=0n}else losses++}
          }
          numbers.set(a,({entries,wins,losses})[s.metric]);
        }break;
      case 'account':
        out=from;for(const a of from)numbers.set(a,s.metric==='room'?room(a):s.metric==='awarded'?won(a):remaining);break;
      case 'grant':case 'split':{
        const cap=B(s.cap);let amounts=new Map();
        if(s.op==='split')amounts=split(from,cap,weight,total,room,p.perRecipient!==undefined);
        else{
          for(const a of from){
            const q=s.amount?B(s.amount):val(s.quantities,a);
            check(q>=0n,'E_DOMAIN');amounts.set(a,s.rounds?min(q,room(a)):q);
          }
          if(s.rounds)rounds(amounts,min(cap,remaining));
        }
        const n=sum([...amounts.values()]);spent+=n;
        check(spent<=MAX,'E_OVERFLOW');check(n<=cap,'E_CAP');check(n<=remaining,'E_BUDGET');
        check(from.every(a=>amounts.get(a)<=room(a)),'E_LIMIT');
        out=from.filter(a=>amounts.get(a)>0n);
        for(const a of out){add(totals,a,amounts.get(a));add(bucket(awards,s.phase,()=>new Map()),a,amounts.get(a))}
        grants.push({id:s.id,awarded:S(n),unused:S(cap-n)});break;
      }
    }
    for(const x of numbers.values())check(x>=-MAX&&x<=MAX,'E_OVERFLOW');
    tables.set(s.id,{keys:out??[...numbers.keys()].sort(),values:numbers});
  }
  const allocations=[];
  for(const [phase,row] of awards)for(const [recipient,q] of row)allocations.push({phase,recipient,amount:S(q)});
  allocations.sort(by('phase','recipient'));
  const result={janus,chain:p.chain,planHash,allocations,grants};
  if(matches.length)result.matches=matches;
  if(p.delivery){
    const routes=keyed(p.delivery,'subject');
    result.deliveries=[...totals.keys()].sort().map(a=>{check(routes.has(a),'E_DELIVERY');return routes.get(a)});
  }
  if(p.decision){
    const {at,index,population}=p.decision;result.decision={at,index};
    if(population){
      const entered=[...keys(population)].sort(),set=new Set(entered);
      check([...totals.keys()].every(a=>set.has(a)),'E_RECORD');result.decision.entered=entered;
    }
  }
  return Object.assign(ctx,{result,resultHash:hash(result),spent,totals});
}
function seed(p,commitOnly,pin,eventAt){
  const {planHash}=commitOnly?local(p):execute(p);
  const steps=[];
  const projection={...p,steps:p.steps.map(s=>{
    if(!s.seed&&!s.tieSeed)return s;
    steps.push(s.id);return {...s,[s.seed?'seed':'tieSeed']:ZERO};
  })};
  const commitment=hash(projection);
  check(steps.length,'E_SEED');
  if(commitOnly)return {janus,projection,commitment,steps};
  check(commitment===pin,'E_SEED');
  const result={janus,planHash,commitment,steps};
  if(eventAt!==undefined){
    check(uint(eventAt)&&p.decision&&B(eventAt)<=B(p.decision.at),'E_SEED');result.eventAt=eventAt;
  }
  return result;
}

function csv(kind,c,path){
  check(one(kind,'list set scores')&&chain(c),'E_CSV');
  const raw=bytes(path),s=remap('E_CSV',()=>decode(raw)),scored=kind==='scores';
  const lines=s.split(/\r?\n/);
  if(lines.at(-1)==='')lines.pop();
  check(lines.length,'E_CSV');
  const rows=[];
  // None of the decoded fields admits comma, quotes, or newline.
  for(const [index,line] of lines.entries()){
    const fields=line.split(',').map(v=>/^"[^"]*"$/.test(v)?v.slice(1,-1):v);
    if(!index){check(same(fields,scored?['address','value']:['address']),'E_CSV');continue}
    const [a,value]=fields;
    check(fields.length===(scored?2:1)&&address(c)(a)&&(!scored||uint(value)),'E_CSV');
    rows.push(scored?{address:a,value}:a);
  }
  check(distinct(rows.map(rowAddress)),'E_DUPLICATE');return {evidence:sha(raw),rows};
}
const pair=r=>r.phase+':'+(r.subject??r.recipient);
const releaseKey=(h,r)=>h+':'+pair(r);
const prefix=(a,b)=>same(a,b.slice(0,a.length));
function claims(ctx,j){
  const {p,planHash,resultHash,result}=ctx;
  version(j);shape(j,'janus planHash resultHash claims');check(digest(j.planHash)&&digest(j.resultHash));
  for(const r of array(j.claims,true)){
    shape(r,'phase subject address at evidence');
    check(id(r.phase)&&address(p.chain)(r.subject)&&address(p.claim.chain)(r.address)&&uint(r.at)&&digest(r.evidence));
  }
  check(j.planHash===planHash&&j.resultHash===resultHash,'E_LINK');
  check(distinct(j.claims.map(pair))&&distinct(j.claims.map(r=>r.evidence)),'E_DUPLICATE');
  const left=new Map(result.allocations.map(a=>[pair(a),a]));
  let at=B(p.claim.opens);
  const routes=j.claims.map(r=>{
    const a=left.get(pair(r));
    check(a&&B(r.at)>=at&&B(r.at)<B(p.claim.until),'E_CLAIM');
    at=B(r.at);left.delete(pair(r));return {...r,amount:a.amount};
  });
  return {janus,planHash,resultHash,journalHash:hash(j),routes,unclaimed:[...left.values()]};
}
function envelope(b){
  version(b);
  shape(b,'janus id source inventory evidence plans','opening releases supersedes closing');
  check(id(b.id)&&text(b.source)&&has(b,'supersedes')===has(b,'closing'));
  if(has(b,'supersedes'))check(digest(b.supersedes)&&array(b.closing,true).every(digest));
  if(has(b,'opening')){
    shape(b.opening,'at index');check(uint(b.opening.at)&&uint(b.opening.index));
  }
  if(has(b,'releases'))for(const r of array(b.releases)){
    shape(r,'planHash phase recipient amount evidence');
    check(digest(r.planHash)&&id(r.phase)&&anyAddress(r.recipient)&&positive(r.amount)&&digest(r.evidence));
  }
  check(array(b.evidence,true).every(obj)&&array(b.plans).every(obj));
  for(const r of array(b.inventory)){
    shape(r,'chain unit committed capacity');
    check((native(r.chain)||external(r.chain)||dec(r.chain)&&r.chain!=='0')&&dec(r.committed)&&dec(r.capacity));
    unit(r.unit,r.chain,true);
  }
  for(const r of b.inventory)remap('E_STOCK',()=>{
    check(chain(r.chain));unit(r.unit,r.chain);
    check(uint(r.capacity,capacity(r.unit))&&uint(r.committed,B(r.capacity)));
  });
  check(distinct(b.inventory.map(stockKey)),'E_DUPLICATE');
}
function matchesParent(i,parent){
  return same(i.result,parent.result)&&(!i.expectedUnit||same(i.expectedUnit,parent.p.unit));
}
// A completed node records the largest index of any active ancestor.
function dependencies(all,evidence,active,extra){
  const order=new Map(active.map((c,j)=>[c,j]));
  const earlier=new Map(evidence.map((c,j)=>[c,j]));
  const memo=new Map(),visiting=new Set();
  function visit(c){
    if(memo.has(c))return memo.get(c);
    check(!visiting.has(c),'E_LINK');visiting.add(c);
    let last=-1;
    for(const r of c.records){
      const parent=all.get(r.result.planHash);
      check(parent&&matchesParent(r,parent),'E_LINK');
      if(earlier.has(c)&&earlier.has(parent))check(earlier.get(parent)<earlier.get(c),'E_LINK');
      last=max(last,max(order.get(parent)??-1,visit(parent)));
    }
    if(order.has(c))check(last<order.get(c),'E_LINK');
    visiting.delete(c);memo.set(c,last);return last;
  }
  for(const c of [...active,...extra])visit(c);
  check(memo.size===all.size,'E_LINK');return memo;
}
function book(b){
  envelope(b);
  const families=new Map();
  function family({chain,unit:u}){
    if(!u.contract&&u.kind!=='nft6529')return;
    const k=canon([chain,u.contract??u.workId,u.classIndex??'']);
    const mode=u.contract?u.kind:u.serial==='0';
    check(!families.has(k)||families.get(k)===mode,'E_ASSET');families.set(k,mode);
  }
  b.inventory.forEach(family);
  const run=p=>remap('E_PLAN',()=>execute(p));
  const evidence=b.evidence.map(run),active=b.plans.map(run),contexts=[...evidence,...active];
  const all=keyed(contexts,'planHash');
  check(all.size===contexts.length,'E_DUPLICATE');
  const inventory=new Map(b.inventory.map(r=>[stockKey(r),r]));
  const charged=evidence.filter(c=>c.spent&&inventory.has(stockKey(c.p)));
  const chargedByHash=keyed(charged,'planHash');
  const dep=dependencies(all,evidence,active,b.supersedes?charged:[]);
  decisions(contexts,bindings(contexts));
  const unlistedEvidence=[];
  for(const c of evidence){
    family(c.p);
    const stock=inventory.get(stockKey(c.p));
    if(stock)check(same(c.p.unit,stock.unit),'E_ASSET');
    else if(c.spent)unlistedEvidence.push({planHash:c.planHash,awarded:S(c.spent)});
  }
  const attributed=new Map(),releases=new Map(),spent=new Map();
  for(const c of charged){
    check(dep.get(c)<0&&b.opening&&c.p.decision&&pos(c.p.decision,b.opening)<=0,'E_COMMITTED');
    add(attributed,stockKey(c.p),c.spent);
  }
  for(const r of b.releases??[]){
    const c=chargedByHash.get(r.planHash),a=c?.result.allocations.find(a=>pair(a)===pair(r)),k=releaseKey(r.planHash,r);
    check(a&&!releases.has(k)&&B(r.amount)<=B(a.amount),'E_COMMITTED');
    releases.set(k,r);add(attributed,stockKey(c.p),-B(r.amount));
  }
  const openingEvidence=b.inventory.map(({chain,unit,committed})=>{
    const n=attributed.get(stockKey({chain,unit}))??0n;
    check(n<=B(committed),'E_COMMITTED');
    return {chain,unit,committed,attributed:S(n),unattributed:S(B(committed)-n)};
  });
  if(b.opening)for(const c of active)check(c.p.decision&&pos(c.p.decision,b.opening)>0,'E_COMMITTED');
  const entries=active.map(c=>{
    family(c.p);const k=stockKey(c.p),row=inventory.get(k);
    check(row,'E_UNLISTED');check(same(row.unit,c.p.unit),'E_ASSET');add(spent,k,c.spent);
    return {planHash:c.planHash,resultHash:c.resultHash,awarded:S(c.spent)};
  });
  const balances=b.inventory.map(row=>{
    const n=spent.get(stockKey(row))??0n,left=B(row.capacity)-B(row.committed)-n;
    check(left>=0n,'E_INVENTORY');return {...row,awarded:S(n),remaining:S(left)};
  });
  const bookHash=hash(b),receipt={janus,bookHash,entries,balances};
  return {b,contexts,active,evidence,charged,chargedByHash,releases,openingEvidence,unlistedEvidence,bookHash,receipt};
}
function extend(old,next){
  const {plans,evidence,...fixed}=old.b;
  const {plans:more,evidence:later,...candidate}=next.b;
  check(same(fixed,candidate)&&prefix(plans,more)&&prefix(evidence,later)&&more.length>plans.length&&
    !next.evidence.slice(evidence.length).some(c=>next.chargedByHash.has(c.planHash)),'E_PREFIX');
  return next.receipt;
}
const claimable=c=>!!c.p.claim;
const ph=c=>c.planHash;
function prefixHash(j,opening){
  return hash({...j,claims:j.claims.filter(r=>B(r.at)<=B(opening.at))});
}
function carry(current,c,path){
  const {b,charged,chargedByHash,releases,bookHash}=current;
  check(b.supersedes&&b.opening&&chargedByHash.has(c.planHash)&&c.p.claim,'E_REF');
  const j=read(path),receipt=claims(c,j),owners=charged.filter(claimable).map(ph);
  check(owners.length===b.closing.length&&b.closing[owners.indexOf(c.planHash)]===prefixHash(j,b.opening),'E_CLOSING');
  for(const r of receipt.routes)check(!releases.has(releaseKey(c.planHash,r)),'E_RELEASED');
  const outstanding=receipt.unclaimed.map(a=>{
    const released=releases.get(releaseKey(c.planHash,a))?.amount??'0',remaining=S(B(a.amount)-B(released));
    return {...a,released,remaining,blockedByRelease:released==='0'?'0':remaining};
  });
  return {janus,bookHash,receipt,outstanding};
}
function replacement(old,next,paths){
  const {b,bookHash}=next,previousHash=old.bookHash;
  const units=r=>r.inventory.map(({chain,unit})=>({chain,unit}));
  check(b.supersedes===previousHash&&b.opening&&(!old.b.opening||pos(old.b.opening,b.opening)<0)&&same(units(b),units(old.b)),'E_REPLACE');
  const prior=[...old.charged,...old.active.filter(c=>c.spent)],owners=prior.filter(claimable);
  check(owners.length===paths.length&&paths.length===b.closing.length,'E_CLOSING');
  const journals=new Map(),routes=new Set();
  paths.forEach((path,j)=>remap('E_CLOSING',()=>{
    const doc=read(path),c=owners[j],receipt=claims(c,doc);
    check(receipt.journalHash===b.closing[j]&&receipt.routes.every(r=>B(r.at)<=B(b.opening.at)));
    journals.set(c,doc);for(const r of receipt.routes)routes.add(releaseKey(c.planHash,r));
  }));
  if(old.b.supersedes){
    const previous=old.charged.filter(claimable);
    check(old.b.opening&&previous.length===old.b.closing.length&&previous.every((c,j)=>
      old.b.closing[j]===prefixHash(journals.get(c),old.b.opening)),'E_CLOSING');
  }
  const lineage=same(next.charged.map(ph),prior.map(ph));
  const reserves=next.openingEvidence.every((r,j)=>B(r.unattributed)>=B(old.openingEvidence[j].unattributed));
  const awards=[];
  for(const c of prior)for(const a of c.result.allocations){
    const planHash=c.planHash,k=releaseKey(planHash,a),r=old.releases.get(k),v=next.releases.get(k);
    const before=r?.amount??'0',after=v?.amount??'0',routed=routes.has(k);
    const missing=!next.chargedByHash.has(planHash),carried=missing?'0':S(B(a.amount)-B(after));
    let state='carried';
    if(missing)state='missing';
    else if(routed&&(r||v))state='routedConflict';
    else if(B(after)<B(before)||r&&v&&((before===after)!==(r.evidence===v.evidence)))state='revisionConflict';
    else if(v)state='released';
    awards.push({planHash,...a,before,after,carried,routed,state,blockedByRelease:c.p.claim&&state==='released'?carried:'0'});
  }
  const status=lineage&&reserves&&awards.every(a=>one(a.state,'carried released'))?'reconciled':'disagreement';
  return {janus,previousHash,bookHash,status,awards,lineage,reserves};
}

function warnings(c){
  const w={},d=c.result.decision;
  function put(k,list){if(list.length)w[k]=list.sort()}
  put('successorSources',[...c.current].filter(a=>c.group(a,c.p.successor)!==a));
  put('unmergedSubjects',[...c.historical].filter(a=>c.group(a,c.p.groups)!==a));
  put('uncheckedUnits',c.records.filter(r=>!r.expectedUnit).map(r=>r.id));
  if(c.spent&&!d)w.undated=true;
  if(d?.entered?.length&&d.entered.length===c.totals.size)w.winnersOnly=true;
  return w;
}
function sources(contexts){
  return [...keyed(contexts,'planHash').values()].flatMap(c=>c.p.inputs.map(i=>({
    planHash:c.planHash,id:i.id,status:'unchecked'
  }))).sort(by('planHash','id'));
}
function graphInfo(report,contexts){
  const positions=new Map(),planWarnings=[];
  let count=0,committed=0;
  for(const c of contexts){
    const d=c.p.decision;
    if(d)bucket(positions,d.at+':'+d.index,()=>({at:d.at,index:d.index,planHashes:[]})).planHashes.push(c.planHash);
    const fields=warnings(c);
    if(Object.keys(fields).length)planWarnings.push({planHash:c.planHash,...fields});
    for(const r of c.records){count++;if(r.result.decision?.entered)committed++}
  }
  report.sharedPositions=[...positions.values()].filter(r=>r.planHashes.length>1).sort(pos);
  for(const r of report.sharedPositions)r.planHashes.sort();
  report.planWarnings=planWarnings.sort(by('planHash'));
  return !count?'none':!committed?'uncommitted':count===committed?'committed':'partial';
}
function limits(e){
  return e instanceof RangeError||e instanceof Fault&&e.message==='limit'||e?.code==='ERR_STRING_TOO_LONG';
}
function ancestry(report,root,paths){
  if(root.records.length)report.ancestry='incomplete';
  const pool=new Map(),visited=new Map([[root.planHash,root]]),stack=new Set();
  let limited=false;
  for(const path of paths){
    try{
      const doc=read(path);
      if(obj(doc)){const h=hash(doc);if(h)pool.set(h,doc)}
    }catch(e){if(limits(e))limited=true;else if(!(e instanceof Fault))throw e}
  }
  function visit(c){
    stack.add(c.planHash);
    for(const r of c.records){
      const parentHash=r.result.planHash;
      function fail(reason){
        report.failedLink={planHash:c.planHash,id:r.id,parentHash,reason};
        throw new Fault(reason==='missing'?'unavailable':'disagreement');
      }
      if(stack.has(parentHash))fail('cycle');
      if(!pool.has(parentHash)){check(!limited,'limit');fail('missing')}
      let parent=visited.get(parentHash);
      if(!parent)try{parent=execute(pool.get(parentHash))}
      catch(e){if(e instanceof Fault&&e.message.startsWith('E_'))fail('rejected');throw e}
      if(!same(parent.result,r.result))fail('result');
      if(!matchesParent(r,parent))fail('unit');
      if(!visited.has(parentHash)){visited.set(parentHash,parent);visit(parent)}
    }
    stack.delete(c.planHash);
  }
  visit(root);
  const contexts=[...visited.values()];
  report.parentHashes=[...visited.keys()].slice(1).sort();
  report.parents=visited.size-1;report.unused=paths.length-report.parents;
  report.sources=sources(contexts);
  const entry=graphInfo(report,contexts);
  try{decisions(contexts,bindings(contexts))}
  catch(e){
    if(!(e instanceof Fault)||!one(e.message,'E_RECORD E_BINDING'))throw e;
    report.error=e.message;throw new Fault('inconsistent');
  }
  report.entry=entry;
  if(root.records.length)report.ancestry='verified';
}
const counts={
  plan:1,digest:1,'commit-seeds':1,book:1,extend:2,replace:[2,Infinity],carry:3,
  'verify-replacement':[3,Infinity],'check-seeds':[2,3],csv:3,'check-csv':3,
  claims:2,'extend-claims':3,verify:[1,2],'verify-book':2,'verify-claims':3
};
const options={verify:'plan result','verify-book':'book receipt','verify-claims':'plan result journal receipt',
  'verify-replacement':'previous book receipt'};
function argumentsFor(args){
  const usage=v=>check(v,'usage');
  usage(Array.isArray(args)&&args.every(str));
  const [cmd,...rest]=args;usage(has(counts,cmd));
  const paths=[],pins={},option=v=>v.startsWith('--');
  let j=0,links;
  while(j<rest.length&&!option(rest[j]))paths.push(rest[j++]);
  const n=counts[cmd],[low,high]=Array.isArray(n)?n:[n,n];
  usage(paths.length>=low&&paths.length<=high);
  while(j<rest.length){
    const k=rest[j++];
    if(k==='--links'&&cmd==='verify'){
      links=rest.slice(j);usage(!links.some(option));break;
    }
    usage(has(options,cmd));
    const name=options[cmd].split(' ').find(v=>k==='--'+v+'-hash');
    usage(name&&!has(pins,name)&&j<rest.length&&!option(rest[j]));pins[name]=rest[j++];
  }
  usage(cmd!=='verify'||paths.length===2||links);
  return {cmd,paths,pins,links};
}
function regular({cmd,paths}){
  const [a,b,c]=paths;
  switch(cmd){
    case 'digest':{const digest=hash(read(a));check(digest,'E_DIGEST');return {digest}}
    case 'plan':return execute(read(a)).result;
    case 'commit-seeds':case 'check-seeds':return seed(read(a),cmd==='commit-seeds',b,c);
    case 'csv':return csv(a,b,c);
    case 'check-csv':{
      const ctx=execute(read(a)),i=ctx.inputs.get(b);
      check(i?.snapshot?.kind==='csv','E_REF');
      const imported=csv(i.kind,i.snapshot.chain,c);
      check(imported.evidence===i.snapshot.evidence&&same(imported.rows,i.rows),'E_EVIDENCE');
      return {...imported,planHash:ctx.planHash,id:b};
    }
    case 'book':return book(read(a)).receipt;
    case 'extend':case 'replace':{
      const next=book(read(b)),old=book(read(a));
      return cmd==='extend'?extend(old,next):replacement(old,next,paths.slice(2));
    }
    case 'carry':return carry(book(read(a)),execute(read(b)),c);
    case 'claims':case 'extend-claims':{
      const ctx=execute(read(a));check(ctx.p.claim,'E_REF');
      if(cmd==='claims')return claims(ctx,read(b));
      const newer=read(c),receipt=claims(ctx,newer),older=read(b);claims(ctx,older);
      check(older.claims.length<newer.claims.length&&prefix(older.claims,newer.claims),'E_PREFIX');
      return receipt;
    }
  }
}
function verify({cmd,paths,pins,links},report){
  const [a,b,c]=paths,isPlan=cmd==='verify',isBook=cmd==='verify-book',isReplacement=cmd==='verify-replacement';
  const publication=isPlan||isBook?b:c;
  let ctx,inventory,computed;
  try{
    if(isReplacement){
      const next=book(read(b,pins.book)),old=book(read(a,pins.previous));
      computed=replacement(old,next,paths.slice(3));
      Object.assign(report,{previousHash:old.bookHash,bookHash:next.bookHash,receiptHash:hash(computed),
        sources:sources([...old.contexts,...next.contexts])});
    }else if(isBook){
      inventory=book(read(a,pins.book));computed=inventory.receipt;
      Object.assign(report,{bookHash:inventory.bookHash,receiptHash:hash(computed),sources:sources(inventory.contexts)});
    }else{
      ctx=execute(read(a,pins.plan));
      Object.assign(report,{planHash:ctx.planHash,resultHash:ctx.resultHash,sources:sources([ctx])});
      if(ctx.records.length)report.ancestry='unchecked';
      if(isPlan){
        computed=ctx.result;Object.assign(report,warnings(ctx));
        if(publication===undefined&&pins.result!==undefined)check(pins.result===ctx.resultHash,'integrity');
      }else{
        if(pins.result!==undefined)check(pins.result===ctx.resultHash,'integrity');
        check(ctx.p.claim,'E_REF');
        computed=claims(ctx,read(b,pins.journal));
        Object.assign(report,{journalHash:computed.journalHash,receiptHash:hash(computed)});
      }
    }
  }catch(e){
    if(!(e instanceof Fault)||!e.message.startsWith('E_'))throw e;
    report.error=e.message;computed={error:e.message};
  }
  if(publication!==undefined){
    const published=read(publication,isPlan?pins.result:pins.receipt,true),digest=hash(published);
    report.comparison=digest&&same(computed,published)?'matched':'disagreement';
    if(report.comparison==='disagreement'&&digest)report.suppliedHash=digest;
  }
  if(report.error)return 'rejected';
  if(report.comparison==='disagreement'||computed.status==='disagreement')return 'disagreement';
  if(links)ancestry(report,ctx,links);
  if(isBook){
    report.entry=graphInfo(report,inventory.contexts);
    report.continuity='unchecked';
    report.unlistedEvidence=inventory.unlistedEvidence;
    report.openingEvidence=inventory.openingEvidence;
  }
  return publication===undefined?'linked':'matched';
}
function command(args){
  const report={},cmd=Array.isArray(args)?args[0]:undefined;
  if(str(cmd)&&has(options,cmd)){
    Object.assign(report,{sources:[],authority:'unchecked',settlement:'unchecked'});
    if(cmd!=='verify')report.concurrentAcceptance='unchecked';
    if(cmd==='verify-book'||cmd==='verify-replacement')report.supplyEvidence='unchecked';
    if(cmd==='verify-claims'||cmd==='verify-replacement')Object.assign(report,{authorization:'unchecked',fulfillment:'unchecked'});
  }
  try{
    const req=argumentsFor(args);
    if(!has(options,cmd))return regular(req);
    const status=verify(req,report);return {...report,status,ok:one(status,'matched linked')};
  }catch(e){
    if(limits(e))return {...report,status:'limit',ok:false};
    if(!(e instanceof Fault))throw e;
    return e.message.startsWith('E_')?{error:e.message}:{...report,status:e.message,ok:false};
  }
}
module.exports={command};
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='batch'){
    const lines=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
    lines.on('line',line=>{
      let request;
      try{request=JSON.parse(line)}catch{request=[]}
      process.stdout.write(JSON.stringify(command(request))+'\n');
    });
  }else{
    const r=command(args);
    process.stdout.write(JSON.stringify(r)+'\n');
    if(r.error||r.ok===false||r.status==='disagreement')process.exitCode=1;
  }
}
