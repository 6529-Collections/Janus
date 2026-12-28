'use strict'
// Janus 2.0 WD16. All comparisons, including embedded evidence, are offline.
const fs = require('node:fs')
const crypto = require('node:crypto')
const V = '2.0-wd16'
const MAX = (1n << 256n) - 1n, M128 = (1n << 128n) - 1n, M64 = (1n << 64n) - 1n
const S128 = 1n << 127n
const min = (a,b) => a < b ? a : b
const max = (a,b) => a > b ? a : b
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0
const num = (a,b) => cmp(BigInt(a),BigInt(b))
const pos = (a,b) => num(a.at,b.at) || num(a.index ?? '0',b.index ?? '0')
const total = xs => { let s=0n; for(const x of xs) s+=x; return s }
const add = (m,k,v) => m.set(k,(m.get(k) ?? 0n)+v)
function getOr(m,k,make) { if(!m.has(k)) m.set(k,make()); return m.get(k) }
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const has = (o,k) => Object.hasOwn(o,k)
const object = o => o !== null && typeof o === 'object' && !Array.isArray(o)
class Fault extends Error {
  constructor(code) { super(code); this.code=code }
}
function fail(code) { throw new Fault(code) }
function check(b,code='E_SCHEMA') { if(!b) fail(code) }
function recode(code,fn) {
  try {return fn()} catch(e) { if(e instanceof Fault && e.code!=='limit') fail(code); throw e }
}
function attempt(fn) {
  try {return fn()} catch(e) { if(e instanceof Fault && e.code.startsWith('E_')) return {error:e.code}; throw e }
}
function read(path) {
  try {
    const info=fs.statSync(path)
    if(!info.isFile()) fail('unavailable')
    if(info.size>64*1024*1024) fail('limit')
    return fs.readFileSync(path)
  } catch(e) { if(e instanceof Fault) throw e; fail('unavailable') }
}
function decode(bytes,code) {
  try {
    const s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
    if(s[0]!=='\ufeff') return s
  } catch {}
  fail(code)
}
// Parse JSON strings via JSON.parse, but inspect names before map insertion.
function parse(bytes) {
  const s=decode(bytes,'E_JSON')
  let i=0,tokens=0
  const token=/"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[Ee][+-]?[0-9]+)?/y
  function ws() { while(i<s.length && ' \n\r\t'.includes(s[i])) i++ }
  function take(c) { ws(); if(s[i]===c) {i++;return true} return false }
  function value(d) {
    if(d>256||++tokens>2000000) fail('limit')
    if(take('{')) {
      const o=Object.create(null)
      if(!take('}')) {
        do {
          ws()
          check(s[i]==='"','E_JSON')
          const k=value(d+1)
          check(!has(o,k)&&take(':'),'E_JSON')
          o[k]=value(d+1)
        } while(take(','))
        check(take('}'),'E_JSON')
      }
      return o
    }
    if(take('[')) {
      const a=[]
      if(!take(']')) {
        do {a.push(value(d+1))} while(take(','))
        check(take(']'),'E_JSON')
      }
      return a
    }
    token.lastIndex=i
    const t=token.exec(s)
    check(t,'E_JSON')
    i=token.lastIndex
    const x=JSON.parse(t[0])
    check(typeof x!=='string'||!/[\uD800-\uDFFF]/u.test(x),'E_JSON')
    return x
  }
  const x=value(0)
  ws()
  check(i===s.length,'E_JSON')
  return x
}
function canonical(x) {
  if(Array.isArray(x)) return '['+x.map(canonical).join(',')+']'
  if(object(x)) return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'
  check(typeof x==='boolean'||typeof x==='string','E_SCHEMA')
  return JSON.stringify(x)
}
const digest=x=>sha(canonical(x))
const equal=(a,b)=>a===b||(a!==undefined&&b!==undefined&&canonical(a)===canonical(b))
const optionalHash=x=>{try{return digest(x)}catch(e){if(e.code!=='E_SCHEMA') throw e}}
function document(path,pin) {
  const bytes=read(path)
  const x=pin===undefined ? parse(bytes) : recode('integrity',()=>parse(bytes))
  if(pin!==undefined) check(optionalHash(x)===pin,'integrity')
  return x
}
function version(x) { if(object(x)&&has(x,'janus')&&x.janus!==V) fail('E_VERSION') }
const words = s=>s.split(' ').filter(Boolean)
function shape(o,required,optional='') {
  check(object(o))
  const req=words(required), all=[...req,...words(optional)]
  check(req.every(k=>has(o,k)) && Object.keys(o).every(k=>all.includes(k)))
}
function list(a,allowEmpty=false) { check(Array.isArray(a)&&(allowEmpty||a.length)); return a }
function unique(a,code='E_DUPLICATE') {check(new Set(a).size===a.length,code)}
function one(x,choices) {check(words(choices).includes(x))}
function text(x) {check(typeof x==='string'&&x.length)}
function pattern(x,re) {text(x);check(re.test(x))}
function id(x) {pattern(x,/^[a-z][a-z0-9_-]{0,63}$/)}
function hex(x) {pattern(x,/^[0-9a-f]{64}$/)}
function dec(x,positive=false) {pattern(x,positive?/^[1-9][0-9]*$/:/^(0|[1-9][0-9]*)$/)}
function uint(x,hi=MAX,positive=false) {dec(x,positive);check(x.length<=78&&BigInt(x)<=hi)}
function signed(x,lo=-MAX,hi=MAX) {
  pattern(x,/^(0|-?[1-9][0-9]*)$/)
  check(x.length<=79&&BigInt(x)>=lo&&BigInt(x)<=hi)
}
function opt(o,k,f) { if(has(o,k)) f(o[k]) }
const domain=c=>c.startsWith('6529:')?'native':c.startsWith('external:')?'external':'evm'
function chain(c,stock=false) {
  text(c)
  if(domain(c)==='native') hex(c.slice(5))
  else if(domain(c)==='external') {hex(c.slice(9));check(c.slice(9)!=='0'.repeat(64))}
  else if(stock) dec(c,true)
  else uint(c,MAX,true)
}
const wallet=a=>typeof a==='string' && /^0x[0-9a-f]{40}$/.test(a)&&!/^0x0+$/.test(a)
const principal=a=>typeof a==='string' && /^[0-9a-f]{64}$/.test(a)&&!/^0+$/.test(a)
const alias=a=>typeof a==='string' && a.startsWith('x:')&&principal(a.slice(2))
function valid(a,c) {
  if(c===undefined) return wallet(a)||principal(a)||alias(a)
  return ({evm:wallet,native:principal,external:alias})[domain(c)](a)
}
function address(a,c) {check(valid(a,c))}
const named=u=>u.kind==='spot'||u.kind==='right'
const currency=u=>['native','erc20','coin6529'].includes(u.kind)
const assetKey=(c,u)=>[c,u.kind,named(u)?u.id:undefined,u.contract,u.tokenId,u.assetId,u.workId,u.classIndex,u.serial].join('|')
function unit(u,c,stock=false) {
  check(object(u))
  const k=u.kind
  one(k,'spot right native erc20 erc721 erc1155 coin6529 nft6529')
  if(named(u)) {shape(u,'kind id');id(u.id);return}
  if(!stock) check(domain(c)===(k.endsWith('6529')?'native':'evm'))
  if(k==='coin6529') {shape(u,'kind assetId decimals');hex(u.assetId)}
  else if(k==='nft6529') {
    shape(u,'kind workId classIndex serial');hex(u.workId)
    if(stock) {dec(u.classIndex,true);dec(u.serial)}
    else {uint(u.classIndex,255n,true);uint(u.serial,M64)}
  } else if(k==='native') shape(u,'kind decimals')
  else {
    shape(u,k==='erc20'?'kind contract decimals':'kind contract tokenId')
    check(wallet(u.contract))
    if(k!=='erc20') {if(stock) dec(u.tokenId);else uint(u.tokenId)}
  }
  if(currency(u)) uint(u.decimals,!stock&&k==='coin6529'?18n:255n)
}
function capacity(u) {
  if(u.kind==='erc721') return 1n
  if(u.kind==='coin6529') return M128
  if(u.kind==='nft6529') return u.serial==='0'?M64:1n
  return MAX
}
function delivery(rows,c) {
  check(domain(c)!=='external')
  for(const r of list(rows,true)) {shape(r,'subject wallet');address(r.subject,c);check(wallet(r.wallet))}
}
function embedded(o) {
  shape(o,'janus chain planHash allocations grants','matches deliveries decision')
  check(o.janus===V);chain(o.chain);hex(o.planHash)
  for(const r of list(o.allocations,true)) {
    shape(r,'phase recipient amount');id(r.phase);address(r.recipient,o.chain);uint(r.amount,MAX,true)
  }
  for(const g of list(o.grants)) {shape(g,'id awarded unused');id(g.id);uint(g.awarded);uint(g.unused)}
  if(has(o,'matches')) for(const m of list(o.matches)) {
    shape(m,'id rows');id(m.id)
    for(const r of list(m.rows,true)) {shape(r,'group recipient');id(r.group);address(r.recipient)}
  }
  opt(o,'deliveries',a=>delivery(a,o.chain))
  opt(o,'decision',d=>{
    shape(d,'at index','entered');uint(d.at);uint(d.index)
    opt(d,'entered',a=>list(a,true).forEach(x=>address(x,o.chain)))
  })
}

