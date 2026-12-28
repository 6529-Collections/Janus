'use strict'
const fs = require('node:fs')
const crypto = require('node:crypto')
const janus = '2.0-wd21', B = BigInt, MAX = (1n<<256n)-1n
const bits = n => (1n << B(n)) - 1n
const zero = '0'.repeat(64), own = Object.hasOwn
const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0
const num = (a,b) => cmp(B(a), B(b))
const pos = (a,b) => num(a.at,b.at) || num(a.index ?? '0',b.index ?? '0')
const asc = (...keys) => (a,b) => {
  for (const k of keys) if(a[k] !== b[k]) return cmp(a[k],b[k])
  return 0
}
const min = (a,b) => a < b ? a : b, max = (a,b) => a > b ? a : b
const sum = a => a.reduce((v,x)=>v+x,0n)
const uniq = a => [...new Set(a)]
const sorted = a => uniq(a).sort()
const ordered = (a,compare=cmp) => a.every((x,i) => !i || compare(a[i-1],x)<0)
const add = (m,k,v) => m.set(k,(m.get(k)??0n)+v)
const index = (a,k,v=x=>x) => new Map((a??[]).map(x=>[x[k],v(x)]))
function bucket(m,k,init=()=>[]) {
  if(!m.has(k)) m.set(k,init())
  return m.get(k)
}
class Fault extends Error {}
function check(cond,code='E_SCHEMA') { if(!cond) throw new Fault(code) }
function trap(f,handle) {
  try { return f() } catch(e) { if(e instanceof Fault) return handle(e.message); throw e }
}
function remap(f,code) { return trap(f,c=>check(false,c.startsWith('E_')?code:c)) }
const distinct = (a,c='E_DUPLICATE') => check(a.length===new Set(a).size,c)
const obj = x => !!x && typeof x==='object' && !Array.isArray(x)
const str = x => typeof x==='string'
function read(path) {
  try {
    check(fs.statSync(path).size <= 16*1024*1024,'limit')
    return fs.readFileSync(path)
  } catch(e) { if(e instanceof Fault) throw e; throw new Fault('unavailable') }
}
function decode(bytes,code) {
  try {
    const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
    check(text.charCodeAt(0)!==65279,code)
    return text
  } catch { throw new Fault(code) }
}
// Tokenize strings before interpreting object keys. Duplicate decoded keys are rejected before materializing objects.
function parse(bytes) {
  const s=decode(bytes,'E_JSON')
  let p=0
  const valid=b=>check(b,'E_JSON')
  const token= /"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[Ee][+-]?[0-9]+)?/y
  function space(){while(p<s.length && ' \t\r\n'.includes(s[p])) p++}
  function accept(c){space();if(s[p]===c){p++;return true} return false}
  function scalar(){
    space()
    token.lastIndex=p
    const t=token.exec(s)
    valid(t)
    p=token.lastIndex
    const x=JSON.parse(t[0])
    valid(!str(x)||x.isWellFormed())
    return x
  }
  function value(depth){
    const map=accept('{')
    if(!map && !accept('[')) return scalar()
    valid(depth<128)
    const close=map?'}':']', parts=[], seen=new Set()
    if(!accept(close)){
      do {
        if(map){
          const k=scalar()
          valid(str(k)&&!seen.has(k)&&accept(':'))
          seen.add(k)
          parts.push([k,value(depth+1)])
        } else parts.push(value(depth+1))
      } while(accept(','))
      valid(accept(close))
    }
    return map?Object.fromEntries(parts):parts
  }
  const x=value(0)
  space(); valid(p===s.length)
  return x
}
const document = path => parse(read(path))
function canonical(x){
  if(Array.isArray(x)) return '['+x.map(canonical).join(',')+']'
  if(obj(x)) return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'
  check(str(x)||typeof x==='boolean','E_DIGEST')
  return JSON.stringify(x)
}
const sha = x => crypto.createHash('sha256').update(x).digest('hex')
const hash = x => sha(canonical(x))
const maybeHash = x => trap(()=>hash(x),()=>undefined)
const same = (x,y) => canonical(x)===canonical(y)
const key = (...args)=> JSON.stringify(args)
const is = (x,re) => str(x) && re.test(x)
const words = s => s.split(' ').filter(Boolean)
const among = (x,s) => words(s).includes(x)
const spelling = x=>is(x,/^(0|[1-9][0-9]*)$/)
const uint = (x,limit=MAX) => spelling(x) && x.length<=78 && B(x)<=limit
const positive = x => uint(x)&&x!=='0'
const signed = x => uint(x)||str(x)&&x.startsWith('-')&&positive(x.slice(1))
const id = x => is(x,/^[a-z][a-z0-9_-]{0,63}$/)
const digest = x => is(x,/^[a-f0-9]{64}$/)
const principal = x => digest(x)&&x!==zero
const wallet = x => is(x,/^0x[a-f0-9]{40}$/)&&x!=='0x'+zero.slice(0,40)
const alias = x => str(x)&&x.startsWith('x:')&&principal(x.slice(2))
const anyAddress = x => wallet(x)||principal(x)||alias(x)
const native = x => is(x,/^6529:[a-f0-9]{64}$/)
const external = x => str(x)&&x.startsWith('external:')&&principal(x.slice(9))
const chain = x=>positive(x)||native(x)||external(x)
const address = c=>native(c)?principal:external(c)?alias:wallet
const text = x=>str(x)&&x.length>0
const bool = x=>typeof x==='boolean'
const one = s=> x => among(x,s)
const literal = y => x=>x===y
const array = (pred,empty=false)=>a=> Array.isArray(a)&&(empty||a.length>0)&&a.every(x=>pred(x))
const rows = pred=>array(pred,true)
function shape(x,required,optional={}){
  check(obj(x))
  for(const k of Object.keys(x)) check(own(required,k)||own(optional,k))
  for(const [k,test] of Object.entries(required)) check(own(x,k)&&test(x[k]))
  for(const [k,test] of Object.entries(optional)) if(own(x,k)) check(test(x[k]))
  return true
}
const form = (req,opt)=> x=>shape(x,req,opt)
const version = x=>{ if(obj(x)&&own(x,'janus')) check(x.janus===janus,'E_VERSION') }
const header = {janus:literal(janus)}, position={at:uint,index:uint}
const delivery = c=>rows(form({subject:address(c),wallet}))
const money = u=>among(u.kind,'erc20 native coin6529')
const named = u=>among(u.kind,'spot right')
const scale = x=>uint(x,255n)
function unitEnvelope(u){
  check(obj(u))
  const alternatives={
    spot:{id},right:{id},native:{decimals:scale},erc20:{contract:wallet,decimals:scale},
    erc721:{contract:wallet,tokenId:spelling},erc1155:{contract:wallet,tokenId:spelling},
    coin6529:{assetId:digest,decimals:scale},
    nft6529:{workId:digest,classIndex:x=>spelling(x)&&x!=='0',serial:spelling}
  }
  check(str(u.kind)&&own(alternatives,u.kind))
  return shape(u,{kind:text,...alternatives[u.kind]})
}
function compatible(u,c){
  if(named(u)) return true
  if(u.kind==='coin6529') return native(c)&&uint(u.decimals,18n)
  if(u.kind==='nft6529') return native(c)&&uint(u.classIndex,255n)&&uint(u.serial,bits(64))
  return positive(c)&&(!own(u,'tokenId')||uint(u.tokenId))
}
const unit = c=>u=>unitEnvelope(u)&&compatible(u,c)
const supply = u => u.kind==='erc721'?1n:u.kind==='coin6529'?bits(128):u.kind==='nft6529'?(u.serial==='0'?bits(64):1n):MAX
function assetKey(c,u){
  const {decimals,...identity}=u
  return key(c,canonical(identity))
}
const stockKey = item=>assetKey(item.chain,item.unit)
const source = t=>t.snapshot?.chain??t.state?.chain
const currency = t=>t.asset??{kind:t.kind,assetId:t.assetId,decimals:t.decimals}
const currencyKey = t=>assetKey(source(t),currency(t))
const raw = r=>str(r)?r:r.address
const winnerList = r=>sorted(r.allocations.map(x=>x.recipient))
const entrants = r=>r.decision?.entered??winnerList(r)
function resultShape(r){
  check(obj(r)&&chain(r.chain))
  const recipient=address(r.chain)
  const opt={
    decision:form(position,{entered:rows(recipient)}),
    matches:array(form({id,rows:rows(form({group:id,recipient:anyAddress}))}))
  }
  if(!external(r.chain)) opt.deliveries=delivery(r.chain)
  return shape(r,{...header,chain,planHash:digest,
    allocations:rows(form({phase:id,recipient,amount:positive})),
    grants:array(form({id,awarded:uint,unused:uint}))},opt)
}
function timeline(t,c){
  const cal=t.kind==='bindings'
  const subj=x=>address(c)(x)||x==='unbound'
  const value=t.asset?.kind==='erc721'?x=>uint(x,1n):uint
  const change=form({...position,...(cal?{subject:subj}:{value})})
  const row=form({address:cal||own(t,'bindings')||own(t,'asset')?wallet:address(c),
    ...(cal?{openingSubject:subj}:{opening:value}),changes:rows(change)})
  const base={id,kind:text,source:text,method:text,start:uint,end:uint,rows:rows(row)}
  if(cal) shape(t,{...base,evidence:digest,network:x=>native(x)||positive(x)})
  else if(own(t,'asset')) shape(t,{...base,network:positive,asset:u=>unit(t.network)(u)&&!named(u)},{bindings:id})
  else shape(t,base,{network:chain,bindings:id})
  check(num(t.end,t.start)>0)
  for(const r of t.rows) check(ordered(r.changes,pos)&&r.changes.every(e=>inside(t,e.at)))
}
const inside=(t,at)=>num(t.start,at)<=0&&num(at,t.end)<0
const isCurrent = t=>!among(t.kind,'record history groups bindings')
function inputShape(t,c){
  check(obj(t)&&text(t.kind))
  const k=t.kind, base={id,kind:text,source:text}, opt={}
  if(among(k,'bindings history')) return timeline(t,c)
  if(k==='record'){
    shape(t,{...base,method:text,at:uint,result:resultShape,resultHash:digest},{bindings:id,index:uint,historicalGroups:id,expectedUnit:unit(t.result?.chain)})
    check(!t.bindings||t.index&&!t.historicalGroups)
    return
  }
  const asset=among(k,'nft6529 coin6529'), nat=asset||k==='metric6529'
  let src=c
  if(nat){
    base.state=form({chain:native,height:x=>uint(x,bits(64)),root:digest,at:literal('finalized'),rules:text},{blockTime:uint})
    src=t.state?.chain
  } else if(own(t,'snapshot')||among(k,'balances holdings')){
    if(obj(t.snapshot)&&own(t.snapshot,'kind')){
      check(among(k,'set list scores'))
      base.snapshot=form({chain:t.snapshot.kind==='sso'?external:chain,kind:one('sso csv register'),at:uint,evidence:digest})
    } else base.snapshot=form({chain:positive,number:uint,hash:x=>is(x,/^0x[0-9a-f]{64}$/)},{blockTime:uint})
    src=t.snapshot?.chain
  }
  if(nat||among(k,'groups scores')||t.snapshot?.kind) base.method=text
  else opt.method=text
  const addr=asset?wallet:address(src)
  if(asset||src!==c) base.mapping=rows(form({address:addr,recipient:address(c)}))
  if(among(k,'coin6529 balances')) opt.walletMin=uint
  let row
  switch(k){
    case 'set': case 'list': row=addr; break
    case 'groups': check(src===c); row=form({address:addr,representative:addr}); break
    case 'scores': row=form({address:addr,value:uint}); break
    case 'balances':
      base.asset=u=>unit(src)(u)&&among(u.kind,'native erc20')
      row=form({address:addr,value:positive}); break
    case 'holdings':
      base.asset=form({kind:one('erc721 erc1155'),contract:wallet})
      row=form({address:addr,tokenId:uint,quantity:t.asset?.kind==='erc721'?literal('1'):positive}); break
    case 'coin6529':
      base.assetId=digest; base.decimals=x=>uint(x,18n)
      row=form({address:addr,value:x=>positive(x)&&uint(x,bits(128))});break
    case 'nft6529':
      base.workId=digest; base.classIndex=x=>positive(x)&&uint(x,255n)
      row=form({address:addr,serial:x=>uint(x,bits(64)),quantity:x=>positive(x)&&uint(x,bits(64))}); break
    case 'metric6529': {
      base.metric=one('level tdh nic rep category-rep')
      if(among(t.metric,'level tdh')) base.tdhDay=x=>x==='none'||uint(x,bits(32))
      if(t.metric==='category-rep') base.category=x=>principal(x)&&x!=='f'.repeat(64)
      const value=t.metric==='tdh'?x=>uint(x,t.tdhDay==='none'?0n:bits(128)):t.metric==='level'?x=>uint(x,bits(16)):
        x=>signed(x)&&B(x)>=-bits(127)-1n&&B(x)<=bits(127)
      row=form({address:addr,value});break
    }
    default: check(false)
  }
  shape(t,{...base,rows:rows(row)},opt)
  if(k==='nft6529') check(t.rows.every(r=>t.rows[0].serial==='0'?r.serial==='0':r.serial!=='0'&&r.quantity==='1'))
}

