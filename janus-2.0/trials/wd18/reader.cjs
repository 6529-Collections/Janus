'use strict';
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const janus='2.0-wd18', RANGE=1n<<256n, MAX=RANGE-1n, ZERO='0'.repeat(64);
class Fault extends Error {}
function fail(code){throw new Fault(code)}
function check(b,code='E_SCHEMA'){if(!b)fail(code)}
function remap(code,f){
  try{return f()}catch(e){if(e instanceof Fault && e.message.startsWith('E_'))fail(code); throw e}
}
const sha=x=>createHash('sha256').update(x).digest('hex');
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const str=x=>typeof x==='string';
const has=(x,k)=>Object.hasOwn(x,k);
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const min=(a,b)=>a<b?a:b, max=(a,b)=>a>b?a:b;
const sum=xs=>xs.reduce((a,b)=>a+b,0n);
const bump=(m,k,v=1n)=>m.set(k,(m.get(k)??0n)+v);
function get(m,k,f=()=>new Map()){if(!m.has(k))m.set(k,f());return m.get(k)}
const unique=xs=>[...new Set(xs)];
const sorted=xs=>unique(xs).sort();
function distinct(xs,code='E_DUPLICATE'){check(new Set(xs).size===xs.length,code)}
const pos=(a,b)=>cmp(BigInt(a.at),BigInt(b.at))||cmp(BigInt(a.index??0),BigInt(b.index??0));
const asc=(xs,compare=cmp)=>xs.every((x,i)=>i===0||compare(xs[i-1],x)<0);
const key=(...xs)=>JSON.stringify(xs);
function canonical(x){
  if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
  if(object(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  return JSON.stringify(x);
}
const equal=(a,b)=>canonical(a)===canonical(b);
function hashable(x){return x!==null && typeof x!=='number' && (typeof x!=='object'||Object.values(x).every(hashable))}
const digest=x=>hashable(x)?sha(canonical(x)):undefined;
function bytes(path){
  try{
    if(fs.statSync(path).size>32*1024*1024)fail('limit');
    return fs.readFileSync(path);
  }catch(e){if(e instanceof Fault)throw e;fail('unavailable')}
}
function decode(buf,code){
  try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf)}
  catch{fail(code)}
}
function parse(buf){
  const src=decode(buf,'E_JSON'), token=/[ \t\r\n]*(?:"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[\[\]{}:,])/y;
  const must=b=>check(b,'E_JSON');
  function next(){
    const m=token.exec(src);must(m);return m[0].trimStart();
  }
  function string(t){must(t[0]==='"');const s=JSON.parse(t);must(s.isWellFormed());return s}
  function value(t,d){
    if(t[0]==='"')return string(t);
    if(t!=='{'&&t!=='['){must(!',:]}'.includes(t));return JSON.parse(t)}
    must(d<128);
    const map=t==='{', end=map?'}':']', out=map?{}:[], names=new Set();
    let u=next();
    if(u===end)return out;
    for(;;){
      if(map){
        const name=string(u);must(!names.has(name));names.add(name);must(next()===':');
        Object.defineProperty(out,name,{value:value(next(),d+1),enumerable:true});
      }else out.push(value(u,d+1));
      u=next(); if(u===end)return out;must(u===',');u=next();
    }
  }
  const result=value(next(),0);
  must(!/[^ \n\r\t]/.test(src.slice(token.lastIndex)));return result;
}
function read(path,pin,pub=false){
  const buf=bytes(path);
  let x;
  try{x=parse(buf)}catch(e){
    if(e instanceof Fault&&e.message==='E_JSON'&&(pub||pin!==undefined))fail('integrity');
    throw e;
  }
  if(pin!==undefined)check(pin===digest(x),'integrity');
  return x;
}

// Closed schema primitives. Optional fields are marked with a leading ?.
const pat=re=>s=>str(s)&&re.test(s);
const text=s=>str(s)&&s.length>0;
const id=pat(/^[a-z][a-z0-9_-]{0,63}$/), hex=pat(/^[0-9a-f]{64}$/);
const wallet=pat(/^0x(?!0{40}$)[0-9a-f]{40}$/), principal=x=>hex(x)&&x!==ZERO;
const alias=pat(/^x:(?!0{64}$)[a-f0-9]{64}$/);
const ext=pat(/^external:(?!0{64}$)[a-f0-9]{64}$/), native=pat(/^6529:[0-9a-f]{64}$/);
const unsigned=pat(/^(0|[1-9][0-9]*)$/), positive=x=>unsigned(x)&&x!=='0';
const uint=x=>unsigned(x)&&x.length<=78&&BigInt(x)<=MAX;
const plus=x=>uint(x)&&x!=='0';
const signed=x=>uint(x)||(str(x)&&x[0]==='-'&&plus(x.slice(1)));
const upto=n=>x=>uint(x)&&BigInt(x)<=n;
const bits=n=>upto((1n<<BigInt(n))-1n);
const chain=x=>plus(x)||ext(x)||native(x);
const address=c=>ext(c)?alias:native(c)?principal:wallet;
const anyAddr=x=>wallet(x)||alias(x)||principal(x);
const one=(...choices)=>x=>choices.includes(x);
const bool=x=>typeof x==='boolean';
const arr=(test,empty=false)=>x=>Array.isArray(x)&&(empty||x.length>0)&&x.every(t=>test(t));
const rows=test=>arr(test,true);
const shape=spec=>x=>fields(x,spec);
function fields(x,spec){
  check(object(x));
  for(const k of Object.keys(x))check(!k.startsWith('?')&&(has(spec,k)||has(spec,'?'+k)));
  for(const [name,test] of Object.entries(spec)){
    const opt=name.startsWith('?'), k=opt?name.slice(1):name;
    if(opt&&!has(x,k))continue;
    check(has(x,k)&&test(x[k]));
  }
  return true;
}
function version(x){if(object(x)&&has(x,'janus'))check(x.janus===janus,'E_VERSION')}
const fixed={janus:one(janus)};
const position={at:uint,index:uint};
const delivery=c=>rows(shape({subject:address(c),wallet}));
const coin={assetId:hex,decimals:upto(18)};
const nft={workId:hex,classIndex:x=>plus(x)&&bits(8)(x)};
function unit(u,c,stock=false){
  check(object(u));
  let spec;
  switch(u.kind){
    case 'spot':case 'right':spec={id};break;
    case 'native':spec={decimals:bits(8)};break;
    case 'erc20':spec={contract:wallet,decimals:bits(8)};break;
    case 'erc721':case 'erc1155':spec={contract:wallet,tokenId:stock?unsigned:uint};break;
    case 'coin6529':spec=stock?{assetId:hex,decimals:bits(8)}:coin;break;
    case 'nft6529':spec=stock?{workId:hex,classIndex:positive,serial:unsigned}:{...nft,serial:bits(64)};break;
    default:fail('E_SCHEMA');
  }
  if(!stock&&!one('spot','right')(u.kind))check(u.kind.endsWith('6529')?native(c):plus(c));
  return fields(u,{kind:text,...spec});
}
function capacity(u){
  if(u.kind==='coin6529')return (1n<<128n)-1n;
  if(u.kind==='nft6529')return u.serial==='0'?(1n<<64n)-1n:1n;
  return u.kind==='erc721'?1n:MAX;
}
function resultShape(x){
  check(object(x)&&chain(x.chain));
  const a=address(x.chain);
  return fields(x,{...fixed,chain,planHash:hex,
    allocations:rows(shape({phase:id,recipient:a,amount:plus})),
    grants:arr(shape({id,awarded:uint,unused:uint})),
    '?matches':arr(shape({id,rows:rows(shape({group:id,recipient:anyAddr}))})),
    '?decision':shape({...position,'?entered':rows(a)}),
    ...(!ext(x.chain)&&{'?deliveries':delivery(x.chain)})});
}
const timeBase={start:uint,end:uint};
const declared=shape({kind:one('csv','sso','register'),chain,at:uint,evidence:hex});
const block=shape({chain:plus,number:uint,hash:pat(/^0x[a-f0-9]{64}$/),'?blockTime':uint});
const state=shape({chain:native,height:bits(64),root:hex,at:one('finalized'),rules:text,'?blockTime':uint});
const sourceChain=(p,t)=>t.state?.chain??t.snapshot?.chain??p.chain;
function tableShape(p,t){
  check(object(t)&&str(t.kind));
  const kind=t.kind, base={id,kind:text,source:text,method:text}, dest=address(p.chain);
  if(kind==='record'){
    fields(t,{...base,at:uint,'?index':uint,result:resultShape,resultHash:hex,
      '?expectedUnit':u=>unit(u,t.result.chain),'?historicalGroups':id,'?bindings':id});
    check(!t.bindings||(t.index!==undefined&&!t.historicalGroups));return;
  }
  if(kind==='history'||kind==='bindings'){
    const cal=kind==='bindings', subject=x=>x==='unbound'||dest(x);
    const raw=cal||t.bindings?wallet:dest;
    const v=t.asset?.kind==='erc721'?one('0','1'):uint;
    const changes=rows(shape({...position,...(cal?{subject}:{value:v})}));
    fields(t,{...base,...timeBase,...(cal?{network:x=>native(x)||plus(x),evidence:hex}:
        {'?network':chain,'?bindings':id,'?asset':u=>plus(t.network)&&unit(u,t.network)&&!one('spot','right')(u.kind)}),
      rows:rows(shape({address:raw,...(cal?{openingSubject:subject}:{opening:v}),changes}))});
    check(BigInt(t.start)<BigInt(t.end));
    for(const r of t.rows)check(asc(r.changes,pos)&&r.changes.every(c=>BigInt(c.at)>=BigInt(t.start)&&BigInt(c.at)<BigInt(t.end)));
    return;
  }
  const src=sourceChain(p,t), nativeAsset=one('coin6529','nft6529')(kind);
  const raw=nativeAsset?wallet:address(src);
  const spec={...base};
  if(src!==p.chain||nativeAsset)spec.mapping=rows(shape({address:raw,recipient:dest}));
  if(kind.endsWith('6529'))spec.state=state;
  else{
    const asset=one('holdings','balances')(kind);
    if(t.snapshot?.kind!==undefined){
      check(one('set','list','scores')(kind));
      spec.snapshot=declared;
      if(t.snapshot.kind==='sso')check(ext(src));
    }else{
      spec[asset?'snapshot':'?snapshot']=block;
      if(!one('groups','scores')(kind)){delete spec.method;spec['?method']=text}
    }
  }
  let row;
  switch(kind){
    case 'set':case 'list':row=raw;break;
    case 'groups':check(src===p.chain);row=shape({address:dest,representative:dest});break;
    case 'scores':row=shape({address:raw,value:uint});break;
    case 'balances':
      spec.asset=u=>unit(u,src)&&one('native','erc20')(u.kind);
      spec['?walletMin']=uint;row=shape({address:raw,value:plus});break;
    case 'holdings':
      spec.asset=shape({kind:one('erc721','erc1155'),contract:wallet});
      row=shape({address:raw,tokenId:uint,quantity:t.asset?.kind==='erc721'?one('1'):plus});break;
    case 'coin6529':Object.assign(spec,coin,{'?walletMin':uint});
      row=shape({address:wallet,value:x=>bits(128)(x)&&plus(x)});break;
    case 'nft6529':Object.assign(spec,nft);
      row=shape({address:wallet,serial:bits(64),quantity:x=>bits(64)(x)&&plus(x)});break;
    case 'metric6529':{
      spec.metric=one('tdh','nic','rep','category-rep','level');
      if(one('tdh','level')(t.metric))spec.tdhDay=x=>x==='none'||bits(32)(x);
      if(t.metric==='category-rep')spec.category=x=>principal(x)&&x!=='f'.repeat(64);
      const value=t.metric==='tdh'?(t.tdhDay==='none'?one('0'):bits(128)):
        t.metric==='level'?bits(16):x=>signed(x)&&BigInt(x)>=-(1n<<127n)&&BigInt(x)<1n<<127n;
      row=shape({address:principal,value});break;
    }
    default:fail('E_SCHEMA');
  }
  fields(t,{...spec,rows:rows(row)});
  if(kind==='nft6529'&&t.rows.some(r=>r.serial!=='0'))check(t.rows.every(r=>r.serial!=='0'&&r.quantity==='1'));
}
function stepShape(s){
  check(object(s));
  const base={id,op:text}, from={from:id}, award={...from,phase:id,cap:uint};
  let spec;
  switch(s.op){
    case 'measure':
      spec={...from,metric:one('copies','distinct','sets'),'?tokenIds':arr(uint),'?requireAll':bool};
      check(s.metric==='sets'?s.tokenIds&&s.requireAll===undefined:s.tokenIds||s.requireAll===undefined);break;
    case 'union':case 'intersect':case 'breadth':spec={sources:arr(id)};break;
    case 'portfolio':spec={sources:arr(id),policy:text};break;
    case 'exclude':spec={...from,remove:arr(id)};break;
    case 'filter':spec={...from,input:id,min:signed,'?max':signed};break;
    case 'rank':spec={...from,by:arr(shape({input:id,direction:one('asc','desc')})),'?tieSeed':hex};break;
    case 'take':case 'draw':
      spec={...from,'?count':uint,'?bps':upto(10000),...(s.op==='take'?{'?remaining':one(true)}:{seed:hex,'?weights':id})};
      check(['count','bps','remaining'].filter(k=>has(s,k)).length===1);break;
    case 'grant':
      spec={...award,'?amount':plus,'?quantities':id,'?rounds':bool};
      check(has(s,'amount')!==has(s,'quantities'));break;
    case 'split':spec={...award,weights:id};break;
    case 'match':spec={groups:arr(shape({input:id,seats:uint}))};break;
    case 'calc':
      spec={...from,fn:one('add','mul','min','max','sub','div','clamp','sqrt','percentile'),
        args:arr(x=>object(x)&&fields(x,has(x,'constant')?{constant:signed}:{input:id,'?missing':one('zero')}))};break;
    case 'account':spec={...from,metric:one('awarded','remaining','room')};break;
    case 'participation':spec={...from,records:arr(id),metric:one('entries','wins','losses')};break;
    case 'time':spec={history:id,metric:one('min','max','average','duration','continuous'),
      ...(one('continuous','duration')(s.metric)&&{threshold:plus})};break;
    default:fail('E_SCHEMA');
  }
  fields(s,{...base,...spec});
  if(s.op==='filter'&&s.max!==undefined)check(BigInt(s.max)>=BigInt(s.min));
  if(s.op==='calc')check(s.args.length===({sub:2,div:2,sqrt:1,clamp:3,percentile:1}[s.fn]??s.args.length));
}
const view=t=>t.state??t.snapshot;
const blockKey=v=>key(v.chain,v.number??v.height);
function floorTime(t,times){
  const v=view(t);
  if(v)return BigInt(v.kind?v.at:(times?.get(blockKey(v))??v.blockTime??0));
  return BigInt(t.kind==='history'?t.end:0);
}
function decisionOK(p,d,times){
  return p.inputs.every(t=>t.kind==='record'?pos(t,d)<0:floorTime(t,times)<=BigInt(d.at));
}
function planShape(p){
  version(p);check(object(p));
  fields(p,{...fixed,id,chain,unit:u=>unit(u,p.chain),'?perRecipient':uint,'?delivery':delivery(p.chain),
    '?budget':uint,inputs:arr(object),'?groups':id,'?decision':shape({...position,'?population':id}),
    '?successor':id,steps:arr(object),'?claim':shape({chain,opens:uint,until:plus,method:text})});
  check(p.unit.kind==='spot'||has(p,'budget'));
  if(p.budget)check(BigInt(p.budget)<=capacity(p.unit));
  if(p.delivery)check(!ext(p.chain)&&!p.claim);
  for(const t of p.inputs)tableShape(p,t);
  if(p.decision)check(decisionOK(p,p.decision));
  if(p.claim){
    const o=BigInt(p.claim.opens);
    check(one('spot','right')(p.unit.kind)&&o<BigInt(p.claim.until)&&o>=BigInt(p.decision?.at??0));
    check(p.inputs.every(t=>o>=floorTime(t)&&o>=BigInt(t.kind==='record'?t.at:0)));
  }
  for(const s of p.steps)stepShape(s);
}
const numeric=one('metric6529','coin6529','scores','balances','record','measure','calc','account','participation','time','breadth','portfolio');
const holdings=one('holdings','nft6529'), money=one('balances','coin6529');
const seq=k=>!!k&&!holdings(k)&&!one('groups','bindings','history')(k);
const awardOp=one('grant','split');
function refs(p,inputs){
  const types=new Map(p.inputs.map(t=>[t.id,t.kind]));
  const ref=(name,accept=seq)=>check(accept(types.get(name)),'E_REF');
  for(const g of [p.groups,p.successor])if(g)ref(g,one('groups'));
  for(const t of inputs.values()){
    if(t.bindings)ref(t.bindings,one('bindings'));
    if(t.historicalGroups)ref(t.historicalGroups,one('groups'));
  }
  check(p.steps.some(s=>awardOp(s.op)),'E_REF');
  for(const s of p.steps){
    if(s.from)ref(s.from,s.op==='measure'?holdings:seq);
    if(s.history)ref(s.history,one('history'));
    for(const k of s.sources??[])ref(k,s.op==='portfolio'?money:seq);
    for(const k of s.remove??[])ref(k);
    for(const k of s.records??[])ref(k,one('record'));
    for(const g of s.groups??[])ref(g.input);
    for(const k of [s.input,s.weights,s.quantities])if(k)ref(k,numeric);
    for(const a of s.args??s.by??[])if(a.input)ref(a.input,numeric);
    if(s.op==='split')check(one('native','erc20','coin6529')(p.unit.kind),'E_REF');
    if(s.remaining||s.metric==='remaining')check(p.budget,'E_REF');
    if(s.metric==='room')check(p.perRecipient,'E_REF');
    types.set(s.id,s.op);
  }
  if(p.decision?.population)ref(p.decision.population);
}
const rawAddr=r=>str(r)?r:r.address;
function duplicatePass(p){
  for(const t of p.inputs){
    if(t.rows)distinct(t.rows.map(r=>{
      if(t.kind==='holdings')return t.asset.kind==='erc721'?r.tokenId:key(r.address,r.tokenId);
      if(t.kind==='nft6529'&&r.serial!=='0')return r.serial;
      return rawAddr(r);
    }));
    if(t.mapping)distinct(t.mapping.map(rawAddr));
  }
  if(p.delivery)distinct(p.delivery.map(r=>r.subject));
  for(const s of p.steps){
    if(s.tokenIds)distinct(s.tokenIds);
    if(one('portfolio','breadth')(s.op))distinct(s.sources);
    if(s.groups)distinct(s.groups.map(g=>g.input));
  }
  for(const t of p.inputs)if(t.mapping)check(equal(sorted(t.mapping.map(rawAddr)),sorted(t.rows.map(rawAddr))),'E_MAP');
}
const winners=r=>sorted(r.allocations.map(x=>x.recipient));
const entrants=r=>r.decision?.entered??winners(r);
function resolveCalendar(row,condition){
  let s=row.openingSubject;
  for(const c of row.changes){if(!condition(c))break;s=c.subject}
  return s;
}
function timelines(ctx){
  const {p,inputs,calendars,groups,attribution}=ctx;
  const guard=b=>check(b,'E_TIMELINE');
  distinct(p.inputs.filter(t=>t.kind==='bindings').map(t=>t.network),'E_TIMELINE');
  for(const t of inputs.values()){
    if(t.kind==='bindings')calendars.set(t.id,new Map(t.rows.map(r=>[r.address,r])));
    if(t.kind==='groups')groups.set(t.id,new Map(t.rows.map(r=>[r.address,r.representative])));
  }
  for(const t of inputs.values()){
    const cal=inputs.get(t.bindings), lines=calendars.get(t.bindings);
    if(t.kind==='history'){
      if(t.network)guard(t.network===(cal?.network??p.chain));
      if(cal)guard(BigInt(cal.start)<=BigInt(t.start)&&BigInt(cal.end)>=BigInt(t.end)&&t.rows.every(r=>lines.has(r.address)));
    }
    if(t.kind!=='record')continue;
    if(cal)guard(plus(cal.network)&&cal.network===t.result.chain&&BigInt(cal.start)<=BigInt(t.at)&&BigInt(cal.end)>BigInt(t.at));
    const map=new Map();
    for(const a of entrants(t.result)){
      let subject=groups.get(t.historicalGroups)?.get(a)??a;
      if(cal){
        guard(lines.has(a));
        subject=resolveCalendar(lines.get(a),c=>pos(c,t)<=0);
        guard(subject!=='unbound');
      }
      map.set(a,subject);
    }
    attribution.set(t.id,map);
  }
}
function stockKey(c,u){return key(c,u.kind,u.id,u.contract,u.tokenId,u.assetId,u.workId,u.classIndex,u.serial)}
function currency(p,t){
  return t.asset??{kind:t.kind,assetId:t.assetId,decimals:t.decimals};
}
const assetKey=(p,t)=>stockKey(sourceChain(p,t),currency(p,t));
function consistent(code){
  const map=new Map();
  return (k,v)=>{if(map.has(k))check(map.get(k)===v,code);else map.set(k,v)};
}
function overlap(a,b){
  const start=max(a.start,b.start), end=min(a.end,b.end);
  if(start>=end)return;
  function slice(w){
    let initial=w.initial;
    const events=[];
    for(const [at,index,v] of w.events){
      if(BigInt(at)>=end)break;
      if(BigInt(at)<start)initial=v;
      else events.push([at,index,v]);
    }
    return [initial,events];
  }
  check(equal(slice(a),slice(b)),'E_BINDING');
}
// An ERC-721 owner is counted once even when several windows observe it.
function singleOwner(windows){
  const events=[];
  for(const w of windows){
    let current=BigInt(w.initial);
    const delta=(at,index,d)=>events.push({at,index,a:w.a,d});
    delta(w.start,-1,current);
    for(const [at,index,value] of w.events){
      delta(at,index,BigInt(value)-current);current=BigInt(value);
    }
    delta(w.end,-1,-current);
  }
  events.sort(pos);
  const owners=new Map();
  for(let i=0;i<events.length;i++){
    const e=events[i];bump(owners,e.a,e.d);
    if(!owners.get(e.a))owners.delete(e.a);
    if(!events[i+1]||pos(e,events[i+1]))check(owners.size<=1,'E_BINDING');
  }
}
function bindings(contexts){
  const fact=consistent('E_BINDING'),times=new Map(),series=new Map(),nfts=new Map();
  const scale=(c,u)=>{if(u.decimals!==undefined)fact(key('scale',stockKey(c,u)),u.decimals)};
  for(const {p} of contexts){
    scale(p.chain,p.unit);
    for(const t of p.inputs){
      const cal=t.kind==='bindings';
      if(cal||t.kind==='history'&&t.asset){
        const asset=cal?key('calendar',p.chain,t.network):stockKey(t.network,t.asset);
        if(!cal)scale(t.network,t.asset);
        for(const r of t.rows){
          const w={start:BigInt(t.start),end:BigInt(t.end),a:r.address,initial:cal?r.openingSubject:r.opening,events:[]};
          let prev=w.initial;
          for(const change of r.changes){
            const value=cal?change.subject:change.value;
            if(value!==prev)w.events.push([change.at,change.index,value]);
            prev=value;
          }
          const group=get(series,key(asset,r.address),()=>[]);
          for(const other of group)overlap(w,other);
          group.push(w);
          if(t.asset?.kind==='erc721')get(nfts,asset,()=>[]).push(w);
        }
      }
      const v=view(t);
      if(!v)continue;
      const k=v.kind?key('declared',v.chain,v.at):blockKey(v);
      if(!v.kind){
        fact(key('hash',k),v.root??v.hash);
        if(v.blockTime!==undefined){fact(key('time',k),v.blockTime);times.set(k,v.blockTime)}
      }
      if(v.kind==='csv')fact(key('csv',v.evidence,t.kind,v.chain),canonical(t.rows));
      for(const r of t.mapping??[])fact(key('mapping',k,p.chain,r.address),r.recipient);
      if(money(t.kind)){
        scale(v.chain,currency(p,t));
        for(const r of t.rows)fact(key('balance',k,assetKey(p,t),r.address),r.value);
      }
      if(t.kind==='holdings')for(const r of t.rows){
        const prefix=[k,t.asset.kind,t.asset.contract,r.tokenId];
        if(t.asset.kind==='erc721')fact(key(...prefix),r.address);
        else fact(key(...prefix,r.address),r.quantity);
      }
      if(t.kind==='metric6529'){
        if(t.tdhDay!==undefined)fact(key('day',k),t.tdhDay);
        for(const r of t.rows)fact(key('metric',k,t.metric,t.category,r.address),r.value);
      }
      if(t.kind==='nft6529')for(const r of t.rows){
        const prefix=['nft',k,t.workId,t.classIndex];
        fact(key(...prefix),r.serial==='0');
        if(r.serial==='0')fact(key(...prefix,r.address),r.quantity);
        else fact(key(...prefix,r.serial),r.address);
      }
    }
  }
  for(const ws of nfts.values())singleOwner(ws);
  for(const {p} of contexts)for(const t of p.inputs){
    const floor=floorTime(t,times);
    if(p.decision)check(BigInt(p.decision.at)>=floor,'E_BINDING');
    if(p.claim)check(BigInt(p.claim.opens)>=floor,'E_BINDING');
  }
  return times;
}
function groupPass(ctx){
  const {groups,p,inputs}=ctx;
  for(const g of groups.values())for(const a of g.values())check(!g.has(a),'E_GROUP');
  ctx.group=groups.get(p.groups)??new Map();
  ctx.successor=groups.get(p.successor)??new Map();
  for(const t of inputs.values())if(t.kind==='bindings'){
    const uses=p.inputs.filter(x=>x.bindings===t.id);
    if(uses.length&&uses.every(x=>x.kind==='record'))continue;
    for(const r of t.rows){
      check(!ctx.group.has(r.openingSubject)&&r.changes.every(c=>!ctx.group.has(c.subject)),'E_GROUP');
    }
  }
  for(const t of inputs.values()){
    if(!t.rows||one('bindings','groups','history')(t.kind))continue;
    const mapping=new Map(t.mapping?.map(r=>[r.address,r.recipient]));
    const members=new Set(), nums=new Map(), items=new Map();
    for(const r of t.rows){
      if(t.walletMin&&BigInt(r.value)<BigInt(t.walletMin))continue;
      const mapped=mapping.get(rawAddr(r))??rawAddr(r), a=ctx.group.get(mapped)??mapped;
      if(t.kind==='metric6529')check(!members.has(a),'E_GROUP');
      members.add(a);ctx.current.add(a);
      if(numeric(t.kind))bump(nums,a,BigInt(r.value));
      if(holdings(t.kind))bump(get(items,a),r.tokenId??r.serial,BigInt(r.quantity));
    }
    ctx.data.set(t.id,{list:t.kind==='list'?[...members]:sorted(members),nums,items});
  }
}
const byAward=(a,b)=>cmp(a.phase,b.phase)||cmp(a.recipient,b.recipient);
function resultConsistency(ctx,t){
  const r=t.result, ok=b=>check(b,'E_RECORD');
  ok(t.bindings||r.chain===ctx.p.chain);
  ok(digest(r)===t.resultHash&&asc(r.allocations,byAward));
  const total=sum(r.allocations.map(x=>BigInt(x.amount)));
  ok(total<=MAX&&total===sum(r.grants.map(x=>BigInt(x.awarded))));
  ok(r.grants.every(x=>BigInt(x.awarded)+BigInt(x.unused)<=MAX));
  distinct(r.grants.concat(r.matches??[]).map(x=>x.id),'E_RECORD');
  if(r.deliveries)ok(equal(winners(r),r.deliveries.map(x=>x.subject)));
  for(const m of r.matches??[]){
    const who=m.rows.map(x=>x.recipient);
    distinct(who,'E_RECORD');ok(who.every(address(r.chain)));
  }
  if(r.decision){
    ok(!pos(t,r.decision));
    if(r.decision.entered){
      const entered=new Set(r.decision.entered);
      ok(asc(r.decision.entered)&&r.allocations.every(x=>entered.has(x.recipient)));
    }
  }
}
function decisions(contexts,times,graph=false){
  const fact=consistent('E_RECORD'), plans=new Map(contexts.map(c=>[c.hash,c.p]));
  for(const ctx of contexts)for(const t of ctx.records){
    const h=t.result.planHash;
    fact(h,key(t.resultHash,t.at,t.index??'0'));
    for(const [a,b] of ctx.attribution.get(t.id))fact(key(h,ctx.p.chain,a),b);
    if(graph){
      const parent=plans.get(h);
      if(!parent.decision)check(decisionOK(parent,t,times)&&(!parent.claim||BigInt(t.at)<=BigInt(parent.claim.opens)),'E_RECORD');
    }
  }
}
function recordPass(ctx){
  for(const t of ctx.records)resultConsistency(ctx,t);
  decisions([ctx]);
  for(const t of ctx.records){
    const map=ctx.attribution.get(t.id), nums=new Map();
    const resolve=a=>ctx.successor.get(map.get(a))??map.get(a);
    const entered=new Set([...map.keys()].map(resolve));
    for(const s of entered)if(ctx.group.has(s))ctx.unmerged.add(s);
    for(const a of t.result.allocations)bump(nums,resolve(a.recipient),BigInt(a.amount));
    ctx.data.set(t.id,{entered,nums,list:sorted(nums.keys())});
  }
  for(const s of ctx.p.steps)if(s.op==='participation'){
    const list=s.records.map(k=>ctx.inputs.get(k));
    distinct(list.map(r=>r.result.planHash),'E_RECORD');
    check(asc(list,pos)&&(s.metric==='wins'||list.every(t=>t.result.decision?.entered)),'E_RECORD');
  }
}
function prepare(p){
  planShape(p);
  distinct(p.inputs.concat(p.steps).map(x=>x.id),'E_ID');
  const inputs=new Map(p.inputs.map(t=>[t.id,t]));
  const ctx={p,inputs,hash:digest(p),records:p.inputs.filter(t=>t.kind==='record'),
    calendars:new Map(),groups:new Map(),attribution:new Map(),data:new Map(),current:new Set(),unmerged:new Set()};
  refs(p,inputs);duplicatePass(p);timelines(ctx);bindings([ctx]);groupPass(ctx);recordPass(ctx);
  for(const s of p.steps)if(s.op==='portfolio')distinct(s.sources.map(k=>assetKey(p,inputs.get(k))),'E_PORTFOLIO');
  for(const {nums} of ctx.data.values())for(const n of nums.values())check(n<=MAX,'E_OVERFLOW');
  return ctx;
}

// Time histories are converted to per-subject simultaneous event deltas.
function elapsed(ctx,s){
  const t=ctx.inputs.get(s.history), cal=ctx.calendars.get(t.bindings), history=new Map();
  const start=BigInt(t.start), end=BigInt(t.end), threshold=BigInt(s.threshold??1);
  function adjust(a,v,event){
    if(a==='unbound')return;
    const h=get(history,a,()=>({opening:0n,events:new Map()}));
    if(!event)h.opening+=v;
    else get(h.events,key(event.at,event.index),()=>({at:event.at,index:event.index,delta:0n})).delta+=v;
  }
  for(const row of t.rows){
    const line=cal?.get(row.address);
    let a=line?resolveCalendar(line,c=>BigInt(c.at)<start):ctx.group.get(row.address)??row.address;
    let v=BigInt(row.opening);
    adjust(a,v);
    const events=row.changes.concat(line?.changes.filter(c=>BigInt(c.at)>=start&&BigInt(c.at)<end)??[]).sort(pos);
    for(const event of events){
      adjust(a,-v,event);
      if(event.subject)a=event.subject;
      else v=BigInt(event.value);
      adjust(a,v,event);
    }
  }
  const nums=new Map();
  for(const [a,h] of history){
    let v=h.opening,lo=v,hi=v,last=start,duration=0n,continuous=0n,area=0n;
    function advance(at){
      const span=at-last;last=at;area+=v*span;
      if(v>=threshold){duration+=span;continuous+=span}
      else continuous=0n;
    }
    for(const e of [...h.events.values()].sort(pos)){
      advance(BigInt(e.at));v+=e.delta;lo=min(lo,v);hi=max(hi,v);
    }
    advance(end);check(hi<=MAX,'E_OVERFLOW');
    nums.set(a,({min:lo,max:hi,average:area/(end-start),duration,continuous})[s.metric]);
    ctx.current.add(a);
  }
  return nums;
}
function calculate(s,list,data){
  const result=new Map();
  for(const arg of s.args)if(arg.input&&!arg.missing)covered(data.get(arg.input).nums,list);
  for(const a of list){
    const args=s.args.map(arg=>arg.input?data.get(arg.input).nums.get(a)??0n:BigInt(arg.constant));
    const [x,y,z]=args;
    let value;
    switch(s.fn){
      case 'add':value=sum(args);break;
      case 'mul':value=args.reduce((a,b)=>a*b);break;
      case 'min':value=args.reduce(min);break;
      case 'max':value=args.reduce(max);break;
      case 'sub':value=x-y;break;
      case 'div':check(y>0n,'E_DOMAIN');value=x/y-(x%y<0n?1n:0n);break;
      case 'sqrt':{
        check(x>=0n,'E_DOMAIN');
        value=x;
        if(x>1n)for(;;){const n=(value+x/value)/2n;if(n>=value)break;value=n}
        break;
      }
      case 'clamp':check(y<=z,'E_DOMAIN');value=max(y,min(x,z));break;
      case 'percentile':value=x;break;
    }
    result.set(a,value);
  }
  if(s.fn==='percentile'){
    const order=[...result.values()].sort(cmp),lookup=new Map(),n=order.length;
    for(let i=0;i<n;){
      let j=i+1;while(j<n&&order[i]===order[j])j++;
      lookup.set(order[i],n===1?10000n:5000n*BigInt(i+j-1)/BigInt(n-1));i=j;
    }
    for(const [a,v] of result)result.set(a,lookup.get(v));
  }
  return result;
}
function covered(nums,list){check(list.every(a=>nums.has(a)),'E_MISSING')}
function weightMap(s,list,data){
  const m=s.weights?data.get(s.weights).nums:new Map(list.map(a=>[a,1n]));
  covered(m,list);
  const out=new Map(list.map(a=>[a,m.get(a)]));
  check([...out.values()].every(n=>n>0n),'E_WEIGHT');
  check(sum([...out.values()])<=MAX,'E_OVERFLOW');
  return out;
}
function draw(s,weights,n){
  const order=sorted(weights.keys()), result=[];
  let total=sum([...weights.values()]),counter=0n;
  while(result.length<n){
    const x=BigInt('0x'+sha('janus:2:draw:'+s.seed+':'+s.id+':'+counter++));
    if(x>=RANGE/total*total)continue;
    let pick=x%total;
    for(let i=0;i<order.length;i++){
      const a=order[i],w=weights.get(a);
      if(pick<w){result.push(a);order.splice(i,1);total-=w;break}
      pick-=w;
    }
  }
  return result;
}
function match(s,data){
  const rows=[], held=new Map();
  for(const g of s.groups){
    const candidates=data.get(g.input).list;
    const count=min(BigInt(candidates.length),BigInt(g.seats));
    for(let j=0;j<count;j++){
      const seat={group:g.input},queue=[seat],prev=new Map([[seat,null]]);
      let assigned=false;
      for(const current of queue){
        for(const a of data.get(current.group).list){
          if(held.has(a)){
            const next=held.get(a);
            if(!prev.has(next)){prev.set(next,current);queue.push(next)}
            continue;
          }
          let dest=current,free=a;
          while(dest){
            const old=dest.recipient;dest.recipient=free;held.set(free,dest);free=old;dest=prev.get(dest);
          }
          assigned=true;break;
        }
        if(assigned)break;
      }
      if(!assigned)break;
      rows.push(seat);
    }
  }
  return {id:s.id,rows};
}
function rounds(requests,capacity){
  let low=0n,high=capacity+1n;
  while(low+1n<high){
    const mid=(low+high)/2n;
    let cost=0n;for(const v of requests.values())cost+=min(mid,v);
    if(cost<=capacity)low=mid;else high=mid;
  }
  let left=capacity;for(const v of requests.values())left-=min(low,v);
  for(const [a,v] of requests){
    const unit=v>low&&left>0n?1n:0n;
    requests.set(a,min(low,v)+unit);left-=unit;
  }
}
function split(weights,cap,room){
  const out=new Map();
  while(weights.size){
    const total=sum([...weights.values()]);
    const full=room?[...weights].filter(([a,w])=>w*cap>=room(a)*total):[];
    if(full.length){
      for(const [a] of full){out.set(a,room(a));cap-=room(a);weights.delete(a)}
      continue;
    }
    let left=cap;
    const rem=[];
    for(const [a,w] of weights){
      const q=w*cap/total;left-=q;out.set(a,q);rem.push([a,w*cap%total]);
    }
    rem.sort(([a,x],[b,y])=>cmp(y,x)||cmp(a,b));
    for(let i=0;i<left;i++)bump(out,rem[i][0]);
    break;
  }
  return out;
}
function run(p){
  const ctx=prepare(p),{data,inputs}=ctx;
  const result={janus,chain:p.chain,planHash:ctx.hash,allocations:[],grants:[]};
  const totals=new Map(),phases=new Map();
  const prior=a=>totals.get(a)??0n, room=p.perRecipient?a=>BigInt(p.perRecipient)-prior(a):undefined;
  let spent=0n;
  const remaining=()=>BigInt(p.budget??MAX)-spent;
  for(const s of p.steps){
    const src=data.get(s.from), from=src?.list;
    let list,nums;
    switch(s.op){
      case 'measure':{
        nums=new Map();const selected=s.tokenIds&&new Set(s.tokenIds);
        for(const [a,items] of src.items){
          const quantities=[...items].filter(([k])=>!selected||selected.has(k)).map(([,n])=>n);
          if(!quantities.length||((s.requireAll||s.metric==='sets')&&quantities.length!==selected.size))continue;
          nums.set(a,s.metric==='sets'?quantities.reduce(min):s.metric==='distinct'?BigInt(quantities.length):sum(quantities));
        }
        break;
      }
      case 'calc':list=from;nums=calculate(s,list,data);break;
      case 'time':nums=elapsed(ctx,s);break;
      case 'participation':{
        list=from;nums=new Map(list.map(a=>[a,0n]));
        for(const k of s.records){
          const r=data.get(k);
          for(const a of list){
            if(s.metric==='wins'){if(r.nums.has(a))bump(nums,a)}
            else if(s.metric==='entries'){if(r.entered.has(a))bump(nums,a)}
            else if(r.nums.has(a))nums.set(a,0n);
            else if(r.entered.has(a))bump(nums,a);
          }
        }
        break;
      }
      case 'account':list=from;nums=new Map(list.map(a=>[a,s.metric==='awarded'?prior(a):s.metric==='room'?room(a):remaining()]));break;
      case 'portfolio':{
        nums=new Map();
        const decimals=k=>BigInt(currency(p,inputs.get(k)).decimals),peak=s.sources.map(decimals).reduce(max);
        for(const k of s.sources){
          const factor=10n**(peak-decimals(k));
          for(const [a,n] of data.get(k).nums)bump(nums,a,n*factor);
        }
        break;
      }
      case 'breadth':nums=new Map();for(const k of s.sources)for(const a of data.get(k).list)bump(nums,a);break;
      case 'union':list=unique(s.sources.flatMap(k=>data.get(k).list));break;
      case 'intersect':{
        const sets=s.sources.slice(1).map(k=>new Set(data.get(k).list));
        list=data.get(s.sources[0]).list.filter(a=>sets.every(xs=>xs.has(a)));break;
      }
      case 'exclude':{
        const omit=new Set(s.remove.flatMap(k=>data.get(k).list));list=from.filter(a=>!omit.has(a));break;
      }
      case 'filter':{
        const m=data.get(s.input).nums;covered(m,from);
        list=from.filter(a=>m.get(a)>=BigInt(s.min)&&m.get(a)<=BigInt(s.max??MAX));break;
      }
      case 'rank':{
        const by=s.by.map(x=>[data.get(x.input).nums,x.direction==='asc'?1:-1]);
        for(const [m] of by)covered(m,from);
        const ties=s.tieSeed&&new Map(from.map(a=>[a,sha('janus:2:tie:'+s.tieSeed+':'+s.id+':'+a)]));
        list=[...from].sort((a,b)=>{
          for(const [m,d] of by){const c=d*cmp(m.get(a),m.get(b));if(c)return c}
          return (ties&&cmp(ties.get(a),ties.get(b)))||cmp(a,b);
        });break;
      }
      case 'take':case 'draw':{
        const n=BigInt(from.length);
        const count=Number(min(n,s.remaining?remaining():s.count?BigInt(s.count):n*BigInt(s.bps)/10000n));
        list=s.op==='take'?from.slice(0,count):draw(s,weightMap(s,from,data),count);
        break;
      }
      case 'match':{
        const report=match(s,data);
        (result.matches??=[]).push(report);
        list=report.rows.map(r=>r.recipient);break;
      }
      case 'grant':case 'split':{
        const cap=BigInt(s.cap);
        let amounts;
        if(s.op==='split')amounts=split(weightMap(s,from,data),cap,room);
        else{
          const variable=data.get(s.quantities)?.nums;
          if(variable)covered(variable,from);
          amounts=new Map();
          for(const a of from){
            const ask=variable?variable.get(a):BigInt(s.amount);
            check(ask>=0n,'E_DOMAIN');amounts.set(a,s.rounds&&room?min(ask,room(a)):ask);
          }
          if(s.rounds)rounds(amounts,min(cap,remaining()));
        }
        const total=sum([...amounts.values()]);
        spent+=total;
        check(spent<=MAX,'E_OVERFLOW');check(total<=cap,'E_CAP');check(remaining()>=0n,'E_BUDGET');
        list=from.filter(a=>amounts.get(a)>0n);
        for(const a of list){
          const n=amounts.get(a);
          if(room)check(n<=room(a),'E_LIMIT');
          bump(totals,a,n);bump(get(phases,s.phase),a,n);
        }
        result.grants.push({id:s.id,awarded:String(total),unused:String(cap-total)});break;
      }
    }
    if(nums){
      for(const n of nums.values())check(n>=-MAX&&n<=MAX,'E_OVERFLOW');
      list??=sorted(nums.keys());
    }
    data.set(s.id,{list,nums});
  }
  for(const [phase,map] of phases)for(const [recipient,value] of map)result.allocations.push({phase,recipient,amount:String(value)});
  result.allocations.sort(byAward);
  if(p.delivery){
    result.deliveries=p.delivery.filter(x=>totals.has(x.subject)).sort((a,b)=>cmp(a.subject,b.subject));
    check(result.deliveries.length===totals.size,'E_DELIVERY');
  }
  if(p.decision){
    const {at,index,population}=p.decision;result.decision={at,index};
    if(population){
      const set=new Set(data.get(population).list);
      result.decision.entered=sorted(set);
      for(const a of totals.keys())check(set.has(a),'E_RECORD');
    }
  }
  return Object.assign(ctx,{result,resultHash:digest(result),spent,stock:stockKey(p.chain,p.unit)});
}
function seedCheck(ctx,commitment,eventAt){
  const steps=[];
  const projection={...ctx.p,steps:ctx.p.steps.map(s=>{
    const field=s.seed?'seed':s.tieSeed?'tieSeed':null;
    if(!field)return s;
    steps.push(s.id);return {...s,[field]:ZERO};
  })};
  check(steps.length&&digest(projection)===commitment,'E_SEED');
  const out={janus,planHash:ctx.hash,commitment,steps};
  if(eventAt!==undefined){
    check(uint(eventAt)&&ctx.p.decision&&BigInt(eventAt)<=BigInt(ctx.p.decision.at),'E_SEED');out.eventAt=eventAt;
  }
  return out;
}
function csv(kind,c,path){
  const ok=b=>check(b,'E_CSV');
  ok(one('set','list','scores')(kind)&&chain(c));
  const data=bytes(path), lines=decode(data,'E_CSV').split(/\r?\n/);
  if(lines.at(-1)==='')lines.pop();
  ok(lines.length);
  const columns=kind==='scores'?['address','value']:['address'], rows=[];
  for(const [i,line] of lines.entries()){
    ok(line&&!line.includes('\r'));
    const fields=[];
    for(let j=0;;){
      let field='';
      if(line[j]==='"'){
        j++;
        for(;;){
          ok(j<line.length);
          const ch=line[j++];
          if(ch!=='"'){field+=ch;continue}
          if(line[j]!=='"')break;
          j++;field+='"';
        }
      }else while(j<line.length&&line[j]!==','){ok(line[j]!=='"');field+=line[j++]}
      fields.push(field);
      if(j===line.length)break;
      ok(line[j++]===',');
    }
    if(i===0){ok(equal(fields,columns));continue}
    const [a,value]=fields;
    ok(fields.length===columns.length&&address(c)(a));
    if(kind==='scores'){ok(uint(value));rows.push({address:a,value})}else rows.push(a);
  }
  distinct(rows.map(rawAddr));return {evidence:sha(data),rows};
}
function csvCheck(ctx,id,path){
  const t=ctx.inputs.get(id);check(t?.snapshot?.kind==='csv','E_REF');
  const out=csv(t.kind,t.snapshot.chain,path);
  check(t.snapshot.evidence===out.evidence&&equal(t.rows,out.rows),'E_EVIDENCE');
  return {...out,planHash:ctx.hash,id};
}
const pair=(phase,who)=>key(phase,who);
const claimKey=r=>pair(r.phase,r.subject);
const allocationKey=r=>pair(r.phase,r.recipient);
function journal(ctx,path,pin){
  const policy=ctx.p.claim;check(policy,'E_REF');
  const j=read(path,pin);version(j);
  fields(j,{...fixed,planHash:hex,resultHash:hex,claims:rows(shape({phase:id,subject:address(ctx.p.chain),
    address:address(policy.chain),at:uint,evidence:hex}))});
  const {planHash,resultHash}=j;
  check(planHash===ctx.hash&&resultHash===ctx.resultHash,'E_LINK');
  distinct(j.claims.map(claimKey));distinct(j.claims.map(r=>r.evidence));
  const unused=new Map(ctx.result.allocations.map(r=>[allocationKey(r),r]));
  let previous=BigInt(policy.opens);
  const routes=j.claims.map(r=>{
    const at=BigInt(r.at),k=claimKey(r),award=unused.get(k);
    check(at>=previous&&at<BigInt(policy.until)&&award,'E_CLAIM');
    previous=at;unused.delete(k);return {...r,amount:award.amount};
  });
  return {j,receipt:{janus,planHash,resultHash,journalHash:digest(j),routes,unclaimed:[...unused.values()]}};
}
const prefix=(small,big)=>equal(small,big.slice(0,small.length));
function extendClaims(ctx,oldPath,newPath){
  const next=journal(ctx,newPath),old=journal(ctx,oldPath);
  check(next.j.claims.length>old.j.claims.length&&prefix(old.j.claims,next.j.claims),'E_PREFIX');
  return next.receipt;
}
function bookShape(b){
  version(b);
  const stock=shape({chain:c=>positive(c)||native(c)||ext(c),unit:u=>unit(u,null,true),capacity:unsigned,committed:unsigned});
  fields(b,{...fixed,id,source:text,'?opening':shape(position),inventory:arr(stock),plans:arr(object),evidence:rows(object),
    '?supersedes':hex,'?closing':rows(hex),'?releases':arr(shape({planHash:hex,phase:id,recipient:anyAddr,amount:plus,evidence:hex}))});
  check(has(b,'supersedes')===has(b,'closing'));
  for(const r of b.inventory)remap('E_STOCK',()=>{
    check(chain(r.chain)&&unit(r.unit,r.chain)&&uint(r.capacity)&&uint(r.committed));
    check(BigInt(r.capacity)<=capacity(r.unit)&&BigInt(r.committed)<=BigInt(r.capacity));
  });
}
function checkFamily(){
  const fact=consistent('E_ASSET');
  return ({chain,unit:u})=>{
    if(u.contract)fact(key(chain,u.contract),u.kind);
    if(u.kind==='nft6529')fact(key(chain,u.workId,u.classIndex),u.serial==='0');
  };
}
const matchesUnit=(t,parent)=>!t.expectedUnit||equal(t.expectedUnit,parent.p.unit);
function bookLinks(all,evidence,active,charged,supersedes){
  const byHash=new Map(all.map(c=>[c.hash,c])), reached=new Set();
  const link=b=>check(b,'E_LINK');
  for(const [i,c] of evidence.entries()){c.evidenceIndex=i;c.lastActive=-1}
  for(const [i,c] of active.entries())c.activeIndex=i;
  function edges(c){
    return c.records.map(t=>{
      const parent=byHash.get(t.result.planHash);
      link(parent&&equal(t.result,parent.result)&&matchesUnit(t,parent));
      return parent;
    });
  }
  for(const c of evidence){
    c.deps=edges(c);
    for(const parent of c.deps){
      if(parent.activeIndex===undefined)link(parent.evidenceIndex<c.evidenceIndex);
      c.lastActive=Math.max(c.lastActive,parent.activeIndex??parent.lastActive);
    }
  }
  for(const c of active){
    c.deps=edges(c);
    for(const parent of c.deps)link((parent.activeIndex??parent.lastActive)<c.activeIndex);
  }
  const stack=supersedes?[...active,...charged]:[...active];
  while(stack.length){
    const item=stack.pop();
    if(reached.has(item))continue;
    reached.add(item);
    for(const d of item.deps)stack.push(d);
  }
  link(reached.size===all.length);
}
const releaseKey=(hash,r)=>key(hash,r.phase,r.recipient??r.subject);
function book(b){
  bookShape(b);
  const keys=b.inventory.map(r=>stockKey(r.chain,r.unit));
  distinct(keys);
  const stock=new Map(b.inventory.map((r,i)=>[keys[i],r])),family=checkFamily();
  b.inventory.forEach(family);
  const evaluate=p=>remap('E_PLAN',()=>run(p));
  const evidence=b.evidence.map(evaluate),active=b.plans.map(evaluate),all=evidence.concat(active);
  distinct(all.map(c=>c.hash));
  const charged=evidence.filter(c=>stock.has(c.stock)&&c.spent>0n);
  const byCharge=new Map(charged.map(c=>[c.hash,c]));
  bookLinks(all,evidence,active,charged,b.supersedes);
  decisions(all,bindings(all),true);
  const unlistedEvidence=[],attribution=new Map(),debit=new Map(),releases=new Map();
  function matchStock(c,required){
    family(c.p);
    const row=stock.get(c.stock);
    if(required)check(row,'E_UNLISTED');
    if(row)check(equal(c.p.unit,row.unit),'E_ASSET');
    else if(c.spent>0n)unlistedEvidence.push({planHash:c.hash,awarded:String(c.spent)});
  }
  for(const c of evidence)matchStock(c,false);
  const commit=b=>check(b,'E_COMMITTED');
  for(const c of charged){
    commit(c.lastActive<0&&b.opening&&c.p.decision&&pos(c.p.decision,b.opening)<=0);
    bump(attribution,c.stock,c.spent);
  }
  if(b.opening)for(const c of active)commit(c.p.decision&&pos(c.p.decision,b.opening)>0);
  for(const r of b.releases??[]){
    const c=byCharge.get(r.planHash),k=releaseKey(r.planHash,r);
    const award=c?.result.allocations.find(a=>allocationKey(a)===allocationKey(r));
    commit(award&&!releases.has(k)&&BigInt(r.amount)<=BigInt(award.amount));
    releases.set(k,r);bump(attribution,c.stock,-BigInt(r.amount));
  }
  const openingEvidence=b.inventory.map(({chain,unit,committed},i)=>{
    const amount=attribution.get(keys[i])??0n,rest=BigInt(committed)-amount;
    commit(rest>=0n);
    return {chain,unit,committed,attributed:String(amount),unattributed:String(rest)};
  });
  const entries=active.map(c=>{
    matchStock(c,true);bump(debit,c.stock,c.spent);
    return {planHash:c.hash,resultHash:c.resultHash,awarded:String(c.spent)};
  });
  const balances=b.inventory.map((r,i)=>{
    const amount=debit.get(keys[i])??0n,rest=BigInt(r.capacity)-BigInt(r.committed)-amount;
    check(rest>=0n,'E_INVENTORY');return {...r,awarded:String(amount),remaining:String(rest)};
  });
  const hash=digest(b),receipt={janus,bookHash:hash,entries,balances};
  return {b,all,evidence,active,charged,byCharge,releases,openingEvidence,unlistedEvidence,hash,receipt};
}
function extend(oldPath,newPath){
  const n=book(read(newPath)),o=book(read(oldPath));
  const envelope=({evidence,plans,...rest})=>rest;
  check(equal(envelope(o.b),envelope(n.b))&&prefix(o.b.evidence,n.b.evidence)&&prefix(o.b.plans,n.b.plans)&&
    n.active.length>o.active.length&&n.charged.length===o.charged.length,'E_PREFIX');
  return n.receipt;
}
const claimable=c=>!!c.p.claim;
function closing(o,journals){
  const claims=o.charged.filter(claimable);
  check(o.b.opening&&o.b.closing?.length===claims.length,'E_CLOSING');
  for(const [i,c] of claims.entries()){
    const j=journals.get(c.hash);
    if(!j)continue;
    const prefix={...j,claims:j.claims.filter(r=>BigInt(r.at)<=BigInt(o.b.opening.at))};
    check(digest(prefix)===o.b.closing[i],'E_CLOSING');
  }
}
function carry(bookPath,planPath,path){
  const o=book(read(bookPath)),c=run(read(planPath));
  check(o.b.supersedes&&o.b.opening&&o.byCharge.has(c.hash)&&claimable(c),'E_REF');
  const {j,receipt}=journal(c,path);
  closing(o,new Map([[c.hash,j]]));
  for(const r of j.claims)check(!o.releases.has(releaseKey(c.hash,r)),'E_RELEASED');
  return receipt;
}
function replace(oldPath,newPath,paths,pins={}){
  const n=book(read(newPath,pins.book)),o=book(read(oldPath,pins.previous));
  const stocks=b=>b.inventory.map(({chain,unit})=>({chain,unit}));
  check(n.b.supersedes===o.hash&&n.b.opening&&(!o.b.opening||pos(o.b.opening,n.b.opening)<0)&&
    equal(stocks(o.b),stocks(n.b)),'E_REPLACE');
  const prior=o.charged.concat(o.active.filter(c=>c.spent>0n)),claims=prior.filter(claimable);
  check(paths.length===claims.length&&paths.length===n.b.closing.length,'E_CLOSING');
  const journals=new Map(),routes=new Set();
  for(const [i,c] of claims.entries()){
    const {j,receipt}=remap('E_CLOSING',()=>journal(c,paths[i]));
    check(receipt.journalHash===n.b.closing[i],'E_CLOSING');
    for(const row of j.claims){
      check(BigInt(row.at)<=BigInt(n.b.opening.at),'E_CLOSING');routes.add(releaseKey(c.hash,row));
    }
    journals.set(c.hash,j);
  }
  if(o.b.supersedes)closing(o,journals);
  const lineage=equal(prior.map(c=>c.hash),n.charged.map(c=>c.hash));
  const reserves=o.openingEvidence.every((x,i)=>BigInt(x.unattributed)<=BigInt(n.openingEvidence[i].unattributed));
  const awards=[];
  for(const c of prior)for(const r of c.result.allocations){
    const k=releaseKey(c.hash,r),routed=routes.has(k),old=o.releases.get(k),next=n.releases.get(k);
    const before=old?.amount??'0',after=next?.amount??'0',a=BigInt(before),b=BigInt(after);
    const missing=!n.byCharge.has(c.hash);
    let state;
    if(missing)state='missing';
    else if(routed&&(a||b))state='routedConflict';
    else if(a>b||(a===b&&a>0n&&old.evidence!==next.evidence)||(a<b&&old?.evidence===next.evidence))state='revisionConflict';
    else state=b?'released':'carried';
    awards.push({planHash:c.hash,...r,before,after,carried:missing?'0':String(BigInt(r.amount)-b),routed,state});
  }
  const status=lineage&&reserves&&awards.every(r=>one('carried','released')(r.state))?'reconciled':'disagreement';
  const report={janus,previousHash:o.hash,bookHash:n.hash,status,awards,lineage,reserves};
  return {report,all:uniqueByHash(o.all.concat(n.all))};
}
const unchecked='unchecked';
const uniqueByHash=contexts=>[...new Map(contexts.map(c=>[c.hash,c])).values()];
function review(kind){
  const out={sources:[],authority:unchecked,settlement:unchecked};
  if(kind==='verify')return out;
  out.concurrentAcceptance=unchecked;
  if(kind!=='verify-claims')out.supplyEvidence=unchecked;
  if(kind!=='verify-book'){out.authorization=unchecked;out.fulfillment=unchecked}
  return out;
}
function sources(contexts){
  return contexts.flatMap(c=>c.p.inputs.map(t=>({planHash:c.hash,id:t.id,status:unchecked})))
    .sort((a,b)=>cmp(a.planHash,b.planHash)||cmp(a.id,b.id));
}
function warnings(ctx){
  const out={},entered=ctx.result.decision?.entered;
  const successorSources=sorted([...ctx.current].filter(a=>ctx.successor.has(a)));
  const uncheckedUnits=sorted(ctx.records.filter(t=>!t.expectedUnit).map(t=>t.id));
  if(successorSources.length)out.successorSources=successorSources;
  if(ctx.unmerged.size)out.unmergedSubjects=sorted(ctx.unmerged);
  if(uncheckedUnits.length)out.uncheckedUnits=uncheckedUnits;
  if(ctx.spent>0n&&!ctx.p.decision)out.undated=true;
  if(entered?.length&&equal(entered,winners(ctx.result)))out.winnersOnly=true;
  return out;
}
function overview(contexts,report){
  report.sources=sources(contexts);report.planWarnings=[];
  const positions=new Map();
  let edges=0,rosters=0;
  for(const c of contexts){
    const w=warnings(c);
    if(Object.keys(w).length)report.planWarnings.push({planHash:c.hash,...w});
    if(c.p.decision){
      const {at,index}=c.p.decision;
      get(positions,key(at,index),()=>({at,index,planHashes:[]})).planHashes.push(c.hash);
    }
    edges+=c.records.length;
    rosters+=c.records.filter(t=>t.result.decision?.entered).length;
  }
  report.planWarnings.sort((a,b)=>cmp(a.planHash,b.planHash));
  report.sharedPositions=[...positions.values()].filter(x=>x.planHashes.length>1).sort(pos);
  for(const row of report.sharedPositions)row.planHashes.sort();
  return !edges?'none':!rosters?'uncommitted':edges===rosters?'committed':'partial';
}
function traverse(root,paths,report){
  if(root.records.length)report.ancestry='incomplete';
  const pool=new Map();
  let limited=false;
  for(const path of paths){
    try{
      const p=read(path),hash=object(p)&&digest(p);
      if(hash)pool.set(hash,p);
    }catch(e){
      if(!(e instanceof Fault))throw e;
      if(e.message==='limit')limited=true;
    }
  }
  const reached=new Map([[root.hash,root]]),active=new Set([root.hash]),stack=[{ctx:root,i:0}];
  while(stack.length){
    const frame=stack.at(-1),c=frame.ctx,t=c.records[frame.i++];
    if(!t){stack.pop();active.delete(c.hash);continue}
    const h=t.result.planHash;
    function edgeFailure(reason){
      report.failedLink={planHash:c.hash,id:t.id,parentHash:h,reason};
      fail(reason==='missing'?'unavailable':'disagreement');
    }
    if(active.has(h))edgeFailure('cycle');
    if(!pool.has(h)){if(limited)fail('limit');edgeFailure('missing')}
    let parent=reached.get(h);
    if(!parent){
      try{parent=run(pool.get(h))}
      catch(e){if(e instanceof Fault&&e.message.startsWith('E_'))edgeFailure('rejected');throw e}
    }
    if(!equal(parent.result,t.result))edgeFailure('result');
    if(!matchesUnit(t,parent))edgeFailure('unit');
    if(!reached.has(h)){
      reached.set(h,parent);active.add(h);stack.push({ctx:parent,i:0});
    }
  }
  report.parentHashes=sorted([...reached.keys()].filter(h=>h!==root.hash));
  report.parents=report.parentHashes.length;report.unused=paths.length-report.parents;
  const all=[...reached.values()],entry=overview(all,report);
  try{decisions(all,bindings(all),true)}
  catch(e){if(e instanceof Fault&&one('E_BINDING','E_RECORD')(e.message)){report.error=e.message;fail('inconsistent')}throw e}
  report.entry=entry;
  if(root.records.length)report.ancestry='verified';
}
function verify(kind,paths,pins,links,out){
  const isPlan=kind==='verify',isClaims=kind==='verify-claims',isBook=kind==='verify-book';
  const pub=paths[isClaims||(!isBook&&!isPlan)?2:1];
  let result,root;
  try{
    if(isPlan||isClaims){
      root=run(read(paths[0],pins.plan));
      out.planHash=root.hash;out.resultHash=root.resultHash;out.sources=sources([root]);
      if(root.records.length)out.ancestry='unchecked';
      if(isPlan){
        Object.assign(out,warnings(root));result=root.result;
      }else{
        if(pins.result!==undefined)check(pins.result===root.resultHash,'integrity');
        result=journal(root,paths[1],pins.journal).receipt;
        out.journalHash=result.journalHash;out.receiptHash=digest(result);
      }
    }else if(isBook){
      const b=book(read(paths[0],pins.book));
      result=b.receipt;
      out.bookHash=b.hash;out.receiptHash=digest(result);out.entry=overview(b.all,out);
      out.openingEvidence=b.openingEvidence;out.unlistedEvidence=b.unlistedEvidence;
    }else{
      const replacement=replace(paths[0],paths[1],paths.slice(3),pins);
      result=replacement.report;
      out.previousHash=result.previousHash;out.bookHash=result.bookHash;out.receiptHash=digest(result);
      out.sources=sources(replacement.all);
    }
  }catch(e){
    if(!(e instanceof Fault)||!e.message.startsWith('E_'))throw e;
    out.error=e.message;result={error:e.message};
  }
  if(pub!==undefined){
    const supplied=read(pub,isPlan?pins.result:pins.receipt,true);
    const hash=digest(supplied);
    out.comparison=hash&&equal(result,supplied)?'matched':'disagreement';
    if(out.comparison==='disagreement'&&hash)out.suppliedHash=hash;
  }
  if(out.error)fail('rejected');
  if(out.comparison==='disagreement'||result.status==='disagreement')fail('disagreement');
  if(pub===undefined&&pins.result!==undefined)check(out.resultHash===pins.result,'integrity');
  if(links)traverse(root,links,out);
  return {...out,ok:true,status:pub===undefined?'linked':'matched'};
}
const commands=new Map([
  ['plan',[1]],['check-seeds',[2,3]],['book',[1]],['extend',[2]],['replace',[2,Infinity]],
  ['carry',[3]],['csv',[3]],['check-csv',[3]],['claims',[2]],['extend-claims',[3]],
  ['verify',[2,2,['plan','result']]],['verify-book',[2,2,['book','receipt']]],
  ['verify-claims',[3,3,['plan','result','journal','receipt']]],
  ['verify-replacement',[3,Infinity,['previous','book','receipt']]]
]);
function command(args){
  const name=Array.isArray(args)&&args[0],spec=commands.get(name);
  const verifying=!!spec?.[2],out=verifying?review(name):{};
  const usage=b=>check(b,'usage');
  try{
    usage(spec&&args.every(str));
    const [low,high=low,allowed=[]]=spec,opts={},paths=[];
    let links;
    for(let i=1;i<args.length;i++){
      const a=args[i];
      if(!a.startsWith('--')){
        if(links)links.push(a);else{usage(!Object.keys(opts).length);paths.push(a)}
      }else if(a==='--links'){
        usage(name==='verify'&&!links);links=[];
      }else{
        const k=allowed.find(k=>a==='--'+k+'-hash');
        usage(!links&&k&&!has(opts,k)&&i+1<args.length&&!args[i+1].startsWith('--'));
        opts[k]=args[++i];
      }
    }
    usage(paths.length>=low-(links?1:0)&&paths.length<=high);
    if(verifying)return verify(name,paths,opts,links,out);
    const [a,b,c]=paths;
    switch(name){
      case 'plan':return run(read(a)).result;
      case 'check-seeds':return seedCheck(run(read(a)),b,c);
      case 'book':return book(read(a)).receipt;
      case 'extend':return extend(a,b);
      case 'replace':return replace(a,b,paths.slice(2)).report;
      case 'carry':return carry(a,b,c);
      case 'csv':return csv(a,b,c);
      case 'check-csv':return csvCheck(run(read(a)),b,c);
      case 'claims':return journal(run(read(a)),b).receipt;
      case 'extend-claims':return extendClaims(run(read(a)),b,c);
    }
  }catch(e){
    if(!(e instanceof Fault))throw e;
    if(!verifying&&e.message.startsWith('E_'))return {error:e.message};
    return {...out,ok:false,status:e.message};
  }
}
module.exports={command};
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='batch'){
    const lines=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
    lines.on('line',line=>{
      let request;try{request=JSON.parse(line)}catch{request=null}
      console.log(JSON.stringify(command(request)));
    });
  }else{
    const response=command(args);
    console.log(JSON.stringify(response));
    if(response.error||response.ok===false||response.status==='disagreement')process.exitCode=1;
  }
}