const holding=t=>t.kind==='holdings'||t.kind==='nft6529'
const balance=t=>t.kind==='balances'||t.kind==='coin6529'
const source=t=>t.state?.chain??t.snapshot?.chain
const raw=r=>typeof r==='string'?r:r.address
const token=r=>r.serial??r.tokenId
const records=p=>p.inputs.filter(t=>t.kind==='record')
function rawKey(t,r) {
  if(!holding(t)) return raw(r)
  if(t.asset?.kind==='erc721'||(t.kind==='nft6529'&&r.serial!=='0')) return token(r)
  return r.address+'|'+token(r)
}
function timelineShape(t,c) {
  const b=t.kind==='bindings'
  shape(t,'id kind source method start end rows'+(b?' network evidence':''),b?'':'network bindings asset')
  text(t.method);uint(t.start);uint(t.end);check(num(t.start,t.end)<0)
  opt(t,'network',chain)
  if(b) {hex(t.evidence);check(domain(t.network)!=='external')}
  else {
    opt(t,'bindings',id)
    opt(t,'asset',u=>{
      check(t.network&&domain(t.network)==='evm');unit(u,t.network);check(!named(u))
    })
  }
  const value=x=>{
    if(b){if(x!=='unbound') address(x,c)}
    else uint(x,t.asset?.kind==='erc721'?1n:MAX)
  }
  for(const r of list(t.rows,true)) {
    shape(r,b?'address openingSubject changes':'address opening changes')
    if(b||t.bindings) check(wallet(r.address)); else address(r.address,c)
    value(b?r.openingSubject:r.opening)
    let prev
    for(const e of list(r.changes,true)) {
      shape(e,b?'at index subject':'at index value')
      uint(e.at);uint(e.index);value(b?e.subject:e.value)
      check(num(t.start,e.at)<=0&&num(e.at,t.end)<0&&(!prev||pos(prev,e)<0))
      prev=e
    }
  }
}
function inputShape(t,c) {
  check(object(t));id(t.id);text(t.source)
  const k=t.kind
  one(k,'set list scores balances holdings groups nft6529 coin6529 metric6529 history bindings record')
  if(k==='history'||k==='bindings') return timelineShape(t,c)
  if(k==='record') {
    shape(t,'id kind source method at result resultHash','index bindings historicalGroups expectedUnit')
    text(t.method);uint(t.at);embedded(t.result);hex(t.resultHash)
    opt(t,'index',uint);opt(t,'bindings',id);opt(t,'historicalGroups',id)
    check(!t.bindings||(has(t,'index')&&!t.historicalGroups))
    opt(t,'expectedUnit',u=>unit(u,t.result.chain))
    return
  }
  const native=k.endsWith('6529'), owner=native&&k!=='metric6529'
  let req='id kind source rows', optional='method'
  opt(t,'method',text)
  if(native) {
    req+=' state';text(t.method)
    const s=t.state
    shape(s,'chain height root at rules','blockTime')
    chain(s.chain);check(domain(s.chain)==='native'&&s.at==='finalized')
    uint(s.height,M64);hex(s.root);text(s.rules);opt(s,'blockTime',uint)
    if(k==='coin6529') {req+=' assetId decimals';hex(t.assetId);uint(t.decimals,18n)}
    if(k==='nft6529') {req+=' workId classIndex';hex(t.workId);uint(t.classIndex,255n,true)}
    if(k==='metric6529') {
      req+=' metric';one(t.metric,'tdh level nic rep category-rep')
      if(t.metric==='tdh'||t.metric==='level') {
        req+=' tdhDay';if(t.tdhDay!=='none') uint(t.tdhDay,4294967295n)
      }
      if(t.metric==='category-rep') {
        req+=' category';check(principal(t.category)&&t.category!=='f'.repeat(64))
      }
    }
  } else {
    if(k==='scores'||k==='groups') text(t.method)
    if(balance(t)||holding(t)) {
      req+=' asset snapshot'
      if(balance(t)) {unit(t.asset,'1');one(t.asset.kind,'native erc20')}
      else {shape(t.asset,'kind contract');check(wallet(t.asset.contract));one(t.asset.kind,'erc721 erc1155')}
    } else optional+=' snapshot'
    opt(t,'snapshot',s=>{
      check(object(s));chain(s.chain)
      if(has(s,'kind')) {
        one(k,'list set scores');text(t.method);shape(s,'kind chain at evidence');one(s.kind,'csv register sso')
        if(s.kind==='sso') check(domain(s.chain)==='external')
        uint(s.at);hex(s.evidence)
      } else {
        shape(s,'chain number hash','blockTime');check(domain(s.chain)==='evm')
        uint(s.number);pattern(s.hash,/^0x[0-9a-f]{64}$/);opt(s,'blockTime',uint)
      }
    })
  }
  if(balance(t)) {optional+=' walletMin';opt(t,'walletMin',uint)}
  const src=native?t.state.chain:(t.snapshot?.chain??c)
  check(k!=='groups'||src===c)
  const rawAddress=a=>address(a,owner?'1':src)
  if(owner||src!==c) {
    req+=' mapping'
    for(const m of list(t.mapping,true)) {shape(m,'address recipient');rawAddress(m.address);address(m.recipient,c)}
  }
  shape(t,req,optional)
  for(const r of list(t.rows,true)) {
    if(k==='list'||k==='set') {rawAddress(r);continue}
    check(object(r));rawAddress(r.address)
    if(k==='groups') {shape(r,'address representative');address(r.representative,c)}
    else if(holding(t)) {
      if(native) {
        shape(r,'address serial quantity');uint(r.serial,M64);uint(r.quantity,M64,true)
        check((r.serial==='0')===(t.rows[0].serial==='0')&&(r.serial==='0'||r.quantity==='1'))
      } else {
        shape(r,'address tokenId quantity');uint(r.tokenId);uint(r.quantity,MAX,true)
        check(t.asset.kind!=='erc721'||r.quantity==='1')
      }
    } else {
      shape(r,'address value')
      if(k==='metric6529') {
        if(t.metric==='level') uint(r.value,65535n)
        else if(t.metric==='tdh') uint(r.value,t.tdhDay==='none'?0n:M128)
        else signed(r.value,-S128,S128-1n)
      } else uint(r.value,k==='coin6529'?M128:MAX,balance(t))
    }
  }
}
// Compile static references separately so late schema defects win over early bad references.
function stepShape(s) {
  check(object(s));id(s.id)
  const refs=[]
  const ref=(k,type='seq')=>{id(k);refs.push([k,type])}
  const fields=(r,o='')=>shape(s,'id op '+r,o)
  const from=(r='',o='')=>{fields('from '+r,o);ref(s.from)}
  switch(s.op) {
    case 'measure':
      fields('from metric','tokenIds requireAll');ref(s.from,'holding');one(s.metric,'copies sets distinct')
      opt(s,'tokenIds',a=>list(a).forEach(x=>uint(x)))
      opt(s,'requireAll',v=>check(typeof v==='boolean'&&s.tokenIds&&s.metric!=='sets'))
      if(s.metric==='sets') check(s.tokenIds)
      break
    case 'union':case 'intersect':case 'breadth':case 'portfolio':
      if(s.op==='portfolio') {fields('sources policy');text(s.policy)}
      else fields('sources')
      list(s.sources).forEach(k=>ref(k,s.op==='portfolio'?'balance':'seq'))
      break
    case 'exclude': from('remove');list(s.remove).forEach(k=>ref(k));break
    case 'filter':
      from('input min','max');ref(s.input,'numeric');signed(s.min)
      opt(s,'max',v=>{signed(v);check(num(v,s.min)>=0)})
      break
    case 'rank':
      from('by','tieSeed');opt(s,'tieSeed',hex)
      for(const b of list(s.by)) {shape(b,'input direction');ref(b.input,'numeric');one(b.direction,'asc desc')}
      break
    case 'take':case 'draw':
      if(s.op==='take') from('','count bps remaining')
      else {from('seed','count bps weights');hex(s.seed);opt(s,'weights',k=>ref(k,'numeric'))}
      check(['count','bps','remaining'].filter(k=>has(s,k)).length===1)
      opt(s,'remaining',v=>check(v===true));opt(s,'count',uint);opt(s,'bps',v=>uint(v,10000n))
      break
    case 'grant':case 'split':
      if(s.op==='grant') {
        from('phase cap','amount quantities rounds');check(has(s,'amount')!==has(s,'quantities'))
        opt(s,'amount',v=>uint(v,MAX,true));opt(s,'quantities',k=>ref(k,'numeric'));opt(s,'rounds',v=>check(typeof v==='boolean'))
      } else {from('phase cap weights');ref(s.weights,'numeric')}
      id(s.phase);uint(s.cap)
      break
    case 'calc': {
      from('fn args');one(s.fn,'add mul sub div min max sqrt clamp percentile')
      const count=({sub:2,div:2,sqrt:1,clamp:3,percentile:1})[s.fn]
      for(const a of list(s.args)) {
        if(object(a)&&has(a,'constant')) {shape(a,'constant');signed(a.constant)}
        else {shape(a,'input','missing');ref(a.input,'numeric');opt(a,'missing',v=>check(v==='zero'))}
      }
      check(!count||s.args.length===count)
      break
    }
    case 'time':
      fields('history metric','threshold');ref(s.history,'history');one(s.metric,'min max average duration continuous')
      if(s.metric==='duration'||s.metric==='continuous') uint(s.threshold,MAX,true)
      else check(!has(s,'threshold'))
      break
    case 'participation':
      from('records metric');one(s.metric,'entries wins losses');list(s.records).forEach(k=>ref(k,'record'));break
    case 'account':from('metric');one(s.metric,'awarded room remaining');break
    case 'match':
      fields('groups')
      for(const g of list(s.groups)) {shape(g,'input seats');ref(g.input);uint(g.seats)}
      break
    default:fail('E_SCHEMA')
  }
  return refs
}
function lowerBound(t) {return t.snapshot?.at??t.snapshot?.blockTime??t.state?.blockTime??(t.kind==='history'?t.end:'0')}
function legalPosition(p,d) {
  return p.inputs.every(t=>num(d.at,lowerBound(t))>=0&&(t.kind!=='record'||pos(d,t)>0))&&
    (!p.claim||num(d.at,p.claim.opens)<=0)
}
function schema(p) {
  version(p)
  shape(p,'janus id chain unit inputs steps','perRecipient delivery budget groups decision successor claim')
  id(p.id);chain(p.chain);unit(p.unit,p.chain)
  if(!named(p.unit)||p.unit.kind==='right'||has(p,'budget')) uint(p.budget,capacity(p.unit))
  opt(p,'perRecipient',uint);opt(p,'groups',id);opt(p,'successor',id)
  opt(p,'delivery',rows=>delivery(rows,p.chain))
  list(p.inputs).forEach(t=>inputShape(t,p.chain))
  opt(p,'claim',a=>{
    check(named(p.unit)&&!p.delivery);shape(a,'chain opens until method')
    chain(a.chain);uint(a.opens);uint(a.until);text(a.method);check(num(a.opens,a.until)<0)
    for(const t of p.inputs) check(num(a.opens,t.kind==='record'?t.at:lowerBound(t))>=0)
  })
  opt(p,'decision',d=>{
    shape(d,'at index','population');uint(d.at);uint(d.index);opt(d,'population',id);check(legalPosition(p,d))
  })
  return list(p.steps).map(stepShape)
}
function references(p,refs) {
  unique([...p.inputs,...p.steps].map(t=>t.id),'E_ID')
  const types=new Map()
  function requireType(k,t) {check(types.get(k)?.includes(t),'E_REF')}
  for(const t of p.inputs) {
    const a=[t.kind]
    if(balance(t)) a.push('balance')
    if(holding(t)) a.push('holding')
    else if(!['history','groups','bindings'].includes(t.kind)) {
      a.push('seq')
      if(!['list','set'].includes(t.kind)) a.push('numeric')
    }
    types.set(t.id,a)
  }
  if(p.groups) requireType(p.groups,'groups')
  if(p.successor) requireType(p.successor,'groups')
  for(const t of p.inputs) {
    if(t.bindings) requireType(t.bindings,'bindings')
    if(t.historicalGroups) requireType(t.historicalGroups,'groups')
  }
  let award=false
  p.steps.forEach((s,i)=>{
    for(const [k,t] of refs[i]) requireType(k,t)
    if(s.op==='grant'||s.op==='split') award=true
    if(s.op==='split') check(currency(p.unit),'E_REF')
    if(s.remaining||s.metric==='remaining') check(p.budget,'E_REF')
    if(s.metric==='room') check(p.perRecipient,'E_REF')
    const a=['seq']
    if(['time','measure','breadth','portfolio','calc','participation','account'].includes(s.op)) a.push('numeric')
    types.set(s.id,a)
  })
  check(award,'E_REF')
  if(p.decision?.population) requireType(p.decision.population,'seq')
  for(const t of p.inputs) {
    if(t.rows) unique(t.rows.map(r=>rawKey(t,r)))
    if(t.mapping) unique(t.mapping.map(r=>r.address))
  }
  if(p.delivery) unique(p.delivery.map(r=>r.subject))
  for(const s of p.steps) {
    if(s.tokenIds) unique(s.tokenIds)
    if(s.op==='breadth'||s.op==='portfolio') unique(s.sources)
    if(s.op==='match') unique(s.groups.map(g=>g.input))
  }
  for(const t of p.inputs) if(t.mapping) {
    const addresses=new Set(t.rows.map(raw))
    check(addresses.size===t.mapping.length&&t.mapping.every(r=>addresses.has(r.address)),'E_MAP')
  }
}

