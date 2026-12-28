'use strict';
// Independent offline reader for Janus 2.0, Working Draft 23.
const fs = require('node:fs');
const crypto = require('node:crypto');
const janus = '2.0-wd23', unchecked = 'unchecked';
const MAX = (1n<<256n)-1n, U64=(1n<<64n)-1n, U128=(1n<<128n)-1n, ZERO='0'.repeat(64);
class Reject extends Error {}
class Stop extends Error {}
function check(ok,code='E_SCHEMA') { if(!ok) throw new Reject(code); }
function need(ok,status='usage') { if(!ok) throw new Stop(status); }
const own = (o,k)=>Object.hasOwn(o,k);
const object = o=>o!==null && typeof o==='object' && !Array.isArray(o);
const str = s=>typeof s==='string';
const word = (s,choices)=>str(s)&&choices.split(' ').includes(s);
const cmp = (a,b)=>a<b?-1:a>b?1:0;
const min = (a,b)=>a<b?a:b, max=(a,b)=>a>b?a:b;
const num=BigInt;
const pos=(a,b)=>cmp(num(a.at),num(b.at))||cmp(num(a.index??0),num(b.index??0));
const sum = a=>a.reduce((x,y)=>x+y,0n);
const key=(...args)=>JSON.stringify(args);
const unique=a=>[...new Set(a)];
const distinct=(a,code='E_DUPLICATE')=>check(new Set(a).size===a.length,code);
const setdefault=(m,k,f)=>{if(!m.has(k))m.set(k,f());return m.get(k)};
const add=(m,k,v)=>m.set(k,(m.get(k)??0n)+v);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=JSON.stringify;
function read(path) {
  try {return fs.readFileSync(path)}
  catch(e) {throw new Stop(['ERR_FS_FILE_TOO_LARGE','ERR_BUFFER_TOO_LARGE','ENOMEM'].includes(e.code)?'limit':'unavailable')}
}
function decode(b,code) {
  try {return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)}
  catch(e) {if(e.code==='ERR_STRING_TOO_LONG')throw new Stop('limit'); throw new Reject(code)}
}
// Parse without converting JSON numbers. They all invalidate a document digest.
// A separate stack keeps the wire depth rule independent of the JS call stack.
function parse(b,batch=false) {
  const s=decode(b,'E_JSON'), stack=[];
  const syntax=ok=>check(ok,'E_JSON');
  const token=/"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[\[\]{},:]/y;
  let i=0, root, complete=false;
  function next(){
    while(i<s.length && /[ \n\r\t]/.test(s[i]))i++;
    token.lastIndex=i;
    const m=token.exec(s);syntax(m);i=token.lastIndex;return m[0]
  }
  function literal(t){
    syntax(t[0]==='"');
    const v=JSON.parse(t);syntax(v.isWellFormed());return v
  }
  while(!complete||stack.length) {
    const f=stack.at(-1);
    let t=next(), member;
    if(f) {
      if(t===f.end){stack.pop();continue}
      if(f.count++){syntax(t===',');t=next()}
      if(f.end==='}'){
        member=literal(t);syntax(!own(f.v,member)&&next()===':');t=next()
      }
    }
    let v;
    if(t==='['||t==='{'){
      syntax(batch||stack.length<128);
      v=t==='['?[]:Object.create(null);
      stack.push({v,count:0,end:t==='['?']':'}'})
    }else if(t[0]==='"')v=literal(t);
    else if(t==='true'||t==='false')v=t==='true';
    else {syntax(t==='null'||/^[-0-9]/.test(t));v=null}
    if(!f){root=v;complete=true}
    else if(f.end===']')f.v.push(v);
    else f.v[member]=v;
  }
  syntax(!/[^ \r\n\t]/.test(s.slice(i)));return root
}
function canonical(v) {
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(object(v))return '{'+Object.keys(v).sort().map(k=>json(k)+':'+canonical(v[k])).join(',')+'}';
  check(v!==null&&typeof v!=='number','E_DIGEST');return json(v)
}
const hash=v=>sha(canonical(v));
function equal(a,b) {
  if(a===b)return true;
  if(a===undefined||b===undefined)return false;
  try{return canonical(a)===canonical(b)}catch(e){if(e instanceof Reject)return false;throw e}
}
function digest(v){try{return hash(v)}catch(e){if(e instanceof Reject)return undefined;throw e}}
function doc(path,pin,publication=false) {
  const bytes=read(path);let v;
  try {v=parse(bytes)}
  catch(e){if(e instanceof Reject&&(pin!==undefined||publication))throw new Stop('integrity');throw e}
  if(pin!==undefined)need(pin===digest(v),'integrity');
  return v
}
const id=s=>str(s)&&/^[a-z][a-z0-9_-]{0,63}$/.test(s);
const text=s=>str(s)&&s.length>0;
const hex=s=>str(s)&&/^[0-9a-f]{64}$/.test(s);
const wallet=s=>str(s)&&/^0x[0-9a-f]{40}$/.test(s)&&s!=='0x'+'0'.repeat(40);
const principal=s=>hex(s)&&s!==ZERO;
const alias=s=>str(s)&&s.startsWith('x:')&&principal(s.slice(2));
const anyAddr=s=>wallet(s)||principal(s)||alias(s);
const decimal=s=>str(s)&&/^(0|[1-9][0-9]*)$/.test(s);
const uint=(s,bound=MAX)=>decimal(s)&&s.length<=78&&num(s)<=bound;
const positive=(s,bound=MAX)=>s!=='0'&&uint(s,bound);
const signed=s=>uint(s)||(str(s)&&s.startsWith('-')&&positive(s.slice(1)));
const external=s=>str(s)&&s.startsWith('external:')&&principal(s.slice(9));
const native=s=>str(s)&&s.startsWith('6529:')&&hex(s.slice(5));
const chain=s=>positive(s)||native(s)||external(s);
const addr=(c,s)=>external(c)?alias(s):native(c)?principal(s):wallet(s);
const block=s=>str(s)&&s.startsWith('0x')&&hex(s.slice(2));
function fields(o,required,optional='') {
  check(object(o));
  const keys=required.split(' ').filter(Boolean),allowed=new Set([...keys,...optional.split(' ').filter(Boolean)]);
  check(keys.every(k=>own(o,k))&&Object.keys(o).every(k=>allowed.has(k)))
}
function version(o){if(object(o)&&own(o,'janus'))check(o.janus===janus,'E_VERSION')}
function array(v,empty=false){check(Array.isArray(v)&&(empty||v.length));return v}
const optional=(o,k,fn)=>!own(o,k)||fn(o[k]);
const named=u=>word(u.kind,'spot right');
const currency=u=>word(u.kind,'native erc20 coin6529');
const limit=u=>u.kind==='erc721'?1n:u.kind==='nft6529'?(u.serial==='0'?U64:1n):u.kind==='coin6529'?U128:MAX;
function assetKey(c,u) {
  const {decimals,...rest}=u;return key(c,canonical(rest))
}
function unitShape(u) {
  check(object(u));
  switch(u.kind){
    case 'spot':case 'right':fields(u,'kind id');check(id(u.id));break;
    case 'native':fields(u,'kind decimals');check(uint(u.decimals,255n));break;
    case 'erc20':fields(u,'kind decimals contract');check(wallet(u.contract)&&uint(u.decimals,255n));break;
    case 'erc721':case 'erc1155':fields(u,'kind contract tokenId');check(wallet(u.contract)&&decimal(u.tokenId));break;
    case 'coin6529':fields(u,'kind assetId decimals');check(hex(u.assetId)&&uint(u.decimals,255n));break;
    case 'nft6529':fields(u,'kind workId classIndex serial');check(hex(u.workId)&&decimal(u.classIndex)&&u.classIndex!=='0'&&decimal(u.serial));break;
    default:check(false)
  }
}
function compatible(c,u){
  if(named(u))return true;
  if(u.kind==='coin6529')return native(c)&&uint(u.decimals,18n);
  if(u.kind==='nft6529')return native(c)&&positive(u.classIndex,255n)&&uint(u.serial,U64);
  return positive(c)&&optional(u,'tokenId',uint)
}
function unit(c,u){unitShape(u);check(compatible(c,u))}
function delivery(rows,c){
  check(!external(c));
  for(const r of array(rows,true)){fields(r,'subject wallet');check(addr(c,r.subject)&&wallet(r.wallet))}
}
function embedded(r){
  fields(r,'janus chain planHash allocations grants','matches decision deliveries');
  check(r.janus===janus&&chain(r.chain)&&hex(r.planHash));
  for(const a of array(r.allocations,true)){
    fields(a,'phase recipient amount');check(id(a.phase)&&addr(r.chain,a.recipient)&&positive(a.amount))
  }
  for(const a of array(r.grants)){
    fields(a,'id awarded unused');check(id(a.id)&&uint(a.awarded)&&uint(a.unused))
  }
  if(own(r,'matches'))for(const m of array(r.matches)){
    fields(m,'id rows');check(id(m.id));
    for(const a of array(m.rows,true)){fields(a,'group recipient');check(id(a.group)&&anyAddr(a.recipient))}
  }
  if(own(r,'deliveries'))delivery(r.deliveries,r.chain);
  if(own(r,'decision')){
    const d=r.decision;fields(d,'at index','entered');check(uint(d.at)&&uint(d.index));
    if(own(d,'entered'))check(array(d.entered,true).every(a=>addr(r.chain,a)))
  }
}
function windowShape(t,dest){
  const cal=t.kind==='bindings';
  fields(t,'id kind source method start end rows'+(cal?' network evidence':''),cal?'':'network bindings asset');
  check(text(t.method)&&uint(t.start)&&uint(t.end)&&num(t.start)<num(t.end));
  if(cal)check(chain(t.network)&&!external(t.network)&&hex(t.evidence));
  else {
    check(optional(t,'bindings',id)&&optional(t,'network',chain));
    if(own(t,'asset')){check(positive(t.network));unit(t.network,t.asset);check(!named(t.asset))}
  }
  const valid=cal?s=>s==='unbound'||addr(dest,s):s=>uint(s,t.asset?.kind==='erc721'?1n:MAX);
  for(const r of array(t.rows,true)){
    fields(r,cal?'address openingSubject changes':'address opening changes');
    check((cal||t.bindings||t.asset?wallet(r.address):addr(dest,r.address))&&valid(cal?r.openingSubject:r.opening));
    let prev;
    for(const z of array(r.changes,true)){
      fields(z,cal?'at index subject':'at index value');
      check(valid(cal?z.subject:z.value)&&uint(z.index)&&uint(z.at)&&num(z.at)>=num(t.start)&&num(z.at)<num(t.end)&&(!prev||pos(prev,z)<0));
      prev=z
    }
  }
}
function inputShape(t,c) {
  check(object(t)&&id(t.id)&&text(t.source));
  const k=t.kind;
  if(k==='record'){
    fields(t,'id kind source method at result resultHash','index bindings historicalGroups expectedUnit');
    check(text(t.method)&&hex(t.resultHash)&&uint(t.at)&&optional(t,'index',uint)&&optional(t,'historicalGroups',id)&&optional(t,'bindings',id));
    if(t.bindings)check(t.index&&!t.historicalGroups);
    embedded(t.result);if(own(t,'expectedUnit'))unit(t.result.chain,t.expectedUnit);return
  }
  if(word(k,'history bindings'))return windowShape(t,c);
  check(word(k,'list set scores groups balances holdings coin6529 nft6529 metric6529'));
  const nat=k.endsWith('6529'),raw=word(k,'coin6529 nft6529'),asset=word(k,'balances holdings');
  let req='id kind source rows',opt='mapping';
  if(nat)req+=' state method';
  else {
    if(asset)req+=' snapshot asset';else opt+=' snapshot';
    if(word(k,'groups scores'))req+=' method';else opt+=' method'
  }
  if(k==='coin6529')req+=' assetId decimals';
  if(k==='nft6529')req+=' workId classIndex';
  if(k==='metric6529')req+=' metric'+(word(t.metric,'level tdh')?' tdhDay':t.metric==='category-rep'?' category':'');
  if(word(k,'balances coin6529'))opt+=' walletMin';
  fields(t,req,opt);check(optional(t,'method',text)&&optional(t,'walletMin',uint));
  let src=c;
  if(nat){
    const v=t.state;fields(v,'chain height root at rules','blockTime');
    check(native(v.chain)&&uint(v.height,U64)&&hex(v.root)&&v.at==='finalized'&&text(v.rules)&&optional(v,'blockTime',uint));src=v.chain;
    if(k==='coin6529')check(hex(t.assetId)&&uint(t.decimals,18n));
    if(k==='nft6529')check(hex(t.workId)&&positive(t.classIndex,255n));
    if(k==='metric6529'){
      check(word(t.metric,'tdh level nic rep category-rep'));
      if(own(t,'tdhDay'))check(t.tdhDay==='none'||uint(t.tdhDay,(1n<<32n)-1n));
      if(own(t,'category'))check(principal(t.category)&&t.category!=='f'.repeat(64))
    }
  }else if(own(t,'snapshot')){
    const v=t.snapshot;check(object(v));src=v.chain;
    if(own(v,'kind')){
      fields(v,'kind chain at evidence');
      check(word(k,'list set scores')&&text(t.method)&&word(v.kind,'csv sso register')&&chain(src)&&(v.kind!=='sso'||external(src))&&uint(v.at)&&hex(v.evidence))
    }else{
      fields(v,'chain number hash','blockTime');
      check(positive(src)&&uint(v.number)&&block(v.hash)&&optional(v,'blockTime',uint))
    }
    if(k==='groups')check(c===src);
    if(k==='balances'){unit(src,t.asset);check(currency(t.asset))}
    if(k==='holdings'){fields(t.asset,'kind contract');check(word(t.asset.kind,'erc721 erc1155')&&wallet(t.asset.contract))}
  }
  check(own(t,'mapping')===(raw||src!==c));
  const sourceAddr=a=>raw?wallet(a):addr(src,a);
  if(own(t,'mapping'))for(const m of array(t.mapping,true)){
    fields(m,'address recipient');check(sourceAddr(m.address)&&addr(c,m.recipient))
  }
  let pooled;
  for(const r of array(t.rows,true)){
    if(word(k,'list set')){check(sourceAddr(r));continue}
    check(object(r)&&sourceAddr(r.address));
    if(k==='groups'){fields(r,'address representative');check(addr(c,r.representative))}
    else if(k==='holdings'){
      fields(r,'address tokenId quantity');check(uint(r.tokenId)&&positive(r.quantity)&&(t.asset.kind!=='erc721'||r.quantity==='1'))
    }else if(k==='nft6529'){
      fields(r,'address serial quantity');check(uint(r.serial,U64)&&positive(r.quantity,U64));
      pooled??=r.serial==='0';check(pooled?r.serial==='0':r.serial!=='0'&&r.quantity==='1')
    }else{
      fields(r,'address value');
      if(k==='scores')check(uint(r.value));
      else if(k==='balances'||k==='coin6529')check(positive(r.value,k==='balances'?MAX:U128));
      else if(t.metric==='level')check(uint(r.value,65535n));
      else if(t.metric==='tdh')check(uint(r.value,t.tdhDay==='none'?0n:U128));
      else check(signed(r.value)&&num(r.value)>=-(1n<<127n)&&num(r.value)<(1n<<127n))
    }
  }
}

