'use strict';
// Janus WD17 offline executor and verifier. No network or external dependencies.
const fs = require('node:fs');
const crypto = require('node:crypto');
const VERSION = '2.0-wd17', MAX = (1n<<256n)-1n, U64 = (1n<<64n)-1n, U128 = (1n<<128n)-1n;
const cmp = (a,b) => a<b ? -1 : a>b ? 1 : 0;
const pos = (a,b) => cmp(BigInt(a.at),BigInt(b.at)) || cmp(BigInt(a.index??0),BigInt(b.index??0));
const min = (a,b) => a<b?a:b, max = (a,b) => a>b?a:b;
const sum = xs => xs.reduce((a,b)=>a+b,0n);
const plus = (m,k,v) => m.set(k,(m.get(k)??0n)+v);
const key = (...v) => v.join('|'); // components are typed ASCII atoms
const uniq = xs => [...new Set(xs)];
const sorted = xs => [...xs].sort();
const dict = (xs,k='address',v) => new Map(xs.map(x=>[x[k],v?x[v]:x]));
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const object = x => x!==null && typeof x==='object' && !Array.isArray(x);
const has = (x,k) => Object.hasOwn(x,k);
function canonical(x) {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (object(x)) return '{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',') + '}';
  return JSON.stringify(x);
}
const digest = x => hash(canonical(x));
const equal = (a,b) => canonical(a)===canonical(b);
const digestible = x => x!==null && typeof x!=='number' && (typeof x!=='object' || Object.values(x).every(digestible));
class Fault extends Error {}
function requireThat(ok,code='E_SCHEMA'){if(!ok) throw new Fault(code)}
const distinct = xs => requireThat(new Set(xs).size===xs.length,'E_DUPLICATE');
const errorCode = e => e instanceof Fault && e.message.startsWith('E_');
// Local operating limits are reported separately from WD17 validity.
const FILE_BYTES=32*1024*1024, JSON_VALUES=500000, STEP_KEYS=1000000;
const capacity=x=>requireThat(x,'limit');
function read(path){
  try {
    const stat=fs.statSync(path);
    requireThat(stat.isFile(),'unavailable');
    capacity(stat.size<=FILE_BYTES);
    const bytes=fs.readFileSync(path);
    capacity(bytes.length<=FILE_BYTES);
    return bytes;
  } catch(e) {
    if(e instanceof Fault)throw e;
    throw new Fault('unavailable');
  }
}
function decode(bytes,code){
  try {return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)}
  catch {throw new Fault(code)}
}
// Parse containers directly, delegating individual escaped strings to JSON.parse.
function parse(bytes){
  const s=decode(bytes,'E_JSON');
  let i=0,remaining=JSON_VALUES;
  const need = x => requireThat(x,'E_JSON');
  function ws(){while(i<s.length && /[ \r\n\t]/.test(s[i])) i++}
  function string(){
    const start=i;
    need(s[i++]==='"');
    while (i<s.length && s[i]!=='"') {if(s[i]==='\\') i++; i++}
    need(i<s.length);
    let value;
    try {value=JSON.parse(s.slice(start,++i))} catch {need(false)}
    need(!/[\ud800-\udfff]/u.test(value));
    return value;
  }
  const literal=/(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?)/y;
  function value(depth){
    capacity(--remaining>=0);
    ws();
    if(s[i]==='"') return string();
    if(s[i]!=='{' && s[i]!=='['){
      literal.lastIndex=i;
      const m=literal.exec(s);
      need(m); i=literal.lastIndex;
      return JSON.parse(m[0]);
    }
    need(depth<128);
    const obj=s[i++]==='{', close=obj?'}':']', out=obj?Object.create(null):[];
    ws();
    if(s[i]!==close) for(;;){
      if(obj){
        ws(); const k=string(); need(!has(out,k)); ws(); need(s[i++]===':');
        out[k]=value(depth+1);
      } else out.push(value(depth+1));
      ws();
      if(s[i]===close) break;
      need(s[i++]===',');
    }
    i++; return out;
  }
  const doc=value(0); ws(); need(i===s.length); return doc;
}
function load(path,pin,pub=false){
  const b=read(path);
  let x;
  try {x=parse(b)} catch(e){
    if(errorCode(e) && (pub || pin!==undefined)) throw new Fault('integrity');
    throw e;
  }
  if(pin!==undefined) requireThat(digestible(x) && digest(x)===pin,'integrity');
  return x;
}