const indexed=(a,k,v)=>new Map(a.map(x=>[x[k],v?x[v]:x]))
const resolve=(m,a)=>m?.get(a)??a
const entered=t=>t.result.decision?.entered
const attribution=t=>entered(t)??[...new Set(t.result.allocations.map(a=>a.recipient))]
function subjectAt(r,d) {
  let a=r.openingSubject
  for(const e of r.changes) {if(pos(e,d)>0) break; a=e.subject}
  return a
}
function coverage(ctx) {
  const {p,inputs,cal}=ctx
  unique(p.inputs.filter(t=>t.kind==='bindings').map(t=>t.network),'E_TIMELINE')
  for(const t of p.inputs) {
    const c=inputs.get(t.bindings)
    if(t.kind==='history') {
      if(t.network) check(t.network===(c?.network??p.chain),'E_TIMELINE')
      if(c) check(num(c.start,t.start)<=0&&num(c.end,t.end)>=0&&
        t.rows.every(r=>cal.get(t.bindings).has(r.address)),'E_TIMELINE')
    }
    if(t.kind==='record'&&c) {
      check(domain(c.network)==='evm'&&t.result.chain===c.network&&num(c.start,t.at)<=0&&num(t.at,c.end)<0,'E_TIMELINE')
      for(const a of attribution(t)) {
        const r=cal.get(t.bindings).get(a)
        check(r&&subjectAt(r,t)!=='unbound','E_TIMELINE')
      }
    }
  }
}
// A fact store uses array keys, preserving source and destination scope separately.
function facts(code) {
  const m=new Map()
  return (parts,v)=>{
    const k=JSON.stringify(parts)
    if(m.has(k)) check(m.get(k)===v,code)
    else m.set(k,v)
  }
}
function windowView(r,start,end) {
  let value=r.opening??r.openingSubject, before=value
  const changes=[]
  for(const e of r.changes) {
    if(num(e.at,end)>=0) break
    const next=e.value??e.subject
    if(num(e.at,start)<0) before=next
    else if(value!==next) changes.push([e.at,e.index,next])
    value=next
  }
  return [before,changes]
}
function compareWindow(windows,key,t,r) {
  const rows=getOr(windows,key,()=>[])
  for(const w of rows) {
    const a=max(BigInt(t.start),BigInt(w.t.start)),b=min(BigInt(t.end),BigInt(w.t.end))
    if(a<b) check(equal(windowView(r,a,b),windowView(w.r,a,b)),'E_BINDING')
  }
  rows.push({t,r})
}
// Count owners, not rows. At a boundary all retirements and openings precede event zero.
function uniqueOwners(rows) {
  const events=[]
  for(const {t,r} of rows) {
    let v=Number(r.opening)
    events.push({at:t.start,index:-1,address:r.address,delta:v})
    for(const e of r.changes) {
      events.push({at:e.at,index:e.index,address:r.address,delta:Number(e.value)-v})
      v=Number(e.value)
    }
    events.push({at:t.end,index:-1,address:r.address,delta:-v})
  }
  events.sort(pos)
  const counts=new Map()
  let i=0
  while(i<events.length) {
    const first=events[i]
    do {
      const {address,delta}=events[i++], n=(counts.get(address)??0)+delta
      if(n) counts.set(address,n);else counts.delete(address)
    } while(i<events.length&&pos(first,events[i])===0)
    check(counts.size<=1,'E_BINDING')
  }
}
function bindings(contexts) {
  const put=facts('E_BINDING'), times=new Map(),observations=[],windows=new Map(), owners=new Map()
  const scale=(c,u)=>{if(currency(u)) put(['scale',assetKey(c,u)],u.decimals)}
  for(const {p} of contexts) {
    scale(p.chain,p.unit)
    for(const t of p.inputs) {
      if(t.kind==='bindings'||(t.kind==='history'&&t.asset)) {
        const a=t.asset?assetKey(t.network,t.asset):'calendar|'+p.chain+'|'+t.network
        if(t.asset) scale(t.network,t.asset)
        for(const r of t.rows) {
          compareWindow(windows,a+'|'+r.address,t,r)
          if(t.asset?.kind==='erc721') getOr(owners,a,()=>[]).push({t,r})
        }
        continue
      }
      const s=t.snapshot??t.state
      if(!s) continue
      const declared=!!s.kind
      const key=[declared?'declared':'block',s.chain,s.number??s.height??s.at]
      if(!declared) {
        put(['root',...key],s.hash??s.root)
        const block=key.join('|')
        observations.push({block,p})
        if(s.blockTime!==undefined) {
          put(['timestamp',...key],s.blockTime)
          times.set(block,s.blockTime)
        }
      } else if(s.kind==='csv') put(['csv',s.evidence,t.kind,s.chain],canonical(t.rows))
      for(const r of t.mapping??[]) put(['mapping',p.chain,...key,r.address],r.recipient)
      const view=[...key,t.kind]
      if(balance(t)) {
        const u=t.asset??t
        scale(s.chain,u)
        for(const r of t.rows) put([...view,assetKey(s.chain,u),r.address],r.value)
      } else if(holding(t)) {
        const a=t.asset?[...view,t.asset.kind,t.asset.contract]:[...view,t.workId,t.classIndex]
        for(const r of t.rows) {
          const uniqueId=t.asset?t.asset.kind==='erc721':r.serial!=='0'
          if(!t.asset) put([...a,'mode'],uniqueId)
          if(uniqueId) put([...a,token(r)],r.address)
          else put([...a,token(r),r.address],r.quantity)
        }
      } else if(t.kind==='metric6529') {
        if(t.tdhDay!==undefined) put([...view,'day'],t.tdhDay)
        for(const r of t.rows) put([...view,t.metric,t.category,r.address],r.value)
      }
    }
  }
  for(const {block,p} of observations) if(times.has(block)) {
    const b=times.get(block)
    check((!p.decision||num(p.decision.at,b)>=0)&&(!p.claim||num(p.claim.opens,b)>=0),'E_BINDING')
  }
  for(const rows of owners.values()) uniqueOwners(rows)
}
function groupCheck(ctx) {
  const {p,groups,group}=ctx
  for(const m of groups.values()) for(const a of m.values()) check(!m.has(a),'E_GROUP')
  for(const t of p.inputs) {
    if(t.kind==='bindings') {
      const users=p.inputs.filter(x=>x.bindings===t.id)
      if(users.length&&users.every(u=>u.kind==='record')) continue
      for(const r of t.rows) {
        check(!group?.has(r.openingSubject)&&r.changes.every(e=>!group?.has(e.subject)),'E_GROUP')
      }
    } else if(t.kind==='metric6529') {
      const mapping=indexed(t.mapping??[],'address','recipient')
      unique(t.rows.map(r=>resolve(group,resolve(mapping,r.address))),'E_GROUP')
    }
  }
}
function validateRecord(t,c) {
  const o=t.result
  const ok=b=>check(b,'E_RECORD')
  ok((t.bindings||o.chain===c)&&digest(o)===t.resultHash)
  ok(!o.decision||pos(o.decision,t)===0)
  const winners=new Set(), roster=entered(t), invited=new Set(roster)
  if(roster) ok(roster.every((a,i)=>!i||roster[i-1]<a))
  let prev,amount=0n
  for(const r of o.allocations) {
    ok(!prev||prev.phase<r.phase||(prev.phase===r.phase&&prev.recipient<r.recipient))
    prev=r
    if(roster) ok(invited.has(r.recipient))
    winners.add(r.recipient);amount+=BigInt(r.amount)
  }
  ok(amount<=MAX&&total(o.grants.map(g=>BigInt(g.awarded)))===amount)
  ok(o.grants.every(g=>BigInt(g.awarded)+BigInt(g.unused)<=MAX))
  unique([...o.grants,...(o.matches??[])].map(g=>g.id),'E_RECORD')
  if(o.deliveries) ok(equal([...winners].sort(),o.deliveries.map(r=>r.subject)))
  for(const m of o.matches??[]) {
    unique(m.rows.map(r=>r.recipient),'E_RECORD')
    ok(m.rows.every(r=>valid(r.recipient,o.chain)))
  }
}
function historical(ctx,t,a) {
  return t.bindings ? subjectAt(ctx.cal.get(t.bindings).get(a),t)
    : resolve(ctx.groups.get(t.historicalGroups),a)
}
function decisions(contexts,graph=false) {
  const put=facts('E_RECORD')
  const byHash=new Map(contexts.map(x=>[x.planHash,x.p]))
  for(const ctx of contexts) {
    const {p,inputs}=ctx
    for(const t of records(p)) {
      if(!graph) validateRecord(t,p.chain)
      const h=t.result.planHash
      put([h],t.resultHash+'|'+t.at+'|'+(t.index??'0'))
      for(const a of attribution(t)) put([h,p.chain,a],historical(ctx,t,a))
      if(graph&&!byHash.get(h).decision) check(legalPosition(byHash.get(h),t),'E_RECORD')
    }
    if(!graph) for(const s of p.steps) if(s.op==='participation') {
      const seq=s.records.map(id=>inputs.get(id))
      unique(seq.map(t=>t.result.planHash),'E_RECORD')
      check(seq.every((t,i)=>(!i||pos(seq[i-1],t)<0)&&(s.metric==='wins'||entered(t))),'E_RECORD')
    }
  }
}
function ordered(values) {return {values,seq:[...values.keys()].sort()}}
function tables(ctx) {
  const {p,inputs,group,successor,tables,current,unmerged}=ctx
  for(const s of p.steps) if(s.op==='portfolio') {
    unique(s.sources.map(k=>{const t=inputs.get(k);return assetKey(source(t),t.asset??t)}),'E_PORTFOLIO')
  }
  for(const t of p.inputs) {
    if(['groups','history','bindings'].includes(t.kind)) continue
    const values=new Map()
    if(t.kind==='record') {
      const final=a=>resolve(successor,historical(ctx,t,a))
      const entries=new Set(attribution(t).map(final))
      for(const a of entries) if(group?.has(a)) unmerged.add(a)
      for(const r of t.result.allocations) add(values,final(r.recipient),BigInt(r.amount))
      tables.set(t.id,{...ordered(values),entries})
      continue
    }
    const mapping=indexed(t.mapping??[],'address','recipient')
    for(const r of t.rows) {
      if(t.walletMin&&num(r.value,t.walletMin)<0) continue
      const a=resolve(group,resolve(mapping,raw(r)))
      current.add(a)
      if(holding(t)) add(getOr(values,a,()=>new Map()),token(r),BigInt(r.quantity))
      else if(typeof r==='string') values.set(a,1n)
      else {add(values,a,BigInt(r.value));check(values.get(a)<=MAX,'E_OVERFLOW')}
    }
    tables.set(t.id,t.kind==='list'?{seq:[...values.keys()]}:ordered(values))
  }
}
function prepare(p) {
  const refs=schema(p)
  references(p,refs)
  const groups=new Map(),cal=new Map()
  for(const t of p.inputs) {
    if(t.kind==='groups') groups.set(t.id,indexed(t.rows,'address','representative'))
    if(t.kind==='bindings') cal.set(t.id,indexed(t.rows,'address'))
  }
  const ctx={p,inputs:indexed(p.inputs,'id'),groups,group:groups.get(p.groups),successor:groups.get(p.successor),cal,
    tables:new Map(),current:new Set(),unmerged:new Set(),planHash:digest(p)}
  coverage(ctx)
  bindings([ctx])
  groupCheck(ctx)
  decisions([ctx])
  tables(ctx)
  return ctx
}

