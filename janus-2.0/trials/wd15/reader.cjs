'use strict'
// Offline reader for Janus 2.0 WD15. Wire data stays immutable throughout replay.
const fs = require('node:fs')
const crypto = require('node:crypto')
const readline = require('node:readline')
const VERSION = '2.0-wd15', U = (1n << 256n) - 1n
const bits = n => (1n << BigInt(n)) - 1n
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const str = JSON.stringify
const object = o => o !== null && typeof o === 'object' && !Array.isArray(o)
const has = (o,k) => Object.hasOwn(o,k)
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0
const numcmp = (a,b) => cmp(BigInt(a),BigInt(b))
const pos = (a,b) => numcmp(a.at,b.at) || numcmp(a.index ?? 0,b.index ?? 0)
const pair = (a,b) => cmp(a.phase,b.phase) || cmp(a.recipient,b.recipient)
const min = (a,b) => a < b ? a : b, max = (a,b) => a > b ? a : b
const sum = a => a.reduce((x,y) => x+y,0n)
const sorted = a => Array.from(a).sort()
const unique = a => [...new Set(a)]
const add = (m,k,v) => m.set(k,(m.get(k) ?? 0n)+v)
const get = (m,k,init) => { if (!m.has(k)) m.set(k,init()); return m.get(k) }
const by = (xs,fn) => new Map(xs.map(x=>[fn(x),x]))
const inList = (x,choices) => choices.split(' ').includes(x)
class Fault extends Error { constructor(code) { super(code); this.code = code } }
const fail = code => { throw new Fault(code) }
const check = (condition,code='E_SCHEMA') => { if (!condition) fail(code) }
const rejected = e => e instanceof Fault && e.code.startsWith('E_')
function recode(code,fn) {
  try { return fn() } catch(e) { if (rejected(e)) fail(code); throw e }
}
// Resource ceilings apply per synchronous request. Keep document, sequence
// and computational budgets separate so an expensive search cannot exhaust
// the heap simply by saving many otherwise cheap intermediate sequences.
let work=60000000, valuesLeft=1000000, entriesLeft=1000000
function reserve(n) {
  entriesLeft-=n
  if(entriesLeft<0) fail('limit')
}
function cost(amount=1) {
  work -= amount
  if (work < 0) fail('limit')
}
function readBytes(path) {
  // Reject invalid paths before they can be converted to replacement
  // characters. Only local paths are in scope for this offline adapter.
  check(path.isWellFormed() && !path.includes('\0'),'unavailable')
  if(process.platform==='win32' && /^[\\/]{2}/.test(path) && !/^\\\\\?\\[A-Za-z]:\\/.test(path)) fail('unavailable')
  try {
    const stat = fs.statSync(path)
    if (!stat.isFile()) fail('unavailable')
    if (stat.size > 32*1024*1024) fail('limit')
    const bytes = fs.readFileSync(path)
    cost(Math.ceil(bytes.length/8))
    return bytes
  } catch(e) {
    if (e instanceof Fault) throw e
    if (['ERR_FS_FILE_TOO_LARGE','ERR_STRING_TOO_LONG','ENOMEM'].includes(e.code)) fail('limit')
    fail('unavailable')
  }
}
function utf8(bytes,code) {
  try { return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes) }
  catch { fail(code) }
}
// Parse names before inserting into a null-prototype dictionary. Numbers
// have no semantic value in WD15. Keep a numeric sentinel for validation.
function parse(bytes) {
  const s = utf8(bytes,'E_JSON')
  let i=0
  function requireJSON(ok) { check(ok,'E_JSON') }
  function ws() { while (i<s.length && ' \n\r\t'.includes(s[i])) i++ }
  const quoted = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
  const primitive = /(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y
  function token(re) {
    re.lastIndex=i
    const m=re.exec(s)
    requireJSON(m)
    i=re.lastIndex
    return m[0]
  }
  function string() {
    const t=JSON.parse(token(quoted))
    requireJSON(t.isWellFormed())
    return t
  }
  function value(depth) {
    if(depth>192 || --valuesLeft<0) fail('limit')
    ws()
    const c=s[i]
    if(c==='"') return string()
    if(c!=='[' && c!=='{') {
      const v=token(primitive)
      return v==='true' ? true : v==='false' ? false : v==='null' ? null : 0
    }
    const arr=c==='[', end=arr?']':'}', result=arr?[]:Object.create(null)
    i++; ws()
    if(s[i]===end) { i++; return result }
    for(;;) {
      if(arr) result.push(value(depth+1))
      else {
        ws()
        const k=string()
        requireJSON(!has(result,k))
        ws()
        requireJSON(s[i++]===':')
        result[k]=value(depth+1)
      }
      ws()
      if(s[i]===end) { i++; return result }
      requireJSON(s[i++]===',')
    }
  }
  const result=value(0)
  ws()
  requireJSON(i===s.length)
  return result
}
function canonical(x) {
  if(x===null || typeof x==='number') fail('unhashable')
  if(Array.isArray(x)) return '['+x.map(canonical).join(',')+']'
  if(object(x)) return '{'+Object.keys(x).sort().map(k=>str(k)+':'+canonical(x[k])).join(',')+'}'
  return str(x)
}
function digest(x) {
  try { return sha(canonical(x)) }
  catch(e) { if(e.code==='unhashable') return undefined; throw e }
}
const same = (x,y) => x===y || canonical(x)===canonical(y)
function load(path,pin,publication=false) {
  const bytes=readBytes(path)
  let doc
  try { doc=parse(bytes) }
  catch(e) { if(rejected(e) && (pin!==undefined || publication)) fail('integrity'); throw e }
  if(pin!==undefined) check(pin===digest(doc),'integrity')
  return doc
}
function fields(o,required,optional='') {
  check(object(o))
  const r=required.split(' ').filter(Boolean), all=new Set([...r,...optional.split(' ').filter(Boolean)])
  check(r.every(k=>has(o,k)) && Object.keys(o).every(k=>all.has(k)))
}
function version(o) {
  if(object(o) && has(o,'janus')) check(o.janus===VERSION,'E_VERSION')
}
function array(a,empty=false) { check(Array.isArray(a) && (empty || a.length>0)); return a }
const each = (a,f,empty=false) => { for(const x of array(a,empty)) f(x) }
const opt = (o,k,fn) => { if(has(o,k)) fn(o[k]) }
const pattern = (s,re) => typeof s==='string' && re.test(s)
const text = x => check(typeof x==='string' && x.length)
const id = x => check(pattern(x,/^[a-z][a-z0-9_-]{0,63}$/))
const hash = x => check(pattern(x,/^[a-f0-9]{64}$/))
const bool = x => check(typeof x==='boolean')
const uintSyntax = x => pattern(x,/^(?:0|[1-9][0-9]*)$/)
const positiveSyntax = x => uintSyntax(x) && x!=='0'
function range(x,lo,hi) {
  check(x.length<=79 && BigInt(x)>=lo && BigInt(x)<=hi)
}
const uint = (x,hi=U) => { check(uintSyntax(x)); range(x,0n,hi) }
const positive = (x,hi=U) => { check(positiveSyntax(x)); range(x,1n,hi) }
const signed = (x,lo=-U,hi=U) => { check(uintSyntax(x) || pattern(x,/^-[1-9]\d*$/)); range(x,lo,hi) }
const evm = x => positiveSyntax(x) && x.length<=78 && BigInt(x)<=U
const native = x => pattern(x,/^6529:[0-9a-f]{64}$/)
const external = x => pattern(x,/^external:(?!0{64}$)[0-9a-f]{64}$/)
const chain = x => check(evm(x)||native(x)||external(x))
const wallet = x => pattern(x,/^0x(?!0{40}$)[0-9a-f]{40}$/)
const principal = x => pattern(x,/^(?!0{64}$)[0-9a-f]{64}$/)
const alias = x => pattern(x,/^x:(?!0{64}$)[0-9a-f]{64}$/)
const anyAddress = x => check(wallet(x)||principal(x)||alias(x))
const validAddress = (x,c) => native(c)?principal(x):external(c)?alias(x):wallet(x)
const address = (x,c) => check(validAddress(x,c))
function stamp(o) { uint(o.at); uint(o.index) }
function distinct(xs,code='E_DUPLICATE') { check(new Set(xs).size===xs.length,code) }
function increasing(xs,compare,code) {
  for(let i=1;i<xs.length;i++) check(compare(xs[i-1],xs[i])<0,code)
}
function unit(u,c,envelope=false) {
  check(object(u))
  const k=u.kind
  if(inList(k,'spot right')) {
    fields(u,'kind id'); id(u.id)
  } else if(k==='coin6529'||k==='nft6529') {
    check(envelope || native(c))
    if(k==='coin6529') {
      fields(u,'kind assetId decimals'); hash(u.assetId); uint(u.decimals,envelope?255n:18n)
    } else {
      fields(u,'kind workId classIndex serial'); hash(u.workId)
      if(envelope) check(positiveSyntax(u.classIndex)&&uintSyntax(u.serial))
      else { positive(u.classIndex,255n); uint(u.serial,bits(64)) }
    }
  } else {
    check((envelope || evm(c)) && inList(k,'native erc20 erc721 erc1155'))
    if(k==='native') fields(u,'kind decimals')
    else {
      fields(u,k==='erc20'?'kind contract decimals':'kind contract tokenId')
      check(wallet(u.contract))
    }
    if(inList(k,'native erc20')) uint(u.decimals,255n)
    else if(envelope) check(uintSyntax(u.tokenId))
    else uint(u.tokenId)
  }
}
function capacity(u) {
  switch(u.kind) {
    case 'erc721': return 1n
    case 'coin6529': return bits(128)
    case 'nft6529': return u.serial==='0'?bits(64):1n
    default: return U
  }
}
const assetKey = (chain,u) => str([chain,u.kind,u.id && inList(u.kind,'spot right')?u.id:null,
  u.contract,u.tokenId,u.assetId,u.workId,u.classIndex,u.serial])
const source = (i,p) => i.state?.chain ?? i.snapshot?.chain ?? p.chain
const rawAddress = row => typeof row==='string'?row:row.address
const roster = i => i.result.decision?.entered
const entrants = i => roster(i) ?? unique(i.result.allocations.map(a=>a.recipient))
const ofKind = (p,k) => p.inputs.filter(i=>i.kind===k)
function deliveries(a,c) {
  check(!external(c))
  each(a,r=>{ fields(r,'subject wallet'); address(r.subject,c); check(wallet(r.wallet)) },true)
}
function resultShape(r) {
  fields(r,'janus chain planHash allocations grants','matches decision deliveries')
  check(r.janus===VERSION)
  chain(r.chain); hash(r.planHash)
  each(r.allocations,a=>{
    fields(a,'phase recipient amount'); id(a.phase); address(a.recipient,r.chain); positive(a.amount)
  },true)
  each(r.grants,g=>{
    fields(g,'id awarded unused'); id(g.id); uint(g.awarded); uint(g.unused)
  })
  opt(r,'matches',m=>each(m,g=>{
    fields(g,'id rows'); id(g.id)
    each(g.rows,a=>{ fields(a,'group recipient'); id(a.group); anyAddress(a.recipient) },true)
  }))
  opt(r,'decision',d=>{
    fields(d,'at index','entered'); stamp(d)
    opt(d,'entered',a=>each(a,x=>address(x,r.chain),true))
  })
  opt(r,'deliveries',a=>deliveries(a,r.chain))
}
function historyShape(i,c) {
  const cal=i.kind==='bindings'
  const common='id kind source method start end rows'
  if(cal) {
    fields(i,common+' network evidence'); chain(i.network); check(!external(i.network)); hash(i.evidence)
  } else {
    fields(i,common,'bindings network asset'); opt(i,'bindings',id); opt(i,'network',chain)
    if(has(i,'asset')) {
      check(evm(i.network)); unit(i.asset,i.network); check(!inList(i.asset.kind,'spot right'))
    }
  }
  text(i.method); uint(i.start); uint(i.end); check(numcmp(i.start,i.end)<0)
  const subject = a => { if(a!=='unbound') address(a,c) }
  const balance = a => uint(a,i.asset?.kind==='erc721'?1n:U)
  each(i.rows,row=>{
    fields(row,cal?'address openingSubject changes':'address opening changes')
    if(cal||i.bindings) check(wallet(row.address))
    else address(row.address,c)
    if(cal) subject(row.openingSubject)
    else balance(row.opening)
    each(row.changes,event=>{
      fields(event,cal?'at index subject':'at index value'); stamp(event)
      check(numcmp(event.at,i.start)>=0 && numcmp(event.at,i.end)<0)
      if(cal) subject(event.subject)
      else balance(event.value)
    },true)
    increasing(row.changes,pos,'E_SCHEMA')
  },true)
}


function inputShape(i,c) {
  check(object(i)); id(i.id); text(i.source)
  const k=i.kind
  if(k==='bindings'||k==='history') return historyShape(i,c)
  if(k==='record') {
    fields(i,'id kind source method at result resultHash','index bindings historicalGroups expectedUnit')
    text(i.method); uint(i.at); opt(i,'index',uint); opt(i,'bindings',id); opt(i,'historicalGroups',id)
    check(!i.bindings || (i.index!==undefined && !i.historicalGroups))
    resultShape(i.result); hash(i.resultHash); opt(i,'expectedUnit',u=>unit(u,i.result.chain))
    return
  }
  const rawNative=inList(k,'coin6529 nft6529')
  const isNative=rawNative||k==='metric6529'
  const required='id kind source rows'
  if(isNative) {
    const extra=k==='coin6529'?'assetId decimals':k==='nft6529'?'workId classIndex':
      'metric'+(inList(i.metric,'tdh level')?' tdhDay':i.metric==='category-rep'?' category':'')
    fields(i,required+' method state '+extra,k==='coin6529'?'mapping walletMin':'mapping')
    text(i.method)
    const v=i.state
    fields(v,'chain height root at rules','blockTime')
    check(native(v.chain) && v.at==='finalized'); uint(v.height,bits(64)); hash(v.root); text(v.rules)
    opt(v,'blockTime',uint)
    if(k==='coin6529') { hash(i.assetId); uint(i.decimals,18n) }
    else if(k==='nft6529') { hash(i.workId); positive(i.classIndex,255n) }
    else {
      check(inList(i.metric,'tdh level nic rep category-rep'))
      if(inList(i.metric,'tdh level') && i.tdhDay!=='none') uint(i.tdhDay,bits(32))
      if(i.metric==='category-rep') { hash(i.category); check(!/^(?:0{64}|f{64})$/.test(i.category)) }
    }
  } else {
    check(inList(k,'set list scores balances holdings groups'))
    const assetTable=inList(k,'balances holdings')
    fields(i,required+(assetTable?' asset snapshot':''),'method mapping snapshot'+(k==='balances'?' walletMin':''))
    opt(i,'method',text)
    if(inList(k,'scores groups')) text(i.method)
    opt(i,'snapshot',v=>{
      check(object(v))
      if(has(v,'kind')) {
        check(inList(k,'set list scores') && inList(v.kind,'csv sso register'))
        fields(v,'kind chain at evidence'); chain(v.chain); uint(v.at); hash(v.evidence); text(i.method)
        if(v.kind==='sso') check(external(v.chain))
      } else {
        fields(v,'chain number hash','blockTime'); uint(v.number)
        check(evm(v.chain) && pattern(v.hash,/^0x[a-f0-9]{64}$/)); opt(v,'blockTime',uint)
      }
    })
    if(k==='balances') {
      unit(i.asset,i.snapshot.chain); check(inList(i.asset.kind,'native erc20'))
    } else if(k==='holdings') {
      fields(i.asset,'kind contract')
      check(inList(i.asset.kind,'erc721 erc1155') && wallet(i.asset.contract))
    }
  }
  const domain=source(i,{chain:c})
  check(k!=='groups'||domain===c)
  check(has(i,'mapping')===(rawNative||domain!==c))
  const raw=x=>rawNative?check(wallet(x)):address(x,domain)
  opt(i,'walletMin',uint)
  opt(i,'mapping',a=>each(a,r=>{
    fields(r,'address recipient'); raw(r.address); address(r.recipient,c)
  },true))
  each(i.rows,r=>{
    if(k==='set'||k==='list') return raw(r)
    check(object(r)); raw(r.address)
    switch(k) {
      case 'groups': fields(r,'address representative'); address(r.representative,c); break
      case 'holdings':
        fields(r,'address tokenId quantity'); uint(r.tokenId); positive(r.quantity)
        check(i.asset.kind!=='erc721'||r.quantity==='1')
        break
      case 'nft6529':
        fields(r,'address serial quantity'); uint(r.serial,bits(64)); positive(r.quantity,bits(64))
        check((r.serial==='0')===(i.rows[0].serial==='0') && (r.serial==='0'||r.quantity==='1'))
        break
      default:
        fields(r,'address value')
        if(k==='scores') uint(r.value)
        if(k==='balances') positive(r.value)
        if(k==='coin6529') positive(r.value,bits(128))
        if(k==='metric6529') {
          if(i.metric==='level') uint(r.value,bits(16))
          else if(i.metric==='tdh') uint(r.value,i.tdhDay==='none'?0n:bits(128))
          else signed(r.value,-(1n<<127n),bits(127))
        }
    }
  },true)
}
function stepShape(s) {
  check(object(s)); id(s.id)
  const shape=(r,o)=>fields(s,'id op '+r,o)
  const oneOf=keys=>check(keys.split(' ').filter(k=>has(s,k)).length===1)
  switch(s.op) {
    case 'measure':
      shape('from metric','tokenIds requireAll')
      check(inList(s.metric,'copies distinct sets'))
      opt(s,'tokenIds',a=>each(a,uint)); opt(s,'requireAll',bool)
      if(s.metric==='sets') check(s.tokenIds && !has(s,'requireAll'))
      if(has(s,'requireAll')) check(s.tokenIds)
      break
    case 'union': case 'intersect': case 'breadth': case 'portfolio':
      shape(s.op==='portfolio'?'sources policy':'sources')
      if(s.op==='portfolio') text(s.policy)
      each(s.sources,id); break
    case 'exclude':
      shape('from remove'); each(s.remove,id); break
    case 'filter':
      shape('from input min','max'); signed(s.min)
      opt(s,'max',x=>{ signed(x); check(numcmp(x,s.min)>=0) })
      break
    case 'rank':
      shape('from by','tieSeed'); opt(s,'tieSeed',hash)
      each(s.by,b=>{ fields(b,'input direction'); id(b.input); check(inList(b.direction,'asc desc')) })
      break
    case 'take': case 'draw':
      if(s.op==='take') {
        shape('from','count bps remaining'); opt(s,'remaining',x=>check(x===true))
      } else {
        shape('from seed','count bps weights'); hash(s.seed)
      }
      oneOf('count bps remaining'); opt(s,'count',uint); opt(s,'bps',x=>uint(x,10000n))
      break
    case 'grant': case 'split':
      if(s.op==='grant') {
        shape('from phase cap','amount quantities rounds'); oneOf('amount quantities')
        opt(s,'amount',positive); opt(s,'rounds',bool)
      } else shape('from phase cap weights')
      id(s.phase); uint(s.cap); break
    case 'calc': {
      shape('from fn args')
      check(inList(s.fn,'add mul sub div min max sqrt clamp percentile'))
      each(s.args,a=>{
        check(object(a))
        if(has(a,'constant')) { fields(a,'constant'); signed(a.constant) }
        else { fields(a,'input','missing'); id(a.input); opt(a,'missing',x=>check(x==='zero')) }
      })
      const n=inList(s.fn,'sub div')?2:inList(s.fn,'sqrt percentile')?1:s.fn==='clamp'?3:0
      check(!n||n===s.args.length)
      break
    }
    case 'time':
      check(inList(s.metric,'min max average continuous duration'))
      if(inList(s.metric,'continuous duration')) { shape('history metric threshold'); positive(s.threshold) }
      else shape('history metric')
      break
    case 'participation':
      shape('from records metric'); each(s.records,id); check(inList(s.metric,'entries wins losses'))
      break
    case 'match':
      shape('groups')
      each(s.groups,g=>{ fields(g,'input seats'); id(g.input); uint(g.seats) })
      break
    case 'account':
      shape('from metric'); check(inList(s.metric,'awarded room remaining')); break
    default: fail('E_SCHEMA')
  }
  for(const k of ['from','input','weights','quantities','history']) opt(s,k,id)
}
function timeBounds(p,d) {
  for(const i of p.inputs) {
    if(i.kind==='record' && pos(d,i)<=0) return false
    if(numcmp(d.at,i.snapshot?.at ?? i.snapshot?.blockTime ?? i.state?.blockTime ??
        (i.kind==='history'?i.end:'0'))<0) return false
  }
  return !p.claim || numcmp(d.at,p.claim.opens)<=0
}
function planShape(p) {
  version(p)
  fields(p,'janus id chain unit inputs steps','perRecipient budget groups decision successor delivery claim')
  id(p.id); chain(p.chain); unit(p.unit,p.chain)
  opt(p,'perRecipient',uint); opt(p,'groups',id); opt(p,'successor',id)
  if(p.unit.kind!=='spot'||has(p,'budget')) uint(p.budget,capacity(p.unit))
  opt(p,'delivery',d=>deliveries(d,p.chain))
  each(p.inputs,i=>inputShape(i,p.chain))
  each(p.steps,stepShape)
  opt(p,'claim',a=>{
    fields(a,'chain opens until method')
    check(!p.delivery && inList(p.unit.kind,'spot right'))
    chain(a.chain); text(a.method); uint(a.opens); positive(a.until)
    check(numcmp(a.opens,a.until)<0)
    for(const i of p.inputs) {
      const bound=i.snapshot?.at ?? i.snapshot?.blockTime ?? i.state?.blockTime ??
        (i.kind==='history'?i.end:i.kind==='record'?i.at:'0')
      check(numcmp(a.opens,bound)>=0)
    }
  })
  opt(p,'decision',d=>{
    fields(d,'at index','population'); stamp(d); opt(d,'population',id); check(timeBounds(p,d))
  })
}
function references(p) {
  const all=[...p.inputs,...p.steps]
  distinct(all.map(i=>i.id),'E_ID')
  const available=by(p.inputs,i=>i.id)
  const must=x=>check(x,'E_REF')
  const ref=(x,kinds)=>{
    const v=available.get(x)
    must(v && inList(v.kind ?? v.op,kinds))
  }
  const numeric='scores balances coin6529 metric6529 record measure calc time breadth portfolio account participation'
  const seq=x=>ref(x,numeric+' set list union intersect exclude filter rank take draw grant split match')
  for(const x of [p.groups,p.successor]) if(x) ref(x,'groups')
  for(const i of p.inputs) {
    if(i.historicalGroups) ref(i.historicalGroups,'groups')
    if(i.bindings) ref(i.bindings,'bindings')
  }
  let award=false
  for(const s of p.steps) {
    if(s.from) {
      if(s.op==='measure') ref(s.from,'holdings nft6529')
      else seq(s.from)
    }
    for(const x of s.sources ?? []) {
      if(s.op==='portfolio') ref(x,'balances coin6529')
      else seq(x)
    }
    for(const x of s.remove ?? []) seq(x)
    for(const x of s.groups ?? []) seq(x.input)
    for(const x of s.records ?? []) ref(x,'record')
    if(s.history) ref(s.history,'history')
    for(const x of [s.input,s.weights,s.quantities,...(s.by??s.args??[]).map(b=>b.input)]) {
      if(x) ref(x,numeric)
    }
    if(s.remaining || s.metric==='remaining') must(p.budget!==undefined)
    if(s.metric==='room') must(p.perRecipient!==undefined)
    if(s.op==='split') must(inList(p.unit.kind,'native erc20 coin6529'))
    if(s.op==='grant'||s.op==='split') award=true
    available.set(s.id,s)
  }
  must(award)
  if(p.decision?.population) seq(p.decision.population)
  return available
}
function rawKey(i,r) {
  if(i.kind==='holdings') return i.asset.kind==='erc721'?r.tokenId:str([r.address,r.tokenId])
  if(i.kind==='nft6529') return r.serial==='0'?r.address:r.serial
  return rawAddress(r)
}
function duplicatesAndMaps(p) {
  for(const i of p.inputs) {
    if(i.rows) distinct(i.rows.map(r=>rawKey(i,r)))
    if(i.mapping) distinct(i.mapping.map(rawAddress))
  }
  if(p.delivery) distinct(p.delivery.map(r=>r.subject))
  for(const s of p.steps) {
    if(s.tokenIds) distinct(s.tokenIds)
    if(s.groups) distinct(s.groups.map(g=>g.input))
    if(s.op==='breadth'||s.op==='portfolio') distinct(s.sources)
  }
  for(const i of p.inputs) {
    if(!i.mapping) continue
    const raw=new Set(i.rows.map(rawAddress))
    check(raw.size===i.mapping.length && i.mapping.every(r=>raw.has(r.address)),'E_MAP')
  }
}
function calendarSubject(row,point,inclusive) {
  let result=row.openingSubject
  for(const event of row.changes) {
    cost()
    if(inclusive?pos(event,point)>0:numcmp(event.at,point.at)>=0) break
    result=event.subject
  }
  return result
}
function timelines(ctx) {
  const {p,refs,records,calendars,attribution}=ctx
  const valid=x=>check(x,'E_TIMELINE')
  const cals=ofKind(p,'bindings')
  distinct(cals.map(i=>i.network),'E_TIMELINE')
  for(const i of cals) calendars.set(i.id,by(i.rows,rawAddress))
  for(const i of ofKind(p,'history')) {
    const b=refs.get(i.bindings)
    valid(!i.network||i.network===(b?.network ?? p.chain))
    if(b) valid(numcmp(i.start,b.start)>=0 && numcmp(i.end,b.end)<=0 &&
      i.rows.every(r=>calendars.get(b.id).has(r.address)))
  }
  for(const i of records) {
    const b=refs.get(i.bindings)
    if(b) valid(evm(b.network) && b.network===i.result.chain &&
      numcmp(i.at,b.start)>=0 && numcmp(i.at,b.end)<0)
    const earlier=ctx.groups.get(i.historicalGroups)
    const m=new Map()
    for(const a of entrants(i)) {
      if(!b) m.set(a,earlier?.get(a) ?? a)
      else {
        const row=calendars.get(b.id).get(a)
        valid(row)
        const subject=calendarSubject(row,i,true)
        valid(subject!=='unbound')
        m.set(a,subject)
      }
    }
    attribution.set(i.id,m)
  }
}


function consistency(scope,error) {
  return (key,value)=>{
    const k=str(key), v=canonical(value)
    if(scope.has(k)) check(scope.get(k)===v,error)
    else scope.set(k,v)
  }
}
// Compare full effective traces on overlaps without making any assertion
// about an omitted wallet or a gap between windows.
function compareTraces(traces) {
  traces.sort((a,b)=>numcmp(a.start,b.start))
  let active
  for(const t of traces) {
    if(!active || numcmp(active.end,t.start)<=0) { active=t; continue }
    const until=min(BigInt(active.end),BigInt(t.end))
    const slice=trace=>{
      let value=trace.opening
      const changes=[]
      for(const e of trace.changes) {
        cost()
        if(BigInt(e.at)>=until) break
        if(numcmp(e.at,t.start)<0) value=e.value
        else changes.push(e)
      }
      return [value,changes]
    }
    check(same(slice(active),slice(t)),'E_BINDING')
    if(numcmp(t.end,active.end)>0) active=t
  }
}
function checkOwnership(events) {
  events.sort(pos)
  const counts=new Map()
  for(let i=0;i<events.length;) {
    const key=events[i]
    do {
      const {address,delta}=events[i++]
      const count=(counts.get(address)??0)+delta
      if(count) counts.set(address,count)
      else counts.delete(address)
    } while(i<events.length && !pos(key,events[i]))
    check(counts.size<=1,'E_BINDING')
  }
}
function bindings(contexts) {
  const agree=consistency(new Map(),'E_BINDING'), traces=new Map(), ownership=new Map()
  const scale=(c,u)=>{ if(u.decimals!==undefined) agree(['scale',assetKey(c,u)],u.decimals) }
  for(const {p} of contexts) {
    scale(p.chain,p.unit)
    for(const i of p.inputs) {
      const k=i.kind, c=source(i,p)
      if(k==='bindings'||(k==='history' && i.asset)) {
        const cal=k==='bindings', key=cal?str([p.chain,i.network]):assetKey(i.network,i.asset)
        if(!cal) scale(i.network,i.asset)
        const nft=i.asset?.kind==='erc721'?get(ownership,key,()=>[]):null
        for(const row of i.rows) {
          const opening=cal?row.openingSubject:row.opening, address=row.address
          let v=opening
          const changes=[]
          if(nft && v==='1') nft.push({address,at:i.start,index:'-1',delta:1})
          for(const e of row.changes) {
            const value=cal?e.subject:e.value
            if(v===value) continue
            if(nft) nft.push({address,at:e.at,index:e.index,delta:value==='1'?1:-1})
            changes.push({at:e.at,index:e.index,value})
            v=value
          }
          if(nft && v==='1') nft.push({address,at:i.end,index:'-1',delta:-1})
          get(traces,str([key,address]),()=>[]).push({start:i.start,end:i.end,opening,changes})
        }
      }
      const snap=i.snapshot??i.state
      if(!snap) continue
      const view=snap.kind?['declaration',c,snap.at]:['block',c,snap.number??snap.height]
      if(!snap.kind) agree(view,[snap.hash??snap.root,snap.blockTime??''])
      if(snap.kind==='csv') agree(['csv',snap.evidence,k,c],i.rows)
      for(const r of i.mapping??[]) agree(['map',view,p.chain,r.address],r.recipient)
      if(k==='balances'||k==='coin6529') {
        const u=i.asset??i
        scale(c,u)
        for(const r of i.rows) agree([view,k,assetKey(c,u),r.address],r.value)
      } else if(k==='holdings') {
        for(const r of i.rows) {
          const key=[view,k,i.asset.kind,i.asset.contract,r.tokenId]
          if(i.asset.kind==='erc721') agree(key,r.address)
          else agree([...key,r.address],r.quantity)
        }
      } else if(k==='nft6529') {
        const key=[view,k,i.workId,i.classIndex]
        for(const r of i.rows) {
          agree(key,r.serial==='0')
          if(r.serial==='0') agree([...key,r.address],r.quantity)
          else agree([...key,r.serial],r.address)
        }
      } else if(k==='metric6529') {
        if(i.tdhDay) agree([view,'day'],i.tdhDay)
        for(const r of i.rows) agree([view,k,i.metric,i.category??'',r.address],r.value)
      }
    }
  }
  for(const xs of traces.values()) compareTraces(xs)
  for(const xs of ownership.values()) checkOwnership(xs)
}
function decisions(contexts,graph=false) {
  const agree=consistency(new Map(),'E_RECORD')
  const index=graph?by(contexts,c=>c.result.planHash):null
  for(const ctx of contexts) {
    for(const i of ctx.records) {
      const key=i.result.planHash
      agree([key],[i.resultHash,i.at,i.index??'0'])
      for(const [a,b] of ctx.attribution.get(i.id)) agree([key,ctx.p.chain,a],b)
      if(graph) {
        const parent=index.get(key).p
        if(!parent.decision) check(timeBounds(parent,i),'E_RECORD')
      }
    }
  }
}
const table=(values,order=sorted(values.keys()))=>({values,order})
const sequence=order=>({order})
function currentTables(ctx) {
  const {p,current,groups,tables,candidates}=ctx
  const valid=x=>check(x,'E_GROUP')
  for(const group of groups.values()) for(const r of group.values()) valid(!group.has(r))
  const historicalUse=new Set(ctx.records.map(r=>r.bindings))
  const balanceUse=new Set(ofKind(p,'history').map(r=>r.bindings))
  for(const i of p.inputs) {
    if(i.kind==='bindings') {
      if(historicalUse.has(i.id)&&!balanceUse.has(i.id)) continue
      for(const r of i.rows) {
        valid(!current.has(r.openingSubject))
        for(const e of r.changes) valid(!current.has(e.subject))
      }
      continue
    }
    if(inList(i.kind,'history groups record')) continue
    reserve(i.rows.length)
    const mapping=new Map((i.mapping??[]).map(r=>[r.address,r.recipient]))
    const values=new Map(), members=new Set(), holdings=[]
    for(const r of i.rows) {
      if(i.walletMin && numcmp(r.value,i.walletMin)<0) continue
      const a=mapping.get(rawAddress(r))??rawAddress(r)
      const who=current.get(a)??a
      candidates.add(who)
      members.add(who)
      if(inList(i.kind,'holdings nft6529')) {
        holdings.push({who,token:r.tokenId??r.serial,q:BigInt(r.quantity)})
      } else if(!inList(i.kind,'set list')) {
        if(i.kind==='metric6529') valid(!values.has(who))
        add(values,who,BigInt(r.value))
      }
    }
    if(inList(i.kind,'holdings nft6529')) tables.set(i.id,{holdings})
    else if(inList(i.kind,'set list')) tables.set(i.id,sequence(i.kind==='set'?sorted(members):[...members]))
    else tables.set(i.id,table(values))
  }
}
function validateRecords(ctx) {
  const {p,records,refs,successor,attribution,tables}=ctx
  const valid=x=>check(x,'E_RECORD')
  for(const i of records) {
    const r=i.result
    valid((i.bindings||r.chain===p.chain) && digest(r)===i.resultHash)
    increasing(r.allocations,pair,'E_RECORD')
    const totals=sum(r.allocations.map(a=>BigInt(a.amount)))
    valid(totals<=U && totals===sum(r.grants.map(g=>BigInt(g.awarded))))
    valid(r.grants.every(g=>BigInt(g.awarded)+BigInt(g.unused)<=U))
    distinct([...r.grants,...r.matches??[]].map(g=>g.id),'E_RECORD')
    for(const m of r.matches??[]) {
      distinct(m.rows.map(row=>row.recipient),'E_RECORD')
      valid(m.rows.every(row=>validAddress(row.recipient,r.chain)))
    }
    const winners=new Set(r.allocations.map(a=>a.recipient))
    if(r.deliveries) valid(same(sorted(winners),r.deliveries.map(d=>d.subject)))
    if(r.decision) valid(pos(r.decision,i)===0)
    const original=attribution.get(i.id)
    if(roster(i)) {
      increasing(roster(i),cmp,'E_RECORD')
      for(const w of winners) valid(original.has(w))
    }
    const final=a=>successor.get(original.get(a))??original.get(a)
    const values=new Map(), entered=new Set()
    for(const a of original.keys()) {
      const who=final(a)
      entered.add(who)
      if(ctx.current.has(who)) ctx.unmerged.add(who)
    }
    for(const row of r.allocations) add(values,final(row.recipient),BigInt(row.amount))
    tables.set(i.id,{...table(values),entered})
  }
  decisions([ctx])
  for(const s of p.steps) {
    if(s.op!=='participation') continue
    const rs=s.records.map(x=>refs.get(x))
    increasing(rs,pos,'E_RECORD')
    distinct(rs.map(i=>i.result.planHash),'E_RECORD')
    if(s.metric!=='wins') valid(rs.every(i=>roster(i)))
  }
}
function prepare(p) {
  planShape(p)
  const refs=references(p)
  duplicatesAndMaps(p)
  const groups=new Map(ofKind(p,'groups').map(i=>[i.id,new Map(i.rows.map(r=>[r.address,r.representative]))]))
  const ctx={p,refs,groups,current:groups.get(p.groups)??new Map(),successor:groups.get(p.successor)??new Map(),
    records:ofKind(p,'record'),calendars:new Map(),attribution:new Map(),tables:new Map(),candidates:new Set(),unmerged:new Set()}
  timelines(ctx)
  bindings([ctx])
  currentTables(ctx)
  validateRecords(ctx)
  for(const s of p.steps) if(s.op==='portfolio') {
    distinct(s.sources.map(key=>{
      const i=refs.get(key)
      return assetKey(source(i,p),i.asset??i)
    }),'E_PORTFOLIO')
  }
  for(const t of ctx.tables.values()) if(t.values) checkRange(t.values)
  return ctx
}
function checkRange(m) {
  for(const x of m.values()) check(x<=U&&x>=-U,'E_OVERFLOW')
}
function historyValues(ctx,s) {
  const history=ctx.refs.get(s.history), calendar=ctx.calendars.get(history.bindings)
  const start=BigInt(history.start), end=BigInt(history.end)
  const traces=new Map()
  function change(subject,event,delta) {
    if(subject==='unbound') return
    const trace=get(traces,subject,()=>({opening:0n,deltas:new Map()}))
    if(!event) trace.opening+=delta
    else get(trace.deltas,event.at+':'+event.index,()=>({at:event.at,index:event.index,delta:0n})).delta+=delta
  }
  for(const row of history.rows) {
    const cal=calendar?.get(row.address)
    let subject=cal?calendarSubject(cal,{at:history.start},false):ctx.current.get(row.address)??row.address
    let balance=BigInt(row.opening)
    change(subject,null,balance)
    const events=[...row.changes,...(cal?.changes??[]).filter(e=>BigInt(e.at)>=start && BigInt(e.at)<end)].sort(pos)
    for(let i=0;i<events.length;) {
      const event=events[i]
      change(subject,event,-balance)
      do {
        const e=events[i++]
        if(e.subject) subject=e.subject
        else balance=BigInt(e.value)
      } while(i<events.length && !pos(event,events[i]))
      change(subject,event,balance)
    }
  }
  const threshold=BigInt(s.threshold??1), values=new Map()
  for(const [a,t] of traces) {
    let v=t.opening, low=v, high=v, last=start, area=0n,duration=0n,continuous=0n
    function sample(at) {
      cost()
      check(v<=U,'E_OVERFLOW')
      low=min(low,v); high=max(high,v)
      area+=v*(at-last)
      if(v>=threshold) { duration+=at-last; continuous+=at-last }
      else continuous=0n
      last=at
    }
    for(const e of [...t.deltas.values()].sort(pos)) {
      sample(BigInt(e.at)); v+=e.delta
    }
    sample(end)
    values.set(a,{min:low,max:high,average:area/(end-start),duration,continuous}[s.metric])
    ctx.candidates.add(a)
  }
  return table(values)
}
function measure(rows,s) {
  const totals=new Map(), ids=s.tokenIds && new Set(s.tokenIds)
  for(const {who,token,q} of rows) {
    if(!ids || ids.has(token)) add(get(totals,who,()=>new Map()),token,q)
  }
  const values=new Map()
  for(const [who,amounts] of totals) {
    if((s.requireAll||s.metric==='sets') && amounts.size!==ids.size) continue
    values.set(who,s.metric==='sets'?[...amounts.values()].reduce(min):
      s.metric==='distinct'?BigInt(amounts.size):sum([...amounts.values()]))
  }
  return table(values)
}
function root(n) {
  check(n>=0n,'E_DOMAIN')
  let x=n, y=(x+1n)/2n
  while(y<x) { x=y; y=(x+n/x)/2n }
  return x
}
function calc(fn,args) {
  const [x,y,z]=args
  switch(fn) {
    case 'sqrt': return root(x)
    case 'add': return sum(args)
    case 'mul': {
      if(args.includes(0n)) return 0n
      // An integral nonzero factor cannot reduce magnitude.
      let product=1n
      for(const n of args) {
        product*=n
        if(product>U || product < -U) return U+1n
      }
      return product
    }
    case 'min': return args.reduce(min)
    case 'max': return args.reduce(max)
    case 'sub': return x-y
    case 'div':
      check(y>0n,'E_DOMAIN')
      return x/y-(x%y<0n?1n:0n)
    case 'clamp': check(y<=z,'E_DOMAIN'); return min(max(y,x),z)
    case 'percentile': return x
  }
}
function percentile(values) {
  const xs=[...values.values()].sort(cmp), ranks=new Map(), n=xs.length
  for(let i=0;i<n;) {
    let j=i+1
    while(j<n && xs[i]===xs[j]) j++
    ranks.set(xs[i],n===1?10000n:5000n*BigInt(i+j-1)/BigInt(n-1))
    i=j
  }
  for(const [k,x] of values) values.set(k,ranks.get(x))
}


function count(s,n,remaining) {
  return Number(min(BigInt(n),s.remaining?remaining:s.count!==undefined?BigInt(s.count):BigInt(n)*BigInt(s.bps)/10000n))
}
function weights(from,values) {
  const w=new Map()
  let total=0n
  for(const a of from) {
    const x=values?values.get(a):1n
    check(x>0n,'E_WEIGHT')
    w.set(a,x); total+=x
  }
  check(total<=U,'E_OVERFLOW')
  return {w,total}
}
function draw(s,from,weighted) {
  const {w}=weighted, target=count(s,from.length)
  let total=weighted.total,c=0n
  const names=sorted(from), order=[]
  // Prefix-sum tree supports exact removal without reordering candidates.
  let width=1
  while(width<names.length) width*=2
  const tree=new Array(2*width).fill(0n)
  names.forEach((a,j)=>{tree[width+j]=w.get(a)})
  for(let j=width-1;j>0;j--) tree[j]=tree[j*2]+tree[j*2+1]
  while(order.length<target) {
    cost()
    const x=BigInt('0x'+sha('janus:2:draw:'+s.seed+':'+s.id+':'+c++))
    if(x>=(U+1n)/total*total) continue
    let v=x%total,j=1
    while(j<width) {
      j*=2
      if(v>=tree[j]) { v-=tree[j]; j++ }
    }
    const a=names[j-width]
    order.push(a)
    total-=w.get(a)
    while(j) { tree[j]-=w.get(a); j=Math.floor(j/2) }
  }
  return sequence(order)
}
function match(s,tables) {
  const seats=[], assigned=new Map()
  function attempt(group) {
    const seat={group}, queue=[seat], previous=new Map([[seat,null]])
    for(const now of queue) for(const a of tables.get(now.group).order) {
      cost()
      const occupied=assigned.get(a)
      if(occupied) {
        if(!previous.has(occupied)) {
          queue.push(occupied)
          previous.set(occupied,now)
        }
        continue
      }
      let next=a
      for(let at=now;at;at=previous.get(at)) {
        assigned.set(next,at)
        const old=at.recipient
        at.recipient=next
        next=old
      }
      seats.push(seat)
      return true
    }
    return false
  }
  for(const g of s.groups) {
    const n=min(BigInt(g.seats),BigInt(tables.get(g.input).order.length))
    for(let j=0;j<n;j++) if(!attempt(g.input)) break
  }
  return seats
}
function rounds(from,requests,room,available) {
  const demand=from.map(a=>room?min(requests.get(a),room(a)):requests.get(a))
  let low=0n,high=demand.reduce(max,0n)
  while(high>low) {
    cost(from.length)
    const mid=(high+low+1n)/2n
    if(demand.reduce((n,d)=>n+min(mid,d),0n)<=available) low=mid
    else high=mid-1n
  }
  const amounts=demand.map(d=>min(low,d))
  let spare=available-sum(amounts)
  for(let i=0;i<amounts.length && spare>0n;i++) {
    if(amounts[i]<demand[i]) { amounts[i]++; spare-- }
  }
  return new Map(from.map((a,i)=>[a,amounts[i]]))
}
function split(from,weighted,room,cap) {
  const {w}=weighted, shares=new Map()
  let active=from, total=weighted.total
  if(room) {
    // Sorting by room / weight allows all saturated recipients to be
    // removed in one scan. The residual share per weight never falls.
    active=[...from].sort((a,b)=>cmp(room(a)*w.get(b),room(b)*w.get(a)))
    let count=0
    for(const a of active) {
      const r=room(a)
      if(r*total>cap*w.get(a)) break
      shares.set(a,r)
      cap-=r; total-=w.get(a); count++
    }
    active=active.slice(count)
  }
  let spare=cap
  const remainder=new Map()
  for(const a of active) {
    const x=w.get(a)*cap
    shares.set(a,x/total)
    spare-=x/total
    remainder.set(a,x%total)
  }
  for(const a of [...active].sort((a,b)=>cmp(remainder.get(b),remainder.get(a))||cmp(a,b))) {
    if(!spare) break
    add(shares,a,1n); spare--
  }
  return shares
}
function award(ctx,s,from) {
  const {p,result,tables,personal,allocations}=ctx
  const room=p.perRecipient===undefined?null:a=>BigInt(p.perRecipient)-(personal.get(a)??0n)
  const cap=BigInt(s.cap)
  let requests
  if(s.op==='grant') {
    requests=new Map()
    for(const a of from) {
      const q=s.amount?BigInt(s.amount):tables.get(s.quantities).values.get(a)
      check(q>=0n,'E_DOMAIN')
      requests.set(a,q)
    }
    if(s.rounds) requests=rounds(from,requests,room,min(cap,BigInt(p.budget??U)-ctx.spent))
  } else requests=split(from,weights(from,tables.get(s.weights).values),room,cap)
  const total=sum([...requests.values()])
  check(total+ctx.spent<=U,'E_OVERFLOW')
  check(total<=cap,'E_CAP')
  check(total+ctx.spent<=BigInt(p.budget??U),'E_BUDGET')
  if(room) for(const [a,q] of requests) check(q<=room(a),'E_LIMIT')
  result.grants.push({id:s.id,awarded:String(total),unused:String(cap-total)})
  ctx.spent+=total
  const winners=[]
  for(const a of from) {
    const q=requests.get(a)
    if(!q) continue
    winners.push(a)
    add(personal,a,q)
    add(get(allocations,s.phase,()=>new Map()),a,q)
  }
  return sequence(winners)
}
function executeStep(ctx,s) {
  const {p,tables,refs}=ctx
  const seq=x=>tables.get(x).order, nums=x=>tables.get(x).values
  const from=s.from?seq(s.from):undefined
  const remaining=BigInt(p.budget??U)-ctx.spent
  const numeric=fn=>table(new Map(from.map(a=>[a,fn(a)])),from)
  if(from) {
    cost(from.length)
    const required=[s.input,s.weights,s.quantities,...(s.by??s.args??[]).filter(x=>!x.missing).map(x=>x.input)]
    for(const key of required) if(key) {
      cost(from.length)
      const values=nums(key)
      for(const a of from) check(values.has(a),'E_MISSING')
    }
  }
  const values=new Map()
  switch(s.op) {
    case 'time': return historyValues(ctx,s)
    case 'measure': return measure(tables.get(s.from).holdings,s)
    case 'union': {
      const members=new Set()
      for(const key of s.sources) {
        cost(seq(key).length)
        for(const a of seq(key)) members.add(a)
      }
      return sequence([...members])
    }
    case 'intersect': {
      let order=seq(s.sources[0])
      for(const key of s.sources.slice(1)) {
        cost(order.length+seq(key).length)
        const pool=new Set(seq(key))
        order=order.filter(a=>pool.has(a))
      }
      return sequence(order)
    }
    case 'exclude': {
      const removed=new Set()
      for(const key of s.remove) {
        cost(seq(key).length)
        for(const a of seq(key)) removed.add(a)
      }
      return sequence(from.filter(a=>!removed.has(a)))
    }
    case 'filter': return sequence(from.filter(a=>{
      const v=nums(s.input).get(a)
      return v>=BigInt(s.min) && v<=BigInt(s.max??U)
    }))
    case 'rank': {
      const ties=new Map()
      const tie=a=>get(ties,a,()=>sha('janus:2:tie:'+s.tieSeed+':'+s.id+':'+a))
      return sequence([...from].sort((a,b)=>{
        for(const r of s.by) {
          cost()
          const v=nums(r.input), c=cmp(v.get(a),v.get(b))
          if(c) return r.direction==='asc'?c:-c
        }
        return (s.tieSeed?cmp(tie(a),tie(b)):0)||cmp(a,b)
      }))
    }
    case 'take': return sequence(from.slice(0,count(s,from.length,remaining)))
    case 'draw': return draw(s,from,weights(from,s.weights&&nums(s.weights)))
    case 'grant': case 'split': return award(ctx,s,from)
    case 'account': return numeric(a=>{
      const awarded=ctx.personal.get(a)??0n
      return s.metric==='remaining'?remaining:s.metric==='awarded'?awarded:BigInt(p.perRecipient)-awarded
    })
    case 'match': {
      const rows=match(s,tables)
      ;(ctx.result.matches??=[]).push({id:s.id,rows})
      return sequence(rows.map(r=>r.recipient))
    }
    case 'calc': {
      cost(s.args.length*from.length)
      for(const a of from) values.set(a,calc(s.fn,s.args.map(x=>x.input?nums(x.input).get(a)??0n:BigInt(x.constant))))
      if(s.fn==='percentile') percentile(values)
      return table(values,from)
    }
    case 'participation':
      cost(s.records.length*from.length)
      return numeric(a=>{
        let n=0n
        for(const key of s.records) {
          const r=tables.get(key), won=r.values.has(a)
          if(s.metric==='losses' && won) n=0n
          else if(s.metric==='wins'?won:r.entered.has(a)) n++
        }
        return n
      })
    case 'portfolio': {
      const decimals=x=>BigInt((refs.get(x).asset??refs.get(x)).decimals)
      const top=s.sources.map(decimals).reduce(max)
      for(const key of s.sources) {
        const factor=10n**(top-decimals(key))
        cost(nums(key).size)
        for(const [a,x] of nums(key)) add(values,a,x*factor)
      }
      return table(values)
    }
    case 'breadth':
      for(const key of s.sources) {
        cost(seq(key).length)
        for(const a of seq(key)) add(values,a,1n)
      }
      return table(values)
  }
}
function execute(p) {
  const ctx=prepare(p)
  const result={janus:VERSION,chain:p.chain,planHash:digest(p),allocations:[],grants:[]}
  Object.assign(ctx,{result,spent:0n,personal:new Map(),allocations:new Map()})
  for(const s of p.steps) {
    const output=executeStep(ctx,s)
    reserve(output.order.length)
    if(output.values) checkRange(output.values)
    ctx.tables.set(s.id,output)
  }
  for(const [phase,amounts] of ctx.allocations) for(const [recipient,amount] of amounts) {
    result.allocations.push({phase,recipient,amount:String(amount)})
  }
  result.allocations.sort(pair)
  if(p.delivery) {
    const index=by(p.delivery,r=>r.subject)
    result.deliveries=sorted(ctx.personal.keys()).map(a=>{
      check(index.has(a),'E_DELIVERY')
      return index.get(a)
    })
  }
  if(p.decision) {
    const {at,index,population}=p.decision
    result.decision={at,index}
    if(population) {
      const entered=new Set(ctx.tables.get(population).order)
      for(const a of ctx.personal.keys()) check(entered.has(a),'E_RECORD')
      result.decision.entered=sorted(entered)
    }
  }
  ctx.resultHash=digest(result)
  return ctx
}
function csv(kind,c,path) {
  check(inList(kind,'list set scores'),'E_CSV')
  recode('E_CSV',()=>chain(c))
  const bytes=readBytes(path)
  let count=0
  for(const byte of bytes) if(byte===10 && ++count>500001) fail('limit')
  const lines=utf8(bytes,'E_CSV').split(/\r?\n/)
  if(lines.at(-1)==='') lines.pop()
  // No valid decoded field in this dialect contains a quote or comma.
  function cells(line) {
    check(line,'E_CSV')
    const comma=line.indexOf(',')
    check(comma===line.lastIndexOf(','),'E_CSV')
    return line.split(',').map(x=>{
      if(x.length>=2 && x[0]==='"' && x.at(-1)==='"') x=x.slice(1,-1)
      check(!x.includes('"'),'E_CSV')
      return x
    })
  }
  const scores=kind==='scores'
  check(same(cells(lines[0]),scores?['address','value']:['address']),'E_CSV')
  const rows=lines.slice(1).map(line=>{
    const row=cells(line)
    check(row.length===(scores?2:1) && validAddress(row[0],c),'E_CSV')
    if(!scores) return row[0]
    recode('E_CSV',()=>uint(row[1]))
    return {address:row[0],value:row[1]}
  })
  distinct(rows.map(rawAddress))
  return {evidence:sha(bytes),rows}
}
function checkCsv(ctx,key,path) {
  const i=ctx.refs.get(key)
  check(i?.snapshot?.kind==='csv','E_REF')
  const imported=csv(i.kind,i.snapshot.chain,path)
  check(imported.evidence===i.snapshot.evidence && same(imported.rows,i.rows),'E_EVIDENCE')
  return {...imported,planHash:ctx.result.planHash,id:key}
}
function journal(ctx,j) {
  const {p,result:{planHash,allocations},resultHash}=ctx
  version(j)
  fields(j,'janus planHash resultHash claims'); hash(j.planHash); hash(j.resultHash)
  each(j.claims,r=>{
    fields(r,'phase subject address at evidence'); id(r.phase); address(r.subject,p.chain)
    address(r.address,p.claim.chain); uint(r.at); hash(r.evidence)
  },true)
  check(j.planHash===planHash && j.resultHash===resultHash,'E_LINK')
  const key=r=>str([r.phase,r.subject??r.recipient])
  distinct(j.claims.map(key)); distinct(j.claims.map(r=>r.evidence))
  const remaining=by(allocations,key)
  let previous=BigInt(p.claim.opens)
  const routes=j.claims.map(r=>{
    const allocation=remaining.get(key(r)), now=BigInt(r.at)
    check(now>=previous && now<BigInt(p.claim.until) && allocation,'E_CLAIM')
    previous=now; remaining.delete(key(r))
    return {...r,amount:allocation.amount}
  })
  return {janus:VERSION,planHash,resultHash,journalHash:digest(j),routes,unclaimed:[...remaining.values()]}
}
function claimInput(ctx,path,pin) {
  check(ctx.p.claim,'E_REF')
  const j=load(path,pin)
  return {j,receipt:journal(ctx,j)}
}
const prefix=(old,xs)=>old.length<=xs.length && old.every((x,i)=>same(x,xs[i]))
function extendClaims(ctx,oldPath,newPath) {
  const {j,receipt}=claimInput(ctx,newPath)
  const old=claimInput(ctx,oldPath).j
  check(old.claims.length<j.claims.length && prefix(old.claims,j.claims),'E_PREFIX')
  return receipt
}


function stockEnvelope(b) {
  version(b)
  fields(b,'janus id source inventory evidence plans','opening releases')
  id(b.id); text(b.source)
  opt(b,'opening',o=>{ fields(o,'at index'); stamp(o) })
  each(b.inventory,r=>{
    fields(r,'chain unit capacity committed')
    check(positiveSyntax(r.chain) || native(r.chain) || external(r.chain))
    unit(r.unit,r.chain,true)
    check(uintSyntax(r.capacity) && uintSyntax(r.committed))
  })
  each(b.evidence,x=>check(object(x)),true)
  each(b.plans,x=>check(object(x)))
  opt(b,'releases',xs=>each(xs,r=>{
    fields(r,'planHash phase recipient amount evidence'); hash(r.planHash); id(r.phase)
    anyAddress(r.recipient); positive(r.amount); hash(r.evidence)
  }))
  for(const row of b.inventory) recode('E_STOCK',()=>{
    chain(row.chain); unit(row.unit,row.chain)
    uint(row.capacity,capacity(row.unit)); uint(row.committed,BigInt(row.capacity))
  })
  distinct(b.inventory.map(r=>assetKey(r.chain,r.unit)))
}
function familyChecker() {
  const agree=consistency(new Map(),'E_ASSET')
  return (chain,u)=>{
    if(u.contract) agree([chain,u.contract],u.kind)
    if(u.kind==='nft6529') agree([chain,u.workId,u.classIndex],u.serial==='0')
  }
}
const h=c=>c.result.planHash
function edgeMismatch(i,parent) {
  if(!same(i.result,parent.result)) return 'result'
  if(i.expectedUnit && !same(i.expectedUnit,parent.p.unit)) return 'unit'
}
function bookLinks(evidence,active) {
  // Each evidence node may only cite lower evidence indices. Summarize
  // its active prerequisites by the maximum index, including indirect ones.
  const known=new Map(active.map((c,index)=>[h(c),{c,index}]))
  const used=new Set()
  const latest=ctx=>{
    let n=-1
    for(const i of ctx.records) {
      const item=known.get(i.result.planHash)
      check(item && !edgeMismatch(i,item.c),'E_LINK')
      used.add(h(item.c))
      n=max(n,item.index)
    }
    return n
  }
  for(const c of evidence) known.set(h(c),{c,index:latest(c)})
  active.forEach((c,j)=>check(latest(c)<j,'E_LINK'))
  check(evidence.every(c=>used.has(h(c))),'E_LINK')
  return known
}
function book(b) {
  stockEnvelope(b)
  const family=familyChecker(), stock=new Map()
  for(const row of b.inventory) {
    family(row.chain,row.unit)
    stock.set(assetKey(row.chain,row.unit),{row,attributed:0n,debit:0n})
  }
  const replay=p=>recode('E_PLAN',()=>execute(p))
  const evidence=b.evidence.map(replay), active=b.plans.map(replay), contexts=[...evidence,...active]
  distinct(contexts.map(h))
  const graph=bookLinks(evidence,active)
  bindings(contexts); decisions(contexts,true)
  function item(c,required) {
    const {chain,unit}=c.p
    family(chain,unit)
    const found=stock.get(assetKey(chain,unit))
    if(required) check(found,'E_UNLISTED')
    if(found) check(same(found.row.unit,unit),'E_ASSET')
    return found
  }
  const unlistedEvidence=[],openingEvidence=[],charged=new Map()
  for(const c of evidence) {
    const row=item(c,false)
    if(!c.spent) continue
    if(!row) unlistedEvidence.push({planHash:h(c),awarded:String(c.spent)})
    else {
      row.attributed+=c.spent
      charged.set(h(c),{c,row})
    }
  }
  const committed=x=>check(x,'E_COMMITTED')
  for(const [key,{c}] of charged) {
    committed(graph.get(key).index<0 && b.opening && c.p.decision && pos(c.p.decision,b.opening)<=0)
  }
  if(b.opening) for(const c of active) committed(c.p.decision && pos(c.p.decision,b.opening)>0)
  const released=new Set()
  for(const r of b.releases??[]) {
    const key=str([r.planHash,r.phase,r.recipient])
    const entry=charged.get(r.planHash)
    committed(entry && !released.has(key))
    released.add(key)
    const {c,row}=entry
    entry.alloc??=by(c.result.allocations,a=>str([h(c),a.phase,a.recipient]))
    const a=entry.alloc.get(key)
    committed(a && numcmp(r.amount,a.amount)<=0)
    row.attributed-=BigInt(r.amount)
  }
  for(const {row,attributed} of stock.values()) {
    const left=BigInt(row.committed)-attributed
    committed(left>=0n)
    openingEvidence.push({chain:row.chain,unit:row.unit,committed:row.committed,
      attributed:String(attributed),unattributed:String(left)})
  }
  const entries=active.map(c=>{
    item(c,true).debit+=c.spent
    return {planHash:h(c),resultHash:c.resultHash,awarded:String(c.spent)}
  })
  const balances=[...stock.values()].map(({row,debit})=>{
    const left=BigInt(row.capacity)-BigInt(row.committed)-debit
    check(left>=0n,'E_INVENTORY')
    return {...row,awarded:String(debit),remaining:String(left)}
  })
  const receipt={janus:VERSION,bookHash:digest(b),entries,balances}
  return {receipt,contexts,unlistedEvidence,openingEvidence,evidence,charged}
}
function extendBook(oldPath,newPath) {
  const next=load(newPath), candidate=book(next)
  const old=load(oldPath)
  book(old)
  const {plans,evidence,...fixed}=next
  const {plans:prev,evidence:prior,...was}=old
  check(same(was,fixed) && prefix(prev,plans) && plans.length>prev.length && prefix(prior,evidence) &&
    candidate.evidence.slice(prior.length).every(c=>!candidate.charged.has(h(c))),'E_PREFIX')
  return candidate.receipt
}
function warnings(c) {
  const out={}
  const successorSources=sorted([...c.candidates].filter(a=>c.successor.has(a)))
  if(successorSources.length) out.successorSources=successorSources
  if(c.unmerged.size) out.unmergedSubjects=sorted(c.unmerged)
  const uncheckedUnits=sorted(c.records.filter(r=>!r.expectedUnit).map(r=>r.id))
  if(uncheckedUnits.length) out.uncheckedUnits=uncheckedUnits
  const entered=c.result.decision?.entered
  if(entered?.length && entered.length===c.personal.size) out.winnersOnly=true
  return out
}
function sourceRows(contexts) {
  return contexts.flatMap(c=>c.p.inputs.map(i=>({planHash:h(c),id:i.id,status:'unchecked'})))
    .sort((a,b)=>cmp(a.planHash,b.planHash)||cmp(a.id,b.id))
}
function reviewGraph(contexts) {
  const planWarnings=[],positions=new Map()
  let edges=0, committed=0
  for(const c of contexts) {
    const alerts=warnings(c)
    if(Object.keys(alerts).length) planWarnings.push({planHash:h(c),...alerts})
    if(c.p.decision) {
      const {at,index}=c.p.decision
      get(positions,str([at,index]),()=>({at,index,planHashes:[]})).planHashes.push(h(c))
    }
    for(const i of c.records) {
      edges++
      if(roster(i)) committed++
    }
  }
  const sharedPositions=[...positions.values()].filter(x=>x.planHashes.length>1).sort(pos)
  for(const x of sharedPositions) x.planHashes.sort()
  planWarnings.sort((a,b)=>cmp(a.planHash,b.planHash))
  const entry=!edges?'none':!committed?'uncommitted':edges===committed?'committed':'partial'
  return {sharedPositions,planWarnings,entry}
}
function verifyLinks(root,paths,out) {
  const pool=new Map(), reached=new Map([[h(root),root]]), active=new Set()
  if(root.records.length) out.ancestry='incomplete'
  let limited=false
  for(const path of paths) {
    const before=work, beforeValues=valuesLeft
    try {
      const candidate=load(path)
      if(!object(candidate)) continue
      const key=digest(candidate)
      if(key && !pool.has(key)) pool.set(key,candidate)
    } catch(e) {
      if(e.code==='limit'||e instanceof RangeError) { limited=true; work=before; valuesLeft=beforeValues }
      else if(!['E_JSON','unavailable'].includes(e.code)) throw e
    }
  }
  function visit(c) {
    active.add(h(c))
    for(const r of c.records) {
      const parentHash=r.result.planHash
      const bad=reason=>{
        out.failedLink={planHash:h(c),id:r.id,parentHash,reason}
        fail(reason==='missing'?'unavailable':'disagreement')
      }
      if(active.has(parentHash)) bad('cycle')
      let parent=reached.get(parentHash)
      const fresh=!parent
      if(fresh) {
        const doc=pool.get(parentHash)
        if(!doc) {
          if(limited) fail('limit')
          bad('missing')
        }
        try { parent=execute(doc) }
        catch(e) { if(rejected(e)) bad('rejected'); throw e }
      }
      const mismatch=edgeMismatch(r,parent)
      if(mismatch) bad(mismatch)
      if(fresh) {
        reached.set(parentHash,parent)
        visit(parent)
      }
    }
    active.delete(h(c))
  }
  visit(root)
  const all=[...reached.values()]
  const parentHashes=sorted([...reached.keys()].filter(key=>key!==h(root)))
  const {entry,...details}=reviewGraph(all)
  Object.assign(out,{parentHashes,parents:parentHashes.length,unused:paths.length-parentHashes.length,
    sources:sourceRows(all),...details})
  try { bindings(all); decisions(all,true) }
  catch(e) {
    if(!rejected(e)) throw e
    out.error=e.code
    fail('inconsistent')
  }
  out.entry=entry
  if(root.records.length) out.ancestry='verified'
}
function verifyArgs(cmd,args) {
  const usage=x=>check(x,'usage')
  const option=x=>x.startsWith('--')
  const docs=[],pins=Object.create(null)
  const plan=cmd==='verify', claims=cmd==='verify-claims'
  const allowed=plan?'plan result':claims?'plan result journal receipt':'book receipt'
  let i=0
  while(i<args.length && !option(args[i])) docs.push(args[i++])
  while(i<args.length && args[i]!=='--links') {
    const key=args[i++].match(/^--(plan|result|journal|book|receipt)-hash$/)?.[1]
    usage(key && inList(key,allowed) && !has(pins,key) && i<args.length && !option(args[i]))
    pins[key]=args[i++]
  }
  const links=i<args.length?args.slice(i+1):null
  usage(!links || (plan && !links.some(option)))
  usage(docs.length===(claims?3:2) || (plan && links && docs.length===1))
  return {docs,pins,links,plan,claims}
}
function verdict(out,status) {
  return {...out,ok:status==='linked'||status==='matched',status}
}
function checkPin(pin,actual) {
  if(pin!==undefined && pin!==actual) fail('integrity')
}
function verify(cmd,args,out) {
  const {docs,pins,links,plan,claims}=verifyArgs(cmd,args)
  let expected,ctx,inventory
  try {
    if(plan||claims) {
      ctx=execute(load(docs[0],pins.plan))
      out.planHash=h(ctx)
      out.resultHash=ctx.resultHash
      if(ctx.records.length) out.ancestry='unchecked'
      out.sources=sourceRows([ctx])
      if(plan) {
        Object.assign(out,warnings(ctx))
        expected=ctx.result
      } else {
        checkPin(pins.result,out.resultHash)
        expected=claimInput(ctx,docs[1],pins.journal).receipt
        out.journalHash=expected.journalHash
        out.receiptHash=digest(expected)
      }
    } else {
      inventory=book(load(docs[0],pins.book))
      expected=inventory.receipt
      out.bookHash=expected.bookHash; out.receiptHash=digest(expected)
      out.sources=sourceRows(inventory.contexts)
    }
  } catch(e) {
    if(!rejected(e)) throw e
    out.error=e.code
    expected={error:e.code}
  }
  if(docs.length>1) {
    const pub=load(docs.at(-1),plan?pins.result:pins.receipt,true)
    const suppliedHash=digest(pub)
    const agrees=suppliedHash!==undefined && same(pub,expected)
    out.comparison=agrees?'matched':'disagreement'
    if(!agrees && suppliedHash!==undefined) out.suppliedHash=suppliedHash
    if(out.error) fail('rejected')
    if(!agrees) fail('disagreement')
  } else {
    if(out.error) fail('rejected')
    checkPin(pins.result,out.resultHash)
  }
  if(links) verifyLinks(ctx,links,out)
  if(inventory) {
    Object.assign(out,reviewGraph(inventory.contexts),{
      openingEvidence:inventory.openingEvidence,unlistedEvidence:inventory.unlistedEvidence
    })
  }
  return verdict(out,docs.length>1?'matched':'linked')
}
function request(argv) {
  work=60000000
  valuesLeft=1000000
  entriesLeft=1000000
  const out={}
  try {
    check(Array.isArray(argv) && argv.length && argv.every(a=>typeof a==='string'),'usage')
    const [cmd,...args]=argv
    if(inList(cmd,'verify verify-claims verify-book')) {
      Object.assign(out,{sources:[],authority:'unchecked',settlement:'unchecked'})
      if(cmd!=='verify') out.concurrentAcceptance='unchecked'
      if(cmd==='verify-claims') Object.assign(out,{authorization:'unchecked',fulfillment:'unchecked'})
      if(cmd==='verify-book') out.supplyEvidence='unchecked'
      return verify(cmd,args,out)
    }
    const arity={plan:1,book:1,extend:2,csv:3,'check-csv':3,claims:2,'extend-claims':3}
    check(has(arity,cmd) && arity[cmd]===args.length && !args.some(x=>x.startsWith('--')),'usage')
    const [a,b,c]=args
    switch(cmd) {
      case 'plan': return execute(load(a)).result
      case 'book': return book(load(a)).receipt
      case 'extend': return extendBook(a,b)
      case 'csv': return csv(a,b,c)
      case 'check-csv': return checkCsv(execute(load(a)),b,c)
      case 'claims': return claimInput(execute(load(a)),b).receipt
      case 'extend-claims': return extendClaims(execute(load(a)),b,c)
    }
  } catch(e) {
    if(rejected(e)) return {error:e.code}
    if(e instanceof Fault) return verdict(out,e.code)
    if(e instanceof RangeError || e.code==='ERR_STRING_TOO_LONG') return verdict(out,'limit')
    throw e
  }
}
function run(argv) {
  try { return request(argv) }
  catch { return {ok:false,status:'internal'} }
}
if(require.main===module) {
  const args=process.argv.slice(2)
  if(args.length===1 && args[0]==='batch') {
    const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false})
    input.on('line',line=>{
      let argv
      try { argv=JSON.parse(line) } catch {}
      process.stdout.write(str(run(argv))+'\n')
    })
  } else {
    const reply=run(args)
    process.stdout.write(str(reply)+'\n')
    if(reply.error || reply.ok===false) process.exitCode=1
  }
}
module.exports={request,digest,canonical,parse}