// Schema predicates, applied before any shared namespace or data checks.
const str = x=>typeof x==='string', text = x=>str(x)&&x.length>0;
const pat = re=>x=>str(x)&&re.test(x);
const id=pat(/^[a-z][a-z0-9_-]{0,63}$/), hex=pat(/^[0-9a-f]{64}$/), zero='0'.repeat(64);
const wallet=pat(/^0x(?!0{40}$)[0-9a-f]{40}$/), principal=x=>hex(x)&&x!==zero;
const alias=x=>str(x)&&x.startsWith('x:')&&principal(x.slice(2));
const address=x=>wallet(x)||principal(x)||alias(x);
const decimal=pat(/^(?:0|[1-9]\d*)$/), positive=x=>decimal(x)&&x!=='0';
const uint=x=>decimal(x)&&x.length<=78&&BigInt(x)<=MAX;
const posInt=x=>uint(x)&&x!=='0', signed=x=>uint(x)||(str(x)&&x[0]==='-'&&posInt(x.slice(1)));
const upto=n=>x=>uint(x)&&BigInt(x)<=n;
const evm=posInt, native=pat(/^6529:[0-9a-f]{64}$/);
const external=x=>str(x)&&x.startsWith('external:')&&principal(x.slice(9));
const chain=x=>evm(x)||native(x)||external(x);
const domain=c=>native(c)?principal:external(c)?alias:wallet;
const one=(...vs)=>x=>vs.includes(x);
const bool=x=>typeof x==='boolean';
const arr=(test,empty=false)=>x=>Array.isArray(x)&&(empty||x.length>0)&&x.every(v=>test(v));
const rows=test=>arr(test,true);
const opt=test=>x=>x===undefined||test(x);
const shape=fields=>x=>object(x)&&Object.keys(x).every(k=>has(fields,k))&&Object.keys(fields).every(k=>fields[k](x[k]));
function version(x){requireThat(!object(x)||!has(x,'janus')||x.janus===VERSION,'E_VERSION')}
const isVersion=one(VERSION);
const evmAsset=one('native','erc20','erc721','erc1155');
const currency=one('native','erc20','coin6529');
const named=one('spot','right');
function unitShape(u){
  if(!object(u)||!str(u.kind)) return false;
  const fields={
    spot:{id},right:{id},native:{decimals:upto(255)},erc20:{contract:wallet,decimals:upto(255)},
    erc721:{contract:wallet,tokenId:decimal},erc1155:{contract:wallet,tokenId:decimal},
    coin6529:{assetId:hex,decimals:upto(255)},nft6529:{workId:hex,classIndex:positive,serial:decimal}
  };
  return has(fields,u.kind)&&shape({kind:text,...fields[u.kind]})(u);
}
function unitOk(u,c,n='0'){
  if(!unitShape(u)||!chain(c)||!uint(n)) return false;
  if(named(u.kind)) return true;
  if(evmAsset(u.kind)) return evm(c) && (u.tokenId===undefined||uint(u.tokenId)) && (u.kind!=='erc721'||BigInt(n)<=1n);
  if(!native(c)) return false;
  if(u.kind==='coin6529') return upto(18)(u.decimals)&&upto(U128)(n);
  return upto(255)(u.classIndex)&&upto(U64)(u.serial)&&upto(u.serial==='0'?U64:1n)(n);
}
const assetKey=(c,u)=>key(c,u.kind,named(u.kind)?u.id:undefined,u.contract,u.tokenId,u.assetId,u.workId,u.classIndex,u.serial);
const stockKey=x=>assetKey(x.chain,x.unit);
const unitOf=t=>t.kind==='coin6529'?t:t.asset;
const coinKey=t=>assetKey((t.state??t.snapshot).chain,unitOf(t));
const delivery=c=>rows(shape({subject:domain(c),wallet}));
const position={at:uint,index:uint};
function resultShape(r){
  if(!object(r)||!chain(r.chain)) return false;
  const dest=domain(r.chain);
  return shape({
    janus:isVersion,chain,planHash:hex,
    allocations:rows(shape({phase:id,recipient:dest,amount:posInt})),
    grants:arr(shape({id,awarded:uint,unused:uint})),
    matches:opt(arr(shape({id,rows:rows(shape({group:id,recipient:address}))}))),
    decision:opt(shape({...position,entered:opt(rows(dest))})),
    ...(external(r.chain)?{}:{deliveries:opt(delivery(r.chain))})
  })(r);
}
const block=shape({chain:evm,number:uint,hash:pat(/^0x[0-9a-f]{64}$/),blockTime:opt(uint)});
const declaration=shape({kind:one('sso','csv','register'),chain,at:uint,evidence:hex});
const state=shape({chain:native,height:upto(U64),root:hex,at:one('finalized'),rules:text,blockTime:opt(uint)});
const isCoin=one('balances','coin6529'), isHolding=one('holdings','nft6529');
const tableKind=one('set','list','scores','groups','balances','holdings','coin6529','nft6529','metric6529');
function inputShape(t,c){
  requireThat(object(t)&&id(t.id)&&text(t.kind));
  const dest=domain(c), k=t.kind;
  const base={id,kind:text,source:text,method:text};
  if(k==='record'){
    requireThat(shape({...base,at:uint,index:opt(uint),bindings:opt(id),historicalGroups:opt(id),
      result:resultShape,resultHash:hex,expectedUnit:opt(u=>unitOk(u,t.result.chain))})(t));
    requireThat(!t.bindings||(t.index!==undefined&&!t.historicalGroups));
    return;
  }
  if(k==='bindings'||k==='history'){
    const cal=k==='bindings', sub=x=>x==='unbound'||dest(x);
    const change=shape({...position,...(cal?{subject:sub}:{value:uint})});
    const row=shape({address:cal||has(t,'bindings')?wallet:dest,
      ...(cal?{openingSubject:sub}:{opening:uint}),changes:rows(change)});
    requireThat(shape({...base,start:uint,end:uint,rows:rows(row),...(cal?
      {network:x=>evm(x)||native(x),evidence:hex}:
      {network:opt(chain),bindings:opt(id),asset:opt(u=>evm(t.network)&&unitOk(u,t.network)&&evmAsset(u.kind))})})(t));
    requireThat(BigInt(t.start)<BigInt(t.end));
    for(const r of t.rows){
      let prev;
      for(const e of r.changes){
        requireThat(BigInt(t.start)<=BigInt(e.at)&&BigInt(e.at)<BigInt(t.end)&&(!prev||pos(prev,e)<0));
        prev=e;
      }
      if(t.asset?.kind==='erc721') requireThat(upto(1)(r.opening)&&r.changes.every(e=>upto(1)(e.value)));
    }
    return;
  }
  requireThat(tableKind(k));
  const f={...base};
  const local=k.endsWith('6529'), rawWallet=local&&k!=='metric6529';
  if(local) {requireThat(state(t.state)); f.state=state}
  else {
    const asset=isCoin(k)||isHolding(k);
    if(asset||has(t,'snapshot')){
      if(!asset&&k!=='groups'&&declaration(t.snapshot)){
        requireThat(t.snapshot.kind!=='sso'||external(t.snapshot.chain));
        f.snapshot=declaration;
      }else {requireThat(block(t.snapshot));f.snapshot=block}
    }
    if(k!=='scores'&&k!=='groups'&&!t.snapshot?.kind) f.method=opt(text);
  }
  const src=(local?t.state:t.snapshot)?.chain??c;
  const raw=rawWallet?wallet:domain(src);
  if(k==='groups') requireThat(src===c);
  if(src!==c||rawWallet) f.mapping=rows(shape({address:raw,recipient:dest}));
  if(isCoin(k)) f.walletMin=opt(uint);
  let row=raw;
  switch(k){
    case 'groups': row=shape({address:dest,representative:dest});break;
    case 'scores':row=shape({address:raw,value:uint});break;
    case 'balances':
      f.asset=u=>unitOk(u,src)&&currency(u.kind);
      row=shape({address:raw,value:posInt});break;
    case 'holdings':
      f.asset=shape({kind:one('erc721','erc1155'),contract:wallet});
      row=shape({address:raw,tokenId:uint,quantity:t.asset?.kind==='erc721'?one('1'):posInt});break;
    case 'coin6529':
      f.assetId=hex; f.decimals=upto(18);
      row=shape({address:wallet,value:x=>positive(x)&&upto(U128)(x)});break;
    case 'nft6529':
      f.workId=hex;f.classIndex=x=>positive(x)&&upto(255)(x);
      row=shape({address:wallet,serial:upto(U64),quantity:x=>positive(x)&&upto(U64)(x)});break;
    case 'metric6529':{
      f.metric=one('tdh','level','nic','rep','category-rep');
      if(t.metric==='tdh'||t.metric==='level') f.tdhDay=x=>x==='none'||upto(4294967295)(x);
      if(t.metric==='category-rep') f.category=x=>principal(x)&&x!=='f'.repeat(64);
      const value=t.metric==='tdh'?upto(t.tdhDay==='none'?0:U128):t.metric==='level'?upto(65535):
        x=>signed(x)&&BigInt(x)>=-(1n<<127n)&&BigInt(x)<(1n<<127n);
      row=shape({address:principal,value});break;
    }
  }
  requireThat(shape({...f,rows:rows(row)})(t));
  if(k==='nft6529') requireThat(t.rows.every(r=>r.serial==='0')||t.rows.every(r=>r.serial!=='0'&&r.quantity==='1'));
}