const numericSteps='measure breadth calc portfolio time account participation'
function stepShape(s){
  check(obj(s))
  const from={from:id}, grant={...from,phase:id,cap:uint}
  const validate=(add,opt)=>shape(s,{id,op:text,...add},opt)
  switch(s.op){
    case 'measure':
      validate({...from,metric:one('sets copies distinct')},{tokenIds:array(uint),requireAll:bool})
      check(s.metric==='sets'?s.tokenIds&&!own(s,'requireAll'):s.tokenIds||!own(s,'requireAll'));break
    case 'union':case 'intersect':case 'breadth':validate({sources:array(id)});break
    case 'portfolio':validate({sources:array(id),policy:text});break
    case 'exclude':validate({...from,remove:array(id)}); break
    case 'filter':
      validate({...from,input:id,min:signed},{max:signed})
      check(!s.max||num(s.max,s.min)>=0);break
    case 'rank':validate({...from,by:array(form({input:id,direction:one('asc desc')}))},{tieSeed:digest}); break
    case 'take':case 'draw':{
      const cap=own(s,'count')?{count:uint}:own(s,'bps')?{bps:x=>uint(x,10000n)}:{remaining:literal(true)}
      if(s.op==='take') validate({...from,...cap})
      else {check(!cap.remaining);validate({...from,...cap,seed:digest},{weights:id})}
      break
    }
    case 'grant':validate({...grant,...(own(s,'amount')?{amount:positive}:{quantities:id})},{rounds:bool});break
    case 'split':validate({...grant,weights:id});break
    case 'calc':{
      const arg=x=>obj(x)&&(own(x,'constant')?shape(x,{constant:signed}):shape(x,{input:id},{missing:literal('zero')}))
      validate({...from,fn:one('add mul sub div min max sqrt clamp percentile'),args:array(arg)})
      const n=({sub:2,div:2,sqrt:1,clamp:3,percentile:1})[s.fn]
      check(!n||s.args.length===n); break
    }
    case 'time':validate({history:id,metric:one('min max average duration continuous'),...(among(s.metric,'duration continuous')?{threshold:positive}:{})});break
    case 'account':validate({...from,metric:one('awarded room remaining')});break
    case 'participation':validate({...from,records:array(id),metric:one('entries wins losses')});break
    case 'match':validate({groups:array(form({input:id,seats:uint}))});break
    default: check(false)
  }
}
function earliest(t){
  return t.snapshot?.at??t.snapshot?.blockTime??t.state?.blockTime??(t.kind==='history'?t.end:t.at??'0')
}
function validatePlan(p){
  version(p)
  check(obj(p)&&chain(p.chain))
  const opt={perRecipient:uint,budget:uint,groups:id,successor:id,decision:form(position,{population:id}),
    claim:form({chain,opens:uint,until:positive,method:text})}
  if(!external(p.chain)) opt.delivery=delivery(p.chain)
  shape(p,{...header,id,chain,unit:unit(p.chain),inputs:array(obj),steps:array(obj)},opt)
  check(p.unit.kind==='spot'||uint(p.budget,supply(p.unit)))
  const {decision:d,claim:h}=p
  if(h) check(named(p.unit)&&!p.delivery&&num(h.opens,h.until)<0&&(!d||num(h.opens,d.at)>=0))
  for(const t of p.inputs){
    inputShape(t,p.chain)
    if(d) check(t.kind==='record'?pos(t,d)<0:num(d.at,earliest(t))>=0)
    if(h) check(num(h.opens,earliest(t))>=0)
  }
  p.steps.forEach(stepShape)
  distinct([...p.inputs,...p.steps].map(t=>t.id),'E_ID')
  const types=index(p.inputs,'id',t=>t.kind), ref=b=>check(b,'E_REF')
  const requireType=(x,k)=>ref(among(types.get(x),k))
  const numeric=x=>requireType(x,'scores balances coin6529 metric6529 record '+numericSteps)
  const seq=x=>ref(types.has(x)&&!among(types.get(x),'bindings history groups holdings nft6529'))
  for(const x of [p.groups,p.successor]) if(x) requireType(x,'groups')
  for(const t of p.inputs){
    if(t.bindings) requireType(t.bindings,'bindings')
    if(t.historicalGroups) requireType(t.historicalGroups,'groups')
  }
  ref(p.steps.some(s=>among(s.op,'grant split')))
  for(const s of p.steps){
    if(s.from) s.op==='measure'?requireType(s.from,'holdings nft6529'):seq(s.from)
    if(s.history) requireType(s.history,'history')
    for(const k of ['weights','quantities','input']) if(s[k]) numeric(s[k])
    for(const x of s.sources??[]) s.op==='portfolio'?requireType(x,'balances coin6529'):seq(x)
    for(const x of s.remove??[]) seq(x)
    for(const x of s.groups??[]) seq(x.input)
    for(const x of s.records??[]) requireType(x,'record')
    for(const x of s.by??s.args??[]) if(x.input) numeric(x.input)
    if(s.op==='split') ref(money(p.unit))
    if(s.remaining||s.metric==='remaining') ref(p.budget)
    if(s.metric==='room') ref(p.perRecipient)
    types.set(s.id,s.op)
  }
  if(d?.population) seq(d.population)
  if(p.delivery) distinct(p.delivery.map(x=>x.subject))
  for(const t of p.inputs){
    if(t.rows) distinct(t.rows.map(r=>t.kind==='holdings'?
      t.asset.kind==='erc721'?r.tokenId:key(r.address,r.tokenId):t.kind==='nft6529'&&r.serial!=='0'?r.serial:raw(r)))
    if(t.mapping) distinct(t.mapping.map(raw))
  }
  for(const s of p.steps){
    if(s.tokenIds) distinct(s.tokenIds)
    if(among(s.op,'portfolio breadth')) distinct(s.sources)
    if(s.groups) distinct(s.groups.map(x=>x.input))
  }
  for(const t of p.inputs) if(t.mapping) check(same(sorted(t.mapping.map(raw)),sorted(t.rows.map(raw))),'E_MAP')
}
const calendars = p=>p.inputs.filter(t=>t.kind==='bindings')
const records = p=>p.inputs.filter(t=>t.kind==='record')
const groupDict = (ctx,id)=>index(ctx.inputs.get(id)?.rows,'address',x=>x.representative)
function coverage(ctx){
  const {p,inputs}=ctx
  const require=b=>check(b,'E_TIMELINE')
  distinct(calendars(p).map(t=>t.network),'E_TIMELINE')
  ctx.timelines=index(calendars(p),'id',t=>index(t.rows,'address'))
  ctx.attributions=new Map()
  for(const t of p.inputs){
    const cal=inputs.get(t.bindings), timelines=ctx.timelines.get(t.bindings)
    if(t.kind==='history'){
      if(t.network) require(t.network===(cal?.network??p.chain))
      if(cal) require(num(cal.start,t.start)<=0&&num(cal.end,t.end)>=0&&t.rows.every(r=>timelines.has(r.address)))
    }
    if(t.kind!=='record') continue
    const old=groupDict(ctx,t.historicalGroups), attr=new Map()
    if(cal) require(positive(cal.network)&&cal.network===t.result.chain&&inside(cal,t.at))
    for(const a of entrants(t.result)){
      if(cal){
        const r=timelines.get(a)
        require(r)
        const who=r.changes.findLast(x=>pos(x,t)<=0)?.subject??r.openingSubject
        require(who!=='unbound')
        attr.set(a,who)
      }else attr.set(a,old.get(a)??a)
    }
    ctx.attributions.set(t.id,attr)
  }
}
function consistency(error){
  const facts=new Map()
  return (value,...fields)=>{
    const k=key(...fields)
    if(facts.has(k)) check(facts.get(k)===value,error)
    else facts.set(k,value)
  }
}
function historyCompare(histories,owners){
  for(const list of histories.values()) {
    list.sort((a,b)=>num(a.start,b.start))
    let prior
    for(const x of list){
      if(prior&&num(x.start,prior.end)<0){
        const end=minTime(prior.end,x.end)
        const effective=y=>{
          let v=y.open
          const changes=[]
          for(const e of y.events){
            if(num(e.at,x.start)<0) v=e.value
            else if(num(e.at,end)<0) changes.push(e)
          }
          return [v,changes]
        }
        check(same(effective(x),effective(prior)),'E_BINDING')
      }
      if(!prior||num(x.end,prior.end)>0) prior=x
    }
  }
  for(const list of owners.values()){
    list.sort(pos)
    const current=new Map()
    for(let i=0;i<list.length;){
      const start=list[i]
      do {
        const {address,delta}=list[i++]
        add(current,address,delta)
        if(current.get(address)===0n) current.delete(address)
      }while(i<list.length&&!pos(start,list[i]))
      check(current.size<=1,'E_BINDING')
    }
  }
}
const minTime=(a,b)=>num(a,b)<0?a:b
function observeWindow(t,c,histories,owners){
  const cal=t.kind==='bindings'
  const asset=cal?key(c,t.network):assetKey(t.network,t.asset)
  for(const row of t.rows){
    const {address}=row, open=row.openingSubject??row.opening, events=[]
    const ownerEvents=t.asset?.kind==='erc721'?bucket(owners,asset):undefined
    const delta=(at,index,amount)=>ownerEvents?.push({address,at,index,delta:amount})
    let last=open
    if(ownerEvents) delta(t.start,'-1',B(open))
    for(const e of row.changes){
      const value=e.subject??e.value
      if(value===last) continue
      events.push({at:e.at,index:e.index,value})
      if(ownerEvents) delta(e.at,e.index,B(value)-B(last))
      last=value
    }
    if(ownerEvents) delta(t.end,'-1',-B(last))
    bucket(histories,key(t.kind,asset,address)).push({start:t.start,end:t.end,open,events})
  }
}
const viewOf = t=>key(source(t),t.state?.height??t.snapshot?.number)
function bindings(contexts){
  const agree=consistency('E_BINDING'), times=new Map(), histories=new Map(),owners=new Map()
  const scales=(chain,u)=>{if(money(u)) agree(u.decimals,'scale',assetKey(chain,u))}
  for(const {p} of contexts){
    scales(p.chain,p.unit)
    for(const t of p.inputs){
      if(t.kind==='bindings'||t.kind==='history'&&t.asset){
        observeWindow(t,p.chain,histories,owners)
        if(t.asset) scales(t.network,t.asset)
      }
      const snapshot=t.snapshot??t.state
      if(!snapshot) continue
      const view=snapshot.kind?key('declaration',source(t),snapshot.at):viewOf(t)
      for(const m of t.mapping??[]) agree(m.recipient,'mapping',view,p.chain,m.address)
      if(snapshot.kind){
        if(snapshot.kind==='csv') agree(canonical(t.rows),'csv',snapshot.evidence,t.kind,source(t))
        continue
      }
      agree(snapshot.hash??snapshot.root,'hash',view)
      if(snapshot.blockTime) {
        agree(snapshot.blockTime,'time',view)
        times.set(view,snapshot.blockTime)
      }
      if(among(t.kind,'balances coin6529')){
        scales(source(t),currency(t))
        const k=currencyKey(t)
        for(const r of t.rows) agree(r.value,'balance',view,k,r.address)
      }
      if(t.kind==='holdings') for(const r of t.rows){
        const {kind,contract}=t.asset
        if(kind==='erc721') agree(r.address,kind,view,contract,r.tokenId)
        else agree(r.quantity,kind,view,contract,r.tokenId,r.address)
      }
      if(t.kind==='nft6529') for(const r of t.rows){
        const k=key(view,t.workId,t.classIndex),pool=r.serial==='0'
        agree(pool,'mode',k)
        if(pool) agree(r.quantity,'pool',k,r.address)
        else agree(r.address,'number',k,r.serial)
      }
      if(t.kind==='metric6529'){
        if(t.tdhDay) agree(t.tdhDay,'day',view)
        for(const r of t.rows) agree(r.value,'metric',view,t.metric,t.category,r.address)
      }
    }
  }
  historyCompare(histories,owners)
  for(const {p} of contexts) for(const t of p.inputs) {
    if(!t.state&&(!t.snapshot||t.snapshot.kind)) continue
    const at=times.get(viewOf(t))
    if(at) check((!p.decision||num(p.decision.at,at)>=0)&&(!p.claim||num(p.claim.opens,at)>=0),'E_BINDING')
  }
  return times
}
function groupCurrent(ctx){
  const {p,inputs,groups,values,current}=ctx
  const valid=b=>check(b,'E_GROUP')
  for(const t of p.inputs){
    if(t.kind==='groups'){
      const keys=new Set(t.rows.map(raw))
      valid(!t.rows.some(r=>keys.has(r.representative)))
    }
    if(t.kind==='bindings'){
      if(p.inputs.some(x=>x.kind==='record'&&x.bindings===t.id)&&!p.inputs.some(x=>x.kind==='history'&&x.bindings===t.id)) continue
      for(const r of t.rows) valid(!groups.has(r.openingSubject)&&!r.changes.some(e=>groups.has(e.subject)))
    }
    if(!isCurrent(t)) continue
    const map=index(t.mapping,'address',m=>m.recipient), data=new Map()
    for(const r of t.rows){
      if(t.walletMin&&num(r.value,t.walletMin)<0) continue
      const a=map.get(raw(r))??raw(r), person=groups.get(a)??a
      current.add(person)
      if(among(t.kind,'holdings nft6529')) add(bucket(data,person,()=>new Map()),r.serial??r.tokenId,B(r.quantity))
      else if(str(r)) data.set(person,0n)
      else {
        valid(t.kind!=='metric6529'||!data.has(person))
        add(data,person,B(r.value))
      }
    }
    values.set(t.id,{seq:t.kind==='list'?[...data.keys()]:sorted(data.keys()),data})
  }
}
const rec=b=>check(b,'E_RECORD')
function embedded(ctx,t){
  const r=t.result, entrantsList=entrants(r), entered=new Set(entrantsList), winners=winnerList(r)
  rec(t.bindings||r.chain===ctx.p.chain)
  rec(hash(r)===t.resultHash&&(!r.decision||pos(t,r.decision)===0))
  rec(ordered(entrantsList)&&winners.every(a=>entered.has(a)))
  rec(ordered(r.allocations,asc('phase','recipient')))
  const total=sum(r.allocations.map(a=>B(a.amount)))
  rec(total<=MAX&&total===sum(r.grants.map(g=>B(g.awarded)))&&r.grants.every(g=>B(g.awarded)+B(g.unused)<=MAX))
  distinct([...r.grants,...r.matches??[]].map(x=>x.id),'E_RECORD')
  for(const m of r.matches??[]){
    distinct(m.rows.map(x=>x.recipient),'E_RECORD')
    rec(m.rows.every(x=>address(r.chain)(x.recipient)))
  }
  if(r.deliveries) rec(same(winners,r.deliveries.map(x=>x.subject)))
  const attr=ctx.attributions.get(t.id),resolve=a=>ctx.successor.get(attr.get(a))??attr.get(a)
  const data=new Map()
  for(const a of r.allocations) add(data,resolve(a.recipient),B(a.amount))
  ctx.values.set(t.id,{seq:sorted(data.keys()),data,entered:new Set(entrantsList.map(resolve))})
}
function decisions(contexts,times){
  const agree=consistency('E_RECORD'), plans=index(contexts,'planHash',x=>x.p)
  for(const ctx of contexts) for(const t of ctx.records){
    const h=t.result.planHash,parent=plans.get(h)
    agree(key(t.resultHash,t.at,t.index??'0'),'record',h)
    for(const [a,b] of ctx.attributions.get(t.id)) agree(b,'attribution',ctx.p.chain,h,a)
    if(parent&&!parent.decision){
      if(parent.claim) rec(num(t.at,parent.claim.opens)<=0)
      for(const x of parent.inputs){
        rec(x.kind==='record'?pos(x,t)<0:num(t.at,earliest(x))>=0)
        if(x.state||x.snapshot&&!x.snapshot.kind) rec(num(t.at,times.get(viewOf(x))??'0')>=0)
      }
    }
  }
}
function prepare(p){
  validatePlan(p)
  const ctx={p,planHash:hash(p),inputs:index(p.inputs,'id'),records:records(p),values:new Map(),current:new Set()}
  ctx.groups=groupDict(ctx,p.groups)
  ctx.successor=groupDict(ctx,p.successor)
  coverage(ctx)
  const times=bindings([ctx])
  groupCurrent(ctx)
  for(const r of ctx.records) embedded(ctx,r)
  decisions([ctx],times)
  for(const s of p.steps) if(s.op==='participation'){
    const rounds=s.records.map(x=>ctx.inputs.get(x))
    rec(ordered(rounds,pos))
    distinct(rounds.map(x=>x.result.planHash),'E_RECORD')
    if(s.metric!=='wins') rec(rounds.every(x=>x.result.decision?.entered))
  }
  for(const s of p.steps) if(s.op==='portfolio') distinct(s.sources.map(x=>currencyKey(ctx.inputs.get(x))),'E_PORTFOLIO')
  for(const t of p.inputs) if(among(t.kind,'balances scores coin6529')) for(const v of ctx.values.get(t.id).data.values()) range(v)
  return ctx
}

