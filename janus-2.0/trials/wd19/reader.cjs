'use strict'
// Offline WD19 executor and verifier. All internal quantities use bigint.
const fs = require('node:fs')
const crypto = require('node:crypto')
const readline = require('node:readline')
const janus = '2.0-wd19', U = 2n ** 256n - 1n, zero = '0'.repeat(64)
const sum = xs => xs.reduce((a,b)=>a+b,0n), min=(a,b)=>a<b?a:b, max=(a,b)=>a>b?a:b
const cmp=(a,b)=>a<b?-1:a>b?1:0, pos=(a,b)=>cmp(BigInt(a.at),BigInt(b.at))||cmp(BigInt(a.index??0),BigInt(b.index??0))
const unique=xs=>[...new Set(xs)], distinct=xs=>new Set(xs).size===xs.length
const sorted=xs=>unique(xs).sort(), asc=(xs,order=cmp)=>xs.every((x,i)=>!i||order(xs[i-1],x)<0)
const get=(m,k,d)=>{if(!m.has(k)) m.set(k,d); return m.get(k)}
function inc(m,k,n){m.set(k,(m.get(k)??0n)+n)}
class Invalid extends Error {}
class Status extends Error {}
function check(condition,code='E_SCHEMA'){if(!condition)throw new Invalid(code)}
function need(condition,status='usage'){if(!condition)throw new Status(status)}
function translate(code,f){try{return f()}catch(e){if(e instanceof Invalid)throw new Invalid(code);throw e}}
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
function canon(x){
  if(Array.isArray(x)) return '['+x.map(canon).join(',')+']'
  if(x!==null&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}'
  return JSON.stringify(x)
}
const digest=x=>hash(canon(x)), equal=(a,b)=>canon(a)===canon(b)
const eligible=x=>x!==null&&typeof x!=='number'&&(typeof x!=='object'||Object.values(x).every(eligible))
function bytes(path){
  try{need(fs.statSync(path).size<=64*1024*1024,'limit');return fs.readFileSync(path)}
  catch(e){if(e instanceof Status)throw e;throw new Status('unavailable')}
}
function decode(raw,code){
  try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw)}
  catch{throw new Invalid(code)}
}
// Decode individual tokens, tracking duplicate names before storing members.
function parse(raw){
  const s=decode(raw,'E_JSON'), token=/[ \r\n\t]*("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|[{}[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][-+]?\d+)?)/y
  function next(){let m=token.exec(s);check(m,'E_JSON');return m[1]}
  function atom(t){
    check(!'{}[],:'.includes(t),'E_JSON')
    let v=JSON.parse(t)
    check(typeof v!=='string'||v.isWellFormed(),'E_JSON')
    return v
  }
  function value(t,d){
    if(t!=='['&&t!=='{')return atom(t)
    check(d<128,'E_JSON')
    const obj=t==='{', out=obj?Object.create(null):[], end=obj?'}':']'
    let head=next()
    if(head===end)return out
    while(true){
      if(obj){
        check(head.startsWith('"'),'E_JSON')
        let key=atom(head)
        check(!Object.hasOwn(out,key)&&next()===':','E_JSON')
        out[key]=value(next(),d+1)
      }else out.push(value(head,d+1))
      let sep=next()
      if(sep===end)return out
      check(sep===',','E_JSON'); head=next()
    }
  }
  let doc=value(next(),0)
  check(/^[ \t\r\n]*$/.test(s.slice(token.lastIndex)),'E_JSON')
  return doc
}
function read(path,pin,publication=false){
  let raw=bytes(path), x
  try{x=parse(raw)}catch(e){if(e instanceof Invalid)need(!publication&&pin===undefined,'integrity');throw e}
  if(pin!==undefined)need(eligible(x)&&digest(x)===pin,'integrity')
  return x
}
const text=x=>typeof x==='string'&&x.length>0
const pat=r=>x=>text(x)&&r.test(x)
const id=pat(/^[a-z][a-z0-9_-]{0,63}$/), hex=pat(/^[0-9a-f]{64}$/), block=pat(/^0x[0-9a-f]{64}$/)
const unsigned=pat(/^(0|[1-9]\d*)$/), positive=x=>unsigned(x)&&x!=='0'
const uint=x=>unsigned(x)&&x.length<=78&&BigInt(x)<=U, plus=x=>uint(x)&&x!=='0'
const signed=x=>uint(x)||(text(x)&&x[0]==='-'&&plus(x.slice(1)))
const bound=(n,base=uint)=>x=>base(x)&&BigInt(x)<n, u64=bound(2n**64n), u128=bound(2n**128n)
const native=pat(/^6529:[0-9a-f]{64}$/), external=x=>pat(/^external:[0-9a-f]{64}$/)(x)&&x.slice(9)!==zero
const chain=x=>native(x)||external(x)||plus(x)
const wallet=x=>pat(/^0x[0-9a-f]{40}$/)(x)&&x!=='0x'+'0'.repeat(40)
const principal=x=>hex(x)&&x!==zero, alias=x=>text(x)&&x.startsWith('x:')&&principal(x.slice(2))
const addr=c=>native(c)?principal:external(c)?alias:wallet, anyAddr=x=>wallet(x)||principal(x)||alias(x)
const one=choices=>x=>text(x)&&choices.split(' ').includes(x)
const exact=v=>x=>v===x, bool=x=>typeof x==='boolean'
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const array=(fn,empty=false)=>x=>Array.isArray(x)&&(empty||x.length>0)&&x.every(v=>fn(v))
const rows=fn=>array(fn,true)
function shape(required,optional={}){
  return x=>obj(x)&&Object.keys(required).every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>
    Object.hasOwn(required,k)?required[k](x[k]):Object.hasOwn(optional,k)&&optional[k](x[k]))
}
function version(p){check(!obj(p)||!Object.hasOwn(p,'janus')||p.janus===janus,'E_VERSION')}
const award=one('grant split'), coin=one('balances coin6529'), nft=one('holdings nft6529'), right=one('spot right')
const fungible=one('native erc20 coin6529'), evmAsset=one('native erc20 erc721 erc1155')
const key=(chain,u)=>[chain,u.kind,u.contract,u.id,u.tokenId,u.assetId,u.workId,u.classIndex,u.serial].join('/')
function unit(c,u,stock=false){
  if(!obj(u)||!id(u.kind))return false
  const contract=wallet, decimals=bound(256n), tokenId=stock?unsigned:uint
  const vars={spot:{id},right:{id},native:{decimals},erc20:{contract,decimals},erc721:{contract,tokenId},erc1155:{contract,tokenId},
    coin6529:{assetId:hex,decimals:stock?decimals:bound(19n)},nft6529:{workId:hex,classIndex:stock?positive:bound(256n,plus),serial:stock?unsigned:u64}}
  return Object.hasOwn(vars,u.kind)&&shape({kind:id,...vars[u.kind]})(u)&&
    (stock||right(u.kind)||(evmAsset(u.kind)?plus(c):native(c)))
}
const capacity=u=>u.kind==='erc721'?1n:u.kind==='coin6529'?2n**128n-1n:u.kind==='nft6529'?(u.serial==='0'?2n**64n-1n:1n):U
const position={at:uint,index:uint}
const delivery=c=>rows(shape({subject:addr(c),wallet}))
function resultShape(r){
  if(!obj(r)||!chain(r.chain))return false
  const recipient=addr(r.chain)
  return shape({janus:exact(janus),chain,planHash:hex,allocations:rows(shape({phase:id,recipient,amount:plus})),
    grants:array(shape({id,awarded:uint,unused:uint}))},
    {matches:array(shape({id,rows:rows(shape({group:id,recipient:anyAddr}))})),
     decision:shape(position,{entered:rows(recipient)}),deliveries:external(r.chain)?()=>false:delivery(r.chain)})(r)
}
const raw=x=>x.address??x, source=(x,p)=>x.snapshot?.chain??x.state?.chain??p.chain
const nativeState=shape({chain:native,height:u64,root:hex,at:exact('finalized'),rules:text},{blockTime:uint})
const snapshot=shape({chain:plus,number:uint,hash:block},{blockTime:uint})
const declared=x=>shape({kind:one('csv register sso'),chain,at:uint,evidence:hex})(x)&&(x.kind!=='sso'||external(x.chain))
function inputShape(t,p){
  check(obj(t)&&id(t.kind))
  const k=t.kind, c=p.chain, a=addr(c), base={id,kind:id,source:text,method:text}
  if(k==='record'){
    check(shape({...base,at:uint,result:resultShape,resultHash:hex},{index:uint,bindings:id,historicalGroups:id,expectedUnit:u=>unit(t.result?.chain,u)})(t))
    check(!t.bindings||t.index&&!t.historicalGroups);return
  }
  if(k==='history'||k==='bindings'){
    let cal=k==='bindings',subject=s=>s==='unbound'||a(s), value=t.asset?.kind==='erc721'?one('0 1'):uint
    const change=shape({...position,...(cal?{subject}:{value})})
    const line=cal?{address:wallet,openingSubject:subject}:{address:t.bindings?wallet:a,opening:value}
    let req={...base,start:uint,end:uint,rows:rows(shape({...line,changes:rows(change)}))}
    if(cal)Object.assign(req,{network:s=>native(s)||plus(s),evidence:hex})
    check(shape(req,cal?{}:{network:chain,bindings:id,asset:u=>plus(t.network)&&unit(t.network,u)&&evmAsset(u.kind)})(t))
    check(BigInt(t.start)<BigInt(t.end))
    for(let r of t.rows)check(asc(r.changes,pos)&&r.changes.every(e=>BigInt(e.at)>=BigInt(t.start)&&BigInt(e.at)<BigInt(t.end)))
    return
  }
  let opt={},src=source(t,p),address=addr(src),line
  if(k.endsWith('6529')){
    base.state=nativeState
    if(k==='coin6529'){
      Object.assign(base,{assetId:hex,decimals:bound(19n)});opt.walletMin=uint
      line=shape({address:wallet,value:bound(2n**128n,plus)})
    }else if(k==='nft6529'){
      Object.assign(base,{workId:hex,classIndex:bound(256n,plus)})
      line=shape({address:wallet,serial:u64,quantity:bound(2n**64n,plus)})
    }else{
      check(k==='metric6529'&&one('tdh level nic rep category-rep')(t.metric))
      base.metric=id
      if(t.metric==='level'||t.metric==='tdh')base.tdhDay=v=>v==='none'||bound(2n**32n)(v)
      if(t.metric==='category-rep')base.category=v=>principal(v)&&v!=='f'.repeat(64)
      const value=t.metric==='tdh'?(t.tdhDay==='none'?exact('0'):u128):t.metric==='level'?bound(65536n):
        v=>signed(v)&&BigInt(v)>=-(2n**127n)&&BigInt(v)<2n**127n
      line=shape({address:principal,value})
    }
  }else{
    if(!one('scores groups')(k)&&!t.snapshot?.kind){delete base.method;opt.method=text}
    if(k==='groups'){
      check(src===c);opt.snapshot=snapshot;line=shape({address:a,representative:a})
    }else if(k==='holdings'||k==='balances'){
      base.snapshot=snapshot
      if(k==='balances'){
        base.asset=u=>unit(src,u)&&fungible(u.kind);opt.walletMin=uint
        line=shape({address:wallet,value:plus})
      }else{
        base.asset=shape({kind:one('erc721 erc1155'),contract:wallet})
        line=shape({address:wallet,tokenId:uint,quantity:t.asset?.kind==='erc721'?exact('1'):plus})
      }
    }else{
      check(one('set list scores')(k));opt.snapshot=s=>snapshot(s)||declared(s)
      line=k==='scores'?shape({address,value:uint}):address
    }
  }
  base.rows=rows(line)
  if(src!==c||one('coin6529 nft6529')(k))base.mapping=rows(shape({address:one('coin6529 nft6529')(k)?wallet:address,recipient:a}))
  check(shape(base,opt)(t))
  if(k==='nft6529')check(t.rows.every(r=>(r.serial==='0')===(t.rows[0].serial==='0')&&(r.serial==='0'||r.quantity==='1')))
}