const numericOp=one('calc','breadth','portfolio','time','measure','participation','account');
const award=one('grant','split');
function stepShape(s){
  requireThat(object(s)&&text(s.op));
  const f={id,op:text};
  if(!one('breadth','portfolio','union','intersect','time','match')(s.op)) f.from=id;
  switch(s.op){
    case 'measure':
      f.metric=one('copies','distinct','sets');
      if(s.metric==='sets'||has(s,'tokenIds')){
        f.tokenIds=arr(uint);
        if(s.metric!=='sets') f.requireAll=opt(bool);
      }break;
    case 'portfolio': f.policy=text; // falls through
    case 'union':case 'intersect':case 'breadth': f.sources=arr(id);break;
    case 'exclude': f.remove=arr(id); break;
    case 'filter': Object.assign(f,{input:id,min:signed,max:opt(x=>signed(x)&&BigInt(x)>=BigInt(s.min))});break;
    case 'rank': f.by=arr(shape({input:id,direction:one('asc','desc')})); f.tieSeed=opt(hex);break;
    case 'draw':case 'take':
      if(s.op==='draw'){f.seed=hex;f.weights=opt(id)}
      if(has(s,'count')) f.count=uint;
      else if(s.op==='take'&&has(s,'remaining')) f.remaining=one(true);
      else f.bps=upto(10000);
      break;
    case 'split':case 'grant':
      f.phase=id;f.cap=uint;
      if(s.op==='split') f.weights=id;
      else {if(has(s,'amount')) f.amount=posInt; else f.quantities=id;f.rounds=opt(bool)}
      break;
    case 'calc':{
      f.fn=one('add','sub','mul','div','min','max','sqrt','clamp','percentile');
      const n=one('sub','div')(s.fn)?2:one('sqrt','percentile')(s.fn)?1:s.fn==='clamp'?3:0;
      const args=arr(a=>shape({constant:signed})(a)||shape({input:id,missing:opt(one('zero'))})(a));
      f.args=a=>args(a)&&(!n||a.length===n); break;
    }
    case 'time':
      f.history=id;f.metric=one('min','max','average','duration','continuous');
      if(one('duration','continuous')(s.metric)) f.threshold=posInt;
      break;
    case 'participation': f.records=arr(id);f.metric=one('entries','wins','losses');break;
    case 'match': f.groups=arr(shape({input:id,seats:uint}));break;
    case 'account': f.metric=one('awarded','room','remaining');break;
    default:throw new Fault('E_SCHEMA');
  }
  requireThat(shape(f)(s));
}
function validPosition(p,d){
  return p.inputs.every(t=>{
    if(t.kind==='record')return pos(t,d)<0;
    const bound=t.kind==='history'?t.end:t.snapshot?.at??t.snapshot?.blockTime??t.state?.blockTime;
    return bound===undefined||BigInt(d.at)>=BigInt(bound);
  })&&(!p.claim||BigInt(d.at)<=BigInt(p.claim.opens));
}
function planShape(p){
  version(p);
  requireThat(shape({janus:isVersion,id,chain,unit:unitShape,perRecipient:opt(uint),budget:opt(uint),
    delivery:opt(delivery(p?.chain)),inputs:arr(object),groups:opt(id),successor:opt(id),steps:arr(object),
    decision:opt(shape({...position,population:opt(id)})),
    claim:opt(shape({chain,opens:uint,until:posInt,method:text}))
  })(p));
  requireThat(unitOk(p.unit,p.chain,p.budget)&&(p.unit.kind==='spot'||has(p,'budget')));
  requireThat(!p.delivery||(!external(p.chain)&&!p.claim));
  for(const t of p.inputs) inputShape(t,p.chain);
  for(const s of p.steps) stepShape(s);
  if(p.decision)requireThat(validPosition(p,p.decision));
  if(p.claim){
    const o=BigInt(p.claim.opens);
    requireThat(named(p.unit.kind)&&o<BigInt(p.claim.until));
    for(const t of p.inputs){
      const bound=t.kind==='history'?t.end:t.at??t.snapshot?.at??t.snapshot?.blockTime??t.state?.blockTime;
      if(bound!==undefined) requireThat(o>=BigInt(bound));
    }
  }
}
const rawAddress=r=>str(r)?r:r.address;
function rawKey(t,r){
  if(t.kind==='nft6529')return r.serial==='0'?r.address:r.serial;
  if(t.kind==='holdings')return t.asset.kind==='erc721'?r.tokenId:key(r.address,r.tokenId);
  return rawAddress(r);
}
function references(p,tables){
  requireThat(new Set([...p.inputs,...p.steps].map(t=>t.id)).size===p.inputs.length+p.steps.length,'E_ID');
  const ref=x=>requireThat(x,'E_REF');
  const types=new Map();
  const seq=i=>ref(one('seq','num')(types.get(i)));
  const num=i=>ref(types.get(i)==='num');
  for(const i of [p.groups,p.successor]) if(i) ref(tables.get(i)?.kind==='groups');
  for(const t of p.inputs){
    if(t.bindings)ref(tables.get(t.bindings)?.kind==='bindings');
    if(t.historicalGroups)ref(tables.get(t.historicalGroups)?.kind==='groups');
    if(one('set','list')(t.kind))types.set(t.id,'seq');
    if(one('balances','scores','coin6529','metric6529','record')(t.kind))types.set(t.id,'num');
  }
  ref(p.steps.some(s=>award(s.op)));
  for(const s of p.steps){
    if(s.op==='measure')ref(isHolding(tables.get(s.from)?.kind));
    else if(s.from)seq(s.from);
    if(s.op==='portfolio')for(const i of s.sources)ref(isCoin(tables.get(i)?.kind));
    else for(const i of s.sources??s.remove??[])seq(i);
    for(const i of [s.input,s.weights,s.quantities])if(i)num(i);
    for(const a of s.by??s.args??[])if(a.input)num(a.input);
    for(const g of s.groups??[])seq(g.input);
    for(const i of s.records??[])ref(tables.get(i)?.kind==='record');
    if(s.history)ref(tables.get(s.history)?.kind==='history');
    if(s.op==='split')ref(currency(p.unit.kind));
    if(s.remaining||s.metric==='remaining')ref(has(p,'budget'));
    if(s.metric==='room')ref(has(p,'perRecipient'));
    types.set(s.id,numericOp(s.op)?'num':'seq');
  }
  if(p.decision?.population)seq(p.decision.population);
  for(const t of p.inputs){
    if(t.rows)distinct(t.rows.map(r=>rawKey(t,r)));
    if(t.mapping)distinct(t.mapping.map(rawAddress));
  }
  if(p.delivery)distinct(p.delivery.map(r=>r.subject));
  for(const s of p.steps){
    if(s.tokenIds)distinct(s.tokenIds);
    if(s.groups)distinct(s.groups.map(g=>g.input));
    if(one('breadth','portfolio')(s.op))distinct(s.sources);
  }
  for(const t of p.inputs)if(t.mapping)
    requireThat(equal(sorted(uniq(t.rows.map(rawAddress))),sorted(t.mapping.map(rawAddress))),'E_MAP');
}
const records=p=>p.inputs.filter(t=>t.kind==='record');
const winners=r=>uniq(r.allocations.map(a=>a.recipient));
const entrants=r=>r.decision?.entered??winners(r);
function resolve(calendar,address,t){
  const row=calendar.get(address);
  if(!row)return;
  let sub=row.openingSubject;
  for(const e of row.changes){if(pos(e,t)>0)break;sub=e.subject}
  return sub;
}
function timelines(p,tables){
  const check=b=>requireThat(b,'E_TIMELINE');
  const byNet=new Set(), calendars=new Map(), attribution=new Map();
  for(const t of p.inputs)if(t.kind==='bindings'){
    check(!byNet.has(t.network));byNet.add(t.network);
    calendars.set(t.id,dict(t.rows));
  }
  for(const t of p.inputs){
    const b=tables.get(t.bindings),cal=calendars.get(t.bindings);
    if(t.kind==='history'){
      check(!t.network||t.network===(b?.network??p.chain));
      if(b) check(BigInt(t.start)>=BigInt(b.start)&&BigInt(t.end)<=BigInt(b.end)&&t.rows.every(r=>cal.has(r.address)));
    }
    if(t.kind!=='record')continue;
    if(b)check(evm(b.network)&&b.network===t.result.chain&&BigInt(t.at)>=BigInt(b.start)&&BigInt(t.at)<BigInt(b.end));
    const hist=dict(tables.get(t.historicalGroups)?.rows??[],'address','representative');
    const map=new Map();
    for(const a of entrants(t.result)){
      const sub=cal?resolve(cal,a,t):hist.get(a)??a;
      check(sub&&sub!=='unbound');map.set(a,sub);
    }
    attribution.set(t.id,map);
  }
  return {calendars,attribution};
}

// Compare effective histories immediately before and throughout the intersection.
function sameInterval(a,b){
  const lo=max(a.start,b.start),hi=min(a.end,b.end);
  if(lo>=hi)return true;
  function clip(r){
    let prev=r.value;
    const changes=[];
    for(const e of r.changes){
      const at=BigInt(e.at);
      if(at>=hi)break;
      if(e.v!==prev&&at>=lo)changes.push([e.at,e.index,e.v]);
      prev=e.v;
    }
    return [before(r,lo),changes];
  }
  return equal(clip(a),clip(b));
}
function before(r,start){
  let v=r.value;
  for(const e of r.changes){if(BigInt(e.at)>=start)break;v=e.v}
  return v;
}
function checkOwnership(list){
  const events=[];
  for(const r of list){
    events.push({at:String(r.start),index:-1,add:true,r,v:r.value},{at:String(r.end),index:-1,r,v:'0'});
    for(const e of r.changes)events.push({...e,r});
  }
  events.sort(pos);
  const owners=new Map();
  for(let i=0;i<events.length;i++){
    const {r,v}=events[i];
    if(r.current==='1')plus(owners,r.address,-1n);
    if(!owners.get(r.address))owners.delete(r.address);
    r.current=v;
    if(v==='1')plus(owners,r.address,1n);
    if(i===events.length-1||pos(events[i],events[i+1]))requireThat(owners.size<=1,'E_BINDING');
  }
}
function bindings(plans){
  const facts=new Map(), intervals=new Map(), ownership=new Map(),observed=[];
  const check=b=>requireThat(b,'E_BINDING');
  function fact(k,v){if(facts.has(k))check(facts.get(k)===v);else facts.set(k,v)}
  function scale(c,u){if(currency(u.kind))fact(key('scale',assetKey(c,u)),u.decimals)}
  for(const p of plans){
    scale(p.chain,p.unit);
    for(const t of p.inputs){
      if(t.kind==='bindings'||t.kind==='history'&&t.asset){
        const cal=t.kind==='bindings';
        if(!cal)scale(t.network,t.asset);
        const group=cal?key('calendar',p.chain,t.network):assetKey(t.network,t.asset);
        for(const row of t.rows){
          const k=key(group,row.address);
          const r={address:row.address,start:BigInt(t.start),end:BigInt(t.end),value:row.openingSubject??row.opening,
            changes:row.changes.map(e=>({at:e.at,index:e.index,v:e.subject??e.value}))};
          if(!intervals.has(k))intervals.set(k,[]);
          for(const prior of intervals.get(k))check(sameInterval(prior,r));
          intervals.get(k).push(r);
          if(t.asset?.kind==='erc721'){
            if(!ownership.has(group))ownership.set(group,[]);
            ownership.get(group).push(r);
          }
        }
      }
      const v=t.state??t.snapshot;
      if(!v)continue;
      let view;
      if(v.kind){
        view=key('declaration',v.chain,v.at);
        if(v.kind==='csv')fact(key('csv',v.evidence,t.kind,v.chain),canonical(t.rows));
      }else{
        view=key('height',v.chain,v.height??v.number);
        fact(key(view,'root'),v.hash??v.root);
        if(v.blockTime!==undefined)fact(key(view,'time'),v.blockTime);
        observed.push([p,view]);
      }
      for(const m of t.mapping??[])fact(key(view,'map',p.chain,m.address),m.recipient);
      if(isCoin(t.kind)){
        scale(v.chain,unitOf(t));
        for(const r of t.rows)fact(key(view,coinKey(t),r.address),r.value);
      }
      if(t.kind==='holdings')for(const r of t.rows)
        fact(key(view,t.asset.kind,t.asset.contract,rawKey(t,r)),t.asset.kind==='erc721'?r.address:r.quantity);
      if(t.kind==='nft6529'){
        const nft=key(view,'nft',t.workId,t.classIndex);
        for(const r of t.rows){
          fact(nft,r.serial==='0');
          fact(key(nft,rawKey(t,r)),r.serial==='0'?r.quantity:r.address);
        }
      }
      if(t.kind==='metric6529'){
        if(t.tdhDay)fact(key(view,'day'),t.tdhDay);
        for(const r of t.rows)fact(key(view,t.metric,t.category,r.address),r.value);
      }
    }
  }
  for(const [p,v] of observed){
    const at=facts.get(key(v,'time'));
    if(at!==undefined)for(const d of [p.decision?.at,p.claim?.opens])if(d!==undefined)check(BigInt(d)>=BigInt(at));
  }
  for(const list of ownership.values())checkOwnership(list);
}