// Merge a wallet's balance and binding edits first. Sample the sum of all deltas at each key.
function timeTable(ctx,s) {
  const h=ctx.inputs.get(s.history), cal=ctx.cal.get(h.bindings)
  const deltas=new Map(),start=BigInt(h.start),end=BigInt(h.end)
  function change(subject,at,index,diff) {
    if(subject==='unbound') return
    const stream=getOr(deltas,subject,()=>({opening:0n,events:new Map()}))
    if(at===undefined) stream.opening+=diff
    else {
      const event=getOr(stream.events,at+'|'+index,()=>({at,index,diff:0n}))
      event.diff+=diff
    }
  }
  for(const r of h.rows) {
    const binding=cal?.get(r.address)
    let subject=binding?binding.openingSubject:resolve(ctx.group,r.address)
    const events=r.changes.slice()
    for(const e of binding?.changes??[]) {
      if(num(e.at,h.start)<0) subject=e.subject
      else if(num(e.at,h.end)<0) events.push(e)
    }
    let amount=BigInt(r.opening)
    change(subject,undefined,undefined,amount)
    events.sort(pos)
    for(let i=0;i<events.length;) {
      const {at,index}=events[i]
      change(subject,at,index,-amount)
      do {
        const e=events[i++]
        if(e.value!==undefined) amount=BigInt(e.value)
        else subject=e.subject
      } while(i<events.length&&events[i].at===at&&events[i].index===index)
      change(subject,at,index,amount)
    }
  }
  const values=new Map(),threshold=BigInt(s.threshold??'1')
  for(const [a,row] of deltas) {
    let v=row.opening,lo=v,hi=v,weighted=0n,last=start,duration=0n,continuous=0n
    const advance=at=>{
      const elapsed=at-last
      weighted+=elapsed*v
      if(v>=threshold) {duration+=elapsed;continuous+=elapsed}
      else continuous=0n
      last=at
    }
    for(const e of [...row.events.values()].sort(pos)) {
      advance(BigInt(e.at));v+=e.diff
      lo=min(lo,v);hi=max(hi,v)
    }
    advance(end)
    check(hi<=MAX,'E_OVERFLOW')
    values.set(a,({min:lo,max:hi,average:weighted/(end-start),duration,continuous})[s.metric])
    ctx.current.add(a)
  }
  return ordered(values)
}
function calculate(fn,args) {
  const [a,b,c]=args
  switch(fn) {
    case 'add':return total(args)
    case 'mul':return args.reduce((x,y)=>x*y,1n)
    case 'sub':return a-b
    case 'div':check(b>0n,'E_DOMAIN');return a/b-(a%b<0n?1n:0n)
    case 'min':return args.reduce(min)
    case 'max':return args.reduce(max)
    case 'clamp':check(b<=c,'E_DOMAIN');return max(b,min(a,c))
    case 'sqrt': {
      check(a>=0n,'E_DOMAIN')
      if(a<2n) return a
      let x=a,y=(a+1n)/2n
      while(y<x) {x=y;y=(x+a/x)/2n}
      return x
    }
    case 'percentile':return a
  }
}
function percentiles(values) {
  const v=[...values.values()].sort(cmp),ranks=new Map()
  for(let i=0;i<v.length;) {
    let j=i+1
    while(j<v.length&&v[i]===v[j]) j++
    ranks.set(v[i],v.length===1?10000n:5000n*BigInt(i+j-1)/BigInt(v.length-1))
    i=j
  }
  for(const [a,x] of values) values.set(a,ranks.get(x))
}
function matching(s,seq) {
  const seats=[],owner=new Map()
  let scans=0
  for(const {input,seats:n} of s.groups) {
    const bound=Math.min(Number(n),seq(input).length)
    for(let i=0;i<bound;i++) {
      const next={group:input}
      const queue=[next],prev=new Map([[next,null]])
      let found=false
      search: for(const seat of queue) for(const a of seq(seat.group)) {
        if(++scans>50000000) fail('limit')
        const occupant=owner.get(a)
        if(occupant) {
          if(!prev.has(occupant)) {prev.set(occupant,seat);queue.push(occupant)}
        } else {
          let free=a
          for(let cur=seat;cur;cur=prev.get(cur)) {
            owner.set(free,cur)
            const displaced=cur.recipient
            cur.recipient=free;free=displaced
          }
          seats.push(next);found=true;break search
        }
      }
      if(!found) break
    }
  }
  return seats
}
function draw(s,candidates,k,weights,sum) {
  // A Fenwick tree removes full weights while preserving ascending address order.
  const a=candidates.slice().sort(),tree=new Array(a.length+1).fill(0n)
  const adjust=(i,w)=>{for(i++;i<tree.length;i+=i&-i) tree[i]+=w}
  a.forEach((r,i)=>adjust(i,weights.get(r)))
  const winners=[],range=MAX+1n
  let counter=0n
  while(winners.length<k) {
    const x=BigInt('0x'+sha('janus:2:draw:'+s.seed+':'+s.id+':'+counter++))
    if(x>=range/sum*sum) continue
    let t=x%sum,i=0
    for(let bit=2**Math.floor(Math.log2(a.length));bit>=1;bit/=2) {
      const j=i+bit
      if(j<=a.length&&tree[j]<=t) {i=j;t-=tree[j]}
    }
    const w=weights.get(a[i])
    adjust(i,-w);sum-=w;winners.push(a[i])
  }
  return winners
}
function rounds(candidates,requests,room,budget) {
  const wants=candidates.map(a=>min(requests.get(a),room(a)))
  let lo=0n,hi=wants.reduce(max,0n)
  while(lo<hi) {
    const mid=(lo+hi+1n)/2n
    if(total(wants.map(w=>min(w,mid)))<=budget) lo=mid
    else hi=mid-1n
  }
  const awards=wants.map(w=>min(w,lo))
  let left=budget-total(awards)
  return new Map(candidates.map((a,i)=>{
    if(left&&awards[i]<wants[i]) {awards[i]++;left--}
    return [a,awards[i]]
  }))
}
function split(candidates,cap,weights,sum,room) {
  let active=candidates
  const awards=new Map()
  if(room) while(active.length) {
    const filled=active.filter(a=>cap*weights.get(a)>=sum*room(a))
    if(!filled.length) break
    for(const a of filled) {awards.set(a,room(a));cap-=room(a);sum-=weights.get(a)}
    active=active.filter(a=>!awards.has(a))
  }
  const residues=new Map()
  let left=cap
  for(const a of active) {
    const x=cap*weights.get(a)
    awards.set(a,x/sum);residues.set(a,x%sum);left-=x/sum
  }
  if(left&&active.length) {
    const order=active.slice().sort((a,b)=>cmp(residues.get(b),residues.get(a))||cmp(a,b))
    for(let i=0;i<Number(left);i++) add(awards,order[i],1n)
  }
  return awards
}
function execute(ctx) {
  const {p,planHash,tables,current,inputs}=ctx
  const values=k=>tables.get(k).values,seq=k=>tables.get(k).seq
  const gifts=new Map(), totals=new Map(), grants=[],matches=[]
  let spent=0n,storedRows=0
  const awarded=a=>totals.get(a)??0n
  const room=a=>BigInt(p.perRecipient??MAX)-awarded(a)
  const remaining=()=>BigInt(p.budget??MAX)-spent
  function step(s) {
    const from=s.from?seq(s.from):undefined
    const combined=keys=>{
      const all=new Set()
      for(const k of new Set(keys)) for(const a of seq(k)) all.add(a)
      return all
    }
    const required=[]
    if(s.input) required.push(s.input)
    if(s.weights) required.push(s.weights)
    if(s.quantities) required.push(s.quantities)
    for(const b of s.by??[]) required.push(b.input)
    for(const a of s.args??[]) if(a.input&&!a.missing) required.push(a.input)
    for(const k of new Set(required)) check(from.every(a=>values(k).has(a)),'E_MISSING')
    let weights,sum
    if(s.op==='draw'||s.op==='split') {
      weights=s.weights?values(s.weights):new Map(from.map(a=>[a,1n]))
      check(from.every(a=>weights.get(a)>0n),'E_WEIGHT')
      sum=total(from.map(a=>weights.get(a)))
      check(sum<=MAX,'E_OVERFLOW')
    }
    const target=()=>s.bps?Number(BigInt(from.length)*BigInt(s.bps)/10000n):
      Math.min(from.length,Number(s.remaining?remaining():s.count))
    const out=new Map()
    switch(s.op) {
      case 'measure': {
        const ids=s.tokenIds&&new Set(s.tokenIds)
        for(const [a,entries] of values(s.from)) {
          const counts=[...entries].filter(([k])=>!ids||ids.has(k)).map(([,v])=>v)
          if(!counts.length||((s.metric==='sets'||s.requireAll)&&counts.length!==ids.size)) continue
          out.set(a,s.metric==='sets'?counts.reduce(min):s.metric==='copies'?total(counts):BigInt(counts.length))
        }
        return ordered(out)
      }
      case 'union':return {seq:[...combined(s.sources)]}
      case 'intersect': {
        const others=[...new Set(s.sources)].slice(1).map(k=>new Set(seq(k)))
        return {seq:seq(s.sources[0]).filter(a=>others.every(set=>set.has(a)))}
      }
      case 'exclude': {
        const remove=combined(s.remove)
        return {seq:from.filter(a=>!remove.has(a))}
      }
      case 'filter':return {seq:from.filter(a=>{
        const v=values(s.input).get(a)
        return v>=BigInt(s.min)&&(s.max===undefined||v<=BigInt(s.max))
      })}
      case 'rank': {
        const tie=s.tieSeed&&new Map(from.map(a=>[a,sha('janus:2:tie:'+s.tieSeed+':'+s.id+':'+a)]))
        return {seq:from.slice().sort((a,b)=>{
          for(const {input,direction} of s.by) {
            const v=values(input),d=cmp(v.get(a),v.get(b))
            if(d) return direction==='asc'?d:-d
          }
          return (tie&&cmp(tie.get(a),tie.get(b)))||cmp(a,b)
        })}
      }
      case 'take':return {seq:from.slice(0,target())}
      case 'draw':return {seq:draw(s,from,target(),weights,sum)}
      case 'breadth':
        for(const k of s.sources) for(const a of seq(k)) add(out,a,1n)
        return ordered(out)
      case 'portfolio': {
        const scale=k=>BigInt(inputs.get(k).asset?.decimals??inputs.get(k).decimals)
        const d=s.sources.map(scale).reduce(max)
        for(const k of s.sources) {
          const factor=10n**(d-scale(k))
          for(const [a,v] of values(k)) add(out,a,factor*v)
        }
        return ordered(out)
      }
      case 'time':return timeTable(ctx,s)
      case 'calc':
        for(const a of from) out.set(a,calculate(s.fn,s.args.map(arg=>
          arg.input?(values(arg.input).get(a)??0n):BigInt(arg.constant))))
        if(s.fn==='percentile') percentiles(out)
        return {seq:from,values:out}
      case 'account':
        for(const a of from) out.set(a,s.metric==='awarded'?awarded(a):s.metric==='remaining'?remaining():room(a))
        return {seq:from,values:out}
      case 'participation':
        for(const a of from) {
          let wins=0n,entries=0n,losses=0n
          for(const k of s.records) {
            const t=tables.get(k)
            if(!t.entries.has(a)) continue
            entries++
            if(t.values.has(a)) {wins++;losses=0n}
            else losses++
          }
          out.set(a,({wins,entries,losses})[s.metric])
        }
        return {seq:from,values:out}
      case 'match': {
        const rows=matching(s,seq)
        matches.push({id:s.id,rows})
        return {seq:rows.map(r=>r.recipient)}
      }
      case 'grant':case 'split': {
        const cap=BigInt(s.cap)
        let amounts
        if(s.op==='split') amounts=split(from,cap,weights,sum,p.perRecipient?room:null)
        else {
          amounts=s.quantities?values(s.quantities):new Map(from.map(a=>[a,BigInt(s.amount)]))
          check(from.every(a=>amounts.get(a)>=0n),'E_DOMAIN')
          if(s.rounds) amounts=rounds(from,amounts,room,min(cap,remaining()))
        }
        const winners=from.filter(a=>amounts.get(a)>0n)
        const amount=total(winners.map(a=>amounts.get(a)))
        spent+=amount
        check(spent<=MAX,'E_OVERFLOW');check(amount<=cap,'E_CAP')
        check(remaining()>=0n,'E_BUDGET')
        for(const a of winners) {
          const v=amounts.get(a)
          check(v<=room(a),'E_LIMIT')
          add(totals,a,v);add(getOr(gifts,s.phase,()=>new Map()),a,v)
        }
        grants.push({id:s.id,awarded:String(amount),unused:String(cap-amount)})
        return {seq:winners}
      }
    }
  }
  for(const s of p.steps) {
    const result=step(s)
    storedRows+=result.seq.length
    if(storedRows>2000000) fail('limit')
    if(result.values) for(const v of result.values.values()) check(v<=MAX&&v>=-MAX,'E_OVERFLOW')
    tables.set(s.id,result)
  }
  const allocations=[]
  for(const phase of [...gifts.keys()].sort()) {
    const rows=gifts.get(phase)
    for(const recipient of [...rows.keys()].sort()) allocations.push({phase,recipient,amount:String(rows.get(recipient))})
  }
  const result={janus:V,chain:p.chain,planHash,allocations,grants},winners=[...totals.keys()].sort()
  if(matches.length) result.matches=matches
  if(p.delivery) {
    const routes=indexed(p.delivery,'subject')
    check(winners.every(a=>routes.has(a)),'E_DELIVERY')
    result.deliveries=winners.map(a=>routes.get(a))
  }
  if(p.decision) {
    const {at,index,population}=p.decision
    result.decision={at,index}
    if(population) {
      const roster=seq(population).slice().sort(),set=new Set(roster)
      check(winners.every(a=>set.has(a)),'E_RECORD')
      result.decision.entered=roster
    }
  }
  const warnings={}
  const warn=(name,arr)=>{if(arr.length) warnings[name]=arr.sort()}
  warn('successorSources',[...current].filter(a=>ctx.successor?.has(a)))
  warn('unmergedSubjects',[...ctx.unmerged])
  warn('uncheckedUnits',records(p).filter(t=>!t.expectedUnit).map(t=>t.id))
  if(spent&&!p.decision) warnings.undated=true
  if(winners.length&&equal(winners,result.decision?.entered)) warnings.winnersOnly=true
  return Object.assign(ctx,{result,resultHash:digest(result),spent,warnings,key:assetKey(p.chain,p.unit)})
}
const plan=p=>execute(prepare(p))