const typeOf=t=>t.kind??t.op;
const numeric=t=>word(typeOf(t),'scores balances coin6529 metric6529 record measure calc time participation portfolio breadth account');
const sequence=t=>numeric(t)||word(typeOf(t),'list set union intersect exclude filter rank take draw grant split match');
const coin=t=>word(t.kind,'balances coin6529');
const coinUnit=t=>t.kind==='balances'?t.asset:{kind:t.kind,assetId:t.assetId,decimals:t.decimals};
const network=t=>(t.snapshot??t.state).chain;
const raw=r=>str(r)?r:r.address;
const recs=p=>p.inputs.filter(t=>t.kind==='record');
const roster=t=>t.result.decision?.entered??unique(t.result.allocations.map(a=>a.recipient));
const rowKey=(t,r)=>t.kind==='holdings'?(t.asset.kind==='erc721'?r.tokenId:key(r.address,r.tokenId)):
  t.kind==='nft6529'&&r.serial!=='0'?r.serial:raw(r);
function stepSpec(t){
  check(object(t)&&id(t.id));
  const refs=[];
  function shape(req,opt=''){
    fields(t,'id op '+req,opt);
    if(own(t,'from'))refs.push([t.from,t.op==='measure'?x=>word(x.kind,'holdings nft6529'):sequence])
  }
  function multiple(a,fn=sequence){for(const r of array(a))refs.push([r,fn])}
  switch(t.op){
    case 'measure':
      shape('from metric','tokenIds requireAll');check(word(t.metric,'copies distinct sets'));
      if(own(t,'tokenIds'))check(array(t.tokenIds).every(s=>uint(s)));
      if(own(t,'requireAll'))check(t.tokenIds&&typeof t.requireAll==='boolean'&&t.metric!=='sets');
      if(t.metric==='sets')check(t.tokenIds);break;
    case 'union':case 'intersect':case 'breadth':shape('sources');multiple(t.sources);break;
    case 'exclude':shape('from remove');multiple(t.remove);break;
    case 'portfolio':shape('sources policy');check(text(t.policy));multiple(t.sources,coin);break;
    case 'filter':
      shape('from input min','max');refs.push([t.input,numeric]);check(signed(t.min)&&optional(t,'max',s=>signed(s)&&num(s)>=num(t.min)));break;
    case 'rank':
      shape('from by','tieSeed');check(optional(t,'tieSeed',hex));
      for(const b of array(t.by)){fields(b,'input direction');check(word(b.direction,'asc desc'));refs.push([b.input,numeric])}break;
    case 'take':case 'draw':
      shape(t.op==='take'?'from':'from seed',t.op==='take'?'count bps remaining':'count bps weights');
      check(['count','bps','remaining'].filter(k=>own(t,k)).length===1&&optional(t,'count',uint)&&optional(t,'bps',s=>uint(s,10000n))&&optional(t,'remaining',s=>s===true)&&optional(t,'seed',hex));
      if(own(t,'weights'))refs.push([t.weights,numeric]);break;
    case 'grant':case 'split':
      shape('from phase cap'+(t.op==='split'?' weights':''),t.op==='grant'?'rounds amount quantities':'');check(id(t.phase)&&uint(t.cap));
      if(t.op==='split')refs.push([t.weights,numeric]);
      else{
        check(own(t,'amount')!==own(t,'quantities')&&optional(t,'amount',positive)&&optional(t,'rounds',s=>typeof s==='boolean'));
        if(own(t,'quantities'))refs.push([t.quantities,numeric])
      }break;
    case 'calc':{
      shape('from fn args');check(word(t.fn,'add mul sub div min max sqrt clamp percentile'));
      const n=array(t.args).length;
      check(({sub:2,div:2,sqrt:1,clamp:3,percentile:1}[t.fn]??n)===n);
      for(const a of t.args){
        check(object(a));
        if(own(a,'constant')){fields(a,'constant');check(signed(a.constant))}
        else{fields(a,'input','missing');check(optional(a,'missing',s=>s==='zero'));refs.push([a.input,numeric])}
      }break
    }
    case 'time':
      shape('history metric'+(word(t.metric,'duration continuous')?' threshold':''));
      check(word(t.metric,'min max average duration continuous')&&optional(t,'threshold',positive));
      refs.push([t.history,x=>x.kind==='history']);break;
    case 'participation':
      shape('from records metric');check(word(t.metric,'entries wins losses'));multiple(t.records,x=>x.kind==='record');break;
    case 'account':shape('from metric');check(word(t.metric,'awarded room remaining'));break;
    case 'match':
      shape('groups');
      for(const g of array(t.groups)){fields(g,'input seats');check(uint(g.seats));refs.push([g.input,sequence])}break;
    default:check(false)
  }
  check(refs.every(([k])=>id(k)));return refs
}
function lower(t){return t.kind==='history'?t.end:t.snapshot?.blockTime??t.state?.blockTime??t.snapshot?.at??'0'}
function fits(p,d,times) {
  for(const t of p.inputs){
    if(t.kind==='record'&&pos(d,t)<=0)return false;
    if(num(d.at)<num(lower(t)))return false;
    if(times&&num(d.at)<num(times.get(view(t))??0))return false
  }
  return !p.claim||num(p.claim.opens)>=num(d.at)
}
function structure(p) {
  version(p);
  fields(p,'janus id chain unit inputs steps','decision groups successor delivery perRecipient budget claim');
  check(id(p.id)&&chain(p.chain)&&optional(p,'perRecipient',uint)&&optional(p,'groups',id)&&optional(p,'successor',id));
  unit(p.chain,p.unit);check((p.unit.kind==='spot'&&!own(p,'budget'))||uint(p.budget,limit(p.unit)));
  if(own(p,'delivery'))delivery(p.delivery,p.chain);
  if(own(p,'decision')){
    fields(p.decision,'at index','population');check(uint(p.decision.at)&&uint(p.decision.index)&&optional(p.decision,'population',id))
  }
  if(own(p,'claim')){
    const a=p.claim;fields(a,'chain opens until method');check(named(p.unit)&&!p.delivery&&chain(a.chain)&&uint(a.opens)&&positive(a.until)&&num(a.opens)<num(a.until)&&text(a.method))
  }
  for(const t of array(p.inputs)){
    inputShape(t,p.chain);
    if(p.claim)check(num(p.claim.opens)>=num(t.kind==='record'?t.at:lower(t)))
  }
  if(p.decision)check(fits(p,p.decision));
  const refs=array(p.steps).map(stepSpec);
  const all=p.inputs.concat(p.steps);distinct(all.map(x=>x.id),'E_ID');
  const defs=new Map(p.inputs.map(t=>[t.id,t]));
  const ref=(k,f)=>check(defs.has(k)&&f(defs.get(k)),'E_REF');
  for(const t of [p,...p.inputs]){
    for(const k of [t.groups,t.successor,t.historicalGroups])if(k)ref(k,x=>x.kind==='groups');
    if(t.bindings)ref(t.bindings,x=>x.kind==='bindings')
  }
  check(p.steps.some(t=>word(t.op,'grant split')),'E_REF');
  p.steps.forEach((t,i)=>{
    for(const [k,fn] of refs[i])ref(k,fn);
    if(t.op==='split')check(currency(p.unit),'E_REF');
    if(t.remaining||t.metric==='remaining')check(p.budget,'E_REF');
    if(t.metric==='room')check(p.perRecipient,'E_REF');
    defs.set(t.id,t)
  });
  if(p.decision?.population)ref(p.decision.population,sequence);
  for(const t of p.inputs){
    if(t.rows)distinct(t.rows.map(r=>rowKey(t,r)));
    if(t.mapping)distinct(t.mapping.map(raw))
  }
  if(p.delivery)distinct(p.delivery.map(r=>r.subject));
  for(const t of p.steps){
    if(t.tokenIds)distinct(t.tokenIds);
    if(word(t.op,'breadth portfolio'))distinct(t.sources);
    if(t.groups)distinct(t.groups.map(g=>g.input))
  }
  for(const t of p.inputs)if(t.mapping){
    const keys=new Set(t.rows.map(raw));check(keys.size===t.mapping.length&&t.mapping.every(r=>keys.has(r.address)),'E_MAP')
  }
  return defs
}
function resolve(r,at,inclusive){
  let s=r.openingSubject??r.opening;
  for(const z of r.changes){
    if(inclusive?pos(z,at)>0:num(z.at)>=num(at))break;
    s=z.subject??z.value
  }
  return s
}
function timelines(p,defs){
  const calendars=new Map(),decisionMaps=new Map(),nets=new Set();
  for(const t of p.inputs)if(t.kind==='bindings'){
    check(!nets.has(t.network),'E_TIMELINE');nets.add(t.network);
    calendars.set(t.id,new Map(t.rows.map(r=>[r.address,r])))
  }
  for(const t of p.inputs){
    const b=defs.get(t.bindings),rows=calendars.get(t.bindings);
    if(t.kind==='history'){
      if(t.network)check(t.network===(b?.network??p.chain),'E_TIMELINE');
      if(b)check(num(t.start)>=num(b.start)&&num(t.end)<=num(b.end)&&t.rows.every(r=>rows.has(r.address)),'E_TIMELINE')
    }
    if(t.kind==='record'){
      const group=new Map(defs.get(t.historicalGroups)?.rows.map(r=>[r.address,r.representative]));
      if(b)check(positive(b.network)&&b.network===t.result.chain&&num(t.at)>=num(b.start)&&num(t.at)<num(b.end),'E_TIMELINE');
      const map=new Map();
      for(const a of roster(t)){
        if(b){
          check(rows.has(a),'E_TIMELINE');const s=resolve(rows.get(a),t,true);
          check(s!=='unbound','E_TIMELINE');map.set(a,s)
        }else map.set(a,group.get(a)??a)
      }
      decisionMaps.set(t.id,map)
    }
  }
  return {calendars,decisionMaps}
}
function view(t){
  const v=t.snapshot??t.state;
  return v&&!v.kind?key(v.chain,v.number??v.height):undefined
}
function effective(r,start,end){
  let current=resolve(r,start,false);const out=[current];
  for(const z of r.changes)if(num(z.at)>=num(start)&&num(z.at)<num(end)){
    const s=z.subject??z.value;if(s!==current){out.push(z.at,z.index,s);current=s}
  }
  return out
}
function bindings(plans){
  const facts=new Map(),times=new Map(),windows=new Map(),ownership=new Map();
  function agree(k,v,map=facts){
    if(map.has(k))check(map.get(k)===v,'E_BINDING');else map.set(k,v)
  }
  function scale(c,u){if(currency(u))agree(key('scale',assetKey(c,u)),u.decimals)}
  for(const p of plans){
    scale(p.chain,p.unit);
    for(const t of p.inputs){
      const k=t.kind,v=t.snapshot??t.state;
      if(t.asset&&k==='history')scale(t.network,t.asset);
      if(k==='bindings'||k==='history'&&t.asset){
        const cal=k==='bindings',scope=cal?key('cal',p.chain,t.network):assetKey(t.network,t.asset);
        for(const r of t.rows){
          const rows=setdefault(windows,key(scope,r.address),()=>[]);
          for(const [w,q] of rows){
            const a=max(num(t.start),num(w.start)),b=min(num(t.end),num(w.end));
            if(a<b)check(equal(effective(r,a,b),effective(q,a,b)),'E_BINDING')
          }
          rows.push([t,r]);
          if(t.asset?.kind==='erc721'){
            const ev=setdefault(ownership,scope,()=>[]);
            const event=(at,index,d)=>ev.push({at,index,d,address:r.address});
            let balance=num(r.opening);event(t.start,-1,balance);
            for(const z of r.changes){event(z.at,z.index,num(z.value)-balance);balance=num(z.value)}
            event(t.end,-1,-balance)
          }
        }
      }
      if(!v)continue;
      const vw=view(t)??key('declared',v.chain,v.at);
      if(!v.kind){
        agree(key('hash',vw),v.hash??v.root);
        if(v.blockTime)agree(vw,v.blockTime,times)
      }
      if(v.kind==='csv')agree(key('csv',v.evidence,k,v.chain),canonical(t.rows));
      for(const row of t.mapping??[])agree(key('map',p.chain,vw,row.address),row.recipient);
      if(coin(t))scale(v.chain,coinUnit(t));
      if(t.tdhDay)agree(key('day',vw),t.tdhDay);
      for(const r of t.rows){
        if(coin(t))agree(key(vw,assetKey(v.chain,coinUnit(t)),r.address),r.value);
        if(k==='metric6529')agree(key(vw,k,t.metric,t.category,r.address),r.value);
        if(k==='holdings'){
          const a=t.asset,s=key(vw,k,a.kind,a.contract,r.tokenId);
          if(a.kind==='erc721')agree(s,r.address);else agree(key(s,r.address),r.quantity)
        }
        if(k==='nft6529'){
          const s=key(vw,k,t.workId,t.classIndex);
          agree(s,r.serial==='0');if(r.serial==='0')agree(key(s,r.address),r.quantity);else agree(key(s,r.serial),r.address)
        }
      }
    }
  }
  for(const events of ownership.values()){
    events.sort(pos);const counts=new Map();let owners=0;
    events.forEach((e,i)=>{
      const a=e.address;if(counts.get(a))owners--;add(counts,a,e.d);if(counts.get(a))owners++;
      if(!events[i+1]||pos(e,events[i+1]))check(owners<=1,'E_BINDING')
    })
  }
  for(const p of plans)for(const t of p.inputs){
    const time=num(times.get(view(t))??0);
    check((!p.decision||num(p.decision.at)>=time)&&(!p.claim||num(p.claim.opens)>=time),'E_BINDING')
  }
  return times
}
const allocationOrder=(a,b)=>cmp(a.phase,b.phase)||cmp(a.recipient,b.recipient);
function consistent(t,p){
  const r=t.result,d=r.decision,ok=b=>check(b,'E_RECORD');
  ok(t.bindings||r.chain===p.chain);ok(hash(r)===t.resultHash);
  ok(!d||pos(d,t)===0);
  const recipients=unique(r.allocations.map(a=>a.recipient)).sort();
  if(d?.entered){
    const set=new Set(d.entered);ok(d.entered.every((x,i)=>!i||x>d.entered[i-1])&&recipients.every(x=>set.has(x)))
  }
  ok(r.allocations.every((a,i)=>!i||allocationOrder(r.allocations[i-1],a)<0));
  const total=sum(r.allocations.map(a=>num(a.amount)));
  ok(total<=MAX&&total===sum(r.grants.map(g=>num(g.awarded))));
  ok(r.grants.every(g=>num(g.awarded)+num(g.unused)<=MAX));
  distinct(r.grants.concat(r.matches??[]).map(x=>x.id),'E_RECORD');
  if(r.deliveries)ok(equal(recipients,r.deliveries.map(x=>x.subject)));
  for(const m of r.matches??[]){
    distinct(m.rows.map(x=>x.recipient),'E_RECORD');ok(m.rows.every(x=>addr(r.chain,x.recipient)))
  }
}
function decisions(items,times){
  const reached=new Map(items.map(x=>[x.planHash,x.p])),seen=new Map();
  function assert(k,v){check(setdefault(seen,k,()=>v)===v,'E_RECORD')}
  for(const x of items)for(const t of recs(x.p)){
    const h=t.result.planHash,parent=reached.get(h);
    assert(h,key(t.resultHash,t.at,t.index??'0'));
    for(const [a,s] of x.decisionMaps.get(t.id))assert(key(h,x.p.chain,a),s);
    if(parent&&!parent.decision)check(fits(parent,t,times),'E_RECORD')
  }
}
function prepare(p){
  const defs=structure(p),{calendars,decisionMaps}=timelines(p,defs);bindings([p]);
  const groups=k=>new Map(defs.get(k)?.rows.map(r=>[r.address,r.representative]));
  const group=groups(p.groups),successor=groups(p.successor),current=new Set(),historical=new Set();
  const tables=new Map();
  const item={p,defs,calendars,decisionMaps,group,successor,current,historical,tables};
  for(const t of p.inputs){
    if(t.kind==='groups'){
      const keys=groups(t.id);check(t.rows.every(r=>!keys.has(r.representative)),'E_GROUP');continue
    }
    if(t.kind==='bindings'){
      const users=p.inputs.filter(x=>x.bindings===t.id);
      if(users.length&&users.every(x=>x.kind==='record'))continue;
      for(const r of t.rows)check(!group.has(r.openingSubject)&&r.changes.every(z=>!group.has(z.subject)),'E_GROUP');
      continue
    }
    if(word(t.kind,'record history'))continue;
    const map=new Map(t.mapping?.map(r=>[r.address,r.recipient])),members=new Set(),values=new Map(),holdings=[];
    for(const r of t.rows){
      if(t.walletMin&&num(r.value)<num(t.walletMin))continue;
      const m=map.get(raw(r))??raw(r),a=group.get(m)??m;
      if(t.kind==='metric6529')check(!members.has(a),'E_GROUP');
      members.add(a);current.add(a);
      if(numeric(t))add(values,a,num(r.value));
      if(word(t.kind,'holdings nft6529'))holdings.push([a,r.tokenId??r.serial,num(r.quantity)])
    }
    const seq=[...members];if(t.kind!=='list')seq.sort();tables.set(t.id,{seq,values,holdings})
  }
  for(const t of recs(p)){
    consistent(t,p);
    const prior=decisionMaps.get(t.id);
    const final=a=>successor.get(prior.get(a))??prior.get(a);
    const entrants=new Set(roster(t).map(final)),values=new Map();
    for(const a of entrants)historical.add(a);
    for(const a of t.result.allocations)add(values,final(a.recipient),num(a.amount));
    tables.set(t.id,{seq:[...values.keys()].sort(),values,entrants})
  }
  decisions([item]);
  for(const t of p.steps)if(t.op==='participation'){
    const events=t.records.map(k=>defs.get(k));
    distinct(events.map(e=>e.result.planHash),'E_RECORD');
    check(events.every((e,i)=>(!i||pos(events[i-1],e)<0)&&(t.metric==='wins'||e.result.decision?.entered)),'E_RECORD')
  }
  for(const t of p.steps)if(t.op==='portfolio'){
    const assets=t.sources.map(k=>defs.get(k));distinct(assets.map(x=>assetKey(network(x),coinUnit(x))),'E_PORTFOLIO')
  }
  for(const {values} of tables.values())for(const v of values.values())check(v<=MAX,'E_OVERFLOW');
  item.planHash=hash(p);return item
}