// Validate embedded decisions before combining any historical subjects.
const allocCmp=(a,b)=>cmp(a.phase,b.phase)||cmp(a.recipient,b.recipient);
const total=r=>sum(r.allocations.map(a=>BigInt(a.amount)));
const ordered=(xs,compare)=>xs.every((x,i)=>i===0||compare(xs[i-1],x)<0);
const recordCheck=b=>requireThat(b,'E_RECORD');
function validateRecord(t,c){
  const r=t.result, amounts=total(r), win=sorted(winners(r));
  recordCheck((t.bindings||r.chain===c)&&t.resultHash===digest(r));
  recordCheck(ordered(r.allocations,allocCmp)&&amounts<=MAX&&amounts===sum(r.grants.map(g=>BigInt(g.awarded))));
  recordCheck(r.grants.every(g=>BigInt(g.awarded)+BigInt(g.unused)<=MAX));
  const stepIds=[...r.grants,...r.matches??[]].map(g=>g.id);
  recordCheck(uniq(stepIds).length===stepIds.length);
  if(r.deliveries)recordCheck(equal(win,r.deliveries.map(d=>d.subject)));
  for(const m of r.matches??[]){
    const a=m.rows.map(row=>row.recipient);
    recordCheck(a.every(domain(r.chain))&&a.length===uniq(a).length);
  }
  if(r.decision){
    recordCheck(pos(t,r.decision)===0);
    const a=r.decision.entered;
    if(a){const entered=new Set(a);recordCheck(ordered(a,cmp)&&win.every(w=>entered.has(w)))}
  }
}
function decisions(contexts,graph=false){
  const facts=new Map(), index=dict(contexts,'planHash','p');
  function agree(k,v){if(facts.has(k))recordCheck(facts.get(k)===v);else facts.set(k,v)}
  for(const {p,attribution} of contexts)for(const t of records(p)){
    const h=t.result.planHash;
    agree(h,key(t.resultHash,t.at,t.index??'0'));
    for(const [a,sub] of attribution.get(t.id))agree(key(h,p.chain,a),sub);
    if(graph&&!index.get(h).decision)recordCheck(validPosition(index.get(h),t));
  }
}
function graphChecks(contexts){bindings(contexts.map(c=>c.p));decisions(contexts,true)}
const numeric=(values,seq=sorted(values.keys()))=>({values,seq});
function prepare(p){
  planShape(p);
  const tables=dict(p.inputs,'id');
  references(p,tables);
  const {calendars,attribution}=timelines(p,tables);
  bindings([p]);
  const groups=i=>dict(tables.get(i)?.rows??[],'address','representative');
  const group=groups(p.groups), successor=groups(p.successor);
  const current=new Set(), historical=new Set(), data=new Map();
  const ctx={p,tables,calendars,attribution,group,successor,current,historical,data,planHash:digest(p)};
  const groupCheck=b=>requireThat(b,'E_GROUP');
  for(const t of p.inputs){
    if(t.kind==='groups'){
      const sources=new Set(t.rows.map(rawAddress));
      groupCheck(t.rows.every(r=>!sources.has(r.representative)));
    }else if(t.kind==='bindings'){
      if(records(p).some(r=>r.bindings===t.id)&&!p.inputs.some(h=>h.kind==='history'&&h.bindings===t.id))continue;
      for(const r of t.rows) groupCheck(!group.has(r.openingSubject)&&r.changes.every(e=>!group.has(e.subject)));
    }else if(tableKind(t.kind)){
      const map=dict(t.mapping??[],'address','recipient');
      const ids=new Set(),values=new Map(),holdings=new Map();
      for(const r of t.rows){
        if(t.walletMin&&BigInt(r.value)<BigInt(t.walletMin))continue;
        const a=rawAddress(r),dest=map.get(a)??a,sub=group.get(dest)??dest;
        current.add(sub);
        if(t.kind==='metric6529')groupCheck(!ids.has(sub));
        ids.add(sub);
        if(isHolding(t.kind)){
          if(!holdings.has(sub))holdings.set(sub,new Map());
          plus(holdings.get(sub),r.tokenId??r.serial,BigInt(r.quantity));
        } else if(r.value!==undefined)plus(values,sub,BigInt(r.value));
      }
      data.set(t.id,{seq:t.kind==='list'?[...ids]:sorted(ids),values,holdings});
    }
  }
  for(const t of records(p))validateRecord(t,p.chain);
  decisions([ctx]);
  for(const t of records(p)){
    const map=attribution.get(t.id),values=new Map(),entry=new Set();
    const final=a=>successor.get(map.get(a))??map.get(a);
    for(const a of map.keys()){entry.add(final(a));historical.add(final(a))}
    for(const a of t.result.allocations)plus(values,final(a.recipient),BigInt(a.amount));
    data.set(t.id,{...numeric(values),entry});
  }
  for(const s of p.steps)if(s.op==='participation'){
    const rs=s.records.map(i=>tables.get(i));
    recordCheck(ordered(rs,pos)&&uniq(rs.map(t=>t.result.planHash)).length===rs.length);
    if(s.metric!=='wins')recordCheck(rs.every(t=>t.result.decision?.entered));
  }
  for(const s of p.steps)if(s.op==='portfolio')
    requireThat(uniq(s.sources.map(i=>coinKey(tables.get(i)))).length===s.sources.length,'E_PORTFOLIO');
  for(const d of data.values())checkRange(d.values);
  return ctx;
}
function checkRange(values){for(const n of values.values())requireThat(n<=MAX&&n>=-MAX,'E_OVERFLOW')}