function stepShape(s){
  check(obj(s)&&id(s.op))
  let req={id,op:id,from:id}, opt={}
  switch(s.op){
    case 'measure':
      req.metric=one('copies distinct sets');(s.metric==='sets'?req:opt).tokenIds=array(uint)
      if(s.metric!=='sets'&&s.tokenIds)opt.requireAll=bool
      break
    case 'breadth':case 'union':case 'intersect':case 'portfolio':
      delete req.from;req.sources=array(id);if(s.op==='portfolio')req.policy=text;break
    case 'exclude':req.remove=array(id);break
    case 'filter':
      Object.assign(req,{input:id,min:signed});opt.max=x=>signed(x)&&signed(s.min)&&BigInt(x)>=BigInt(s.min);break
    case 'rank':req.by=array(shape({input:id,direction:one('asc desc')}));opt.tieSeed=hex;break
    case 'draw':case 'take':
      if(s.op==='draw'){req.seed=hex;opt.weights=id}
      if(s.count!==undefined)req.count=uint
      else if(s.op==='take'&&s.remaining!==undefined)req.remaining=exact(true)
      else req.bps=bound(10001n)
      break
    case 'grant':case 'split':
      Object.assign(req,{phase:id,cap:uint})
      if(s.op==='split')req.weights=id
      else{opt.rounds=bool;if(s.amount!==undefined)req.amount=plus;else req.quantities=id}
      break
    case 'calc':
      req.fn=one('add sub div mul sqrt clamp min max percentile')
      req.args=array(x=>shape({constant:signed})(x)||shape({input:id},{missing:exact('zero')})(x))
      check(text(s.fn)&&Array.isArray(s.args)&&({sub:2,div:2,sqrt:1,clamp:3,percentile:1}[s.fn]??s.args.length)===s.args.length);break
    case 'account':req.metric=one('awarded room remaining');break
    case 'time':
      delete req.from;req.history=id;req.metric=one('min max average duration continuous')
      if(one('duration continuous')(s.metric))req.threshold=plus;break
    case 'match':delete req.from;req.groups=array(shape({input:id,seats:uint}));break
    case 'participation':req.records=array(id);req.metric=one('entries wins losses');break
    default:check(false)
  }
  check(shape(req,opt)(s))
}
function cutoff(p,d,times){
  for(const t of p.inputs){
    const v=t.snapshot??t.state
    const lower=t.kind==='history'?t.end:v?.kind?v.at:v?(times?.get(view(v))??v.blockTime):undefined
    if(lower&&BigInt(d.at)<BigInt(lower)||t.kind==='record'&&pos(d,t)<=0)return false
  }
  return true
}
function planShape(p){
  version(p)
  check(shape({janus:exact(janus),id,chain,unit:u=>unit(p.chain,u),inputs:array(obj),steps:array(obj)},
    {groups:id,successor:id,perRecipient:uint,budget:uint,delivery:delivery(p?.chain),decision:shape(position,{population:id}),
      claim:shape({chain,opens:uint,until:plus,method:text})})(p))
  check((p.unit.kind==='spot'||p.budget)&&BigInt(p.budget??0)<=capacity(p.unit))
  check(!(external(p.chain)&&p.delivery))
  for(let t of p.inputs)inputShape(t,p)
  for(let s of p.steps)stepShape(s)
  if(p.decision)check(cutoff(p,p.decision))
  if(p.claim){
    let o=BigInt(p.claim.opens)
    check(!p.delivery&&right(p.unit.kind)&&o<BigInt(p.claim.until)&&o>=BigInt(p.decision?.at??0))
    for(let t of p.inputs)check(o>=BigInt(t.state?.blockTime??t.snapshot?.blockTime??t.snapshot?.at??t.at??(t.kind==='history'?t.end:0)))
  }
}
const numeric=one('balances scores coin6529 metric6529 record calc measure time portfolio participation account breadth')
const seq=x=>x!==undefined&&!one('groups history bindings holdings nft6529')(x)
const refs=s=>[s.input,s.weights,s.quantities,...(s.by??s.args??[]).filter(x=>!x.missing).map(x=>x.input)].filter(Boolean)
function references(p){
  check(distinct([...p.inputs,...p.steps].map(x=>x.id)),'E_ID')
  let types=new Map(p.inputs.map(x=>[x.id,x.kind]))
  function ref(k,test=seq){if(k!==undefined)check(test(types.get(k)),'E_REF')}
  ref(p.groups,exact('groups'));ref(p.successor,exact('groups'))
  for(let t of p.inputs){ref(t.bindings,exact('bindings'));ref(t.historicalGroups,exact('groups'))}
  check(p.steps.some(s=>award(s.op)),'E_REF')
  for(const s of p.steps){
    ref(s.from,s.op==='measure'?nft:seq)
    for(let k of s.remove??s.sources??[])ref(k,s.op==='portfolio'?coin:seq)
    for(let g of s.groups??[])ref(g.input)
    for(let r of s.records??[])ref(r,exact('record'))
    ref(s.history,exact('history'))
    for(let k of refs(s))ref(k,numeric)
    for(let arg of s.args??[])ref(arg.input,numeric)
    if(s.op==='split')check(fungible(p.unit.kind),'E_REF')
    if(s.remaining||s.metric==='remaining')check(p.budget,'E_REF')
    if(s.metric==='room')check(p.perRecipient,'E_REF')
    types.set(s.id,s.op)
  }
  ref(p.decision?.population)
}
function duplicates(p){
  for(let t of p.inputs){
    if(!t.rows)continue
    let keys=t.rows.map(r=>t.kind==='holdings'?(t.asset.kind==='erc721'?r.tokenId:r.address+'/'+r.tokenId):
      t.kind==='nft6529'&&r.serial!=='0'?r.serial:raw(r))
    check(distinct(keys)&&distinct((t.mapping??[]).map(raw)),'E_DUPLICATE')
  }
  check(distinct((p.delivery??[]).map(r=>r.subject)),'E_DUPLICATE')
  for(let s of p.steps)check(distinct(s.tokenIds??s.groups?.map(g=>g.input)??(one('breadth portfolio')(s.op)?s.sources:[])),'E_DUPLICATE')
  for(let t of p.inputs)if(t.mapping)check(equal(sorted(t.rows.map(raw)),t.mapping.map(raw).sort()),'E_MAP')
}
const roster=r=>r.decision?.entered??sorted(r.allocations.map(a=>a.recipient))
const lookup=(m,k)=>m?.get(k)??k
function timeline(ctx){
  const {p,tables,records,owners}=ctx
  let nets=new Set()
  for(const t of p.inputs)if(t.kind==='bindings'){
    check(!nets.has(t.network),'E_TIMELINE');nets.add(t.network)
  }
  for(let t of p.inputs){
    const b=tables.get(t.bindings)
    if(t.kind==='history'){
      check(!t.network||t.network===(b?.network??p.chain),'E_TIMELINE')
      if(b)check(BigInt(b.start)<=BigInt(t.start)&&BigInt(t.end)<=BigInt(b.end)&&t.rows.every(r=>b.indexed.has(r.address)),'E_TIMELINE')
    }else if(t.kind==='record'){
      const attribution=new Map()
      if(b)check(plus(b.network)&&b.network===t.result.chain&&BigInt(b.start)<=BigInt(t.at)&&BigInt(t.at)<BigInt(b.end),'E_TIMELINE')
      for(let a of roster(t.result)){
        let to=lookup(tables.get(t.historicalGroups)?.group,a)
        if(b){
          let row=b.indexed.get(a);check(row,'E_TIMELINE');to=row.openingSubject
          for(let e of row.changes){if(pos(e,t)>0)break;to=e.subject}
          check(to!=='unbound','E_TIMELINE')
        }
        attribution.set(a,to)
      }
      owners.set(t.id,attribution)
    }
  }
}
const view=v=>[v.chain,v.kind?'declared':'block',v.kind?v.at:v.number??v.height].join('/')
function overlap(a,b){
  const start=max(BigInt(a.t.start),BigInt(b.t.start)),end=min(BigInt(a.t.end),BigInt(b.t.end))
  if(start>=end)return
  function slice({r}){
    let x=r.opening??r.openingSubject, changes=[]
    for(let e of r.changes){
      let n=e.value??e.subject
      if(BigInt(e.at)>=end)break
      if(n!==x&&BigInt(e.at)>=start)changes.push([e.at,e.index,n])
      x=n
    }
    let initial=r.opening??r.openingSubject
    for(let e of r.changes){if(BigInt(e.at)>=start)break;initial=e.subject??e.value}
    return [initial,changes]
  }
  check(equal(slice(a),slice(b)),'E_BINDING')
}
function ownership(windows){
  let events=[]
  for(const {t,r} of windows){
    const row={address:r.address,value:0}
    events.push({at:t.start,index:-1,row,value:r.opening},{at:t.end,index:-1,row,value:'0'})
    for(let e of r.changes)events.push({...e,row})
  }
  const count=new Map()
  events.sort(pos).forEach(({row,value},i)=>{
    inc(count,row.address,BigInt(value)-BigInt(row.value));row.value=value
    if(!count.get(row.address))count.delete(row.address)
    if(!events[i+1]||pos(events[i],events[i+1]))check(count.size<=1,'E_BINDING')
  })
}
function binding(contexts){
  const facts=new Map(),times=new Map(),windows=new Map(),tokens=new Map()
  function fact(k,v,m=facts){check(!m.has(k)||m.get(k)===v,'E_BINDING');m.set(k,v)}
  function scale(c,u){if(u&&fungible(u.kind))fact('scale/'+key(c,u),u.decimals)}
  for(let {p} of contexts){
    scale(p.chain,p.unit)
    for(let t of p.inputs){
      let k=t.kind,v=t.state??t.snapshot
      if(k==='bindings'||k==='history'&&t.asset){
        let asset=k==='bindings'?'cal/'+p.chain+'/'+t.network:key(t.network,t.asset)
        scale(t.network,t.asset)
        for(let r of t.rows){
          let list=get(windows,asset+'/'+r.address,[]),w={t,r}
          for(let old of list)overlap(old,w)
          list.push(w)
          if(t.asset?.kind==='erc721')get(tokens,asset,[]).push(w)
        }
      }
      if(!v)continue
      const prefix=view(v)
      if(!v.kind){
        fact(prefix,v.hash??v.root)
        if(v.blockTime)fact(prefix,v.blockTime,times)
      }
      if(v.kind==='csv')fact(['csv',v.evidence,k,v.chain].join('/'),canon(t.rows))
      for(let r of t.mapping??[])fact([prefix,'map',p.chain,r.address].join('/'),r.recipient)
      if(coin(k))scale(v.chain,t.asset??{kind:k,assetId:t.assetId,decimals:t.decimals})
      if(t.tdhDay)fact(prefix+'/day',t.tdhDay)
      let base=[prefix,k,t.asset?.kind,t.asset?.contract,t.assetId,t.workId,t.classIndex,t.metric,t.category].join('/')
      for(let r of t.rows){
        if(k==='nft6529'){
          fact(base,r.serial==='0')
          if(r.serial==='0')fact(base+'/'+r.address,r.quantity)
          else fact(base+'/'+r.serial,r.address)
        }else if(k==='holdings'){
          if(t.asset.kind==='erc721')fact(base+'/'+r.tokenId,r.address)
          else fact(base+'/'+r.tokenId+'/'+r.address,r.quantity)
        }else if(coin(k)||k==='metric6529')fact(base+'/'+r.address,r.value)
      }
    }
  }
  for(let list of tokens.values())ownership(list)
  for(let {p} of contexts)for(let t of p.inputs){
    const v=t.state??t.snapshot,time=v&&times.get(view(v))
    if(time)check(BigInt(p.decision?.at??U)>=BigInt(time)&&BigInt(p.claim?.opens??U)>=BigInt(time),'E_BINDING')
  }
  return times
}
function groupTables(ctx){
  const {tables,p,group,records,current}=ctx
  for(let t of tables.values()){
    if(t.group)check(t.rows.every(r=>!t.group.has(r.representative)),'E_GROUP')
    if(t.kind==='bindings'&&(!records.some(r=>r.bindings===t.id)||p.inputs.some(x=>x.kind==='history'&&x.bindings===t.id))){
      for(let r of t.rows)check(!group.has(r.openingSubject)&&r.changes.every(e=>!group.has(e.subject)),'E_GROUP')
    }
    if(!(one('list set')(t.kind)||nft(t.kind)||numeric(t.kind)&&t.kind!=='record'))continue
    let map=new Map(t.mapping?.map(r=>[r.address,r.recipient]))
    t.n=new Map();t.held=new Map();let members=new Set()
    for(let r of t.rows){
      if(t.walletMin&&BigInt(r.value)<BigInt(t.walletMin))continue
      let a=lookup(group,lookup(map,raw(r)))
      if(t.kind==='metric6529')check(!members.has(a),'E_GROUP')
      current.add(a);members.add(a)
      if(nft(t.kind))inc(get(t.held,a,new Map()),r.tokenId??r.serial,BigInt(r.quantity))
      else if(numeric(t.kind))inc(t.n,a,BigInt(r.value))
    }
    t.q=t.kind==='list'?[...members]:[...members].sort()
  }
}
function decisionFacts(contexts,times){
  let facts=new Map(),plans=new Map(contexts.map(x=>[x.planHash,x.p]))
  function agree(k,v){check(!facts.has(k)||facts.get(k)===v,'E_RECORD');facts.set(k,v)}
  for(let c of contexts)for(let r of c.records){
    let h=r.result.planHash, parent=plans.get(h)
    agree(h,[r.at,r.index??'0',r.resultHash].join('/'))
    for(let [a,v] of c.owners.get(r.id))agree([h,c.p.chain,a].join('/'),v)
    if(times&&parent&&!parent.decision)check(cutoff(parent,r,times)&&BigInt(r.at)<=BigInt(parent.claim?.opens??U),'E_RECORD')
  }
}
const allocationOrder=(a,b)=>cmp(a.phase,b.phase)||cmp(a.recipient,b.recipient)
function recordCheck(ctx){
  const {p,tables,records,owners,successor}=ctx
  for(let r of records){
    let z=r.result,winners=sorted(z.allocations.map(a=>a.recipient)),matches=z.matches??[]
    let total=sum(z.allocations.map(a=>BigInt(a.amount)))
    check((r.bindings||z.chain===p.chain)&&r.resultHash===digest(z)&&asc(z.allocations,allocationOrder)&&
      total<=U&&total===sum(z.grants.map(g=>BigInt(g.awarded)))&&z.grants.every(g=>BigInt(g.awarded)+BigInt(g.unused)<=U)&&
      distinct([...z.grants,...matches].map(g=>g.id))&&(!z.deliveries||equal(winners,z.deliveries.map(d=>d.subject)))&&
      matches.every(m=>distinct(m.rows.map(a=>a.recipient))&&m.rows.every(a=>addr(z.chain)(a.recipient)))&&
      (!z.decision||!pos(z.decision,r))&&asc(roster(z))&&winners.every(a=>owners.get(r.id).has(a)),'E_RECORD')
    let t=tables.get(r.id),to=a=>lookup(successor,owners.get(r.id).get(a))
    t.entered=new Set(roster(z).map(to));t.n=new Map()
    for(let a of z.allocations)inc(t.n,to(a.recipient),BigInt(a.amount))
    t.q=[...t.n.keys()].sort()
  }
  decisionFacts([ctx])
  for(let s of p.steps)if(s.records){
    let list=s.records.map(k=>tables.get(k))
    check(asc(list,pos)&&distinct(list.map(t=>t.result.planHash))&&(s.metric==='wins'||list.every(t=>t.result.decision?.entered)),'E_RECORD')
  }
}
function prepare(p){
  planShape(p);references(p);duplicates(p)
  let tables=new Map(p.inputs.map(x=>[x.id,{...x}]))
  for(let t of tables.values()){
    if(t.kind==='groups')t.group=new Map(t.rows.map(r=>[r.address,r.representative]))
    if(t.kind==='bindings')t.indexed=new Map(t.rows.map(r=>[r.address,r]))
  }
  const ctx={p,tables,records:p.inputs.filter(x=>x.kind==='record'),owners:new Map(),current:new Set(),
    group:tables.get(p.groups)?.group??new Map(),successor:tables.get(p.successor)?.group??new Map()}
  timeline(ctx);binding([ctx]);groupTables(ctx);recordCheck(ctx)
  for(let s of p.steps)if(s.op==='portfolio')check(distinct(s.sources.map(k=>{
    let t=tables.get(k);return key(source(t,p),t.asset??{kind:t.kind,assetId:t.assetId})
  })),'E_PORTFOLIO')
  for(let t of tables.values())if(t.n)for(let v of t.n.values())check(v<=U,'E_OVERFLOW')
  return ctx
}