// A valid data field cannot contain a quote, comma or newline. Parse quoted cells
// explicitly so header decoding and terminal line handling use the same grammar.
function csv(kind,c,path) {
  recode('E_CSV',()=>{one(kind,'set list scores');chain(c)})
  const bytes=read(path)
  const lines=decode(bytes,'E_CSV').split(/\r?\n/)
  if(lines.at(-1)==='') lines.pop()
  const header=kind==='scores'?['address','value']:['address']
  const rows=[]
  if(lines.length>2000000) fail('limit')
  const cell=/(?:"((?:[^"\r\n]|"")*)"|([^",\r\n]*))(,|$)/y
  check(lines.length,'E_CSV')
  for(const [i,line] of lines.entries()) {
    const fields=[]
    cell.lastIndex=0
    while(true) {
      const m=cell.exec(line)
      check(m,'E_CSV')
      check(fields.length<header.length,'E_CSV')
      fields.push(m[1]===undefined?m[2]:m[1].replaceAll('""','"'))
      if(!m[3]) break
    }
    check(fields.length===header.length,'E_CSV')
    if(!i) {check(equal(fields,header),'E_CSV');continue}
    const [a,value]=fields
    check(valid(a,c),'E_CSV')
    if(kind==='scores') {recode('E_CSV',()=>uint(value));rows.push({address:a,value})}
    else rows.push(a)
  }
  unique(rows.map(raw))
  return {evidence:sha(bytes),rows}
}
const pair=(phase,subject)=>phase+'|'+subject
const rowKey=r=>pair(r.phase,r.recipient)
const releaseKey=(h,r)=>h+'|'+rowKey(r)
function claims(ctx,j) {
  const {p,result,planHash,resultHash}=ctx
  check(p.claim,'E_REF')
  version(j);shape(j,'janus planHash resultHash claims');hex(j.planHash);hex(j.resultHash)
  for(const r of list(j.claims,true)) {
    shape(r,'phase subject address at evidence')
    id(r.phase);address(r.subject,p.chain);address(r.address,p.claim.chain);uint(r.at);hex(r.evidence)
  }
  check(planHash===j.planHash&&resultHash===j.resultHash,'E_LINK')
  unique(j.claims.map(r=>pair(r.phase,r.subject)))
  unique(j.claims.map(r=>r.evidence))
  const left=new Map(result.allocations.map(a=>[rowKey(a),a]))
  let last=p.claim.opens
  const routes=j.claims.map(r=>{
    const k=pair(r.phase,r.subject)
    check(num(r.at,last)>=0&&num(r.at,p.claim.until)<0&&left.has(k),'E_CLAIM')
    const {amount}=left.get(k)
    left.delete(k);last=r.at
    return {...r,amount}
  })
  return {janus:V,planHash,resultHash,journalHash:digest(j),routes,unclaimed:[...left.values()]}
}
function bookSchema(b) {
  version(b)
  shape(b,'janus id source inventory evidence plans','opening releases supersedes closing')
  id(b.id);text(b.source)
  check(has(b,'supersedes')===has(b,'closing'))
  opt(b,'supersedes',hex);opt(b,'closing',a=>list(a,true).forEach(hex))
  opt(b,'opening',d=>{shape(d,'at index');uint(d.at);uint(d.index)})
  list(b.plans).forEach(p=>check(object(p)))
  list(b.evidence,true).forEach(p=>check(object(p)))
  if(has(b,'releases')) for(const r of list(b.releases)) {
    shape(r,'planHash phase recipient amount evidence')
    hex(r.planHash);id(r.phase);address(r.recipient);uint(r.amount,MAX,true);hex(r.evidence)
  }
  for(const r of list(b.inventory)) {
    shape(r,'chain unit capacity committed')
    chain(r.chain,true);unit(r.unit,r.chain,true);dec(r.capacity);dec(r.committed)
  }
  recode('E_STOCK',()=>{
    for(const r of b.inventory) {
      chain(r.chain);unit(r.unit,r.chain)
      uint(r.capacity,capacity(r.unit));uint(r.committed,BigInt(r.capacity))
    }
  })
}
function families() {
  const put=facts('E_ASSET')
  return ({chain:c,unit:u})=>{
    if(u.contract) put([c,u.contract],u.kind)
    if(u.kind==='nft6529') put([c,u.workId,u.classIndex],u.serial==='0')
  }
}
const matchesEdge=(t,ctx)=>equal(t.result,ctx.result)&&(!t.expectedUnit||equal(t.expectedUnit,ctx.p.unit))
function dependencies(evidence,active,roots) {
  const all=[...evidence,...active],nodes=indexed(all,'planHash')
  unique(all.map(x=>x.planHash))
  // The largest active index reachable below each vertex suffices to check all
  // transitive active order constraints and dependencies of charged evidence.
  const order=new Map(all.map((x,i)=>[x,i-evidence.length]))
  const reached=new Map(),path=new Set()
  function visit(ctx) {
    if(reached.has(ctx)) return reached.get(ctx)
    check(!path.has(ctx),'E_LINK')
    path.add(ctx)
    let highest=-1
    const i=order.get(ctx)
    for(const t of records(ctx.p)) {
      const parent=nodes.get(t.result.planHash)
      check(parent&&matchesEdge(t,parent),'E_LINK')
      const j=order.get(parent)
      if(i<0&&j<0) check(j<i,'E_LINK')
      highest=Math.max(highest,j,visit(parent))
    }
    if(i>=0) check(highest<i,'E_LINK')
    reached.set(ctx,highest)
    path.delete(ctx)
    return highest
  }
  for(const ctx of [...active,...roots]) visit(ctx)
  check(reached.size===all.length,'E_LINK')
  return reached
}
function book(b) {
  bookSchema(b)
  const keys=b.inventory.map(r=>assetKey(r.chain,r.unit))
  unique(keys)
  const stock=new Map(keys.map((k,i)=>[k,b.inventory[i]])),family=families()
  b.inventory.forEach(family)
  const replay=p=>recode('E_PLAN',()=>plan(p))
  const evidence=b.evidence.map(replay),active=b.plans.map(replay),all=[...evidence,...active]
  const charged=evidence.filter(x=>x.spent&&stock.has(x.key))
  const deps=dependencies(evidence,active,b.supersedes?charged:[])
  bindings(all);decisions(all,true)
  for(const x of evidence) {
    family(x.p)
    if(stock.has(x.key)) check(equal(x.p.unit,stock.get(x.key).unit),'E_ASSET')
  }
  const attributed=new Map(),releases=new Map(),debits=new Map(),unlistedEvidence=[]
  for(const x of evidence) if(x.spent&&!stock.has(x.key))
    unlistedEvidence.push({planHash:x.planHash,awarded:String(x.spent)})
  const lookup=indexed(charged,'planHash')
  for(const x of charged) {
    check(deps.get(x)<0&&b.opening&&x.p.decision&&pos(x.p.decision,b.opening)<=0,'E_COMMITTED')
    add(attributed,x.key,x.spent)
  }
  if(b.opening) for(const x of active) check(x.p.decision&&pos(x.p.decision,b.opening)>0,'E_COMMITTED')
  const allocationMaps=new Map()
  for(const r of b.releases??[]) {
    const x=lookup.get(r.planHash),key=releaseKey(r.planHash,r)
    check(x&&!releases.has(key),'E_COMMITTED')
    const amounts=getOr(allocationMaps,x,()=>new Map(x.result.allocations.map(a=>[rowKey(a),a.amount])))
    check(amounts.has(rowKey(r))&&num(r.amount,amounts.get(rowKey(r)))<=0,'E_COMMITTED')
    releases.set(key,r)
    add(attributed,x.key,-BigInt(r.amount))
  }
  const openingEvidence=b.inventory.map(({chain,unit,committed},i)=>{
    const n=attributed.get(keys[i])??0n
    check(n<=BigInt(committed),'E_COMMITTED')
    return {chain,unit,committed,attributed:String(n),unattributed:String(BigInt(committed)-n)}
  })
  const entries=active.map(x=>{
    family(x.p);check(stock.has(x.key),'E_UNLISTED')
    check(equal(stock.get(x.key).unit,x.p.unit),'E_ASSET')
    add(debits,x.key,x.spent)
    return {planHash:x.planHash,resultHash:x.resultHash,awarded:String(x.spent)}
  })
  const balances=b.inventory.map((r,i)=>{
    const awarded=debits.get(keys[i])??0n
    const remaining=BigInt(r.capacity)-BigInt(r.committed)-awarded
    check(remaining>=0n,'E_INVENTORY')
    return {...r,awarded:String(awarded),remaining:String(remaining)}
  })
  const receipt={janus:V,bookHash:digest(b),entries,balances}
  return {b,all,active,evidence,charged,releases,receipt,openingEvidence,unlistedEvidence}
}
const prefix=(a,b)=>a.length<=b.length&&a.every((x,i)=>equal(x,b[i]))
function extend(old,next) {
  const {b}=next
  for(const k of ['id','source','inventory','opening','releases','supersedes','closing'])
    check(equal(old.b[k],b[k]),'E_PREFIX')
  check(prefix(old.b.plans,b.plans)&&prefix(old.b.evidence,b.evidence)&&old.active.length<next.active.length,'E_PREFIX')
  check(next.charged.length===old.charged.length,'E_PREFIX')
  return next.receipt
}
function replace(old,next,paths) {
  const previousHash=old.receipt.bookHash,bookHash=next.receipt.bookHash
  const {b}=next,inv=x=>x.b.inventory.map(({chain,unit})=>({chain,unit}))
  check(b.supersedes===previousHash&&b.opening&&(!old.b.opening||pos(b.opening,old.b.opening)>0)&&
    equal(inv(old),inv(next)),'E_REPLACE')
  const prior=[...old.charged,...old.active.filter(x=>x.spent)]
  const withClaims=prior.filter(x=>x.p.claim)
  check(paths.length===withClaims.length&&b.closing.length===withClaims.length,'E_CLOSING')
  const routedKeys=new Set()
  recode('E_CLOSING',()=>withClaims.forEach((x,i)=>{
    const receipt=claims(x,document(paths[i]))
    check(receipt.journalHash===b.closing[i],'E_CLOSING')
    for(const r of receipt.routes) {
      check(num(r.at,b.opening.at)<=0,'E_CLOSING')
      routedKeys.add(x.planHash+'|'+pair(r.phase,r.subject))
    }
  }))
  if(old.b.supersedes) {
    const n=old.charged.filter(x=>x.p.claim).length
    check(equal(old.b.closing,b.closing.slice(0,n)),'E_CLOSING')
  }
  const present=next.charged.map(x=>x.planHash)
  const lineage=equal(prior.map(x=>x.planHash),present),kept=new Set(present)
  const reserves=old.openingEvidence.every((r,i)=>num(r.unattributed,next.openingEvidence[i].unattributed)<=0)
  const awards=[]
  for(const x of prior) for(const row of x.result.allocations) {
    const {planHash}=x,key=releaseKey(planHash,row)
    const first=old.releases.get(key),last=next.releases.get(key)
    const before=first?.amount??'0',after=last?.amount??'0',routed=routedKeys.has(key)
    const carried=kept.has(planHash)?String(BigInt(row.amount)-BigInt(after)):'0'
    const change=num(after,before),same=first?.evidence===last?.evidence
    let state='carried'
    if(!kept.has(planHash)) state='missing'
    else if(routed&&(before!=='0'||after!=='0')) state='routedConflict'
    else if(change<0||(change===0&&first&&!same)||(change>0&&same)) state='revisionConflict'
    else if(after!=='0') state='released'
    awards.push({planHash,...row,before,after,carried,routed,state})
  }
  const clean=lineage&&reserves&&awards.every(x=>x.state==='carried'||x.state==='released')
  return {janus:V,previousHash,bookHash,status:clean?'reconciled':'disagreement',awards,lineage,reserves}
}