// Time integration. Accumulate simultaneous deltas by subject first.
function measureTime(s,ctx){
  const t=ctx.tables.get(s.history), cal=ctx.calendars.get(t.bindings);
  const start=BigInt(t.start),end=BigInt(t.end),threshold=BigInt(s.threshold??0);
  const totals=new Map();
  function add(sub,e,delta){
    if(sub==='unbound')return;
    if(!totals.has(sub))totals.set(sub,{opening:0n,events:new Map()});
    const row=totals.get(sub);
    if(!e){row.opening+=delta;return}
    const k=key(e.at,e.index);
    if(!row.events.has(k))row.events.set(k,{at:e.at,index:e.index,delta:0n});
    row.events.get(k).delta+=delta;
  }
  for(const r of t.rows){
    let sub=ctx.group.get(r.address)??r.address,value=BigInt(r.opening);
    const events=r.changes.slice();
    if(cal){
      const timeline=cal.get(r.address);
      sub=timeline.openingSubject;
      for(const e of timeline.changes){
        if(BigInt(e.at)<start)sub=e.subject;
        else if(BigInt(e.at)<end)events.push(e);
      }
      events.sort(pos);
    }
    add(sub,null,value);
    for(let i=0;i<events.length;){
      const e=events[i];add(sub,e,-value);
      do{
        const x=events[i++];
        if(x.subject)sub=x.subject;else value=BigInt(x.value);
      }while(i<events.length&&!pos(e,events[i]));
      add(sub,e,value);
    }
  }
  const values=new Map();
  for(const [a,r] of totals){
    let v=r.opening,low=v,high=v,last=start,area=0n,duration=0n,continuous=0n;
    function advance(at){
      const dt=at-last;area+=v*dt;last=at;
      if(v>=threshold){duration+=dt;continuous+=dt}else continuous=0n;
    }
    for(const e of [...r.events.values()].sort(pos)){
      advance(BigInt(e.at));v+=e.delta;low=min(low,v);high=max(high,v);
    }
    advance(end);
    requireThat(high<=MAX,'E_OVERFLOW');
    values.set(a,{min:low,max:high,average:area/(end-start),duration,continuous}[s.metric]);
    ctx.current.add(a);
  }
  return numeric(values);
}
function sqrt(n){
  if(n<2n)return n;
  let a=n,b=(a+1n)/2n;
  while(b<a){a=b;b=(a+n/a)/2n}
  return a;
}
function calc(s,seq,data){
  capacity(seq.length*s.args.length<=4000000);
  const rows=seq.map(a=>s.args.map(arg=>{
    if(arg.constant!==undefined)return BigInt(arg.constant);
    const n=data.get(arg.input).values.get(a);
    requireThat(n!==undefined||arg.missing,'E_MISSING');return n??0n;
  }));
  const ranks=new Map();
  if(s.fn==='percentile'){
    const xs=rows.map(row=>row[0]).sort(cmp);
    for(let i=0,j;i<xs.length;i=j){
      j=i+1;while(j<xs.length&&xs[j]===xs[i])j++;
      ranks.set(xs[i],xs.length===1?10000n:5000n*BigInt(i+j-1)/BigInt(xs.length-1));
    }
  }
  function evaluate(ns){
    const [a,b,c]=ns;
    switch(s.fn){
      case 'add':return sum(ns);
      case 'sub':return a-b;
      case 'mul':{
        // A zero factor cancels all others. Nonzero integer factors cannot
        // decrease the magnitude once it exceeds the output range.
        if(ns.includes(0n))return 0n;
        let product=1n;
        for(const x of ns){
          product*=x;
          if(product>MAX||product< -MAX)return product;
        }
        return product;
      }
      case 'min':return ns.reduce(min);
      case 'max':return ns.reduce(max);
      case 'sqrt':requireThat(a>=0n,'E_DOMAIN');return sqrt(a);
      case 'clamp':requireThat(b<=c,'E_DOMAIN');return min(max(a,b),c);
      case 'div':requireThat(b>0n,'E_DOMAIN');return a/b-(a%b<0n?1n:0n);
      case 'percentile':return ranks.get(a);
    }
  }
  return numeric(new Map(rows.map((r,i)=>[seq[i],evaluate(r)])),seq);
}
function match(s,data){
  const seats=[], occupied=new Map();
  for(const g of s.groups){
    const members=data.get(g.input).seq;
    for(let i=0;i<members.length&&BigInt(i)<BigInt(g.seats);i++){
      const first={group:g.input},queue=[first],prev=new Map([[first,null]]);
      let found=false;
      for(let j=0;j<queue.length&&!found;j++){
        const seat=queue[j];
        for(const a of data.get(seat.group).seq){
          const other=occupied.get(a);
          if(other){
            if(!prev.has(other)){prev.set(other,seat);queue.push(other)}
          }else{
            let free=a;
            for(let cur=seat;cur;cur=prev.get(cur)){
              occupied.set(free,cur);[cur.recipient,free]=[free,cur.recipient];
            }
            found=true;break;
          }
        }
      }
      if(!found)break;
      seats.push(first);
    }
  }
  return {id:s.id,rows:seats};
}
// Binary indexed tree for a stable ascending population with deletions.
function draw(s,seq,k,weight){
  const xs=sorted(seq),n=xs.length,tree=Array(n+1).fill(0n),out=[];
  function add(i,x){for(i++;i<=n;i+=i&-i)tree[i]+=x}
  xs.forEach((a,i)=>add(i,weight(a)));
  let w=sum(xs.map(weight)),counter=0n;
  const range=MAX+1n;
  while(out.length<k){
    const x=BigInt('0x'+hash('janus:2:draw:'+s.seed+':'+s.id+':'+counter++));
    if(x>=range/w*w)continue;
    let target=x%w,idx=0;
    for(let bit=2**Math.floor(Math.log2(n));bit;bit=Math.floor(bit/2)){
      if(idx+bit<=n&&tree[idx+bit]<=target){idx+=bit;target-=tree[idx]}
    }
    const a=xs[idx];out.push(a);w-=weight(a);add(idx,-weight(a));
  }
  return out;
}
function rounds(seq,demand,cap){
  let lo=0n,hi=cap;
  while(lo<hi){
    const mid=(lo+hi+1n)/2n;
    if(sum(seq.map(a=>min(mid,demand.get(a))))<=cap)lo=mid;else hi=mid-1n;
  }
  const q=new Map(seq.map(a=>[a,min(lo,demand.get(a))]));
  let left=cap-sum([...q.values()]);
  for(const a of seq)if(left&&q.get(a)<demand.get(a)){plus(q,a,1n);left--}
  return q;
}
function split(seq,weight,cap,room){
  let active=seq, w=sum(active.map(weight));
  const q=new Map();
  if(room)while(active.length){
    const full=active.filter(a=>cap*weight(a)>=room(a)*w);
    if(!full.length)break;
    for(const a of full){q.set(a,room(a));w-=weight(a);cap-=room(a)}
    active=active.filter(a=>!q.has(a));
  }
  if(active.length){
    const rem=new Map();
    let left=cap;
    for(const a of active){
      const product=cap*weight(a);
      q.set(a,product/w);left-=product/w;rem.set(a,product%w);
    }
    const order=active.slice().sort((a,b)=>cmp(rem.get(b),rem.get(a))||cmp(a,b));
    for(let i=0;i<left;i++)plus(q,order[i],1n);
  }
  return q;
}


// Programmatic diagnostics stay separate from the wire result.
const stepErrors={
  E_MISSING:'A candidate has no required numeric value.',
  E_WEIGHT:'A candidate weight is zero or negative.',
  E_DOMAIN:'A calculation is undefined or an award request is negative.',
  E_OVERFLOW:'An amount, weight sum or calculated value is out of range.',
  E_CAP:'The exact grant exceeds its step cap.',
  E_BUDGET:'The total award exceeds the plan budget.',
  E_LIMIT:'The exact grant exceeds a recipient ceiling.'
};
function execute(p){
  const ctx=prepare(p),{data,tables,planHash}=ctx;
  const personal=new Map(), amounts=new Map(), grants=[],matches=[];
  const ceiling=has(p,'perRecipient')?BigInt(p.perRecipient):undefined,budget=BigInt(p.budget??MAX);
  const spent=a=>personal.get(a)??0n,room=ceiling===undefined?null:a=>ceiling-spent(a);
  let used=0n,keys=0;
  function step(s){
    const seq=data.get(s.from)?.seq;
    function numbers(i){
      const m=data.get(i).values;
      requireThat(seq.every(a=>m.has(a)),'E_MISSING');
      return a=>m.get(a);
    }
    function weights(){
      const get=s.weights?numbers(s.weights):()=>1n;
      requireThat(seq.every(a=>get(a)>0n),'E_WEIGHT');
      requireThat(sum(seq.map(get))<=MAX,'E_OVERFLOW');
      return get;
    }
    const getSeq=i=>data.get(i).seq;
    if(s.sources||s.remove){
      let expanded=0;
      for(const i of s.sources??s.remove)expanded+=getSeq(i).length;
      capacity(expanded<=4000000);
    }
    const count=()=>s.bps!==undefined?Number(BigInt(seq.length)*BigInt(s.bps)/10000n):
      Number(min(BigInt(seq.length),s.remaining?budget-used:BigInt(s.count)));
    const bySubject=fn=>numeric(new Map(seq.map(a=>[a,fn(a)])),seq);
    switch(s.op){
      case 'measure':{
        const ids=s.tokenIds&&new Set(s.tokenIds),out=new Map();
        for(const [a,h] of data.get(s.from).holdings){
          const ns=[...h].filter(([i])=>!ids||ids.has(i)).map(([,v])=>v);
          if(!ns.length||((s.requireAll||s.metric==='sets')&&ns.length!==ids.size))continue;
          out.set(a,s.metric==='sets'?ns.reduce(min):s.metric==='copies'?sum(ns):BigInt(ns.length));
        }
        return numeric(out);
      }
      case 'union':return {seq:uniq(s.sources.flatMap(getSeq))};
      case 'intersect':{
        const sets=s.sources.slice(1).map(i=>new Set(getSeq(i)));
        return {seq:getSeq(s.sources[0]).filter(a=>sets.every(x=>x.has(a)))};
      }
      case 'exclude':{
        const omit=new Set(s.remove.flatMap(getSeq));
        return {seq:seq.filter(a=>!omit.has(a))};
      }
      case 'filter':{
        const get=numbers(s.input);
        return {seq:seq.filter(a=>get(a)>=BigInt(s.min)&&get(a)<=BigInt(s.max??MAX))};
      }
      case 'rank':{
        const order=s.by.map(b=>[numbers(b.input),b.direction==='asc'?1:-1]);
        const tie=a=>hash('janus:2:tie:'+s.tieSeed+':'+s.id+':'+a);
        const ties=s.tieSeed&&new Map(seq.map(a=>[a,tie(a)]));
        return {seq:seq.slice().sort((a,b)=>{
          for(const [get,d] of order){const c=cmp(get(a),get(b));if(c)return c*d}
          return (ties&&cmp(ties.get(a),ties.get(b)))||cmp(a,b);
        })};
      }
      case 'take':return {seq:seq.slice(0,count())};
      case 'draw':return {seq:draw(s,seq,count(),weights())};
      case 'time':return measureTime(s,ctx);
      case 'calc':return calc(s,seq,data);
      case 'account':return bySubject(a=>s.metric==='remaining'?budget-used:s.metric==='room'?room(a):spent(a));
      case 'participation':return bySubject(a=>{
        let entries=0n,wins=0n,losses=0n;
        for(const i of s.records){
          const r=data.get(i);
          if(r.entry.has(a)){entries++;if(r.values.has(a)){wins++;losses=0n}else losses++}
        }
        return {entries,wins,losses}[s.metric];
      });
      case 'breadth': case 'portfolio':{
        const out=new Map(),portfolio=s.op==='portfolio';
        const scale=i=>BigInt(unitOf(tables.get(i)).decimals);
        const d=portfolio?s.sources.map(scale).reduce(max):0n;
        for(const i of s.sources){
          const m=data.get(i),factor=portfolio?10n**(d-scale(i)):1n;
          for(const a of m.seq)plus(out,a,portfolio?factor*m.values.get(a):1n);
        }
        return numeric(out);
      }
      case 'match':{
        const report=match(s,data);matches.push(report);
        return {seq:report.rows.map(r=>r.recipient)};
      }
      case 'grant':case 'split':{
        const cap=BigInt(s.cap);let q;
        if(s.op==='split')q=split(seq,weights(),cap,room);
        else{
          const request=s.quantities?numbers(s.quantities):()=>BigInt(s.amount);
          requireThat(seq.every(a=>request(a)>=0n),'E_DOMAIN');
          q=new Map(seq.map(a=>[a,s.rounds&&room?min(request(a),room(a)):request(a)]));
          if(s.rounds)q=rounds(seq,q,min(cap,budget-used));
        }
        const awarded=sum([...q.values()]);
        used+=awarded;
        requireThat(used<=MAX,'E_OVERFLOW');
        requireThat(awarded<=cap,'E_CAP');
        requireThat(used<=budget,'E_BUDGET');
        requireThat(!room||seq.every(a=>q.get(a)<=room(a)),'E_LIMIT');
        grants.push({id:s.id,awarded:String(awarded),unused:String(cap-awarded)});
        const got=seq.filter(a=>q.get(a)>0n);
        for(const a of got){plus(personal,a,q.get(a));plus(amounts,key(s.phase,a),q.get(a))}
        return {seq:got};
      }
    }
  }
  for(const [index,s] of p.steps.entries()){
    try {
      const d=step(s);
      keys+=d.seq.length;
      capacity(keys<=STEP_KEYS);
      if(d.values)checkRange(d.values);
      data.set(s.id,d);
    } catch(e) {
      if(errorCode(e))e.detail={step:s.id,pointer:'/steps/'+index,explanation:stepErrors[e.message]};
      throw e;
    }
  }
  const allocations=[...amounts].map(([k,n])=>{
    const [phase,recipient]=k.split('|');return {phase,recipient,amount:String(n)};
  }).sort(allocCmp);
  const result={janus:VERSION,chain:p.chain,planHash,allocations,grants};
  if(matches.length)result.matches=matches;
  const win=sorted(personal.keys());
  if(p.delivery){
    const map=dict(p.delivery,'subject');
    requireThat(win.every(a=>map.has(a)),'E_DELIVERY');
    result.deliveries=win.map(a=>map.get(a));
  }
  if(p.decision){
    const {at,index,population}=p.decision;result.decision={at,index};
    if(population){
      const roster=new Set(data.get(population).seq);
      recordCheck(win.every(a=>roster.has(a)));result.decision.entered=sorted(roster);
    }
  }
  return Object.assign(ctx,{result,resultHash:digest(result),debit:used});
}
function seeds(ctx,pin){
  const steps=[];
  const projection={...ctx.p,steps:ctx.p.steps.map(s=>{
    if(s.op!=='draw'&&!s.tieSeed)return s;
    steps.push(s.id);return {...s,[s.op==='draw'?'seed':'tieSeed']:zero};
  })};
  const commitment=digest(projection);
  requireThat(steps.length&&pin===commitment,'E_SEED');
  return {janus:VERSION,planHash:ctx.planHash,commitment,steps};
}