function range(v){check(v>=-MAX&&v<=MAX,'E_OVERFLOW');return v}
function measure(history,ctx,s){
  const calendar=ctx.timelines.get(history.bindings), subjects=new Map()
  function update(person,event,amount){
    if(person==='unbound') return
    const state=bucket(subjects,person,()=>({initial:0n,events:new Map()}))
    if(!event) state.initial+=amount
    else bucket(state.events,key(event.at,event.index),()=>({at:event.at,index:event.index,amount:0n})).amount+=amount
  }
  for(const row of history.rows){
    const r=calendar?.get(row.address)
    let person=r?r.changes.findLast(e=>num(e.at,history.start)<0)?.subject??r.openingSubject:ctx.groups.get(row.address)??row.address
    let balance=B(row.opening)
    update(person,null,balance)
    const events=[...row.changes,...r?.changes.filter(e=>inside(history,e.at))??[]].sort(pos)
    for(const e of events){
      update(person,e,-balance)
      if(e.subject) person=e.subject
      if(e.value) balance=B(e.value)
      update(person,e,balance)
    }
  }
  const values=new Map(), threshold=B(s.threshold??0)
  for(const [who,state] of subjects){
    let v=range(state.initial), low=v,high=v,duration=0n,continuous=0n,total=0n,last=B(history.start)
    function tick(at){
      const dt=B(at)-last
      last=B(at)
      total+=v*dt
      if(v>=threshold){duration+=dt;continuous+=dt}
    }
    for(const event of [...state.events.values()].sort(pos)){
      tick(event.at)
      v=range(v+event.amount)
      low=min(low,v);high=max(high,v)
      if(v<threshold) continuous=0n
    }
    tick(history.end)
    values.set(who,({min:low,max:high,duration,continuous,average:total/(B(history.end)-B(history.start))})[s.metric])
  }
  return values
}
const domain=b=>check(b,'E_DOMAIN')
function calc(fn,args){
  const [a,b,c]=args
  switch(fn){
    case 'add':return sum(args)
    case 'mul':return args.reduce((x,y)=>x*y,1n)
    case 'min':return args.reduce(min)
    case 'max':return args.reduce(max)
    case 'sub':return a-b
    case 'div':domain(b>0n); return a/b-(a%b<0n?1n:0n)
    case 'clamp':domain(c>=b); return min(max(a,b),c)
    case 'sqrt':{
      domain(a>=0n)
      let left=0n,right=a+1n
      while(right-left>1n){
        const x=(left+right)/2n
        if(x*x<=a) left=x;else right=x
      }
      return left
    }
    case 'percentile':return a
  }
}
function percentile(data){
  const order=[...data.keys()].sort((a,b)=>cmp(data.get(a),data.get(b))),n=order.length
  for(let i=0;i<n;){
    let j=i+1
    while(j<n&&data.get(order[i])===data.get(order[j])) j++
    const v=n===1?10000n:5000n*B(i+j-1)/B(n-1)
    while(i<j) data.set(order[i++],v)
  }
}
function match(s,seq){
  const seats=[],taken=new Map()
  function assign(group){
    const start={group},queue=[start],seen=new Map([[start,null]])
    for(const seat of queue){
      for(const person of seq(seat.group)){
        const occupied=taken.get(person)
        if(occupied){
          if(!seen.has(occupied)){
            seen.set(occupied,seat)
            queue.push(occupied)
          }
        }else{
          let cur=seat,who=person
          while(cur){
            taken.set(who,cur)
            ;[who,cur.recipient]=[cur.recipient,who]
            cur=seen.get(cur)
          }
          seats.push(start)
          return true
        }
      }
    }
    return false
  }
  for(const g of s.groups){
    const n=Number(min(B(g.seats),B(seq(g.input).length)))
    for(let i=0;i<n&&assign(g.input);i++) {}
  }
  return seats
}
function draw(s,from,count,weights){
  const result=[],pool=[...from].sort()
  let total=sum([...weights.values()]),counter=0n
  while(result.length<count){
    const hashInt=B('0x'+sha('janus:2:draw:'+s.seed+':'+s.id+':'+counter++))
    if(hashInt>=(MAX+1n)/total*total) continue
    let t=hashInt%total
    for(let i=0;i<pool.length;i++){
      const a=pool[i],w=weights.get(a)
      if(t<w){ result.push(a);pool.splice(i,1);total-=w;break }
      t-=w
    }
  }
  return result
}
function rounds(from,requests,cap,room){
  const demands=from.map(a=>min(requests.get(a),room(a)))
  let low=0n,high=demands.reduce(max,0n)+1n
  while(high-low>1n){
    const mid=(high+low)/2n
    if(sum(demands.map(x=>min(x,mid)))<=cap) low=mid; else high=mid
  }
  let left=cap-sum(demands.map(x=>min(x,low)))
  for(let i=0;i<from.length;i++){
    let v=min(demands[i],low)
    if(left&&demands[i]>v){left--;v++}
    requests.set(from[i],v)
  }
}
function split(from,w,cap,room){
  const result=new Map()
  let active=from,total=sum([...w.values()])
  while(active.length){
    const filled=room?active.filter(x=>cap*w.get(x)>=room(x)*total):[]
    if(!filled.length) break
    for(const x of filled){
      result.set(x,room(x))
      cap-=room(x)
      total-=w.get(x)
    }
    active=active.filter(x=>!result.has(x))
  }
  if(active.length){
    let left=cap
    const rem=new Map()
    for(const x of active){
      const v=w.get(x)*cap
      result.set(x,v/total)
      rem.set(x,v%total)
      left-=v/total
    }
    const order=[...active].sort((a,b)=>cmp(rem.get(b),rem.get(a))||cmp(a,b))
    for(let i=0;i<left;i++) add(result,order[i],1n)
  }
  return result
}
function runStep(ctx,s){
  const {p,values,inputs,totals,result}=ctx
  const seq=x=>values.get(x).seq, data=x=>values.get(x).data
  const from=s.from?seq(s.from):[]
  const total=a=>totals.get(a)??0n
  const room=a=>B(p.perRecipient??MAX)-total(a)
  const budget=B(p.budget??MAX)-ctx.total
  const numeric=(v,order=sorted(v.keys()))=>{
    for(const x of v.values()) range(x)
    return {seq:order,data:v}
  }
  const transform=fn=>numeric(new Map(from.map(a=>[a,fn(a)])),from)
  const need=x=>check(from.every(a=>data(x).has(a)),'E_MISSING')
  const weights=()=>{
    if(s.weights) need(s.weights)
    const w=new Map(from.map(a=>[a,s.weights?data(s.weights).get(a):1n]))
    const all=[...w.values()]
    check(all.every(x=>x>0n),'E_WEIGHT')
    range(sum(all));return w
  }
  const target=()=>Number(min(B(from.length),s.remaining?budget:s.count?B(s.count):B(from.length)*B(s.bps)/10000n))
  switch(s.op){
    case 'measure':{
      const wanted=s.tokenIds&&new Set(s.tokenIds),v=new Map()
      for(const [a,hold] of data(s.from)){
        const qs=[...hold].filter(([token])=>!wanted||wanted.has(token)).map(([,q])=>q)
        if(!qs.length||((s.metric==='sets'||s.requireAll)&&qs.length!==wanted.size)) continue
        v.set(a,s.metric==='sets'?qs.reduce(min):s.metric==='copies'?sum(qs):B(qs.length))
      }
      return numeric(v)
    }
    case 'union':return {seq:uniq(s.sources.flatMap(seq))}
    case 'intersect':{
      const rest=s.sources.slice(1).map(x=>new Set(seq(x)))
      return {seq:seq(s.sources[0]).filter(a=>rest.every(set=>set.has(a)))}
    }
    case 'exclude':{
      const omit=new Set(s.remove.flatMap(seq))
      return {seq:from.filter(x=>!omit.has(x))}
    }
    case 'filter':
      need(s.input)
      return {seq:from.filter(a=>data(s.input).get(a)>=B(s.min)&&(!s.max||data(s.input).get(a)<=B(s.max)))}
    case 'rank':{
      for(const r of s.by) need(r.input)
      const ties=new Map()
      if(s.tieSeed) for(const a of from) ties.set(a,sha('janus:2:tie:'+s.tieSeed+':'+s.id+':'+a))
      return {seq:[...from].sort((a,b)=>{
        for(const r of s.by){
          const d=data(r.input),diff=cmp(d.get(a),d.get(b))
          if(diff) return r.direction==='asc'?diff:-diff
        }
        return cmp(ties.get(a),ties.get(b))||cmp(a,b)
      })}
    }
    case 'take':return {seq:from.slice(0,target())}
    case 'draw':return {seq:draw(s,from,target(),weights())}
    case 'calc':{
      for(const arg of s.args) if(arg.input&&!arg.missing) need(arg.input)
      const r=transform(a=>calc(s.fn,s.args.map(x=>x.input?data(x.input).get(a)??0n:B(x.constant))))
      if(s.fn==='percentile') percentile(r.data)
      return r
    }
    case 'time':{
      const v=measure(inputs.get(s.history),ctx,s)
      for(const x of v.keys()) ctx.current.add(x)
      return numeric(v)
    }
    case 'breadth':case 'portfolio':{
      const v=new Map(),digits=x=>B(currency(inputs.get(x)).decimals)
      const largest=s.op==='portfolio'?s.sources.map(digits).reduce(max):0n
      for(const x of s.sources){
        const scale=s.op==='portfolio'?10n**(largest-digits(x)):1n
        for(const a of seq(x)) add(v,a,s.op==='breadth'?1n:data(x).get(a)*scale)
      }
      return numeric(v)
    }
    case 'account':return transform(a=>s.metric==='remaining'?budget:s.metric==='room'?room(a):total(a))
    case 'participation':return transform(a=>{
      let wins=0n,entries=0n,losses=0n
      for(const x of s.records){
        if(!values.get(x).entered.has(a)) continue
        entries++
        if(data(x).has(a)){wins++;losses=0n}else losses++
      }
      return {wins,entries,losses}[s.metric]
    })
    case 'match':{
      const rows=match(s,seq)
      ;(result.matches??=[]).push({id:s.id,rows})
      return {seq:rows.map(r=>r.recipient)}
    }
    case 'grant':case 'split':{
      let award
      const cap=B(s.cap)
      if(s.op==='split') award=split(from,weights(),cap,p.perRecipient?room:null)
      else{
        if(s.quantities) need(s.quantities)
        award=new Map(from.map(a=>[a,s.amount?B(s.amount):data(s.quantities).get(a)]))
        domain([...award.values()].every(x=>x>=0n))
        if(s.rounds) rounds(from,award,min(cap,budget),room)
      }
      const totalStep=range(sum([...award.values()]))
      range(ctx.total+totalStep)
      check(totalStep<=cap,'E_CAP')
      check(totalStep<=budget,'E_BUDGET')
      check(from.every(a=>award.get(a)<=room(a)),'E_LIMIT')
      ctx.total+=totalStep
      result.grants.push({id:s.id,awarded:String(totalStep),unused:String(cap-totalStep)})
      const winners=from.filter(a=>award.get(a)>0n)
      for(const a of winners){
        add(totals,a,award.get(a))
        add(bucket(ctx.ledger,s.phase,()=>new Map()),a,award.get(a))
      }
      return {seq:winners}
    }
  }
}
function execute(p){
  const ctx=prepare(p)
  const result={janus,chain:p.chain,planHash:ctx.planHash,allocations:[],grants:[]}
  Object.assign(ctx,{result,total:0n,totals:new Map(),ledger:new Map()})
  for(const step of p.steps) ctx.values.set(step.id,runStep(ctx,step))
  for(const [phase,rows] of ctx.ledger) for(const [recipient,q] of rows) result.allocations.push({phase,recipient,amount:String(q)})
  result.allocations.sort(asc('phase','recipient'))
  const winners=sorted(ctx.totals.keys())
  if(p.delivery){
    const targets=index(p.delivery,'subject')
    check(winners.every(x=>targets.has(x)),'E_DELIVERY')
    result.deliveries=winners.map(x=>targets.get(x))
  }
  if(p.decision){
    const {at,index,population}=p.decision
    result.decision={at,index}
    if(population){
      const roster=new Set(ctx.values.get(population).seq)
      rec(winners.every(x=>roster.has(x)))
      result.decision.entered=sorted(roster)
    }
  }
  ctx.resultHash=hash(result)
  return ctx
}
function seedCommand(p,checking,expected,eventAt){
  const ctx=checking?execute(p):prepare(p)
  const steps=[],projection={...p,steps:p.steps.map(s=>{
    if(!s.seed&&!s.tieSeed) return s
    steps.push(s.id)
    return {...s,[s.seed?'seed':'tieSeed']:zero}
  })}
  check(steps.length,'E_SEED')
  const commitment=hash(projection)
  if(!checking) return {janus,projection,commitment,steps}
  check(commitment===expected,'E_SEED')
  const response={janus,planHash:ctx.planHash,commitment,steps}
  if(eventAt!==undefined){
    check(uint(eventAt)&&p.decision&&num(eventAt,p.decision.at)<=0,'E_SEED')
    response.eventAt=eventAt
  }
  return response
}