function sources(nodes) {
  return nodes.flatMap(({p,planHash})=>p.inputs.map(t=>({planHash,id:t.id,status:'unchecked'})))
    .sort((a,b)=>cmp(a.planHash,b.planHash)||cmp(a.id,b.id))
}
function overview(all) {
  const positions=new Map(),planWarnings=[]
  let edges=0,rosters=0
  for(const {p,planHash,warnings} of all) {
    if(Object.keys(warnings).length) planWarnings.push({planHash,...warnings})
    if(p.decision) {
      const {at,index}=p.decision
      getOr(positions,at+'|'+index,()=>({at,index,planHashes:[]})).planHashes.push(planHash)
    }
    for(const r of records(p)) {edges++;if(entered(r)) rosters++}
  }
  const sharedPositions=[...positions.values()].filter(r=>r.planHashes.length>1).sort(pos)
  for(const r of sharedPositions) r.planHashes.sort()
  const entry=!edges?'none':!rosters?'uncommitted':edges===rosters?'committed':'partial'
  return {entry,planWarnings:planWarnings.sort((a,b)=>cmp(a.planHash,b.planHash)),sharedPositions}
}
function links(root,paths,report) {
  const pool=new Map(),reached=new Map(),active=new Set()
  let limited=false
  if(report.ancestry) report.ancestry='incomplete'
  for(const file of paths) {
    try {
      const p=document(file)
      if(object(p)) {
        const h=optionalHash(p)
        if(h&&!pool.has(h)) pool.set(h,p)
      }
    } catch(e) {
      if(e.code==='limit'||e instanceof RangeError) limited=true
      else if(!(e instanceof Fault)) throw e
    }
  }
  function visit(x) {
    active.add(x.planHash)
    for(const t of records(x.p)) {
      const parentHash=t.result.planHash
      function reject(reason) {
        report.failedLink={planHash:x.planHash,id:t.id,parentHash,reason}
        fail(reason==='missing'?'unavailable':'disagreement')
      }
      if(active.has(parentHash)) reject('cycle')
      if(!pool.has(parentHash)) {
        if(limited) fail('limit')
        reject('missing')
      }
      const known=reached.has(parentHash)
      const parent=known?reached.get(parentHash):attempt(()=>plan(pool.get(parentHash)))
      if(parent.error) reject('rejected')
      if(!equal(parent.result,t.result)) reject('result')
      if(t.expectedUnit&&!equal(t.expectedUnit,parent.p.unit)) reject('unit')
      if(!known) {reached.set(parentHash,parent);visit(parent)}
    }
    active.delete(x.planHash)
  }
  visit(root)
  const all=[root,...reached.values()]
  const {sharedPositions,planWarnings,entry}=overview(all)
  Object.assign(report,{sources:sources(all),parentHashes:[...reached.keys()].sort(),parents:reached.size,
    unused:paths.length-reached.size,sharedPositions,planWarnings})
  const graph=attempt(()=>{bindings(all);decisions(all,true);return {}})
  if(graph.error) {report.error=graph.error;fail('inconsistent')}
  if(report.ancestry) report.ancestry='verified'
  report.entry=entry
}
// Review scope is mandatory even when a verification request fails before file access.
function emptyReport(command) {
  const report={ok:false}
  if(!['verify','verify-book','verify-claims'].includes(command)) return report
  Object.assign(report,{sources:[],authority:'unchecked',settlement:'unchecked'})
  if(command==='verify-book') Object.assign(report,{supplyEvidence:'unchecked',concurrentAcceptance:'unchecked'})
  if(command==='verify-claims') Object.assign(report,{authorization:'unchecked',fulfillment:'unchecked',concurrentAcceptance:'unchecked'})
  return report
}
function failure(args,status) {
  return {...emptyReport(Array.isArray(args)?args[0]:undefined),status}
}
function verify({command,files,pins,parents}) {
  const isBook=command==='verify-book',isClaim=command==='verify-claims'
  const publication=files[isClaim?2:1]
  const report=emptyReport(command)
  function pin(kind,value) {if(has(pins,kind)) check(pins[kind]===value,'integrity')}
  let root,ledger
  try {
    const computed=attempt(()=>{
      if(isBook) {
        ledger=book(document(files[0],pins.book))
        const {receipt,all}=ledger
        report.bookHash=receipt.bookHash;report.receiptHash=digest(receipt);report.sources=sources(all)
        return receipt
      }
      root=plan(document(files[0],pins.plan))
      report.planHash=root.planHash;report.resultHash=root.resultHash
      if(records(root.p).length) report.ancestry='unchecked'
      report.sources=sources([root])
      if(!isClaim) {
        Object.assign(report,root.warnings)
        return root.result
      }
      pin('result',root.resultHash)
      check(root.p.claim,'E_REF')
      const receipt=claims(root,document(files[1],pins.journal))
      report.journalHash=receipt.journalHash;report.receiptHash=digest(receipt)
      return receipt
    })
    if(computed.error) report.error=computed.error
    if(publication!==undefined) {
      const bytes=read(publication)
      const supplied=recode('integrity',()=>parse(bytes))
      const h=optionalHash(supplied)
      pin(isBook||isClaim?'receipt':'result',h)
      const match=h!==undefined&&equal(supplied,computed)
      report.comparison=match?'matched':'disagreement'
      if(!match&&h!==undefined) report.suppliedHash=h
      if(computed.error) fail('rejected')
      if(!match) fail('disagreement')
    } else {
      if(computed.error) fail('rejected')
      pin('result',root.resultHash)
    }
    if(parents) links(root,parents,report)
    if(isBook) Object.assign(report,overview(ledger.all),{openingEvidence:ledger.openingEvidence,unlistedEvidence:ledger.unlistedEvidence})
    report.ok=true
    report.status=publication===undefined?'linked':'matched'
  } catch(e) {
    if(e instanceof RangeError) report.status='limit'
    else if(e instanceof Fault) report.status=e.code
    else throw e
  }
  return report
}
const specs=new Map([
  ['plan',[1]],['book',[1]],['extend',[2]],['replace',[2,Infinity]],
  ['csv',[3]],['check-csv',[3]],['claims',[2]],['extend-claims',[3]],
  ['verify',[1,2,'plan result']],['verify-book',[2,2,'book receipt']],
  ['verify-claims',[3,3,'plan result journal receipt']]
])
function options(args) {
  check(Array.isArray(args)&&args.every(x=>typeof x==='string'),'usage')
  const [command,...rest]=args
  check(specs.has(command),'usage')
  const [low,high=low,allowed='']=specs.get(command)
  const files=[],pins=Object.create(null)
  let parents,i=0
  const flag=x=>x.startsWith('--')
  while(i<rest.length&&!flag(rest[i])) files.push(rest[i++])
  check(files.length>=low&&files.length<=high,'usage')
  while(i<rest.length) {
    const option=rest[i++]
    if(option==='--links') {
      parents=rest.slice(i)
      check(command==='verify'&&!parents.some(flag),'usage')
      break
    }
    const name=words(allowed).find(s=>'--'+s+'-hash'===option)
    check(name&&!has(pins,name)&&i<rest.length&&!flag(rest[i]),'usage')
    pins[name]=rest[i++]
  }
  if(command==='verify'&&files.length===1) check(parents,'usage')
  return {command,files,pins,parents}
}
function request(args) {
  const opts=options(args)
  const {command,files:[a,b,c]}=opts
  switch(command) {
    case 'plan':return plan(document(a)).result
    case 'book':return book(document(a)).receipt
    case 'extend':case 'replace': {
      const next=book(document(b)),old=book(document(a))
      return command==='extend'?extend(old,next):replace(old,next,opts.files.slice(2))
    }
    case 'csv':return csv(a,b,c)
    case 'check-csv': {
      const x=plan(document(a)),t=x.inputs.get(b)
      check(t?.snapshot?.kind==='csv','E_REF')
      const data=csv(t.kind,t.snapshot.chain,c)
      check(data.evidence===t.snapshot.evidence&&equal(data.rows,t.rows),'E_EVIDENCE')
      return {...data,planHash:x.planHash,id:b}
    }
    case 'claims':case 'extend-claims': {
      const x=plan(document(a))
      check(x.p.claim,'E_REF')
      if(command==='claims') return claims(x,document(b))
      const next=document(c),receipt=claims(x,next),old=document(b)
      claims(x,old)
      check(old.claims.length<next.claims.length&&prefix(old.claims,next.claims),'E_PREFIX')
      return receipt
    }
    default:return verify(opts)
  }
}
function run(args) {
  try {return request(args)}
  catch(e) {
    if(e instanceof RangeError) return failure(args,'limit')
    if(!(e instanceof Fault)) throw e
    return e.code.startsWith('E_')?{error:e.code}:failure(args,e.code)
  }
}
module.exports={run,digest,parse,plan,book,canonical}
if(require.main===module) {
  const args=process.argv.slice(2)
  if(args.length===1&&args[0]==='batch') {
    const lines=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity})
    lines.on('line',line=>{
      let args
      try {args=JSON.parse(line)} catch {}
      let result
      try {result=run(args)} catch {result=failure(args,'limit')}
      process.stdout.write(JSON.stringify(result)+'\n')
    })
  } else {
    const result=run(args)
    process.stdout.write(JSON.stringify(result)+'\n')
    if(result.error||result.ok===false||result.status==='disagreement') process.exitCode=1
  }
}