function historyValues(x,t){
  const h=x.defs.get(t.history),cal=x.calendars.get(h.bindings);
  const logs=new Map(),start=num(h.start),end=num(h.end),threshold=num(t.threshold??1);
  function move(a,z,delta){
    if(a==='unbound')return;
    const log=setdefault(logs,a,()=>({opening:0n,events:new Map()}));
    if(!z){log.opening+=delta;return}
    const e=setdefault(log.events,key(z.at,z.index),()=>({at:z.at,index:z.index,d:0n}));e.d+=delta
  }
  for(const r of h.rows){
    const timeline=cal?.get(r.address);
    let a=timeline?resolve(timeline,h.start,false):x.group.get(r.address)??r.address,v=num(r.opening);
    move(a,null,v);
    const events=r.changes.concat(timeline?.changes.filter(z=>num(z.at)>=start&&num(z.at)<end)??[]).sort(pos);
    for(let i=0;i<events.length;){
      const z=events[i];move(a,z,-v);
      do{
        const q=events[i++];if(q.subject)a=q.subject;else v=num(q.value)
      }while(i<events.length&&!pos(z,events[i]));
      move(a,z,v)
    }
  }
  const values=new Map();
  for(const [a,log] of logs){
    let v=log.opening,lo=v,hi=v,prev=start,area=0n,duration=0n,continuous=0n;
    function tick(at){
      const dt=at-prev;prev=at;area+=dt*v;
      if(v>=threshold){duration+=dt;continuous+=dt}
    }
    for(const e of [...log.events.values()].sort(pos)){
      tick(num(e.at));v+=e.d;lo=min(v,lo);hi=max(v,hi);if(v<threshold)continuous=0n
    }
    tick(end);check(hi<=MAX,'E_OVERFLOW');
    values.set(a,({min:lo,max:hi,average:area/(end-start),duration,continuous})[t.metric]);x.current.add(a)
  }
  return values
}
function calc(fn,args){
  let [a,b,c]=args;
  switch(fn){
    case 'add':return sum(args);
    case 'mul':return args.reduce((x,y)=>x*y,1n);
    case 'min':return args.reduce(min);
    case 'max':return args.reduce(max);
    case 'sub':return a-b;
    case 'div':check(b>0n,'E_DOMAIN');return a/b-(a%b<0n?1n:0n);
    case 'clamp':check(b<=c,'E_DOMAIN');return min(max(a,b),c);
    case 'sqrt':{
      check(a>=0n,'E_DOMAIN');if(a<2n)return a;
      let n=a,next=(n+1n)/2n;
      while(next<n){n=next;next=(n+a/n)/2n}return n
    }
    case 'percentile':return a
  }
}
function percentile(values){
  const a=[...values.keys()].sort((x,y)=>cmp(values.get(x),values.get(y))),n=a.length;
  for(let i=0;i<n;){
    let j=i+1;
    while(j<n&&values.get(a[j])===values.get(a[i]))j++;
    const pct=n===1?10000n:5000n*BigInt(i+j-1)/BigInt(n-1);
    while(i<j)values.set(a[i++],pct)
  }
}
function matching(t,tables){
  const seats=[],owner=new Map();
  function fill(input){
    const idx=seats.length,queue=[idx],prev=new Map([[idx,undefined]]);
    for(const j of queue){
      for(let a of tables.get(j===idx?input:seats[j].group).seq){
        if(owner.has(a)){
          const k=owner.get(a);if(!prev.has(k)){queue.push(k);prev.set(k,j)}
        }else{
          seats.push({group:input});
          for(let i=j;i!==undefined;i=prev.get(i)){
            owner.set(a,i);[a,seats[i].recipient]=[seats[i].recipient,a]
          }
          return true
        }
      }
    }
    return false
  }
  for(const g of t.groups){
    const n=min(tables.get(g.input).seq.length,Number(g.seats));
    for(let i=0;i<n;i++)if(!fill(g.input))break
  }
  return seats
}
function weights(seq,source){
  const w=new Map(seq.map(a=>[a,source?source.get(a):1n]));
  check([...w.values()].every(v=>v>0n),'E_WEIGHT');check(sum([...w.values()])<=MAX,'E_OVERFLOW');return w
}
function draw(t,seq,w,count){
  const sorted=seq.slice().sort(),out=[];let size=1;
  while(size<seq.length)size*=2;
  const tree=Array(size*2).fill(0n);
  sorted.forEach((a,i)=>tree[i+size]=w.get(a));
  for(let i=size-1;i;i--)tree[i]=tree[i*2]+tree[i*2+1];
  for(let counter=0n;out.length<count;counter++){
    const x=num('0x'+sha('janus:2:draw:'+t.seed+':'+t.id+':'+counter)),total=tree[1];
    if(x>=(MAX+1n)/total*total)continue;
    let target=x%total,i=1;
    while(i<size){i*=2;if(target>=tree[i]){target-=tree[i];i++}}
    out.push(sorted[i-size]);const amount=tree[i];
    while(i){tree[i]-=amount;i=Math.floor(i/2)}
  }
  return out
}
function rounds(demand,cap){
  const needs=[...demand.values()].sort(cmp);let full=0n,n=num(needs.length);
  for(const d of needs){
    const cost=n*(d-full);
    if(cost>cap){full+=cap/n;cap%=n;break}
    cap-=cost;full=d;n--
  }
  for(const [a,d] of demand){
    let amount=min(full,d);if(amount<d&&cap>0n){amount++;cap--}
    demand.set(a,amount)
  }
}
function split(seq,w,cap,room){
  const shares=new Map();let total=sum([...w.values()]);
  // Remove recipients in ascending order of room/weight. Redistribution
  // increases the remaining ratio, so every already saturated row stays so.
  if(room)for(const a of seq.slice().sort((a,b)=>cmp(room(a)*w.get(b),room(b)*w.get(a)))){
    if(cap*w.get(a)<room(a)*total)break;
    shares.set(a,room(a));cap-=room(a);total-=w.get(a)
  }
  const rest=seq.filter(a=>!shares.has(a));let left=cap;
  for(const a of rest){const amount=cap*w.get(a)/total;shares.set(a,amount);left-=amount}
  rest.sort((a,b)=>cmp(cap*w.get(b)%total,cap*w.get(a)%total)||cmp(a,b));
  for(const a of rest){if(!left)break;add(shares,a,1n);left--}
  return shares
}
function execute(p){
  const x=prepare(p),{defs,tables,planHash}=x;
  const grants=[],matches=[],totals=new Map(),pairs=new Map();
  let spent=0n;
  const budget=num(p.budget??MAX),awarded=a=>totals.get(a)??0n,room=a=>num(p.perRecipient)-awarded(a);
  const numbers=k=>tables.get(k).values,list=k=>tables.get(k).seq;
  for(const t of p.steps){
    const from=t.from?list(t.from):undefined;
    let values=new Map(),seq;
    function requireAll(k){
      const v=numbers(k);check(from.every(a=>v.has(a)),'E_MISSING');return v
    }
    switch(t.op){
      case 'measure':{
        const groups=new Map(),ids=t.tokenIds&&new Set(t.tokenIds);
        for(const [a,k,q] of tables.get(t.from).holdings)if(!ids||ids.has(k))add(setdefault(groups,a,()=>new Map()),k,q);
        for(const [a,m] of groups){
          if((t.requireAll||t.metric==='sets')&&m.size<ids.size)continue;
          const qs=[...m.values()];values.set(a,t.metric==='sets'?qs.reduce(min):t.metric==='copies'?sum(qs):num(m.size))
        }break
      }
      case 'union':seq=unique(t.sources.flatMap(list));break;
      case 'intersect':{
        const others=t.sources.slice(1).map(k=>new Set(list(k)));
        seq=list(t.sources[0]).filter(a=>others.every(s=>s.has(a)));break
      }
      case 'exclude':{const remove=new Set(t.remove.flatMap(list));seq=from.filter(a=>!remove.has(a));break}
      case 'filter':{
        const v=requireAll(t.input);seq=from.filter(a=>v.get(a)>=num(t.min)&&(!t.max||v.get(a)<=num(t.max)));break
      }
      case 'rank':{
        const criteria=t.by.map(b=>[requireAll(b.input),b.direction==='desc'?-1:1]);
        const ties=new Map();
        if(t.tieSeed)for(const a of from)ties.set(a,sha('janus:2:tie:'+t.tieSeed+':'+t.id+':'+a));
        seq=from.slice().sort((a,b)=>{
          for(const [v,s] of criteria){const d=cmp(v.get(a),v.get(b));if(d)return s*d}
          return cmp(ties.get(a),ties.get(b))||cmp(a,b)
        });break
      }
      case 'take':case 'draw':{
        const n=num(from.length),count=Number(min(n,t.remaining?budget-spent:t.count?num(t.count):n*num(t.bps)/10000n));
        seq=t.op==='take'?from.slice(0,count):draw(t,from,weights(from,t.weights&&requireAll(t.weights)),count);break
      }
      case 'calc':
        for(const a of t.args)if(a.input&&!a.missing)requireAll(a.input);
        for(const a of from)values.set(a,calc(t.fn,t.args.map(b=>b.input?numbers(b.input).get(a)??0n:num(b.constant))));
        if(t.fn==='percentile')percentile(values);seq=from;break;
      case 'breadth':
        for(const k of t.sources)for(const a of list(k))add(values,a,1n);break;
      case 'portfolio':{
        const scales=t.sources.map(k=>num(coinUnit(defs.get(k)).decimals)),d=scales.reduce(max);
        t.sources.forEach((k,i)=>{const scale=10n**(d-scales[i]);for(const [a,v] of numbers(k))add(values,a,v*scale)});break
      }
      case 'time':values=historyValues(x,t);break;
      case 'participation':
        for(const a of from){
          let n=0n;
          for(const k of t.records){
            const h=tables.get(k);
            if(!h.entrants.has(a))continue;
            if(t.metric==='entries')n++;
            else if(h.values.has(a))n=t.metric==='losses'?0n:n+1n;
            else if(t.metric==='losses')n++
          }
          values.set(a,n)
        }seq=from;break;
      case 'account':
        for(const a of from)values.set(a,t.metric==='awarded'?awarded(a):t.metric==='room'?room(a):budget-spent);
        seq=from;break;
      case 'match':{
        const rows=matching(t,tables);matches.push({id:t.id,rows});seq=rows.map(r=>r.recipient);break
      }
      case 'grant':case 'split':{
        const cap=num(t.cap);let amounts=new Map();
        if(t.op==='grant'){
          const demands=t.quantities&&requireAll(t.quantities);
          for(const a of from){
            const d=demands?demands.get(a):num(t.amount);check(d>=0n,'E_DOMAIN');
            amounts.set(a,t.rounds&&p.perRecipient?min(d,room(a)):d)
          }
          if(t.rounds)rounds(amounts,min(budget-spent,cap))
        }else amounts=split(from,weights(from,requireAll(t.weights)),cap,p.perRecipient&&room);
        const total=sum([...amounts.values()]);spent+=total;
        check(spent<=MAX,'E_OVERFLOW');check(total<=cap,'E_CAP');check(spent<=budget,'E_BUDGET');
        seq=from.filter(a=>amounts.get(a)>0n);
        for(const a of seq){
          const qty=amounts.get(a);check(!p.perRecipient||qty<=room(a),'E_LIMIT');
          add(totals,a,qty);add(setdefault(pairs,t.phase,()=>new Map()),a,qty)
        }
        grants.push({id:t.id,awarded:String(total),unused:String(cap-total)});break
      }
    }
    for(const v of values.values())check(v>=-MAX&&v<=MAX,'E_OVERFLOW');
    tables.set(t.id,{seq:seq??[...values.keys()].sort(),values})
  }
  const allocations=[];
  for(const [phase,m] of pairs)for(const [recipient,q] of m)allocations.push({phase,recipient,amount:String(q)});
  allocations.sort(allocationOrder);
  const result={janus,chain:p.chain,planHash,allocations,grants};if(matches.length)result.matches=matches;
  const winners=[...totals.keys()].sort(),warnings={};
  if(p.delivery){
    const routes=new Map(p.delivery.map(r=>[r.subject,r]));
    check(winners.every(a=>routes.has(a)),'E_DELIVERY');result.deliveries=winners.map(a=>routes.get(a))
  }
  if(p.decision){
    const {at,index,population}=p.decision;result.decision={at,index};
    if(population){
      const entered=list(population).slice().sort(),members=new Set(entered);
      check(winners.every(a=>members.has(a)),'E_RECORD');result.decision.entered=entered;
      if(entered.length&&equal(entered,winners))warnings.winnersOnly=true
    }
  }else if(spent)warnings.undated=true;
  for(const [k,a] of [
    ['successorSources',[...x.current].filter(a=>x.successor.has(a))],
    ['unmergedSubjects',[...x.historical].filter(a=>x.group.has(a))],
    ['uncheckedUnits',recs(p).filter(r=>!r.expectedUnit).map(r=>r.id)]
  ])if(a.length)warnings[k]=a.sort();
  return Object.assign(x,{result,resultHash:hash(result),warnings,spent,stock:assetKey(p.chain,p.unit)})
}
function seeds(p,expected,eventAt){
  if(expected===undefined)prepare(p);else execute(p);
  const steps=[],projection={...p,steps:p.steps.map(t=>{
    if(!t.tieSeed&&!t.seed)return t;
    steps.push(t.id);return {...t,[t.tieSeed?'tieSeed':'seed']:ZERO}
  })};
  check(steps.length,'E_SEED');const commitment=hash(projection);
  if(expected===undefined)return {janus,projection,commitment,steps};
  check(expected===commitment,'E_SEED');const response={janus,planHash:hash(p),commitment,steps};
  if(eventAt!==undefined){check(uint(eventAt)&&p.decision&&num(eventAt)<=num(p.decision.at),'E_SEED');response.eventAt=eventAt}
  return response
}
function csv(kind,c,path){
  const valid=b=>check(b,'E_CSV');valid(word(kind,'scores set list')&&chain(c));
  const bytes=read(path),lines=decode(bytes,'E_CSV').split(/\r?\n/);
  if(lines.at(-1)==='')lines.pop();
  valid(lines.length);
  function row(line){
    valid(!line.includes('\r'));
    // No accepted header, address or quantity can contain an escaped quote or comma.
    return line.split(',').map(s=>{valid(/^(?:"[^"]*"|[^"]*)$/.test(s));return s.startsWith('"')?s.slice(1,-1):s})
  }
  const header=kind==='scores'?['address','value']:['address'];valid(equal(row(lines[0]),header));
  const rows=lines.slice(1).map(line=>{
    const r=row(line);valid(r.length===header.length&&addr(c,r[0]));
    if(r.length===1)return r[0];valid(uint(r[1]));return {address:r[0],value:r[1]}
  });
  distinct(rows.map(raw));return {evidence:sha(bytes),rows}
}
function journal(x,j){
  const {p,result,planHash,resultHash}=x,policy=p.claim;
  version(j);fields(j,'janus planHash resultHash claims');check(hex(j.planHash)&&hex(j.resultHash));
  for(const r of array(j.claims,true)){
    fields(r,'phase subject address at evidence');
    check(id(r.phase)&&addr(p.chain,r.subject)&&addr(policy.chain,r.address)&&uint(r.at)&&hex(r.evidence))
  }
  check(j.planHash===planHash&&j.resultHash===resultHash,'E_LINK');
  distinct(j.claims.map(r=>key(r.phase,r.subject)));distinct(j.claims.map(r=>r.evidence));
  const unmatched=new Map(result.allocations.map(r=>[key(r.phase,r.recipient),r]));let last=num(policy.opens);
  const routes=j.claims.map(r=>{
    const k=key(r.phase,r.subject),v=unmatched.get(k);
    check(v&&num(r.at)>=last&&num(r.at)<num(policy.until),'E_CLAIM');last=num(r.at);unmatched.delete(k);
    return {...r,amount:v.amount}
  });
  return {janus,planHash,resultHash,journalHash:hash(j),routes,unclaimed:[...unmatched.values()]}
}