function csv(kind,c,path){
  const valid=b=>check(b,'E_CSV')
  valid(among(kind,'set list scores'));valid(chain(c))
  const file=read(path), lines=decode(file,'E_CSV').split(/\r?\n/)
  if(lines.at(-1)==='') lines.pop()
  const scores=kind==='scores'
  const header=scores?['address','value']:['address']
  // Accepted decoded fields contain no commas or quotes. Thus quoted fields containing either are invalid too.
  function fields(line){
    valid(line&&!line.includes('\r'))
    const cols=line.split(',').map(v=>v.startsWith('"')&&v.endsWith('"')?v.slice(1,-1):v)
    valid(cols.length===header.length)
    return cols
  }
  valid(same(fields(lines.shift()),header))
  const rows=lines.map(line=>{
    const [a,v]=fields(line)
    valid(address(c)(a)&&(!scores||uint(v)))
    return scores?{address:a,value:v}:a
  })
  distinct(rows.map(raw))
  return {evidence:sha(file),rows}
}
function checkCSV(ctx,id,path){
  const t=ctx.inputs.get(id)
  check(t?.snapshot?.kind==='csv','E_REF')
  const imported=csv(t.kind,source(t),path)
  check(t.snapshot.evidence===imported.evidence&&same(t.rows,imported.rows),'E_EVIDENCE')
  return {...imported,id,planHash:ctx.planHash}
}
const pair = r=>key(r.phase,r.recipient??r.subject)
const releaseKey = (h,r)=>key(h,pair(r))
const journalPrefix=(j,at)=>hash({...j,claims:j.claims.filter(r=>num(r.at,at)<=0)})
function claims(ctx,j){
  const {p,planHash,resultHash,result}=ctx
  const policy=p.claim
  check(policy,'E_REF')
  version(j)
  shape(j,{...header,planHash:digest,resultHash:digest,
    claims:rows(form({phase:id,subject:address(p.chain),address:address(policy.chain),at:uint,evidence:digest}))})
  check(planHash===j.planHash&&resultHash===j.resultHash,'E_LINK')
  distinct(j.claims.map(pair))
  distinct(j.claims.map(r=>r.evidence))
  const pending=new Map(result.allocations.map(r=>[pair(r),r]))
  let last=policy.opens
  const routes=j.claims.map(r=>{
    const award=pending.get(pair(r))
    check(award&&num(r.at,last)>=0&&num(r.at,policy.until)<0,'E_CLAIM')
    pending.delete(pair(r))
    last=r.at
    return {...r,amount:award.amount}
  })
  return {janus,planHash,resultHash,journalHash:hash(j),routes,unclaimed:[...pending.values()]}
}
function prefix(a,b,strict=false){
  check((!strict||a.length<b.length)&&same(a,b.slice(0,a.length)),'E_PREFIX')
}
function claimCommand(ctx,oldPath,path){
  check(ctx.p.claim,'E_REF')
  const j=document(path), receipt=claims(ctx,j)
  if(oldPath!==undefined){
    const old=document(oldPath)
    claims(ctx,old);prefix(old.claims,j.claims,true)
  }
  return receipt
}
function validateStock(b){
  version(b)
  const chainSyntax=x=>native(x)||external(x)||spelling(x)&&x!=='0'
  const stock=form({chain:chainSyntax,unit:unitEnvelope,capacity:spelling,committed:spelling})
  const release=form({planHash:digest,phase:id,recipient:anyAddress,amount:positive,evidence:digest})
  shape(b,{...header,id,source:text,inventory:array(stock),plans:array(obj),evidence:rows(obj)},
    {opening:form(position),releases:array(release),supersedes:digest,closing:rows(digest)})
  check(!!b.supersedes===!!b.closing)
  for(const r of b.inventory) check(chain(r.chain)&&compatible(r.unit,r.chain)&&uint(r.capacity,supply(r.unit))&&uint(r.committed)&&num(r.committed,r.capacity)<=0,'E_STOCK')
  distinct(b.inventory.map(stockKey))
}
function compareEdge(t,parent){
  if(!same(t.result,parent.result)) return 'result'
  if(t.expectedUnit&&!same(t.expectedUnit,parent.p.unit)) return 'unit'
}
function checkLinks(book){
  const {b,active,evidence,all,charged}=book
  const valid=x=>check(x,'E_LINK')
  const plans=index(all,'planHash'), reached=new Set()
  for(const c of all) c.edges=c.records.map(t=>{
    const parent=plans.get(t.result.planHash)
    valid(parent&&!compareEdge(t,parent))
    if(c.isEvidence&&parent.isEvidence) valid(parent.order<c.order)
    return parent
  })
  // Visit active roots in debit order. A new path cannot use an active vertex still to be visited.
  for(const root of [...active,...(b.supersedes?charged:[])]){
    const stack=[root]
    while(stack.length){
      const c=stack.pop()
      if(reached.has(c)) continue
      reached.add(c)
      for(const parent of c.edges){
        if(!parent.isEvidence) valid(root.isEvidence||parent.order<root.order)
        if(!reached.has(parent)) stack.push(parent)
      }
    }
  }
  valid(reached.size===all.length)
  for(const c of evidence) c.activeDependency=c.edges.some(parent=>!parent.isEvidence||parent.activeDependency)
}
function replay(b){
  validateStock(b)
  const agree=consistency('E_ASSET')
  function family({chain,unit:u}){
    if(u.contract) agree(u.kind,chain,u.contract)
    if(u.kind==='nft6529') agree(u.serial==='0',chain,u.workId,u.classIndex)
  }
  const stocks=new Map()
  for(const r of b.inventory){
    family(r)
    stocks.set(stockKey(r),{r,attributed:0n,used:0n})
  }
  function runPlans(a,isEvidence){
    return a.map((p,order)=>{
      const c=remap(()=>execute(p),'E_PLAN')
      return Object.assign(c,{order,isEvidence,stock:stocks.get(stockKey(p))})
    })
  }
  const evidence=runPlans(b.evidence,true),active=runPlans(b.plans,false),all=[...evidence,...active]
  distinct(all.map(c=>c.planHash))
  const charged=evidence.filter(c=>c.stock&&c.total>0n)
  const book={b,stocks,evidence,active,all,charged,releases:new Map()}
  checkLinks(book)
  decisions(all,bindings(all))
  for(const c of evidence){
    family(c.p)
    check(!c.stock||same(c.stock.r.unit,c.p.unit),'E_ASSET')
  }
  const committed=x=>check(x,'E_COMMITTED')
  const awards=new Map()
  for(const c of charged){
    committed(b.opening&&c.p.decision&&pos(c.p.decision,b.opening)<=0&&!c.activeDependency)
    c.stock.attributed+=c.total
    for(const r of c.result.allocations) awards.set(releaseKey(c.planHash,r),{stock:c.stock,amount:r.amount})
  }
  for(const r of b.releases??[]){
    const k=releaseKey(r.planHash,r), a=awards.get(k)
    committed(a&&!book.releases.has(k)&&num(r.amount,a.amount)<=0)
    a.stock.attributed-=B(r.amount)
    book.releases.set(k,r)
  }
  for(const t of stocks.values()) committed(t.attributed<=B(t.r.committed))
  if(b.opening) for(const c of active) committed(c.p.decision&&pos(c.p.decision,b.opening)>0)
  const entries=active.map(({p,stock,planHash,resultHash,total})=>{
    family(p);check(stock,'E_UNLISTED')
    check(same(p.unit,stock.r.unit),'E_ASSET')
    stock.used+=total
    return {planHash,resultHash,awarded:String(total)}
  })
  const balances=[...stocks.values()].map(({r,used})=>{
    const remaining=B(r.capacity)-B(r.committed)-used
    check(remaining>=0n,'E_INVENTORY')
    return {...r,awarded:String(used),remaining:String(remaining)}
  })
  book.openingEvidence=[...stocks.values()].map(({r:{chain,unit,committed},attributed})=>({
    chain,unit,committed,attributed:String(attributed),unattributed:String(B(committed)-attributed)
  }))
  book.receipt={janus,bookHash:hash(b),entries,balances}
  return book
}
function extend(old,next){
  const {evidence,plans,...rest}=old.b
  const {evidence:e,plans:p,...revision}=next.b
  check(same(rest,revision),'E_PREFIX')
  prefix(evidence,e)
  prefix(plans,p,true)
  check(next.charged.every(c=>c.order<evidence.length),'E_PREFIX')
  return next.receipt
}
const claimable=c=>!!c.p.claim
const closing=x=>check(x,'E_CLOSING')
function carry(book,ctx,path){
  const {b,charged,releases,receipt:{bookHash}}=book
  const a=charged.filter(claimable),i=a.findIndex(c=>c.planHash===ctx.planHash)
  check(b.opening&&b.supersedes&&i>=0,'E_REF')
  const j=document(path), receipt=claims(ctx,j)
  closing(a.length===b.closing.length&&journalPrefix(j,b.opening.at)===b.closing[i])
  const release=r=>releases.get(releaseKey(ctx.planHash,r))
  check(!receipt.routes.some(release),'E_RELEASED')
  const outstanding=receipt.unclaimed.map(r=>{
    const released=release(r)?.amount??'0',remaining=String(B(r.amount)-B(released))
    return {...r,released,remaining,blockedByRelease:released==='0'?'0':remaining}
  })
  return {janus,bookHash,receipt,outstanding}
}
function replace(old,next,paths){
  const previousHash=old.receipt.bookHash,bookHash=next.receipt.bookHash
  const a=old.b,b=next.b
  check(b.supersedes===previousHash&&b.opening&&(!a.opening||pos(b.opening,a.opening)>0)&&
    a.inventory.length===b.inventory.length&&a.inventory.every((r,i)=>r.chain===b.inventory[i].chain&&same(r.unit,b.inventory[i].unit)),'E_REPLACE')
  const prior=[...old.charged,...old.active.filter(c=>c.total>0n)], policies=prior.filter(claimable)
  closing(paths.length===policies.length&&b.closing.length===paths.length)
  const routed=new Set()
  const journals=paths.map((path,i)=>{
    const plan=policies[i]
    const j=remap(()=>document(path),'E_CLOSING')
    const receipt=remap(()=>claims(plan,j),'E_CLOSING')
    closing(receipt.journalHash===b.closing[i])
    for(const row of receipt.routes){
      closing(num(row.at,b.opening.at)<=0)
      routed.add(releaseKey(plan.planHash,row))
    }
    return j
  })
  if(a.supersedes) closing(a.opening&&a.closing.length===old.charged.filter(claimable).length&&
    a.closing.every((h,i)=>h===journalPrefix(journals[i],a.opening.at)))
  const capacities=a.inventory.map(({chain,unit,capacity},i)=>({chain,unit,capacityBefore:capacity,capacityAfter:b.inventory[i].capacity}))
  const present=new Set(next.charged.map(c=>c.planHash))
  const lineage=same([...present],prior.map(c=>c.planHash))
  const reserves=old.openingEvidence.every((r,i)=>num(r.unattributed,next.openingEvidence[i].unattributed)<=0)
  const awards=[]
  for(const c of prior) for(const r of c.result.allocations){
    const {planHash}=c, k=releaseKey(planHash,r), x=old.releases.get(k),y=next.releases.get(k)
    const before=x?.amount??'0',after=y?.amount??'0',route=routed.has(k)
    const carried=present.has(planHash)?String(B(r.amount)-B(after)):'0'
    let state='carried'
    if(!present.has(planHash)) state='missing'
    else if(route&&(x||y)) state='routedConflict'
    else if(num(before,after)>0||x&&y&&((before===after)!==(x.evidence===y.evidence))) state='revisionConflict'
    else if(y) state='released'
    const blockedByRelease=c.p.claim&&state==='released'?carried:'0'
    awards.push({planHash,...r,before,after,carried,routed:route,state,blockedByRelease})
  }
  const status=lineage&&reserves&&awards.every(r=>among(r.state,'carried released'))?'reconciled':'disagreement'
  return {janus,previousHash,bookHash,status,awards,capacities,lineage,reserves}
}