// Build a sparse series of net changes per subject, sampling only after an event.
function timeSeries(t,cal,group,s){
  const start=BigInt(t.start), end=BigInt(t.end), all=new Map(), out=new Map()
  function delta(a,e,n){
    if(a==='unbound')return
    const series=get(all,a,new Map())
    if(!e){inc(series,'open',n);return}
    get(series,e.at+'/'+e.index,{...e,net:0n}).net+=n
  }
  for(let r of t.rows){
    const b=cal?.indexed.get(r.address)
    let subject=b?.openingSubject??lookup(group,r.address), value=BigInt(r.opening),events=r.changes.slice()
    for(let e of b?.changes??[]){
      if(BigInt(e.at)<start)subject=e.subject
      else if(BigInt(e.at)<end)events.push(e)
    }
    delta(subject,null,value)
    for(let e of events.sort(pos)){
      delta(subject,e,-value)
      subject=e.subject??subject;value=BigInt(e.value??value)
      delta(subject,e,value)
    }
  }
  const threshold=BigInt(s.threshold??1)
  for(let [a,m] of all){
    let x=m.get('open')??0n,last=start,low=x,high=x,area=0n,duration=0n,continuous=0n
    m.delete('open')
    function elapse(until){
      area+=(until-last)*x
      if(x>=threshold){duration+=until-last;continuous+=until-last}
      else continuous=0n
      last=until
    }
    for(let e of [...m.values()].sort(pos)){
      elapse(BigInt(e.at));x+=e.net;low=min(low,x);high=max(high,x)
    }
    elapse(end)
    check(high<=U,'E_OVERFLOW')
    out.set(a,{min:low,max:high,duration,continuous,average:area/(end-start)}[s.metric])
  }
  return out
}
function calculate(s,q,value){
  const n=new Map()
  for(let a of q){
    let xs=s.args.map(r=>r.input?(value(r.input,a)??0n):BigInt(r.constant))
    let [x,y,z]=xs,v
    switch(s.fn){
      case 'mul':v=xs.reduce((a,b)=>a*b);break
      case 'add':v=sum(xs);break
      case 'sub':v=x-y;break
      case 'div':check(y>0n,'E_DOMAIN');v=x/y-(x%y<0n?1n:0n);break
      case 'sqrt':
        check(x>=0n,'E_DOMAIN');v=x
        while(v&&v>x/v)v=(v+x/v)/2n
        break
      case 'min':v=xs.reduce(min);break
      case 'max':v=xs.reduce(max);break
      case 'clamp':check(y<=z,'E_DOMAIN');v=max(y,min(x,z));break
      case 'percentile':v=x;break
    }
    n.set(a,v)
  }
  if(s.fn==='percentile'){
    let ordered=q.slice().sort((a,b)=>cmp(n.get(a),n.get(b)))
    for(let i=0,j;i<q.length;i=j){
      j=i+1
      while(j<q.length&&n.get(ordered[i])===n.get(ordered[j]))j++
      let rank=q.length===1?10000n:5000n*BigInt(i+j-1)/BigInt(q.length-1)
      for(let k=i;k<j;k++)n.set(ordered[k],rank)
    }
  }
  return n
}
function match(s,getQ){
  let rows=[],occupied=new Map()
  function add(group){
    const queue=[{group}],prev=new Map([[queue[0],null]])
    for(let seat of queue){
      for(let candidate of getQ(seat.group)){
        let next=occupied.get(candidate)
        if(next){
          if(!prev.has(next)){prev.set(next,seat);queue.push(next)}
        }else{
          while(seat){
            occupied.set(candidate,seat)
            const displaced=seat.recipient
            seat.recipient=candidate;candidate=displaced;seat=prev.get(seat)
          }
          rows.push(queue[0]);return true
        }
      }
    }
    return false
  }
  for(let g of s.groups){
    let limit=min(getQ(g.input).length,BigInt(g.seats))
    for(let i=0;i<limit;i++)if(!add(g.input))break
  }
  return {id:s.id,rows}
}
function draw(s,q,k,w){
  let pool=q.slice().sort(),W=sum(q.map(w)),i=0n,out=[]
  while(out.length<k){
    let x=BigInt('0x'+hash('janus:2:draw:'+s.seed+':'+s.id+':'+i++))
    if(x>=(U+1n)/W*W)continue
    let left=x%W
    for(let j=0;j<pool.length;j++){
      const a=pool[j];left-=w(a)
      if(left<0n){out.push(a);pool.splice(j,1);W-=w(a);break}
    }
  }
  return out
}
function split(q,cap,w,room){
  let out=new Map(),active=q
  while(active.length){
    let total=sum(active.map(w))
    let sat=room?active.filter(a=>cap*w(a)>=room(a)*total):[]
    if(sat.length){
      for(let a of sat){out.set(a,room(a));cap-=room(a)}
      active=active.filter(a=>!out.has(a))
    }else{
      for(let a of active)out.set(a,cap*w(a)/total)
      let left=cap-sum(active.map(a=>out.get(a)))
      const order=active.slice().sort((a,b)=>cmp(cap*w(b)%total,cap*w(a)%total)||cmp(a,b))
      for(let i=0;i<left;i++)inc(out,order[i],1n)
      break
    }
  }
  return out
}
function grant(q,request,rounds,cap,room){
  let out=new Map(q.map(a=>[a,request(a)]))
  check(q.every(a=>out.get(a)>=0n),'E_DOMAIN')
  if(!rounds)return out
  if(room)for(let a of q)out.set(a,min(out.get(a),room(a)))
  let lo=0n,hi=[...out.values()].reduce(max,0n)
  while(lo<hi){
    let mid=(lo+hi+1n)/2n
    if(sum(q.map(a=>min(mid,out.get(a))))<=cap)lo=mid
    else hi=mid-1n
  }
  let left=cap-sum(q.map(a=>min(lo,out.get(a))))
  for(let a of q)if(out.get(a)>lo){out.set(a,lo+(left>0n?1n:0n));if(left)left--}
  return out
}
function execute(p){
  const ctx=prepare(p), {tables,group,current}=ctx, planHash=digest(p)
  const z={janus,chain:p.chain,planHash,allocations:[],grants:[]}, totals=new Map(),phases=new Map()
  const table=k=>tables.get(k), list=k=>table(k).q,value=(k,a)=>table(k).n.get(a)
  let spent=0n
  const paid=a=>totals.get(a)??0n, room=p.perRecipient?a=>BigInt(p.perRecipient)-paid(a):undefined
  for(const s of p.steps){
    let q=s.from?list(s.from):undefined,n
    for(let k of refs(s))check(q.every(a=>value(k,a)!==undefined),'E_MISSING')
    const remaining=BigInt(p.budget??U)-spent, w=a=>s.weights?value(s.weights,a):1n
    if(s.weights){
      check(q.every(a=>w(a)>0n),'E_WEIGHT')
      check(sum(q.map(w))<=U,'E_OVERFLOW')
    }
    switch(s.op){
      case 'measure':{
        n=new Map()
        let ids=s.tokenIds&&new Set(s.tokenIds)
        for(let [a,items] of table(s.from).held){
          let amounts=[...items].filter(([i])=>!ids||ids.has(i)).map(([,x])=>x)
          if(amounts.length&&(!(s.requireAll||s.metric==='sets')||ids.size===amounts.length))
            n.set(a,s.metric==='copies'?sum(amounts):s.metric==='sets'?amounts.reduce(min):BigInt(amounts.length))
        }
        q=undefined;break
      }
      case 'time':{
        let t=table(s.history);n=timeSeries(t,table(t.bindings),group,s)
        for(let a of n.keys())current.add(a)
        break
      }
      case 'breadth':case 'portfolio':{
        let sources=s.sources.map(table),scale=t=>BigInt((t.asset??t).decimals??0), d=sources.map(scale).reduce(max)
        n=new Map()
        for(let t of sources)for(let a of t.q)inc(n,a,s.op==='breadth'?1n:t.n.get(a)*10n**(d-scale(t)))
        break
      }
      case 'participation':{
        n=new Map()
        for(let a of q){
          let count=0n
          for(let k of s.records){
            let t=table(k)
            if(!t.entered.has(a))continue
            if(s.metric==='entries')count++
            else if(s.metric==='wins'){if(t.n.has(a))count++}
            else count=t.n.has(a)?0n:count+1n
          }
          n.set(a,count)
        }
        break
      }
      case 'calc':n=calculate(s,q,value);break
      case 'account':n=new Map(q.map(a=>[a,s.metric==='awarded'?paid(a):s.metric==='room'?room(a):remaining]));break
      case 'union':q=unique(s.sources.flatMap(list));break
      case 'intersect':{
        const others=s.sources.slice(1).map(k=>new Set(list(k)))
        q=list(s.sources[0]).filter(a=>others.every(set=>set.has(a)));break
      }
      case 'exclude':{
        let remove=new Set(s.remove.flatMap(list));q=q.filter(a=>!remove.has(a));break
      }
      case 'filter':q=q.filter(a=>value(s.input,a)>=BigInt(s.min)&&value(s.input,a)<=BigInt(s.max??U));break
      case 'rank':{
        let tie=a=>hash('janus:2:tie:'+s.tieSeed+':'+s.id+':'+a)
        q=q.slice().sort((a,b)=>{
          for(let {input,direction} of s.by){
            let c=cmp(value(input,a),value(input,b))
            if(c)return direction==='asc'?c:-c
          }
          return (s.tieSeed&&cmp(tie(a),tie(b)))||cmp(a,b)
        })
        break
      }
      case 'draw':case 'take':{
        let k=Number(min(BigInt(q.length),s.count?BigInt(s.count):s.remaining?remaining:BigInt(s.bps)*BigInt(q.length)/10000n))
        q=s.op==='draw'?draw(s,q,k,w):q.slice(0,k);break
      }
      case 'match':{
        let m=match(s,list);(z.matches??=[]).push(m);q=m.rows.map(r=>r.recipient);break
      }
      case 'grant':case 'split':{
        let cap=BigInt(s.cap)
        let awards=s.op==='split'?split(q,cap,w,room):grant(q,a=>s.amount?BigInt(s.amount):value(s.quantities,a),s.rounds,min(cap,remaining),room)
        let amount=sum([...awards.values()])
        spent+=amount
        check(spent<=U,'E_OVERFLOW');check(amount<=cap,'E_CAP');check(spent<=BigInt(p.budget??U),'E_BUDGET')
        q=q.filter(a=>awards.get(a)>0n)
        for(let a of q){
          const units=awards.get(a)
          check(!room||room(a)>=units,'E_LIMIT')
          inc(totals,a,units);inc(get(phases,s.phase,new Map()),a,units)
        }
        z.grants.push({id:s.id,awarded:String(amount),unused:String(cap-amount)})
        break
      }
    }
    if(n){
      for(let x of n.values())check(x>=-U&&x<=U,'E_OVERFLOW')
      q??=[...n.keys()].sort()
    }
    tables.set(s.id,{q,n})
  }
  for(let [phase,allocations] of phases)for(let [recipient,x] of allocations)z.allocations.push({phase,recipient,amount:String(x)})
  z.allocations.sort(allocationOrder)
  if(p.delivery){
    z.deliveries=p.delivery.filter(r=>totals.has(r.subject)).sort((a,b)=>cmp(a.subject,b.subject))
    check(z.deliveries.length===totals.size,'E_DELIVERY')
  }
  if(p.decision){
    let {at,index,population}=p.decision;z.decision={at,index}
    if(population){
      let entered=new Set(list(population))
      for(let a of totals.keys())check(entered.has(a),'E_RECORD')
      z.decision.entered=[...entered].sort()
    }
  }
  return Object.assign(ctx,{z,planHash,resultHash:digest(z),spent,stock:key(p.chain,p.unit)})
}