function envelope(b){
  version(b);fields(b,'janus id source inventory evidence plans','opening supersedes closing releases');
  check(id(b.id)&&text(b.source)&&own(b,'supersedes')===own(b,'closing'));
  if(own(b,'opening')){fields(b.opening,'at index');check(uint(b.opening.at)&&uint(b.opening.index))}
  if(own(b,'closing'))check(hex(b.supersedes)&&array(b.closing,true).every(hex));
  check(array(b.evidence,true).every(object)&&array(b.plans).every(object));
  if(own(b,'releases'))for(const r of array(b.releases)){
    fields(r,'planHash phase recipient amount evidence');check(hex(r.planHash)&&id(r.phase)&&anyAddr(r.recipient)&&positive(r.amount)&&hex(r.evidence))
  }
  for(const s of array(b.inventory)){
    fields(s,'chain unit capacity committed');unitShape(s.unit);
    check((chain(s.chain)||decimal(s.chain)&&s.chain!=='0')&&decimal(s.capacity)&&decimal(s.committed))
  }
  for(const s of b.inventory)check(chain(s.chain)&&compatible(s.chain,s.unit)&&uint(s.capacity,limit(s.unit))&&uint(s.committed,num(s.capacity)),'E_STOCK');
  distinct(b.inventory.map(s=>assetKey(s.chain,s.unit)))
}
function dependencyOrder(all,charged,replacement){
  const link=b=>check(b,'E_LINK'),lookup=new Map(all.map(x=>[x.planHash,x]));
  for(const x of all){
    x.pending=0;x.users=[];x.lastDependency=-1
  }
  for(const x of all)for(const r of recs(x.p)){
    const y=lookup.get(r.result.planHash);
    link(y&&equal(y.result,r.result)&&(!r.expectedUnit||equal(r.expectedUnit,y.p.unit)));
    if(x.evidence&&y.evidence)link(y.index<x.index);
    y.users.push(x);x.pending++
  }
  const queue=all.filter(x=>!x.pending);
  for(const x of queue){
    if(!x.evidence)link(x.lastDependency<x.index);
    const last=x.evidence?x.lastDependency:x.index;
    for(const user of x.users){
      user.lastDependency=Math.max(user.lastDependency,last);
      if(!--user.pending)queue.push(user)
    }
  }
  link(queue.length===all.length);
  const reached=new Set(all.filter(x=>!x.evidence));
  if(replacement)for(const x of charged)reached.add(x);
  for(const x of reached)for(const t of recs(x.p))reached.add(lookup.get(t.result.planHash));
  link(reached.size===all.length)
}
function graphCheck(all){
  const times=bindings(all.map(x=>x.p));decisions(all,times)
}
function book(b){
  envelope(b);
  const family=new Map(),stock=new Map(),attribution=new Map(),debits=new Map();
  function compatibleFamily({chain,unit:u}){
    let k,v;
    if(u.contract){k=key(chain,u.contract);v=u.kind}
    else if(u.kind==='nft6529'){k=key(chain,u.workId,u.classIndex);v=u.serial==='0'}
    else return;
    check(setdefault(family,k,()=>v)===v,'E_ASSET')
  }
  for(const s of b.inventory){compatibleFamily(s);stock.set(assetKey(s.chain,s.unit),s)}
  function replay(plans,evidence){
    return plans.map((p,index)=>{
      try{return Object.assign(execute(p),{index,evidence})}
      catch(e){if(e instanceof Reject)throw new Reject('E_PLAN');throw e}
    })
  }
  const evidence=replay(b.evidence,true),active=replay(b.plans,false),all=evidence.concat(active);
  distinct(all.map(x=>x.planHash));
  const charged=evidence.filter(x=>stock.has(x.stock)&&x.spent>0n);
  dependencyOrder(all,charged,b.supersedes);graphCheck(all);
  const unlistedEvidence=[];
  for(const x of evidence){
    compatibleFamily(x.p);const row=stock.get(x.stock);
    if(row)check(equal(row.unit,x.p.unit),'E_ASSET');
    else if(x.spent)unlistedEvidence.push({planHash:x.planHash,awarded:String(x.spent)})
  }
  const committed=v=>check(v,'E_COMMITTED'),releases=new Map(),awards=new Map();
  for(const x of charged){
    committed(b.opening&&x.p.decision&&pos(x.p.decision,b.opening)<=0&&x.lastDependency<0);
    add(attribution,x.stock,x.spent);
    for(const a of x.result.allocations)awards.set(key(x.planHash,a.phase,a.recipient),{a,x})
  }
  for(const r of b.releases??[]){
    const k=key(r.planHash,r.phase,r.recipient),award=awards.get(k);
    committed(award&&!releases.has(k)&&num(r.amount)<=num(award.a.amount));
    releases.set(k,r);add(attribution,award.x.stock,-num(r.amount))
  }
  const openingEvidence=b.inventory.map(({chain,unit,committed:amount})=>{
    const a=attribution.get(assetKey(chain,unit))??0n;committed(a<=num(amount));
    return {chain,unit,committed:amount,attributed:String(a),unattributed:String(num(amount)-a)}
  });
  for(const x of active)committed(x.p.decision&&(!b.opening||pos(x.p.decision,b.opening)>0));
  const entries=active.map(x=>{
    compatibleFamily(x.p);const row=stock.get(x.stock);check(row,'E_UNLISTED');check(equal(row.unit,x.p.unit),'E_ASSET');
    add(debits,x.stock,x.spent);return {planHash:x.planHash,resultHash:x.resultHash,awarded:String(x.spent)}
  });
  const balances=b.inventory.map(s=>{
    const a=debits.get(assetKey(s.chain,s.unit))??0n,left=num(s.capacity)-num(s.committed)-a;
    check(left>=0n,'E_INVENTORY');return {...s,awarded:String(a),remaining:String(left)}
  });
  const bookHash=hash(b),receipt={janus,bookHash,entries,balances};
  return {b,bookHash,receipt,all,evidence,active,charged,unlistedEvidence,openingEvidence,releases}
}
const prefix=(a,b)=>a.length<=b.length&&a.every((v,i)=>equal(v,b[i]));
function extend(old,next){
  const {plans:p,evidence:e,...r}=old.b,{plans:q,evidence:f,...s}=next.b;
  check(equal(r,s)&&p.length<q.length&&prefix(p,q)&&prefix(e,f)&&next.charged.every(x=>x.index<e.length),'E_PREFIX');
  return next.receipt
}
function prefixJournal(b,j,i){
  const claims=j.claims.filter(r=>num(r.at)<=num(b.opening.at));
  check(hash({...j,claims})===b.closing[i],'E_CLOSING')
}
const claimable=x=>Boolean(x.p.claim);
function carry(y,x,path){
  const {b,bookHash,releases}=y,list=y.charged.filter(claimable),i=list.findIndex(a=>a.planHash===x.planHash);
  check(b.supersedes&&b.opening&&i>=0,'E_REF');
  const j=doc(path),receipt=journal(x,j);
  check(list.length===b.closing.length,'E_CLOSING');prefixJournal(b,j,i);
  for(const r of receipt.routes)check(!releases.has(key(x.planHash,r.phase,r.subject)),'E_RELEASED');
  const outstanding=receipt.unclaimed.map(r=>{
    const released=releases.get(key(x.planHash,r.phase,r.recipient))?.amount??'0',remaining=String(num(r.amount)-num(released));
    return {...r,released,remaining,blockedByRelease:released==='0'?'0':remaining}
  });
  return {janus,bookHash,receipt,outstanding}
}
function replace(old,next,paths){
  const a=old.b,b=next.b,previousHash=old.bookHash,bookHash=next.bookHash;
  check(b.supersedes===previousHash&&b.opening&&(!a.opening||pos(a.opening,b.opening)<0)&&a.inventory.length===b.inventory.length&&
    a.inventory.every((s,i)=>s.chain===b.inventory[i].chain&&equal(s.unit,b.inventory[i].unit)),'E_REPLACE');
  const prior=old.charged.concat(old.active.filter(x=>x.spent>0n)),claims=prior.filter(claimable);
  check(paths.length===claims.length&&b.closing.length===claims.length,'E_CLOSING');
  const routes=new Set(),journals=claims.map((x,i)=>{
    try{
      const j=doc(paths[i]),r=journal(x,j);
      check(r.journalHash===b.closing[i],'E_CLOSING');
      for(const row of r.routes){
        check(num(row.at)<=num(b.opening.at),'E_CLOSING');routes.add(key(x.planHash,row.phase,row.subject))
      }
      return j
    }catch(e){if(e instanceof Reject)throw new Reject('E_CLOSING');throw e}
  });
  if(a.supersedes){
    check(a.opening&&a.closing.length===old.charged.filter(claimable).length,'E_CLOSING');
    a.closing.forEach((_,i)=>prefixJournal(a,journals[i],i))
  }
  const capacities=a.inventory.map(({chain,unit,capacity},i)=>({chain,unit,capacityBefore:capacity,capacityAfter:b.inventory[i].capacity}));
  const ids=next.charged.map(x=>x.planHash),present=new Set(ids);
  const lineage=equal(ids,prior.map(x=>x.planHash)),reserves=old.openingEvidence.every((s,i)=>num(s.unattributed)<=num(next.openingEvidence[i].unattributed));
  const awards=[];
  for(const x of prior)for(const row of x.result.allocations){
    const {planHash}=x,k=key(planHash,row.phase,row.recipient),r=old.releases.get(k),s=next.releases.get(k);
    const before=r?.amount??'0',after=s?.amount??'0',routed=routes.has(k),diff=cmp(num(after),num(before));
    const state=!present.has(planHash)?'missing':routed&&(r||s)?'routedConflict':
      diff<0||diff===0&&r&&r.evidence!==s.evidence||diff>0&&r?.evidence===s.evidence?'revisionConflict':s?'released':'carried';
    const carried=state==='missing'?'0':String(num(row.amount)-num(after));
    const blockedByRelease=x.p.claim&&state==='released'?carried:'0';
    awards.push({planHash,...row,before,after,carried,routed,state,blockedByRelease})
  }
  const status=lineage&&reserves&&awards.every(r=>word(r.state,'carried released'))?'reconciled':'disagreement';
  return {janus,previousHash,bookHash,status,awards,capacities,lineage,reserves}
}
function sourceRows(all){
  const rows=[],seen=new Set();
  for(const {p,planHash} of all)if(!seen.has(planHash)){
    seen.add(planHash);for(const {id} of p.inputs)rows.push({planHash,id,status:unchecked})
  }
  return rows.sort((a,b)=>cmp(a.planHash,b.planHash)||cmp(a.id,b.id))
}
function graphDetails(all){
  const positions=new Map(),planWarnings=[];let edges=0,committed=0;
  for(const {p,planHash,warnings} of all){
    if(Object.keys(warnings).length)planWarnings.push({planHash,...warnings});
    if(p.decision){
      const {at,index}=p.decision;setdefault(positions,key(at,index),()=>({at,index,planHashes:[]})).planHashes.push(planHash)
    }
    for(const t of recs(p)){edges++;if(t.result.decision?.entered)committed++}
  }
  const sharedPositions=[...positions.values()].filter(a=>a.planHashes.length>1).sort(pos);
  for(const a of sharedPositions)a.planHashes.sort();
  planWarnings.sort((a,b)=>cmp(a.planHash,b.planHash));
  const entry=!edges?'none':!committed?'uncommitted':edges===committed?'committed':'partial';
  return {planWarnings,sharedPositions,entry}
}
function links(x,paths,report){
  if(report.ancestry)report.ancestry='incomplete';
  const pool=new Map();let limited=false;
  for(const path of paths){
    try{
      const v=doc(path);if(object(v)){const h=digest(v);if(h)pool.set(h,v)}
    }catch(e){
      if(e instanceof Stop){if(e.message==='limit')limited=true}
      else if(!(e instanceof Reject))throw e
    }
  }
  const reached=new Map(),visiting=new Set(),stack=[];
  function push(item){
    visiting.add(item.planHash);reached.set(item.planHash,item);
    stack.push({item,edges:recs(item.p),i:0})
  }
  push(x);
  while(stack.length){
    const f=stack.at(-1),planHash=f.item.planHash;
    if(f.i===f.edges.length){visiting.delete(planHash);stack.pop();continue}
    const t=f.edges[f.i++],parentHash=t.result.planHash;
    function fail(reason){
      report.failedLink={planHash,id:t.id,parentHash,reason};
      throw new Stop(reason==='missing'?'unavailable':'disagreement')
    }
    if(visiting.has(parentHash))fail('cycle');
    if(!pool.has(parentHash)){need(!limited,'limit');fail('missing')}
    let parent=reached.get(parentHash);
    if(!parent)try{parent=execute(pool.get(parentHash))}catch(e){if(e instanceof Reject)fail('rejected');throw e}
    if(!equal(t.result,parent.result))fail('result');
    if(t.expectedUnit&&!equal(t.expectedUnit,parent.p.unit))fail('unit');
    if(!reached.has(parentHash))push(parent)
  }
  const all=[...reached.values()],parentHashes=all.slice(1).map(y=>y.planHash).sort();
  const {entry,...details}=graphDetails(all);
  Object.assign(report,details,{parentHashes,parents:parentHashes.length,unused:paths.length-parentHashes.length,sources:sourceRows(all)});
  try{graphCheck(all)}catch(e){if(e instanceof Reject){report.error=e.message;throw new Stop('inconsistent')}throw e}
  if(report.ancestry)report.ancestry='verified';report.entry=entry
}