// CSV fields can only decode to addresses, Uints or exact header words.
// None can contain a quote, comma or newline, even after CSV unescaping.
function csv(kind,c,path){
  const check=x=>requireThat(x,'E_CSV');
  check(one('set','list','scores')(kind));check(chain(c));
  const b=read(path),s=decode(b,'E_CSV');
  // Bound the number of split fields even on malformed files.
  let separators=0;
  for(const ch of s)if(ch==='\n'||ch===',')capacity(++separators<=1000000);
  const lines=s.split(/\r?\n/);
  if(lines.at(-1)==='')lines.pop();
  const scores=kind==='scores',header=scores?['address','value']:['address'];
  const rows=[];
  check(lines.length);
  lines.forEach((line,i)=>{
    const fields=line.split(',').map(field=>/^"[^"]*"$/.test(field)?field.slice(1,-1):field);
    check(fields.length===header.length);
    if(!i){check(equal(fields,header));return}
    const [address,value]=fields;
    check(domain(c)(address)&&(!scores||uint(value)));
    rows.push(scores?{address,value}:address);
  });
  distinct(rows.map(rawAddress));
  return {evidence:hash(b),rows};
}
function checkCsv(ctx,id,path){
  const t=ctx.tables.get(id);
  requireThat(t?.snapshot?.kind==='csv','E_REF');
  const imported=csv(t.kind,t.snapshot.chain,path);
  requireThat(t.snapshot.evidence===imported.evidence&&equal(t.rows,imported.rows),'E_EVIDENCE');
  return {...imported,planHash:ctx.planHash,id};
}
const pair=a=>key(a.phase,a.recipient??a.subject);
const awardKey=(h,a)=>key(h,pair(a));
function journal(ctx,path,pin){
  const {p,result,planHash,resultHash}=ctx;
  requireThat(p.claim,'E_REF');
  const j=load(path,pin);version(j);
  const row=shape({phase:id,subject:domain(p.chain),address:domain(p.claim.chain),at:uint,evidence:hex});
  requireThat(shape({janus:isVersion,planHash:hex,resultHash:hex,claims:rows(row)})(j));
  requireThat(j.planHash===planHash&&j.resultHash===resultHash,'E_LINK');
  distinct(j.claims.map(pair));distinct(j.claims.map(r=>r.evidence));
  const left=new Map(result.allocations.map(a=>[pair(a),a]));
  let at=BigInt(p.claim.opens);
  const routes=j.claims.map(r=>{
    const a=left.get(pair(r));
    requireThat(a&&BigInt(r.at)>=at&&BigInt(r.at)<BigInt(p.claim.until),'E_CLAIM');
    at=BigInt(r.at);left.delete(pair(r));
    return {...r,amount:a.amount};
  });
  const receipt={janus:VERSION,planHash,resultHash,journalHash:digest(j),routes,unclaimed:[...left.values()]};
  return {j,receipt};
}
function extendClaims(ctx,oldPath,newPath){
  const next=journal(ctx,newPath),prev=journal(ctx,oldPath);
  const n=prev.j.claims.length;
  requireThat(next.j.claims.length>n&&equal(prev.j.claims,next.j.claims.slice(0,n)),'E_PREFIX');
  return next.receipt;
}