function csv(kind,c,path){
  check(one('set list scores')(kind)&&chain(c),'E_CSV')
  const data=bytes(path),lines=decode(data,'E_CSV').split(/\r?\n/)
  if(lines.at(-1)==='')lines.pop()
  // Every allowed field has an alphabet excluding commas, quotes and newlines.
  function fields(line){
    return line.split(',').map(s=>s.startsWith('"')&&s.endsWith('"')?s.slice(1,-1):s)
  }
  const scores=kind==='scores'
  check(lines.length&&equal(fields(lines.shift()),scores?['address','value']:['address']),'E_CSV')
  let rows=lines.map(line=>{
    let a=fields(line)
    check(a.length===(scores?2:1)&&addr(c)(a[0])&&(!scores||uint(a[1])),'E_CSV')
    return scores?{address:a[0],value:a[1]}:a[0]
  })
  check(distinct(rows.map(raw)),'E_DUPLICATE')
  return {rows,evidence:hash(data)}
}
function seeds(ctx,expected,eventAt){
  const {p,planHash}=ctx, steps=[]
  const copy={...p,steps:p.steps.map(s=>{
    if(!s.seed&&!s.tieSeed)return s
    steps.push(s.id);return {...s,[s.seed?'seed':'tieSeed']:zero}
  })}
  let commitment=digest(copy)
  check(steps.length&&commitment===expected,'E_SEED')
  const report={janus,planHash,steps,commitment}
  if(eventAt!==undefined){
    check(uint(eventAt)&&p.decision&&BigInt(eventAt)<=BigInt(p.decision.at),'E_SEED')
    report.eventAt=eventAt
  }
  return report
}
const pair=r=>r.phase+'/'+(r.subject??r.recipient), releasedKey=(h,a)=>h+'/'+pair(a)
const prefix=(xs,ys)=>equal(xs,ys.slice(0,xs.length))
function journal(ctx,j){
  const {p,planHash,resultHash,z}=ctx
  version(j)
  check(shape({janus:exact(janus),planHash:hex,resultHash:hex,claims:rows(shape({phase:id,subject:addr(p.chain),address:addr(p.claim.chain),at:uint,evidence:hex}))})(j))
  check(j.planHash===planHash&&j.resultHash===resultHash,'E_LINK')
  check(distinct(j.claims.map(pair))&&distinct(j.claims.map(x=>x.evidence)),'E_DUPLICATE')
  const unclaimed=new Map(z.allocations.map(a=>[pair(a),a]))
  let last=BigInt(p.claim.opens)
  const routes=j.claims.map(r=>{
    const k=pair(r)
    check(BigInt(r.at)>=last&&BigInt(r.at)<BigInt(p.claim.until)&&unclaimed.has(k),'E_CLAIM')
    const {amount}=unclaimed.get(k);unclaimed.delete(k);last=BigInt(r.at)
    return {...r,amount}
  })
  return {janus,planHash,resultHash,journalHash:digest(j),routes,unclaimed:[...unclaimed.values()]}
}
function stockEnvelope(x){
  return shape({chain:c=>native(c)||external(c)||positive(c),unit:u=>unit(null,u,true),capacity:unsigned,committed:unsigned})(x)
}
function book(b){
  version(b)
  const release=shape({planHash:hex,phase:id,recipient:anyAddr,amount:plus,evidence:hex})
  check(shape({janus:exact(janus),id,source:text,inventory:array(stockEnvelope),plans:array(obj),evidence:rows(obj)},
    {opening:shape(position),releases:array(release),supersedes:hex,closing:rows(hex)})(b)&&!!b.supersedes===!!b.closing)
  for(let r of b.inventory)check(chain(r.chain)&&unit(r.chain,r.unit)&&uint(r.capacity)&&uint(r.committed)&&
    BigInt(r.committed)<=BigInt(r.capacity)&&BigInt(r.capacity)<=capacity(r.unit),'E_STOCK')
  const inventory=new Map(b.inventory.map(r=>[key(r.chain,r.unit),r]))
  check(inventory.size===b.inventory.length,'E_DUPLICATE')
  const families=new Map()
  function family({chain,unit:u}){
    if(u.contract){
      check(get(families,chain+'/'+u.contract,u.kind)===u.kind,'E_ASSET')
    }else if(u.kind==='nft6529'){
      const pooled=u.serial==='0'
      check(get(families,[chain,u.workId,u.classIndex].join('/'),pooled)===pooled,'E_ASSET')
    }
  }
  b.inventory.forEach(family)
  const replay=p=>translate('E_PLAN',()=>execute(p))
  const evidence=b.evidence.map(replay),active=b.plans.map(replay),all=evidence.concat(active)
  const plans=new Map(all.map(c=>[c.planHash,c]))
  check(plans.size===all.length,'E_DUPLICATE')
  const charged=evidence.filter(x=>x.spent&&inventory.has(x.stock))
  const ev=new Map(evidence.map((c,i)=>[c,i])),ac=new Map(active.map((c,i)=>[c,i]))
  // Track the latest transitive active dependency to check both charging and order.
  const visiting=new Set(),latest=new Map()
  function visit(c){
    if(latest.has(c))return latest.get(c)
    check(!visiting.has(c),'E_LINK');visiting.add(c)
    let dependency=-1
    for(let r of c.records){
      const parent=plans.get(r.result.planHash)
      check(parent&&equal(parent.z,r.result)&&(!r.expectedUnit||equal(r.expectedUnit,parent.p.unit)),'E_LINK')
      if(ev.has(parent)&&ev.has(c))check(ev.get(parent)<ev.get(c),'E_LINK')
      dependency=Math.max(dependency,visit(parent),ac.get(parent)??-1)
    }
    if(ac.has(c))check(dependency<ac.get(c),'E_LINK')
    visiting.delete(c);latest.set(c,dependency);return dependency
  }
  active.forEach(visit)
  if(b.supersedes)charged.forEach(visit)
  check(latest.size===all.length,'E_LINK')
  decisionFacts(all,binding(all))
  const unlistedEvidence=[]
  for(let c of evidence){
    family(c.p)
    if(inventory.has(c.stock))check(equal(inventory.get(c.stock).unit,c.p.unit),'E_ASSET')
    else if(c.spent)unlistedEvidence.push({planHash:c.planHash,awarded:String(c.spent)})
  }
  const releases=new Map(),attributed=new Map(),debits=new Map()
  if(b.opening)for(let c of active)check(c.p.decision&&pos(c.p.decision,b.opening)>0,'E_COMMITTED')
  for(let c of charged){
    check(b.opening&&c.p.decision&&pos(c.p.decision,b.opening)<=0&&latest.get(c)<0,'E_COMMITTED')
    inc(attributed,c.stock,c.spent)
  }
  for(let r of b.releases??[]){
    const c=plans.get(r.planHash), k=releasedKey(r.planHash,r)
    let a=c?.z.allocations.find(x=>pair(x)===pair(r))
    check(charged.includes(c)&&a&&!releases.has(k)&&BigInt(r.amount)<=BigInt(a.amount),'E_COMMITTED')
    releases.set(k,r);inc(attributed,c.stock,-BigInt(r.amount))
  }
  const openingEvidence=Array.from(inventory,([k,{chain,unit,committed}])=>{
    let used=attributed.get(k)??0n,diff=BigInt(committed)-used
    check(diff>=0n,'E_COMMITTED')
    return {chain,unit,committed,attributed:String(used),unattributed:String(diff)}
  })
  const entries=active.map(c=>{
    family(c.p)
    check(inventory.has(c.stock),'E_UNLISTED')
    check(equal(inventory.get(c.stock).unit,c.p.unit),'E_ASSET')
    inc(debits,c.stock,c.spent)
    return {planHash:c.planHash,resultHash:c.resultHash,awarded:String(c.spent)}
  })
  const balances=Array.from(inventory,([k,r])=>{
    const used=debits.get(k)??0n,left=BigInt(r.capacity)-BigInt(r.committed)-used
    check(left>=0n,'E_INVENTORY')
    return {...r,awarded:String(used),remaining:String(left)}
  })
  const z={janus,entries,balances,bookHash:digest(b)}
  return {b,z,all,active,evidence,charged,releases,openingEvidence,unlistedEvidence}
}
function extend(old,next){
  const {plans,evidence,...base}=old.b,{plans:appended,evidence:expanded,...candidate}=next.b
  check(equal(base,candidate)&&prefix(plans,appended)&&plans.length<appended.length&&prefix(evidence,expanded)&&
    next.evidence.slice(evidence.length).every(c=>!next.charged.includes(c)),'E_PREFIX')
  return next.z
}
const claimable=c=>!!c.p.claim
function closingPrefix(old,c,j){
  const list=old.charged.filter(claimable), {closing,opening}=old.b
  check(opening&&closing.length===list.length,'E_CLOSING')
  check(closing[list.indexOf(c)]===digest({...j,claims:j.claims.filter(r=>BigInt(r.at)<=BigInt(opening.at))}),'E_CLOSING')
}
function carry(current,c,path){
  const prior=current.charged.find(x=>x.planHash===c.planHash)
  check(current.b.supersedes&&current.b.opening&&prior&&claimable(c),'E_REF')
  const j=read(path),z=journal(c,j)
  closingPrefix(current,prior,j)
  for(let r of z.routes)check(!current.releases.has(releasedKey(c.planHash,r)),'E_RELEASED')
  return z
}
function replacement(old,next,paths){
  const previousHash=old.z.bookHash,bookHash=next.z.bookHash,{opening,supersedes,closing}=next.b
  const units=x=>x.b.inventory.map(({chain,unit})=>({chain,unit}))
  check(previousHash===supersedes&&opening&&(!old.b.opening||pos(opening,old.b.opening)>0)&&equal(units(old),units(next)),'E_REPLACE')
  const prior=old.charged.concat(old.active.filter(c=>c.spent)),list=prior.filter(claimable),js=new Map(),routedKeys=new Set()
  check(paths.length===list.length&&closing.length===list.length,'E_CLOSING')
  list.forEach((c,i)=>translate('E_CLOSING',()=>{
    let j=read(paths[i]),z=journal(c,j)
    check(z.journalHash===closing[i])
    for(let r of z.routes){
      check(BigInt(r.at)<=BigInt(opening.at));routedKeys.add(releasedKey(c.planHash,r))
    }
    js.set(c,j)
  }))
  if(old.b.supersedes){
    const priorClaims=old.charged.filter(claimable)
    check(old.b.opening&&old.b.closing.length===priorClaims.length,'E_CLOSING')
    for(let c of priorClaims)closingPrefix(old,c,js.get(c))
  }
  const hashes=next.charged.map(c=>c.planHash),lineage=equal(hashes,prior.map(c=>c.planHash))
  const reserves=old.openingEvidence.every((r,i)=>BigInt(r.unattributed)<=BigInt(next.openingEvidence[i].unattributed))
  const awards=[]
  for(let c of prior)for(let a of c.z.allocations){
    const planHash=c.planHash,k=releasedKey(planHash,a),routed=routedKeys.has(k)
    const x=old.releases.get(k),y=next.releases.get(k),before=x?.amount??'0',after=y?.amount??'0'
    const present=hashes.includes(planHash),carried=present?String(BigInt(a.amount)-BigInt(after)):'0'
    let state='carried'
    if(!present)state='missing'
    else if(routed&&(x||y))state='routedConflict'
    else if(BigInt(before)>BigInt(after)||x&&y&&((before===after)!==(x.evidence===y.evidence)))state='revisionConflict'
    else if(y)state='released'
    const blockedByRelease=claimable(c)&&state==='released'?carried:'0'
    awards.push({planHash,...a,before,after,carried,routed,state,blockedByRelease})
  }
  const status=lineage&&reserves&&awards.every(a=>one('carried released')(a.state))?'reconciled':'disagreement'
  return {janus,previousHash,bookHash,status,awards,lineage,reserves}
}