const unchecked='unchecked'
function warnings(c){
  const result={},successorSources=sorted([...c.current].filter(x=>c.successor.has(x)))
  const unmerged=new Set()
  for(const t of c.records) for(const x of c.values.get(t.id).entered) if(c.groups.has(x)) unmerged.add(x)
  if(successorSources.length) result.successorSources=successorSources
  if(unmerged.size) result.unmergedSubjects=sorted(unmerged)
  const uncheckedUnits=c.records.filter(t=>!t.expectedUnit).map(t=>t.id).sort()
  if(uncheckedUnits.length) result.uncheckedUnits=uncheckedUnits
  if(!c.p.decision&&c.total>0n) result.undated=true
  const roster=c.result.decision?.entered
  if(roster?.length&&same(roster,winnerList(c.result))) result.winnersOnly=true
  return result
}
function sources(contexts){
  return [...index(contexts,'planHash').values()].flatMap(c=>c.p.inputs.map(t=>({
    planHash:c.planHash,id:t.id,status:unchecked
  }))).sort(asc('planHash','id'))
}
function details(report,contexts){
  const positions=new Map(),planWarnings=[]
  let n=0,entered=0
  for(const c of contexts){
    if(c.p.decision){
      const {at,index}=c.p.decision
      bucket(positions,key(at,index),()=>({at,index,planHashes:[]})).planHashes.push(c.planHash)
    }
    const w=warnings(c)
    if(Object.keys(w).length) planWarnings.push({planHash:c.planHash,...w})
    for(const t of c.records){
      n++
      if(t.result.decision?.entered) entered++
    }
  }
  report.planWarnings=planWarnings.sort(asc('planHash'))
  report.sharedPositions=[...positions.values()].filter(x=>x.planHashes.length>1).sort(pos)
  for(const x of report.sharedPositions) x.planHashes.sort()
  return n===0?'none':entered===n?'committed':entered?'partial':'uncommitted'
}
function traverse(report,root,paths){
  if(root.records.length) report.ancestry='incomplete'
  const pool=new Map(),seen=new Map([[root.planHash,root]]),active=new Set([root.planHash])
  let incomplete=false
  for(const path of paths) trap(()=>{
    const p=document(path)
    if(obj(p)) pool.set(hash(p),p)
  },code=>{if(code==='limit') incomplete=true})
  const stack=[{ctx:root,i:0}]
  while(stack.length){
    const frame=stack.at(-1),c=frame.ctx,t=c.records[frame.i++]
    if(!t){stack.pop();active.delete(c.planHash);continue}
    const parentHash=t.result.planHash
    const fail=reason=>{
      report.failedLink={planHash:c.planHash,id:t.id,parentHash,reason}
      throw new Fault(reason==='missing'?'unavailable':'disagreement')
    }
    if(active.has(parentHash)) fail('cycle')
    if(!pool.has(parentHash)){
      check(!incomplete,'limit')
      fail('missing')
    }
    const parent=seen.get(parentHash)??trap(()=>execute(pool.get(parentHash)),code=>{
      check(code!=='limit','limit')
      fail('rejected')
    })
    const reason=compareEdge(t,parent)
    if(reason) fail(reason)
    if(!seen.has(parentHash)){
      seen.set(parentHash,parent)
      active.add(parentHash)
      stack.push({ctx:parent,i:0})
    }
  }
  const contexts=[...seen.values()]
  report.parentHashes=[...seen.keys()].slice(1).sort()
  report.parents=report.parentHashes.length
  report.unused=paths.length-report.parents
  report.sources=sources(contexts)
  const entry=details(report,contexts)
  trap(()=>decisions(contexts,bindings(contexts)),code=>{
    if(code.startsWith('E_')) report.error=code
    throw new Fault(code.startsWith('E_')?'inconsistent':code)
  })
  report.entry=entry
  if(root.records.length) report.ancestry='verified'
}
function pinned(path,pin,published=false){
  const x=trap(()=>document(path),code=>{
    throw new Fault(code==='E_JSON'&&(published||pin!==undefined)?'integrity':code)
  })
  if(pin!==undefined) check(pin===maybeHash(x),'integrity')
  return x
}
function verify(report,cmd,args,pins,links){
  const [a,b,c,...journals]=args
  let publication,publicationPin,book,root
  const plan=cmd==='verify',claim=cmd==='verify-claims',inventory=cmd==='verify-book'
  if(plan){publication=b;publicationPin=pins.result}
  else{publication=inventory?b:c;publicationPin=pins.receipt}
  const computed=trap(()=>{
    if(plan||claim){
      root=execute(pinned(a,pins.plan))
      report.planHash=root.planHash
      report.resultHash=root.resultHash
      report.sources=sources([root])
      if(root.records.length) report.ancestry=unchecked
      if(plan){
        Object.assign(report,warnings(root))
        if(publication===undefined&&pins.result!==undefined) check(pins.result===root.resultHash,'integrity')
        return root.result
      }
      if(pins.result!==undefined) check(pins.result===root.resultHash,'integrity')
      check(root.p.claim,'E_REF')
      const receipt=claims(root,pinned(b,pins.journal))
      report.journalHash=receipt.journalHash
      report.receiptHash=hash(receipt)
      return receipt
    }
    if(inventory){
      book=replay(pinned(a,pins.book))
      report.sources=sources(book.all)
      report.bookHash=book.receipt.bookHash
      report.receiptHash=hash(book.receipt)
      return book.receipt
    }
    const next=replay(pinned(b,pins.book)),old=replay(pinned(a,pins.previous))
    const result=replace(old,next,journals)
    report.sources=sources([...old.all,...next.all])
    report.previousHash=result.previousHash
    report.bookHash=result.bookHash
    report.receiptHash=hash(result)
    return result
  },error=>{
    if(!error.startsWith('E_')) throw new Fault(error)
    report.error=error
    return {error}
  })
  if(publication!==undefined){
    const supplied=pinned(publication,publicationPin,true),h=maybeHash(supplied)
    if(h&&same(supplied,computed)) report.comparison='matched'
    else {
      report.comparison='disagreement'
      if(h) report.suppliedHash=h
    }
  }
  if(report.error) return 'rejected'
  if(report.comparison==='disagreement'||computed.status==='disagreement') return 'disagreement'
  if(links) traverse(report,root,links)
  if(book){
    report.entry=details(report,book.all)
    report.openingEvidence=book.openingEvidence
    report.unlistedEvidence=book.evidence.filter(c=>!c.stock&&c.total>0n).map(c=>({planHash:c.planHash,awarded:String(c.total)}))
    report.continuity=unchecked
  }
  return publication===undefined?'linked':'matched'
}
const syntax={
  plan:[1],digest:[1],'commit-seeds':[1],'check-seeds':[2,3],
  book:[1],extend:[2],replace:[2,Infinity],carry:[3],csv:[3],'check-csv':[3],claims:[2],'extend-claims':[3],
  verify:[1,2,'plan result'],'verify-claims':[3,3,'plan result journal receipt'],
  'verify-book':[2,2,'book receipt'],'verify-replacement':[3,Infinity,'previous book receipt']
}
const option=x=>x.startsWith('--')
function options(cmd,args){
  const usage=b=>check(b,'usage')
  usage(own(syntax,cmd)&&args.every(str))
  const [low,high=low,allowed='']=syntax[cmd], pins={}
  let i=0
  while(i<args.length&&!option(args[i])) i++
  const docs=args.slice(0,i)
  usage(i>=low&&i<=high)
  while(i<args.length&&args[i]!=='--links'){
    const name=words(allowed).find(x=>args[i]==='--'+x+'-hash')
    usage(name&&!own(pins,name)&&i+1<args.length&&!option(args[i+1]))
    pins[name]=args[i+1]
    i+=2
  }
  let links
  if(i<args.length){
    links=args.slice(i+1)
    usage(cmd==='verify'&&!links.some(option))
  }
  usage(cmd!=='verify'||links||docs.length===2)
  return {docs,pins,links}
}
function plain(cmd,[a,b,c,...rest]){
  switch(cmd){
    case 'plan':return execute(document(a)).result
    case 'digest':return {digest:hash(document(a))}
    case 'commit-seeds':case 'check-seeds':return seedCommand(document(a),cmd==='check-seeds',b,c)
    case 'book':return replay(document(a)).receipt
    case 'extend':case 'replace':{
      const next=replay(document(b)),old=replay(document(a))
      return cmd==='extend'?extend(old,next):replace(old,next,c===undefined?[]:[c,...rest])
    }
    case 'carry':return carry(replay(document(a)),execute(document(b)),c)
    case 'csv':return csv(a,b,c)
    case 'check-csv':return checkCSV(execute(document(a)),b,c)
    case 'claims':return claimCommand(execute(document(a)),undefined,b)
    case 'extend-claims':return claimCommand(execute(document(a)),b,c)
  }
}
function command(args){
  if(!Array.isArray(args)||!str(args[0])) return {ok:false,status:'usage'}
  const [cmd,...argv]=args
  const verification=among(cmd,'verify verify-claims verify-book verify-replacement')
  const report={}
  if(verification){
    Object.assign(report,{sources:[],authority:unchecked,settlement:unchecked})
    if(cmd!=='verify') report.concurrentAcceptance=unchecked
    if(among(cmd,'verify-book verify-replacement')) report.supplyEvidence=unchecked
    if(among(cmd,'verify-claims verify-replacement')) Object.assign(report,{authorization:unchecked,fulfillment:unchecked})
  }
  return trap(()=>{
    const {docs,pins,links}=options(cmd,argv)
    if(!verification) return plain(cmd,docs)
    const status=verify(report,cmd,docs,pins,links)
    return {...report,ok:among(status,'matched linked'),status}
  },code=>code.startsWith('E_')?{error:code}:{...report,ok:false,status:code})
}
module.exports={command}
if(require.main===module){
  const args=process.argv.slice(2)
  const emit=out=>process.stdout.write(JSON.stringify(out)+'\n')
  if(args.length===1&&args[0]==='batch'){
    let buffer=Buffer.alloc(0)
    const respond=line=>emit(trap(()=>command(parse(line)),()=>({ok:false,status:'usage'})))
    process.stdin.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk])
      let i
      while((i=buffer.indexOf(10))>=0){
        respond(buffer.subarray(0,i))
        buffer=buffer.subarray(i+1)
      }
    })
    process.stdin.on('end',()=>{if(buffer.length)respond(buffer)})
  } else {
    const out=command(args)
    emit(out)
    if(out.error||out.ok===false||out.status==='disagreement') process.exitCode=1
  }
}