const verification={
  verify:'plan result','verify-book':'book receipt','verify-claims':'plan result journal receipt','verify-replacement':'previous book receipt'
};
function scope(name){
  const r={sources:[],authority:unchecked,settlement:unchecked};
  if(name!=='verify')r.concurrentAcceptance=unchecked;
  if(name==='verify-book'||name==='verify-replacement')r.supplyEvidence=unchecked;
  if(name==='verify-claims'||name==='verify-replacement'){r.authorization=unchecked;r.fulfillment=unchecked}
  return r
}
const option=s=>s.startsWith('--');
function options(name,args){
  need(args.every(str));
  const a=args.slice(1),docs=[],pins=new Map();let i=0,parents;
  while(i<a.length&&!option(a[i]))docs.push(a[i++]);
  while(i<a.length){
    const k=a[i++];
    if(k==='--links'){
      parents=a.slice(i);need(name==='verify'&&!parents.some(option));break
    }
    need(verification[name].split(' ').some(s=>'--'+s+'-hash'===k)&&!pins.has(k)&&i<a.length&&!option(a[i]));
    pins.set(k,a[i++])
  }
  need(name==='verify'?(docs.length===2||docs.length===1&&parents!==undefined):name==='verify-book'?docs.length===2:name==='verify-claims'?docs.length===3:docs.length>=3);
  return {docs,parents,pin:k=>pins.get('--'+k+'-hash')}
}
function verify(name,args,r){
  const {docs,parents,pin}=options(name,args);
  const plan=name==='verify',claims=name==='verify-claims',replacement=name==='verify-replacement';
  const publication=docs[plan||name==='verify-book'?1:2];
  let expected,x,y;
  try{
    if(plan||claims){
      x=execute(doc(docs[0],pin('plan')));
      Object.assign(r,{planHash:x.planHash,resultHash:x.resultHash,sources:sourceRows([x])});
      if(recs(x.p).length)r.ancestry=unchecked;
      if(plan){Object.assign(r,x.warnings);expected=x.result}
      else {
        if(pin('result')!==undefined)need(pin('result')===x.resultHash,'integrity');
        check(x.p.claim,'E_REF');expected=journal(x,doc(docs[1],pin('journal')));
        Object.assign(r,{journalHash:expected.journalHash,receiptHash:hash(expected)})
      }
    }else if(replacement){
      y=book(doc(docs[1],pin('book')));const old=book(doc(docs[0],pin('previous')));
      expected=replace(old,y,docs.slice(3));
      Object.assign(r,{bookHash:y.bookHash,previousHash:old.bookHash,receiptHash:hash(expected),sources:sourceRows(old.all.concat(y.all))})
    }else{
      y=book(doc(docs[0],pin('book')));expected=y.receipt;
      Object.assign(r,{bookHash:y.bookHash,receiptHash:hash(expected),sources:sourceRows(y.all)})
    }
  }catch(e){
    if(!(e instanceof Reject))throw e;r.error=e.message;expected={error:r.error}
  }
  if(publication!==undefined){
    const actual=doc(publication,pin(plan?'result':'receipt'),true);
    r.comparison=equal(expected,actual)?'matched':'disagreement';
    if(r.comparison==='disagreement'){
      const h=digest(actual);if(h)r.suppliedHash=h
    }
  }
  need(!r.error,'rejected');
  need(r.comparison!=='disagreement'&&expected.status!=='disagreement','disagreement');
  if(parents){
    if(publication===undefined&&pin('result')!==undefined)need(pin('result')===x.resultHash,'integrity');
    links(x,parents,r)
  }
  if(name==='verify-book')Object.assign(r,graphDetails(y.all),{continuity:unchecked,unlistedEvidence:y.unlistedEvidence,openingEvidence:y.openingEvidence});
  return {ok:true,status:publication===undefined?'linked':'matched',...r}
}
function single(args){
  need(args.every(str)&&!args.some(option));
  const [name,a,b,c]=args,n=args.length-1;
  switch(name){
    case 'plan':need(n===1);return execute(doc(a)).result;
    case 'digest':need(n===1);return {digest:hash(doc(a))};
    case 'commit-seeds':need(n===1);return seeds(doc(a));
    case 'check-seeds':need(n===2||n===3);return seeds(doc(a),b,c);
    case 'book':need(n===1);return book(doc(a)).receipt;
    case 'extend':case 'replace':{
      need(name==='extend'?n===2:n>=2);
      const candidate=book(doc(b)),old=book(doc(a));
      return name==='extend'?extend(old,candidate):replace(old,candidate,args.slice(3))
    }
    case 'carry':need(n===3);return carry(book(doc(a)),execute(doc(b)),c);
    case 'csv':need(n===3);return csv(a,b,c);
    case 'check-csv':{
      need(n===3);const x=execute(doc(a)),t=x.defs.get(b);check(t?.snapshot?.kind==='csv','E_REF');
      const imported=csv(t.kind,t.snapshot.chain,c);
      check(imported.evidence===t.snapshot.evidence&&equal(imported.rows,t.rows),'E_EVIDENCE');
      return {...imported,planHash:x.planHash,id:b}
    }
    case 'claims':case 'extend-claims':{
      need(n===(name==='claims'?2:3));const x=execute(doc(a));check(x.p.claim,'E_REF');
      const j=doc(c??b),r=journal(x,j);
      if(c!==undefined){
        const old=doc(b);journal(x,old);
        check(old.claims.length<j.claims.length&&prefix(old.claims,j.claims),'E_PREFIX')
      }
      return r
    }
    default:throw new Stop('usage')
  }
}
const usage=()=>({ok:false,status:'usage'});
function command(args){
  if(!Array.isArray(args)||!str(args[0]))return usage();
  const name=args[0],r=own(verification,name)?scope(name):null;
  try{return r?verify(name,args,r):single(args)}
  catch(e){
    if(e instanceof Reject)return {error:e.message};
    if(e instanceof Stop)return {ok:false,status:e.message,...r};
    throw e
  }
}
function batchLine(line){
  let args;
  try{args=parse(line,true)}
  catch(e){
    if(e instanceof Reject)return usage();
    if(e instanceof Stop)return {ok:false,status:e.message};
    throw e
  }
  return command(args)
}
async function batch(){
  let parts=[];
  async function emit(line){
    if(!process.stdout.write(json(batchLine(line))+'\n'))await require('node:events').once(process.stdout,'drain')
  }
  for await(const chunk of process.stdin){
    let i=0,j;
    while((j=chunk.indexOf(10,i))!==-1){
      parts.push(chunk.subarray(i,j));await emit(Buffer.concat(parts));parts=[];i=j+1
    }
    if(i<chunk.length)parts.push(chunk.subarray(i))
  }
  if(parts.length)await emit(Buffer.concat(parts))
}
module.exports={command,batchLine};
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='batch')batch().catch(e=>{console.error(e);process.exitCode=2});
  else {
    const response=command(args);console.log(json(response));
    if(response.ok===false||response.error||response.status==='disagreement')process.exitCode=1
  }
}