// Inventory replay. Validation stages intentionally complete a full pass at a time.
function envelope(b){
  version(b);
  const stock=shape({chain:x=>positive(x)||native(x)||external(x),unit:unitShape,capacity:decimal,committed:decimal});
  const release=shape({planHash:hex,phase:id,recipient:address,amount:posInt,evidence:hex});
  requireThat(shape({janus:isVersion,id,source:text,inventory:arr(stock),evidence:rows(object),plans:arr(object),
    opening:opt(shape(position)),releases:opt(arr(release)),supersedes:opt(hex),closing:opt(rows(hex))})(b));
  requireThat(has(b,'closing')===has(b,'supersedes'));
  for(const s of b.inventory)requireThat(unitOk(s.unit,s.chain,s.capacity)&&uint(s.committed)&&
    BigInt(s.committed)<=BigInt(s.capacity),'E_STOCK');
  distinct(b.inventory.map(stockKey));
}
function families(){
  const seen=new Map();
  return ({chain,unit:u})=>{
    let k,v;
    if(u.contract){k=key(chain,u.contract);v=u.kind}
    else if(u.kind==='nft6529'){k=key(chain,u.workId,u.classIndex);v=u.serial==='0'}
    else return;
    requireThat(!seen.has(k)||seen.get(k)===v,'E_ASSET');
    seen.set(k,v);
  };
}
function sameEdge(t,parent){
  if(!equal(t.result,parent.result))return 'result';
  if(t.expectedUnit&&!equal(t.expectedUnit,parent.p.unit))return 'unit';
}
function dependencies(all,active,charged,replacing){
  const link=x=>requireThat(x,'E_LINK');
  const nodes=dict(all,'planHash');
  const roots=replacing?[...active,...charged]:active;
  const visiting=new Set(),done=new Set();
  // Memoize the largest active index reachable through each evidence node.
  for(const root of roots){
    if(done.has(root))continue;
    const stack=[{node:root,i:0}];
    while(stack.length){
      const frame=stack.at(-1),node=frame.node;
      if(!frame.i){
        visiting.add(node);frame.edges=records(node.p);node.dep=-1;
      }
      if(frame.i===frame.edges.length){
        if(!node.evidence)link(node.dep<node.index);
        done.add(node);visiting.delete(node);stack.pop();continue;
      }
      const t=frame.edges[frame.i],parent=nodes.get(t.result.planHash);
      link(parent&&!visiting.has(parent)&&!sameEdge(t,parent));
      if(node.evidence&&parent.evidence)link(parent.index<node.index);
      if(!done.has(parent)){stack.push({node:parent,i:0});continue}
      node.dep=max(node.dep,parent.evidence?parent.dep:parent.index);
      frame.i++;
    }
  }
  link(done.size===all.length);
}
function book(b){
  envelope(b);
  const family=families();
  b.inventory.forEach(family);
  const stock=new Map(b.inventory.map(s=>[stockKey(s),s]));
  function replay(list,evidence){
    return list.map((p,index)=>{
      let ctx;
      try {ctx=execute(p)}catch(e){if(errorCode(e))throw new Fault('E_PLAN');throw e}
      return Object.assign(ctx,{index,evidence,k:stockKey(p)});
    });
  }
  const evidence=replay(b.evidence,true),active=replay(b.plans,false),all=[...evidence,...active];
  distinct(all.map(x=>x.planHash));
  const charged=evidence.filter(x=>x.debit&&stock.has(x.k));
  dependencies(all,active,charged,!!b.supersedes);
  graphChecks(all);
  for(const x of evidence){
    family(x.p);requireThat(!stock.has(x.k)||equal(stock.get(x.k).unit,x.p.unit),'E_ASSET');
  }
  const commit=x=>requireThat(x,'E_COMMITTED');
  const attributed=new Map(),awards=new Map(),releases=new Map();
  for(const x of charged){
    commit(x.dep===-1&&b.opening&&x.p.decision&&pos(x.p.decision,b.opening)<=0);
    plus(attributed,x.k,x.debit);
    for(const a of x.result.allocations)awards.set(awardKey(x.planHash,a),{amount:BigInt(a.amount),k:x.k});
  }
  if(b.opening)for(const x of active)commit(x.p.decision&&pos(x.p.decision,b.opening)>0);
  for(const r of b.releases??[]){
    const k=awardKey(r.planHash,r),a=awards.get(k);
    commit(a&&!releases.has(k)&&BigInt(r.amount)<=a.amount);
    releases.set(k,r);plus(attributed,a.k,-BigInt(r.amount));
  }
  const openingEvidence=b.inventory.map(s=>{
    const n=attributed.get(stockKey(s))??0n,diff=BigInt(s.committed)-n;
    commit(diff>=0n);
    return {chain:s.chain,unit:s.unit,committed:s.committed,attributed:String(n),unattributed:String(diff)};
  });
  const debits=new Map();
  const entries=active.map(x=>{
    family(x.p);requireThat(stock.has(x.k),'E_UNLISTED');
    requireThat(equal(stock.get(x.k).unit,x.p.unit),'E_ASSET');
    plus(debits,x.k,x.debit);
    return {planHash:x.planHash,resultHash:x.resultHash,awarded:String(x.debit)};
  });
  const balances=b.inventory.map(s=>{
    const n=debits.get(stockKey(s))??0n,left=BigInt(s.capacity)-BigInt(s.committed)-n;
    requireThat(left>=0n,'E_INVENTORY');
    return {...s,awarded:String(n),remaining:String(left)};
  });
  const unlistedEvidence=evidence.filter(x=>x.debit&&!stock.has(x.k)).map(x=>({planHash:x.planHash,awarded:String(x.debit)}));
  const bookHash=digest(b),receipt={janus:VERSION,bookHash,entries,balances};
  return {b,bookHash,receipt,all,evidence,active,charged,openingEvidence,unlistedEvidence,releases};
}
function extend(oldPath,newPath){
  const next=book(load(newPath)),old=book(load(oldPath));
  const prefix=x=>requireThat(x,'E_PREFIX');
  for(const field of ['id','source','inventory','opening','releases','supersedes','closing'])
    prefix(equal(old.b[field],next.b[field]));
  for(const field of ['plans','evidence'])
    prefix(equal(old.b[field],next.b[field].slice(0,old.b[field].length)));
  prefix(old.active.length<next.active.length&&old.charged.length===next.charged.length);
  return next.receipt;
}
const claimable=x=>!!x.p.claim;
const closing=x=>requireThat(x,'E_CLOSING');
function prefixCheck(b,j,i){
  const claims=j.claims.filter(r=>BigInt(r.at)<=BigInt(b.opening.at));
  closing(digest({...j,claims})===b.closing[i]);
}
function carry(bookPath,planPath,journalPath){
  const x=book(load(bookPath)),ctx=execute(load(planPath));
  const eligible=x.charged.filter(claimable),index=eligible.findIndex(c=>c.planHash===ctx.planHash);
  requireThat(x.b.supersedes&&x.b.opening&&index>=0,'E_REF');
  const {receipt,j}=journal(ctx,journalPath);
  closing(eligible.length===x.b.closing.length);
  prefixCheck(x.b,j,index);
  requireThat(receipt.routes.every(a=>!x.releases.has(awardKey(ctx.planHash,a))),'E_RELEASED');
  return receipt;
}
function replace(oldPath,newPath,paths,pins={}){
  const next=book(load(newPath,pins.book)),old=book(load(oldPath,pins.previous));
  const {b}=next;
  const units=x=>x.inventory.map(({chain,unit})=>({chain,unit}));
  requireThat(b.supersedes===old.bookHash&&b.opening&&(!old.b.opening||pos(old.b.opening,b.opening)<0)&&
    equal(units(b),units(old.b)),'E_REPLACE');
  const prior=[...old.charged,...old.active.filter(x=>x.debit)],required=prior.filter(claimable);
  closing(required.length===paths.length&&paths.length===b.closing.length);
  const routedKeys=new Set();
  const journals=required.map((x,i)=>{
    let item;
    try{item=journal(x,paths[i])}catch(e){if(errorCode(e))throw new Fault('E_CLOSING');throw e}
    closing(item.receipt.journalHash===b.closing[i]);
    for(const a of item.receipt.routes){
      closing(BigInt(a.at)<=BigInt(b.opening.at));
      routedKeys.add(awardKey(x.planHash,a));
    }
    return item.j;
  });
  if(old.b.supersedes){
    const eligible=old.charged.filter(claimable);
    closing(old.b.opening&&old.b.closing.length===eligible.length);
    eligible.forEach((x,i)=>prefixCheck(old.b,journals[i],i));
  }
  const hashes=xs=>xs.map(x=>x.planHash);
  const lineage=equal(hashes(prior),hashes(next.charged));
  const reserves=old.openingEvidence.every((s,i)=>BigInt(s.unattributed)<=BigInt(next.openingEvidence[i].unattributed));
  const retained=new Set(hashes(next.charged)),awards=[];
  for(const x of prior)for(const a of x.result.allocations){
    const planHash=x.planHash,k=awardKey(planHash,a),routed=routedKeys.has(k);
    const prev=old.releases.get(k),now=next.releases.get(k);
    const before=prev?.amount??'0',after=now?.amount??'0';
    const m=BigInt(before),n=BigInt(after);
    const carried=retained.has(planHash)?String(BigInt(a.amount)-n):'0';
    let state;
    if(!retained.has(planHash))state='missing';
    else if(routed&&(m||n))state='routedConflict';
    else if(n<m||(n===m&&n&&prev.evidence!==now.evidence)||(n>m&&prev?.evidence===now.evidence))state='revisionConflict';
    else state=n?'released':'carried';
    awards.push({planHash,...a,before,after,carried,routed,state});
  }
  const status=lineage&&reserves&&awards.every(a=>one('carried','released')(a.state))?'reconciled':'disagreement';
  const report={janus:VERSION,previousHash:old.bookHash,bookHash:next.bookHash,status,awards,lineage,reserves};
  return {report,contexts:[...old.all,...next.all]};
}