const unchecked='unchecked'
function scope(mode){
  const r={ok:false,sources:[],authority:unchecked,settlement:unchecked}
  if(mode!=='verify')r.concurrentAcceptance=unchecked
  if(mode==='verify-book'||mode==='verify-replacement')r.supplyEvidence=unchecked
  if(mode==='verify-claims'||mode==='verify-replacement')r.authorization=r.fulfillment=unchecked
  return r
}
const byHash=(a,b)=>cmp(a.planHash,b.planHash)
function sources(all){
  const plans=new Map(all.map(c=>[c.planHash,c]))
  return [...plans.values()].flatMap(c=>c.p.inputs.map(x=>({planHash:c.planHash,id:x.id,status:unchecked}))).sort((a,b)=>byHash(a,b)||cmp(a.id,b.id))
}
function warnings(c){
  let result={}, {records,current,successor,tables,group,z}=c
  let successorSources=sorted([...current].filter(a=>successor.has(a)))
  let unmergedSubjects=sorted(records.flatMap(r=>[...tables.get(r.id).entered].filter(a=>group.has(a))))
  let uncheckedUnits=records.filter(r=>!r.expectedUnit).map(r=>r.id).sort()
  if(successorSources.length)result.successorSources=successorSources
  if(unmergedSubjects.length)result.unmergedSubjects=unmergedSubjects
  if(uncheckedUnits.length)result.uncheckedUnits=uncheckedUnits
  if(!z.decision&&c.spent)result.undated=true
  if(z.decision?.entered?.length&&equal(z.decision.entered,sorted(z.allocations.map(r=>r.recipient))))result.winnersOnly=true
  return result
}
function details(all){
  let planWarnings=[],positions=new Map()
  for(let c of all){
    const w=warnings(c)
    if(Object.keys(w).length)planWarnings.push({planHash:c.planHash,...w})
    if(c.p.decision){
      const {at,index}=c.p.decision
      get(positions,at+'/'+index,{at,index,planHashes:[]}).planHashes.push(c.planHash)
    }
  }
  const sharedPositions=[...positions.values()].filter(x=>x.planHashes.length>1).sort(pos)
  for(let x of sharedPositions)x.planHashes.sort()
  return {sharedPositions,planWarnings:planWarnings.sort(byHash)}
}
function entry(all){
  const edges=all.flatMap(c=>c.records),committed=edges.filter(r=>r.result.decision?.entered).length
  return !edges.length?'none':!committed?'uncommitted':committed===edges.length?'committed':'partial'
}
function link(root,paths,report){
  if(root.records.length)report.ancestry='incomplete'
  let pool=new Map(),limited=false
  for(let path of paths){
    try{
      let p=read(path)
      if(obj(p)&&eligible(p))pool.set(digest(p),p)
    }catch(e){
      if(!(e instanceof Invalid||e instanceof Status))throw e
      if(e.message==='limit')limited=true
    }
  }
  let visited=new Map(),active=new Set()
  function walk(c){
    active.add(c.planHash)
    for(let r of c.records){
      const h=r.result.planHash
      function fail(reason){
        report.failedLink={planHash:c.planHash,id:r.id,parentHash:h,reason}
        throw new Status(reason==='missing'?'unavailable':'disagreement')
      }
      if(active.has(h))fail('cycle')
      if(!pool.has(h)){need(!limited,'limit');fail('missing')}
      let parent=visited.get(h)
      if(!parent){
        try{parent=execute(pool.get(h))}catch(e){if(e instanceof Invalid)fail('rejected');throw e}
      }
      if(!equal(parent.z,r.result))fail('result')
      if(r.expectedUnit&&!equal(r.expectedUnit,parent.p.unit))fail('unit')
      if(!visited.has(h)){visited.set(h,parent);walk(parent)}
    }
    active.delete(c.planHash)
  }
  walk(root)
  const all=[root,...visited.values()]
  Object.assign(report,{parentHashes:[...visited.keys()].sort(),parents:visited.size,unused:paths.length-visited.size,sources:sources(all)},details(all))
  try{decisionFacts(all,binding(all))}catch(e){
    if(!(e instanceof Invalid))throw e
    report.error=e.message;throw new Status('inconsistent')
  }
  report.entry=entry(all)
  if(root.records.length)report.ancestry='verified'
}
const modes=new Map([
  ['verify',['plan','result']],['verify-book',['book','receipt']],
  ['verify-claims',['plan','result','journal','receipt']],['verify-replacement',['previous','book','receipt']]
])
const option=x=>x.startsWith('--')
function options(mode,args){
  let i=args.findIndex(option)
  if(i<0)i=args.length
  let docs=args.slice(0,i),pins={},links
  while(i<args.length){
    let token=args[i++]
    if(token==='--links'){
      links=args.slice(i)
      need(mode==='verify'&&!links.some(option));break
    }
    const key=modes.get(mode).find(x=>'--'+x+'-hash'===token)
    need(key&&!Object.hasOwn(pins,key)&&i<args.length&&!option(args[i]))
    pins[key]=args[i++]
  }
  need(mode==='verify-replacement'?docs.length>=3:mode==='verify-claims'?docs.length===3:docs.length===2||mode==='verify'&&links&&docs.length===1)
  return {docs,pins,links}
}
function verify(mode,args,report){
  const {docs,pins,links}=options(mode,args),[a,b,d]=docs,plan=mode==='verify',claim=mode==='verify-claims'
  let primary,output,publication=plan||mode==='verify-book'?b:d
  try{
    if(plan||claim){
      primary=execute(read(a,pins.plan))
      let {planHash,resultHash,records}=primary
      Object.assign(report,{planHash,resultHash,sources:sources([primary])})
      if(records.length)report.ancestry='unchecked'
      if(plan){
        Object.assign(report,warnings(primary));output=primary.z
      }else{
        need(pins.result===undefined||pins.result===resultHash,'integrity')
        check(primary.p.claim,'E_REF')
        output=journal(primary,read(b,pins.journal))
        Object.assign(report,{journalHash:output.journalHash,receiptHash:digest(output)})
      }
    }else if(mode==='verify-book'){
      const x=book(read(a,pins.book))
      output=x.z
      Object.assign(report,{bookHash:output.bookHash,receiptHash:digest(output),sources:sources(x.all),entry:entry(x.all),
        openingEvidence:x.openingEvidence,unlistedEvidence:x.unlistedEvidence},details(x.all))
    }else{
      const next=book(read(b,pins.book)),old=book(read(a,pins.previous))
      output=replacement(old,next,docs.slice(3))
      Object.assign(report,{previousHash:output.previousHash,bookHash:output.bookHash,receiptHash:digest(output),sources:sources(old.all.concat(next.all))})
    }
  }catch(e){
    if(!(e instanceof Invalid))throw e
    report.error=e.message;output={error:e.message}
  }
  if(publication!==undefined){
    const supplied=read(publication,plan?pins.result:pins.receipt,true)
    const valid=eligible(supplied)
    report.comparison=valid&&equal(output,supplied)?'matched':'disagreement'
    if(report.comparison==='disagreement'&&valid)report.suppliedHash=digest(supplied)
  }
  need(!report.error,'rejected')
  need(report.comparison!=='disagreement'&&output.status!=='disagreement','disagreement')
  if(publication===undefined)need(pins.result===undefined||pins.result===report.resultHash,'integrity')
  if(links)link(primary,links,report)
  return {...report,status:publication===undefined?'linked':'matched',ok:true}
}
const counts=new Map([['plan',[1]],['book',[1]],['extend',[2]],['replace',[2,Infinity]],['carry',[3]],
  ['check-seeds',[2,3]],['csv',[3]],['check-csv',[3]],['claims',[2]],['extend-claims',[3]]])