// Offline review scope is explicit even on malformed requests.
const unchecked='unchecked';
function base(mode){
  const r={ok:false,sources:[],authority:unchecked,settlement:unchecked};
  if(mode!=='verify')r.concurrentAcceptance=unchecked;
  if(one('verify-book','verify-replacement')(mode))r.supplyEvidence=unchecked;
  if(one('verify-claims','verify-replacement')(mode)){r.authorization=unchecked;r.fulfillment=unchecked}
  return r;
}
function sources(contexts){
  const rows=[];
  for(const [planHash,x] of dict(contexts,'planHash'))
    for(const t of x.p.inputs)rows.push({planHash,id:t.id,status:unchecked});
  return rows.sort((a,b)=>cmp(a.planHash,b.planHash)||cmp(a.id,b.id));
}
function warnings(ctx){
  const out={}, {p,current,historical,successor,group,result,debit}=ctx;
  const visible=(set,keys)=>sorted([...set].filter(a=>keys.has(a)));
  const successorSources=visible(current,successor),unmergedSubjects=visible(historical,group);
  const uncheckedUnits=sorted(records(p).filter(t=>!t.expectedUnit).map(t=>t.id));
  if(successorSources.length)out.successorSources=successorSources;
  if(unmergedSubjects.length)out.unmergedSubjects=unmergedSubjects;
  if(uncheckedUnits.length)out.uncheckedUnits=uncheckedUnits;
  if(!p.decision&&debit)out.undated=true;
  const a=result.decision?.entered;
  if(a?.length&&equal(a,sorted(winners(result))))out.winnersOnly=true;
  return out;
}
function details(xs){
  const groups=new Map(),planWarnings=[];
  for(const x of xs){
    const w=warnings(x);
    if(Object.keys(w).length)planWarnings.push({planHash:x.planHash,...w});
    if(x.p.decision){
      const {at,index}=x.p.decision,k=key(at,index);
      if(!groups.has(k))groups.set(k,{at,index,planHashes:[]});
      groups.get(k).planHashes.push(x.planHash);
    }
  }
  const sharedPositions=[...groups.values()].filter(g=>g.planHashes.length>1).sort(pos);
  for(const g of sharedPositions)g.planHashes.sort();
  planWarnings.sort((a,b)=>cmp(a.planHash,b.planHash));
  return {planWarnings,sharedPositions};
}
function entry(xs){
  const edges=xs.flatMap(x=>records(x.p)),n=edges.filter(t=>t.result.decision?.entered).length;
  return !edges.length?'none':!n?'uncommitted':n===edges.length?'committed':'partial';
}
function link(r,root,paths){
  if(r.ancestry)r.ancestry='incomplete';
  const pool=new Map(),seen=new Map([[root.planHash,root]]),active=new Set();
  let limited=false;
  for(const path of paths){
    try{
      const p=load(path);
      if(object(p)&&digestible(p))pool.set(digest(p),p);
    }catch(e){
      if(!(e instanceof Fault))throw e;
      if(e.message==='limit')limited=true;
    }
  }
  const frame=x=>({planHash:x.planHash,edges:records(x.p),i:0});
  const stack=[frame(root)];
  while(stack.length){
    const f=stack.at(-1),planHash=f.planHash;
    active.add(planHash);
    if(f.i===f.edges.length){active.delete(planHash);stack.pop();continue}
    const t=f.edges[f.i++],parentHash=t.result.planHash;
    function fail(reason){
      if(reason==='missing'&&limited)throw new Fault('limit');
      r.failedLink={planHash,id:t.id,parentHash,reason};
      throw new Fault(reason==='missing'?'unavailable':'disagreement');
    }
    if(active.has(parentHash))fail('cycle');
    if(!pool.has(parentHash))fail('missing');
    let x=seen.get(parentHash);
    if(!x){
      try{x=execute(pool.get(parentHash))}catch(e){if(errorCode(e))fail('rejected');throw e}
    }
    const reason=sameEdge(t,x);
    if(reason)fail(reason);
    if(!seen.has(parentHash)){seen.set(parentHash,x);stack.push(frame(x))}
  }
  const xs=[...seen.values()];
  r.parentHashes=sorted([...seen.keys()].slice(1));
  r.parents=r.parentHashes.length;
  r.unused=paths.length-r.parents;
  r.sources=sources(xs);
  Object.assign(r,details(xs));
  try{graphChecks(xs)}catch(e){
    if(!errorCode(e))throw e;
    r.error=e.message;throw new Fault('inconsistent');
  }
  r.entry=entry(xs);
  if(r.ancestry)r.ancestry='verified';
}
function verify(mode,docs,pins,parents,r){
  let computed,root,inventory,pub;
  const isPlan=mode==='verify',isClaim=mode==='verify-claims',replacement=mode==='verify-replacement';
  pub=replacement||isClaim?docs[2]:docs[1];
  try{
    if(isPlan||isClaim){
      root=execute(load(docs[0],pins.plan));
      r.planHash=root.planHash;r.resultHash=root.resultHash;r.sources=sources([root]);
      if(records(root.p).length)r.ancestry='unchecked';
      if(isPlan)Object.assign(r,warnings(root));
      if((isClaim||pub===undefined)&&pins.result!==undefined)requireThat(r.resultHash===pins.result,'integrity');
      if(isPlan)computed=root.result;
      else{
        computed=journal(root,docs[1],pins.journal).receipt;
        r.journalHash=computed.journalHash;r.receiptHash=digest(computed);
      }
    }else if(replacement){
      const {report,contexts}=replace(docs[0],docs[1],docs.slice(3),pins);
      computed=report;
      r.previousHash=report.previousHash;r.bookHash=report.bookHash;r.receiptHash=digest(report);
      r.sources=sources(contexts);
    }else{
      inventory=book(load(docs[0],pins.book));computed=inventory.receipt;
      r.bookHash=inventory.bookHash;r.receiptHash=digest(computed);r.sources=sources(inventory.all);
    }
  }catch(e){
    if(!errorCode(e))throw e;
    r.error=e.message;computed={error:e.message};
  }
  if(pub!==undefined){
    const supplied=load(pub,isPlan?pins.result:pins.receipt,true);
    const valid=digestible(supplied);
    r.comparison=valid&&equal(supplied,computed)?'matched':'disagreement';
    if(r.comparison==='disagreement'&&valid)r.suppliedHash=digest(supplied);
  }
  if(r.error)throw new Fault('rejected');
  if(r.comparison==='disagreement'||(replacement&&computed.status==='disagreement'))throw new Fault('disagreement');
  if(inventory){
    const {all,unlistedEvidence,openingEvidence}=inventory;
    Object.assign(r,details(all),{entry:entry(all),unlistedEvidence,openingEvidence});
  }
  if(parents!==undefined)link(r,root,parents);
  return {...r,ok:true,status:pub===undefined?'linked':'matched'};
}
const verification=new Map([
  ['verify',['plan','result']],['verify-book',['book','receipt']],
  ['verify-claims',['plan','result','journal','receipt']],
  ['verify-replacement',['previous','book','receipt']]
]);
const usage=x=>requireThat(x,'usage');
function command(args){
  const mode=Array.isArray(args)?args[0]:null;
  const report=verification.has(mode)?base(mode):{ok:false};
  try{
    usage(Array.isArray(args)&&args.every(str));
    const a=args.slice(1);
    const option=v=>v.startsWith('--');
    if(verification.has(mode)){
      let i=0,parents;
      while(i<a.length&&!option(a[i]))i++;
      const docs=a.slice(0,i),pins=Object.create(null);
      while(i<a.length){
        const name=a[i++];
        if(name==='--links'){
          parents=a.slice(i);usage(mode==='verify'&&!parents.some(option));break;
        }
        const field=verification.get(mode).find(k=>name==='--'+k+'-hash');
        usage(field&&!has(pins,field)&&i<a.length&&!option(a[i]));pins[field]=a[i++];
      }
      usage(mode==='verify-replacement'?docs.length>=3:mode==='verify-claims'?docs.length===3:
        docs.length===2||(mode==='verify'&&docs.length===1&&parents!==undefined));
      return verify(mode,docs,pins,parents,report);
    }
    const counts=new Map([['plan',1],['book',1],['extend',2],['check-seeds',2],['carry',3],
      ['csv',3],['check-csv',3],['claims',2],['extend-claims',3]]);
    usage(!a.some(option)&&(mode==='replace'?a.length>=2:counts.get(mode)===a.length));
    const [x,y,z]=a;
    switch(mode){
      case 'plan':return execute(load(x)).result;
      case 'book':return book(load(x)).receipt;
      case 'extend':return extend(x,y);
      case 'replace':return replace(x,y,a.slice(2)).report;
      case 'carry':return carry(x,y,z);
      case 'check-seeds':return seeds(execute(load(x)),y);
      case 'csv':return csv(x,y,z);
      case 'check-csv':return checkCsv(execute(load(x)),y,z);
      case 'claims':return journal(execute(load(x)),y).receipt;
      case 'extend-claims':return extendClaims(execute(load(x)),y,z);
    }
  }catch(e){
    if(errorCode(e))return {error:e.message};
    if(e instanceof Fault)return {...report,status:e.message};
    throw e;
  }
}
const successful=r=>!r.error&&r.ok!==false&&r.status!=='disagreement';
function batch(input,emit){
  const lines=require('node:readline').createInterface({input,crlfDelay:Infinity});
  lines.on('line',line=>{
    let a;
    try{a=JSON.parse(line)}catch{a=null}
    emit(JSON.stringify(command(a)));
  });
}
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='batch'){
    batch(process.stdin,line=>console.log(line));
  }else{
    const r=command(args);
    console.log(JSON.stringify(r));process.exitCode=successful(r)?0:1;
  }
}
module.exports={batch,command,parse,digest,execute,canonical,successful};