function command(request){
  let report
  try{
    need(Array.isArray(request)&&request.every(x=>typeof x==='string'))
    const [mode,...args]=request,[a,b,c]=args
    if(modes.has(mode)){report=scope(mode);return verify(mode,args,report)}
    const limits=counts.get(mode)
    need(limits&&args.length>=limits[0]&&args.length<=limits.at(-1)&&!args.some(option))
    if(mode==='csv')return csv(a,b,c)
    if(mode==='book')return book(read(a)).z
    if(mode==='extend'||mode==='replace'){
      const next=book(read(b)),old=book(read(a))
      return mode==='extend'?extend(old,next):replacement(old,next,args.slice(2))
    }
    if(mode==='carry')return carry(book(read(a)),execute(read(b)),c)
    const root=execute(read(a))
    if(mode==='plan')return root.z
    if(mode==='check-seeds')return seeds(root,b,c)
    if(mode==='check-csv'){
      const t=root.p.inputs.find(x=>x.id===b)
      check(t?.snapshot?.kind==='csv','E_REF')
      const data=csv(t.kind,t.snapshot.chain,c)
      check(data.evidence===t.snapshot.evidence&&equal(data.rows,t.rows),'E_EVIDENCE')
      return {...data,planHash:root.planHash,id:b}
    }
    check(root.p.claim,'E_REF')
    if(mode==='claims')return journal(root,read(b))
    const next=read(c),result=journal(root,next),old=read(b)
    journal(root,old)
    check(prefix(old.claims,next.claims)&&next.claims.length>old.claims.length,'E_PREFIX')
    return result
  }catch(e){
    if(e instanceof Invalid)return {error:e.message}
    if(e instanceof Status)return {ok:false,...report,status:e.message}
    if(e instanceof RangeError&&/call stack|Invalid string length|Maximum BigInt size/.test(e.message))return {ok:false,...report,status:'limit'}
    throw e
  }
}
module.exports={command:args=>structuredClone(command(args))}
if(require.main===module){
  let args=process.argv.slice(2)
  if(args.length===1&&args[0]==='batch'){
    readline.createInterface({input:process.stdin,crlfDelay:Infinity}).on('line',line=>{
      let request
      try{request=JSON.parse(line)}catch{}
      console.log(JSON.stringify(command(request)))
    })
  }else{
    let result=command(args)
    console.log(JSON.stringify(result))
    if(result.error||result.ok===false||result.status==='disagreement')process.exitCode=1
  }
}
