'use strict';
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const janus='2.0-wd22', ZERO='0'.repeat(64), MAX=(1n<<256n)-1n;
const B=BigInt, u64=(1n<<64n)-1n, u128=(1n<<128n)-1n;
const cmp=(x,y)=>x<y?-1:x>y?1:0, min=(x,y)=>x<y?x:y, max=(x,y)=>x>y?x:y;
const sum=a=>a.reduce((s,n)=>s+n,0n);
const pos=(x,y)=>cmp(B(x.at),B(y.at))||cmp(B(x.index??0),B(y.index??0));
const pair=(a,b)=>cmp(a.phase,b.phase)||cmp(a.recipient,b.recipient);
const ordered=(xs,f)=>xs.every((x,i)=>!i||f(xs[i-1],x)<0);
const unique=xs=>new Set(xs).size===xs.length;
const sorted=xs=>Array.from(new Set(xs)).sort();
const add=(m,k,n)=>m.set(k,(m.get(k)??0n)+n);
function bucket(m,k,f=()=>[]){if(!m.has(k))m.set(k,f());return m.get(k)}
class Fault extends Error {}
function check(ok,err='E_SCHEMA'){if(!ok)throw new Fault(err)}
function remap(code,f){try{return f()}catch(e){if(e instanceof Fault&&e.message.startsWith('E_'))throw new Fault(code);throw e}}
const hash=data=>createHash('sha256').update(data).digest('hex');
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const str=x=>typeof x==='string';
function canon(x){
 if(Array.isArray(x))return '['+x.map(canon).join(',')+']';
 if(obj(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';
 return JSON.stringify(x);
}
const same=(x,y)=>canon(x)===canon(y);
const validDigest=x=>x!==null&&typeof x!=='number'&&(typeof x!=='object'||Object.values(x).every(validDigest));
const digest=x=>validDigest(x)?hash(canon(x)):undefined;
function decode(buf,err){
 try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf)}
 catch{throw new Fault(err)}
}
// Scan string tokens and nesting before JSON.parse can collapse equivalent member names.
function parse(buf){
 const src=decode(buf,'E_JSON'), stack=[];
 const token=/"(?:[^"\\]|\\[\s\S])*"|[{}\[\]]/g;
 try{
  for(const match of src.matchAll(token)){
   const t=match[0];
   if(t[0]==='"'){
    const s=JSON.parse(t);
    check(s.isWellFormed(),'E_JSON');
    if(/^[ \r\n\t]*:/.test(src.slice(match.index+t.length))){
     const names=stack.at(-1);
     check(names&&!names.has(s),'E_JSON');names.add(s);
    }
   }else if(t==='['||t==='{'){
    stack.push(new Set());check(stack.length<=128,'E_JSON');
   }else stack.pop();
  }
  return JSON.parse(src);
 }catch(e){if(e instanceof SyntaxError)throw new Fault('E_JSON');throw e}
}
function read(path){
 let data;
 try{
  const stat=fs.statSync(path);
  check(stat.isFile(),'unavailable');
  check(stat.size<=64*1024*1024,'limit');
  data=fs.readFileSync(path);
 }catch(e){
  if(e instanceof Fault)throw e;
  throw new Fault(e.code==='ERR_FS_FILE_TOO_LARGE'?'limit':'unavailable');
 }
 check(data.length<=64*1024*1024,'limit');
 return data;
}
function load(path,pin,publication=false){
 const data=read(path);
 const x=pin!==undefined||publication?remap('integrity',()=>parse(data)):parse(data);
 if(pin!==undefined)check(pin===digest(x),'integrity');
 return x;
}

const words=s=>s.split(' ').filter(Boolean);
const one=(x,s)=>words(s).includes(x);
function shape(x,req,opt=''){
 check(obj(x));
 const r=words(req),all=r.concat(words(opt));
 check(r.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>all.includes(k)));
}
function arr(x,empty=false){check(Array.isArray(x)&&(empty||x.length));return x}
function root(x){if(obj(x)&&Object.hasOwn(x,'janus'))check(x.janus===janus,'E_VERSION')}
const pattern=(x,re)=>str(x)&&re.test(x);
const id=x=>check(pattern(x,/^[a-z][a-z0-9_-]{0,63}$/));
const text=x=>check(str(x)&&x.length);
const hex=x=>pattern(x,/^[0-9a-f]{64}$/);
const dig=x=>check(hex(x));
const dec=x=>pattern(x,/^(0|[1-9][0-9]*)$/);
const uint=(x,hi=MAX,lo=0n)=>check(dec(x)&&x.length<=78&&B(x)>=lo&&B(x)<=hi);
const positive=(x,max=MAX)=>uint(x,max,1n);
function signed(x,lo=-MAX,hi=MAX){
 check(pattern(x,/^(0|-?[1-9][0-9]*)$/)&&x.length<=79&&B(x)>=lo&&B(x)<=hi)
}
function maybe(x,f){if(x!==undefined)f(x)}
const native=x=>pattern(x,/^6529:[0-9a-f]{64}$/);
const external=x=>pattern(x,/^external:[0-9a-f]{64}$/)&&x!=='external:'+ZERO;
const wallet=x=>pattern(x,/^0x[0-9a-f]{40}$/)&&x!=='0x'+ZERO.slice(0,40);
const principal=x=>hex(x)&&x!==ZERO;
const alias=x=>pattern(x,/^x:[0-9a-f]{64}$/)&&x!=='x:'+ZERO;
const addr=(c,x)=>native(c)?principal(x):external(c)?alias(x):wallet(x);
function anyAddress(x){check(wallet(x)||principal(x)||alias(x))}
function chain(c){if(!native(c)&&!external(c))positive(c)}
function position(x){uint(x.at);uint(x.index)}
function unitShape(u){
 check(obj(u));
 let req='kind ';
 switch(u.kind){
  case 'spot':case 'right':req+='id';id(u.id);break;
  case 'erc20':check(wallet(u.contract));req+='contract '; // fall through
  case 'native':req+='decimals';uint(u.decimals,255);break;
  case 'erc721':case 'erc1155':req+='contract tokenId';check(wallet(u.contract)&&dec(u.tokenId));break;
  case 'coin6529':req+='assetId decimals';dig(u.assetId);uint(u.decimals,255);break;
  case 'nft6529':req+='workId classIndex serial';dig(u.workId);check(dec(u.classIndex)&&u.classIndex!=='0'&&dec(u.serial));break;
  default:check(false);
 }
 shape(u,req);
}
function unitLimit(c,u){
 if(one(u.kind,'spot right'))return MAX;
 check(!external(c)&&native(c)===one(u.kind,'coin6529 nft6529'));
 switch(u.kind){
  case 'coin6529':uint(u.decimals,18);return u128;
  case 'nft6529':positive(u.classIndex,255);uint(u.serial,u64);return u.serial==='0'?u64:1n;
  case 'erc721':case 'erc1155':uint(u.tokenId);return u.kind==='erc721'?1n:MAX;
  default:return MAX;
 }
}
function key(c,u){
 const {kind,id,contract,tokenId,assetId,workId,classIndex,serial}=u;
 return [c,kind,one(kind,'spot right')?id:undefined,contract,tokenId,assetId,workId,classIndex,serial].join('/');
}
function delivery(rows,c){
 check(!external(c));
 for(const r of arr(rows,true)){shape(r,'subject wallet');check(addr(c,r.subject)&&wallet(r.wallet))}
}
function embedded(r){
 shape(r,'janus chain planHash allocations grants','matches deliveries decision');
 check(r.janus===janus);chain(r.chain);dig(r.planHash);
 for(const a of arr(r.allocations,true)){
  shape(a,'phase recipient amount');id(a.phase);positive(a.amount);check(addr(r.chain,a.recipient));
 }
 for(const g of arr(r.grants)){shape(g,'id awarded unused');id(g.id);uint(g.awarded);uint(g.unused)}
 maybe(r.matches,x=>arr(x).forEach(m=>{
  shape(m,'id rows');id(m.id);
  for(const row of arr(m.rows,true)){shape(row,'group recipient');id(row.group);anyAddress(row.recipient)}
 }));
 maybe(r.deliveries,x=>delivery(x,r.chain));
 maybe(r.decision,d=>{
  shape(d,'at index','entered');position(d);
  maybe(d.entered,a=>arr(a,true).forEach(x=>check(addr(r.chain,x))));
 });
}
const raw=r=>str(r)?r:r.address;
const source=(p,t)=>t.snapshot?.chain??t.state?.chain??p.chain;
const decimals=t=>t.asset?.decimals??t.decimals;
const currency=(p,t)=>key(source(p,t),t.asset??t);
const srcAsset=t=>one(t.kind,'nft6529 coin6529');
const current=t=>!one(t.kind,'record bindings history groups');
const cutoff=t=>t.snapshot?.at??t.snapshot?.blockTime??t.state?.blockTime??(t.kind==='history'?t.end:t.at??'0');
function temporal(t,c){
 const cal=t.kind==='bindings';
 shape(t,'id kind source method rows start end'+(cal?' network evidence':''),cal?'':'bindings asset network');
 text(t.method);uint(t.start);uint(t.end);check(B(t.start)<B(t.end));
 maybe(t.network,chain);maybe(t.bindings,id);
 if(cal){dig(t.evidence);check(!external(t.network))}
 if(t.asset!==undefined){
  positive(t.network);unitShape(t.asset);check(one(t.asset.kind,'native erc20 erc721 erc1155'));unitLimit(t.network,t.asset);
 }
 const subject=s=>check(s==='unbound'||addr(c,s));
 const amount=n=>uint(n,t.asset?.kind==='erc721'?1n:MAX);
 for(const r of arr(t.rows,true)){
  shape(r,cal?'address openingSubject changes':'address opening changes');
  check(cal||t.asset||t.bindings?wallet(r.address):addr(c,r.address));
  if(cal)subject(r.openingSubject);else amount(r.opening);
  for(const e of arr(r.changes,true)){
   shape(e,cal?'at index subject':'at index value');position(e);
   check(B(t.start)<=B(e.at)&&B(e.at)<B(t.end));
   if(cal)subject(e.subject);else amount(e.value);
  }
  check(ordered(r.changes,pos));
 }
}


function input(p,t){
 check(obj(t));id(t.id);text(t.source);
 const k=t.kind,c=p.chain;
 if(one(k,'history bindings'))return temporal(t,c);
 if(k==='record'){
  shape(t,'id kind source method at result resultHash','index bindings historicalGroups expectedUnit');
  text(t.method);uint(t.at);dig(t.resultHash);embedded(t.result);maybe(t.index,uint);
  maybe(t.bindings,v=>{id(v);check(t.index!==undefined&&t.historicalGroups===undefined)});
  maybe(t.historicalGroups,id);
  maybe(t.expectedUnit,u=>{unitShape(u);unitLimit(t.result.chain,u)});
  return;
 }
 const nat=one(k,'coin6529 nft6529 metric6529'), plain=one(k,'list set scores');
 check(nat||plain||one(k,'groups balances holdings'));
 let req='id kind source rows ',opt='';
 const s=t.snapshot,decl=obj(s)&&s.kind!==undefined;
 if(nat){
  req+='state ';
  const v=t.state;shape(v,'chain height root at rules','blockTime');
  check(native(v.chain)&&v.at==='finalized');dig(v.root);uint(v.height,u64);text(v.rules);maybe(v.blockTime,uint);
 }else{
  if(one(k,'balances holdings'))req+='snapshot ';else opt+='snapshot ';
  if(s!==undefined){
   if(decl){
    check(plain);shape(s,'chain kind at evidence');chain(s.chain);dig(s.evidence);uint(s.at);
    check(one(s.kind,'csv sso register')&&(s.kind!=='sso'||external(s.chain)));
   }else{
    shape(s,'chain number hash','blockTime');positive(s.chain);uint(s.number);maybe(s.blockTime,uint);
    check(pattern(s.hash,/^0x[0-9a-f]{64}$/));
   }
  }
 }
 if(nat||decl||one(k,'scores groups'))req+='method ';else opt+='method ';
 maybe(t.method,text);
 const sc=source(p,t);
 check(k!=='groups'||sc===c);
 const sourceAddress=x=>check(srcAsset(t)?wallet(x):addr(sc,x));
 if(sc!==c||srcAsset(t)){
  req+='mapping ';
  for(const m of arr(t.mapping,true)){shape(m,'address recipient');sourceAddress(m.address);check(addr(c,m.recipient))}
 }
 if(one(k,'balances coin6529')){opt+='walletMin ';maybe(t.walletMin,uint)}
 if(k==='balances'){req+='asset ';unitShape(t.asset);check(one(t.asset.kind,'native erc20'))}
 if(k==='holdings'){req+='asset ';shape(t.asset,'kind contract');check(one(t.asset.kind,'erc721 erc1155')&&wallet(t.asset.contract))}
 if(k==='coin6529'){req+='assetId decimals ';dig(t.assetId);uint(t.decimals,18)}
 if(k==='nft6529'){req+='workId classIndex ';dig(t.workId);positive(t.classIndex,255)}
 if(k==='metric6529'){
  req+='metric ';check(one(t.metric,'tdh level rep nic category-rep'));
  if(one(t.metric,'tdh level')){req+='tdhDay ';if(t.tdhDay!=='none')uint(t.tdhDay,4294967295)}
  if(t.metric==='category-rep'){req+='category ';dig(t.category);check(t.category!==ZERO&&t.category!=='f'.repeat(64))}
 }
 shape(t,req,opt);
 for(const r of arr(t.rows,true)){
  if(one(k,'list set')){sourceAddress(r);continue}
  check(obj(r));sourceAddress(r.address);
  if(k==='groups'){shape(r,'address representative');check(addr(c,r.representative))}
  else if(k==='holdings'){
   shape(r,'address tokenId quantity');uint(r.tokenId);positive(r.quantity,t.asset.kind==='erc721'?1n:MAX);
  }else if(k==='nft6529'){
   shape(r,'address serial quantity');uint(r.serial,u64);positive(r.quantity,r.serial==='0'?u64:1n);
   check((r.serial==='0')===(t.rows[0].serial==='0'));
  }else{
   shape(r,'address value');
   if(k==='scores')uint(r.value);
   else if(k==='balances'||k==='coin6529')positive(r.value,k==='balances'?MAX:u128);
   else if(t.metric==='tdh')uint(r.value,t.tdhDay==='none'?0n:u128);
   else if(t.metric==='level')uint(r.value,65535);
   else signed(r.value,-(1n<<127n),(1n<<127n)-1n);
  }
 }
}
function step(s){
 check(obj(s));id(s.id);
 const fields=(r,o='')=>shape(s,'id op '+r,o);
 const metric=xs=>check(one(s.metric,xs));
 const list=a=>arr(a).forEach(x=>id(x));
 const xor=(xs)=>check(words(xs).filter(k=>s[k]!==undefined).length===1);
 const from=()=>id(s.from);
 switch(s.op){
  case 'measure':
   fields('from metric','tokenIds requireAll');from();metric('copies distinct sets');
   maybe(s.tokenIds,a=>arr(a).forEach(x=>uint(x)));
   maybe(s.requireAll,b=>check(typeof b==='boolean'&&s.tokenIds&&s.metric!=='sets'));
   check(s.metric!=='sets'||s.tokenIds);break;
  case 'union':case 'intersect':case 'breadth':fields('sources');list(s.sources);break;
  case 'exclude':fields('from remove');from();list(s.remove);break;
  case 'portfolio':fields('sources policy');list(s.sources);text(s.policy);break;
  case 'filter':
   fields('from input min','max');from();id(s.input);signed(s.min);
   maybe(s.max,x=>signed(x,B(s.min)));break;
  case 'rank':
   fields('from by','tieSeed');from();maybe(s.tieSeed,dig);
   for(const b of arr(s.by)){shape(b,'input direction');id(b.input);check(one(b.direction,'asc desc'))}break;
  case 'take':case 'draw':
   if(s.op==='take'){fields('from','count bps remaining');xor('count bps remaining');maybe(s.remaining,x=>check(x===true))}
   else{fields('from seed','count bps weights');xor('count bps');dig(s.seed);maybe(s.weights,id)}
   from();maybe(s.count,uint);maybe(s.bps,x=>uint(x,10000));break;
  case 'grant':case 'split':
   if(s.op==='split'){fields('from phase cap weights');id(s.weights)}
   else{
    fields('from phase cap','amount quantities rounds');xor('amount quantities');
    maybe(s.quantities,id);maybe(s.amount,positive);maybe(s.rounds,x=>check(typeof x==='boolean'));
   }
   from();id(s.phase);uint(s.cap);break;
  case 'calc':
   fields('from fn args');from();check(one(s.fn,'add mul min max sub div sqrt clamp percentile'));
   for(const a of arr(s.args)){
    check(obj(a));
    if(a.constant!==undefined){shape(a,'constant');signed(a.constant)}
    else{shape(a,'input','missing');id(a.input);maybe(a.missing,x=>check(x==='zero'))}
   }
   check(one(s.fn,'add mul min max')||s.args.length===(s.fn==='clamp'?3:one(s.fn,'sub div')?2:1));break;
  case 'time':
   fields('history metric'+(one(s.metric,'duration continuous')?' threshold':''));id(s.history);
   metric('duration continuous average min max');maybe(s.threshold,positive);break;
  case 'account':fields('from metric');from();metric('awarded remaining room');break;
  case 'participation':fields('from records metric');from();list(s.records);metric('entries wins losses');break;
  case 'match':
   fields('groups');
   for(const g of arr(s.groups)){shape(g,'input seats');id(g.input);uint(g.seats)}break;
  default:check(false);
 }
}
function planShape(p){
 root(p);shape(p,'janus id chain unit inputs steps','perRecipient delivery budget groups decision successor claim');
 id(p.id);chain(p.chain);unitShape(p.unit);
 const lim=unitLimit(p.chain,p.unit);
 if(p.budget!==undefined||p.unit.kind!=='spot')uint(p.budget,lim);
 maybe(p.perRecipient,uint);maybe(p.groups,id);maybe(p.successor,id);
 maybe(p.delivery,a=>delivery(a,p.chain));
 arr(p.inputs).forEach(t=>input(p,t));arr(p.steps).forEach(step);
 maybe(p.decision,d=>{
  shape(d,'at index','population');position(d);maybe(d.population,id);
  check(p.inputs.every(t=>t.kind==='record'?pos(d,t)>0:B(d.at)>=B(cutoff(t))));
 });
 maybe(p.claim,q=>{
  shape(q,'chain opens until method');chain(q.chain);text(q.method);uint(q.opens);positive(q.until);
  check(one(p.unit.kind,'spot right')&&!p.delivery&&B(q.opens)<B(q.until)&&B(q.opens)>=B(p.decision?.at??0));
  check(p.inputs.every(t=>B(q.opens)>=B(cutoff(t))));
 });
}
function references(p,tables){
 const kinds=new Map(p.inputs.map(t=>[t.id,t.kind]));
 const ref=(id,allowed)=>check(one(kinds.get(id),allowed),'E_REF');
 const numeric='balances scores coin6529 metric6529 record numeric',sequence=numeric+' list set sequence';
 const seq=x=>ref(x,sequence),num=x=>ref(x,numeric);
 for(const k of [p.groups,p.successor])maybe(k,x=>ref(x,'groups'));
 for(const t of p.inputs){
  maybe(t.bindings,x=>ref(x,'bindings'));maybe(t.historicalGroups,x=>ref(x,'groups'));
 }
 check(p.steps.some(s=>one(s.op,'grant split')),'E_REF');
 for(const s of p.steps){
  if(s.op==='measure')ref(s.from,'holdings nft6529');else maybe(s.from,seq);
  for(const x of s.sources??[])ref(x,s.op==='portfolio'?'balances coin6529':sequence);
  s.remove?.forEach(seq);s.groups?.forEach(g=>seq(g.input));
  for(const x of [s.input,s.weights,s.quantities])maybe(x,num);
  s.args?.forEach(a=>maybe(a.input,num));s.by?.forEach(a=>num(a.input));
  s.records?.forEach(x=>ref(x,'record'));maybe(s.history,x=>ref(x,'history'));
  if(s.op==='split')check(one(p.unit.kind,'native erc20 coin6529'),'E_REF');
  if(s.remaining||s.metric==='remaining')check(p.budget!==undefined,'E_REF');
  if(s.metric==='room')check(p.perRecipient!==undefined,'E_REF');
  kinds.set(s.id,one(s.op,'measure calc breadth portfolio time participation account')?'numeric':'sequence');
 }
 maybe(p.decision?.population,seq);
}
function rawKey(t,r){
 if(t.kind==='holdings')return t.asset.kind==='erc721'?r.tokenId:r.address+'/'+r.tokenId;
 if(t.kind==='nft6529'&&r.serial!=='0')return r.serial;
 return raw(r);
}
const distinct=(xs,code='E_DUPLICATE')=>check(unique(xs),code);
function duplicates(p){
 for(const t of p.inputs){
  if(t.rows)distinct(t.rows.map(r=>rawKey(t,r)));
  if(t.mapping)distinct(t.mapping.map(m=>m.address));
 }
 if(p.delivery)distinct(p.delivery.map(r=>r.subject));
 for(const s of p.steps){
  if(s.tokenIds)distinct(s.tokenIds);
  if(one(s.op,'portfolio breadth'))distinct(s.sources);
  if(s.groups)distinct(s.groups.map(g=>g.input));
 }
 for(const t of p.inputs)if(t.mapping)check(same(sorted(t.rows.map(raw)),sorted(t.mapping.map(m=>m.address))),'E_MAP');
}

const bind=ok=>check(ok,'E_BINDING'),record=ok=>check(ok,'E_RECORD');
const winners=r=>sorted(r.allocations.map(a=>a.recipient));
const roster=r=>r.decision?.entered??winners(r);
function subjectAt(row,when){
 let x=row?.openingSubject;
 for(const e of row?.changes??[]){if(pos(e,when)>0)break;x=e.subject}
 return x;
}
function timeline(c){
 const {p,tables,cal}=c;
 distinct(p.inputs.filter(t=>t.kind==='bindings').map(t=>t.network),'E_TIMELINE');
 const ok=x=>check(x,'E_TIMELINE');
 for(const t of p.inputs){
  const b=tables.get(t.bindings);
  if(t.kind==='history'){
   if(t.network)ok(t.network===(b?.network??p.chain));
   if(b)ok(B(t.start)>=B(b.start)&&B(t.end)<=B(b.end)&&t.rows.every(r=>cal.get(b.id).has(r.address)));
  }else if(b){
   ok(!native(b.network)&&t.result.chain===b.network&&B(t.at)>=B(b.start)&&B(t.at)<B(b.end));
   for(const a of roster(t.result)){
    const owner=subjectAt(cal.get(b.id).get(a),t);ok(owner&&owner!=='unbound');
   }
  }
 }
}
// Normalize changes to only transitions. A comparison includes the left limit.
function historyFacts(pool,owners,p,t){
 const binding=t.kind==='bindings';
 const k=binding?'calendar/'+p.chain+'/'+t.network:key(t.network,t.asset);
 for(const r of t.rows){
  const open=r.openingSubject??r.opening, changes=[];
  let v=open;
  for(const e of r.changes){
   const value=e.subject??e.value;
   if(v!==value)changes.push({at:e.at,index:e.index,value});
   v=value;
  }
  const start=B(t.start),end=B(t.end);
  const list=bucket(pool,k+'/'+r.address);
  function window(row,l,h){
   let before=row.open;const events=[];
   for(const e of row.changes){
    if(B(e.at)<l)before=e.value;else if(B(e.at)<h)events.push(e);else break;
   }
   return [before,events];
  }
  const row={open,start,end,changes};
  for(const other of list){
   const l=max(start,other.start),h=min(end,other.end);
   if(l<h)bind(same(window(row,l,h),window(other,l,h)));
  }
  list.push(row);
  if(t.asset?.kind==='erc721'){
   const events=bucket(owners,k);
   const delta=(at,index,d)=>{if(d)events.push({at,index,w:r.address,d})};
   let last=Number(open);delta(t.start,-1,last);
   for(const e of changes){delta(e.at,e.index,Number(e.value)-last);last=Number(e.value)}
   delta(t.end,-1,-last);
  }
 }
}
function bindings(contexts){
 const facts=new Map(),pool=new Map(),owners=new Map(),times=new Map(),bounds=new Map();
 function fact(keys,val){
  const k=JSON.stringify(keys);
  if(facts.has(k))bind(facts.get(k)===val);else facts.set(k,val);
 }
 function scale(chain,u){if(u?.decimals!==undefined)fact(['scale',key(chain,u)],u.decimals)}
 const block=v=>v.chain+'/'+(v.number??v.height);
 for(const {p} of contexts){
  scale(p.chain,p.unit);
  for(const t of p.inputs){
   if(t.kind==='bindings'||(t.kind==='history'&&t.asset)){
    scale(t.network,t.asset);historyFacts(pool,owners,p,t);continue;
   }
   const v=t.snapshot??t.state;if(!v)continue;
   const view=v.kind?'decl/'+v.chain+'/'+v.at:block(v);
   for(const m of t.mapping??[])fact(['map',view,p.chain,m.address],m.recipient);
   if(v.kind){
    if(v.kind==='csv')fact(['csv',v.evidence,t.kind,v.chain],canon(t.rows));
    continue;
   }
   fact(['hash',view],v.hash??v.root);
   if(v.blockTime!==undefined){fact(['time',view],v.blockTime);times.set(view,B(v.blockTime))}
   if(one(t.kind,'balances coin6529'))scale(v.chain,t.asset??t);
   if(one(t.kind,'balances holdings nft6529 coin6529 metric6529')){
    const k=[view,t.kind,t.asset?.kind,t.asset?.contract,t.assetId,t.workId,t.classIndex,t.metric,t.category];
    if(t.tdhDay!==undefined)fact(['day',view],t.tdhDay);
    if(t.kind==='nft6529'&&t.rows.length)fact(['mode',...k],t.rows[0].serial==='0');
    for(const r of t.rows){
     const owner=t.asset?.kind==='erc721'||(t.kind==='nft6529'&&r.serial!=='0');
     fact(['value',...k,rawKey(t,r)],owner?r.address:r.value??r.quantity);
    }
   }
  }
 }
 for(const events of owners.values()){
  events.sort(pos);
  const held=new Map();
  for(let i=0;i<events.length;i++){
   const e=events[i];add(held,e.w,B(e.d));
   if(!held.get(e.w))held.delete(e.w);
   if(!events[i+1]||pos(e,events[i+1]))bind(held.size<=1);
  }
 }
 for(const {p} of contexts){
  let bound=0n;
  for(const t of p.inputs){
   const v=t.snapshot??t.state;
   if(v&&!v.kind)bound=max(bound,times.get(block(v))??0n);
   bound=max(bound,B(cutoff(t)));
  }
  if(p.decision)bind(B(p.decision.at)>=bound);
  if(p.claim)bind(B(p.claim.opens)>=bound);
  bounds.set(p,bound);
 }
 return bounds;
}
function groupChecks({p,tables,groups,resolve}){
 for(const t of p.inputs){
  if(t.kind==='groups'){
   const keys=new Set(t.rows.map(raw));
   check(t.rows.every(r=>!keys.has(r.representative)),'E_GROUP');
  }
  if(t.kind==='metric6529')distinct(t.rows.map(r=>resolve(t,r.address)),'E_GROUP');
  if(t.kind==='bindings'){
   const users=p.inputs.filter(x=>x.bindings===t.id);
   if(users.length&&users.every(x=>x.kind==='record'))continue;
   for(const r of t.rows)check(!groups.has(r.openingSubject)&&r.changes.every(e=>!groups.has(e.subject)),'E_GROUP');
  }
 }
}
function records(c){
 const {p,tables,cal,groupMaps,successor,seq,num,edges}=c;
 for(const t of p.inputs.filter(t=>t.kind==='record')){
  const r=t.result,m=r.matches??[],d=r.decision;
  record((t.bindings||p.chain===r.chain)&&digest(r)===t.resultHash&&ordered(r.allocations,pair));
  const total=sum(r.allocations.map(a=>B(a.amount)));
  record(total<=MAX&&total===sum(r.grants.map(g=>B(g.awarded)))&&r.grants.every(g=>B(g.awarded)+B(g.unused)<=MAX));
  record(unique([...r.grants,...m].map(x=>x.id)));
  for(const match of m)record(unique(match.rows.map(x=>x.recipient))&&match.rows.every(x=>addr(r.chain,x.recipient)));
  if(r.deliveries)record(same(r.deliveries.map(x=>x.subject),winners(r)));
  if(d)record(pos(d,t)===0);
  const entrants=roster(r);record(ordered(entrants,cmp));
  const owners=new Map();
  for(const a of entrants)owners.set(a,t.bindings?subjectAt(cal.get(t.bindings).get(a),t):groupMaps.get(t.historicalGroups)?.get(a)??a);
  const final=a=>successor.get(owners.get(a))??owners.get(a);
  const values=new Map();
  for(const a of r.allocations){record(owners.has(a.recipient));add(values,final(a.recipient),B(a.amount))}
  seq.set(t.id,sorted(values.keys()));num.set(t.id,values);
  edges.set(t.id,{t,owners,entered:new Set(entrants.map(final)),wins:values});
 }
 for(const s of p.steps)if(s.op==='participation'){
  const ts=s.records.map(x=>tables.get(x));
  record(ordered(ts,pos)&&unique(ts.map(x=>x.result.planHash)));
  if(s.metric!=='wins')record(ts.every(t=>t.result.decision?.entered));
 }
}
function decisions(cs,bounds){
 const facts=new Map(),owners=new Map(),plans=new Map(cs.map(c=>[c.planHash,c.p]));
 for(const c of cs)for(const {t,owners:resolved} of c.edges.values()){
  const h=t.result.planHash,k=h+'/'+c.p.chain,v=t.resultHash+'/'+t.at+'/'+(t.index??'0');
  if(facts.has(h))record(facts.get(h)===v);facts.set(h,v);
  if(owners.has(k))for(const [a,o] of resolved)record(owners.get(k).get(a)===o);
  owners.set(k,resolved);
  const parent=plans.get(h);
  if(bounds&&parent&&!parent.decision){
   record(B(t.at)>=bounds.get(parent)&&(!parent.claim||B(t.at)<=B(parent.claim.opens)));
   record(parent.inputs.every(x=>x.kind!=='record'||pos(t,x)>0));
  }
 }
}
const overflow=ok=>check(ok,'E_OVERFLOW');
function prepare(p){
 planShape(p);
 distinct([...p.inputs,...p.steps].map(x=>x.id),'E_ID');
 const tables=new Map(p.inputs.map(t=>[t.id,t]));
 references(p,tables);duplicates(p);
 const groupMaps=new Map(),cal=new Map(),maps=new Map();
 for(const t of p.inputs){
  if(t.kind==='groups')groupMaps.set(t.id,new Map(t.rows.map(r=>[r.address,r.representative])));
  if(t.kind==='bindings')cal.set(t.id,new Map(t.rows.map(r=>[r.address,r])));
  if(t.mapping)maps.set(t.id,new Map(t.mapping.map(m=>[m.address,m.recipient])));
 }
 const groups=groupMaps.get(p.groups)??new Map(),successor=groupMaps.get(p.successor)??new Map();
 const resolve=(t,x)=>{const y=maps.get(t.id)?.get(x)??x;return groups.get(y)??y};
 const seq=new Map(),num=new Map(),present=new Set();
 const c={p,tables,groupMaps,cal,groups,successor,resolve,seq,num,present,edges:new Map(),planHash:digest(p)};
 timeline(c);bindings([c]);groupChecks(c);records(c);decisions([c]);
 for(const s of p.steps)if(s.op==='portfolio')distinct(s.sources.map(x=>currency(p,tables.get(x))),'E_PORTFOLIO');
 for(const t of p.inputs.filter(current)){
  const rows=new Set(),values=new Map();
  for(const r of t.rows){
   if(t.walletMin&&B(r.value)<B(t.walletMin))continue;
   const x=resolve(t,raw(r));rows.add(x);present.add(x);
   if(r.value!==undefined){add(values,x,B(r.value));overflow(values.get(x)<=MAX)}
  }
  seq.set(t.id,t.kind==='list'?[...rows]:sorted(rows));num.set(t.id,values);
 }
 return c;
}

function holding(c,s){
 const t=c.tables.get(s.from),ids=s.tokenIds&&new Set(s.tokenIds),by=new Map(),out=new Map();
 for(const r of t.rows){
  const id=r.tokenId??r.serial;
  if(!ids||ids.has(id))add(bucket(by,c.resolve(t,r.address),()=>new Map()),id,B(r.quantity));
 }
 for(const [x,m] of by){
  if((s.requireAll||s.metric==='sets')&&m.size!==ids.size)continue;
  const a=[...m.values()];
  out.set(x,s.metric==='copies'?sum(a):s.metric==='sets'?a.reduce(min):B(m.size));
 }
 return out;
}
// Merge all wallet deltas at one key, then integrate each subject separately.
function time(c,s){
 const t=c.tables.get(s.history),open=new Map(),events=new Map();
 for(const r of t.rows){
  const row=c.cal.get(t.bindings)?.get(r.address);
  let x=row?row.openingSubject:c.resolve(t,r.address),balance=B(r.opening);
  const changes=[...r.changes];
  for(const e of row?.changes??[]){
   if(B(e.at)<B(t.start))x=e.subject;else if(B(e.at)<B(t.end))changes.push(e);
  }
  if(x!=='unbound')add(open,x,balance);
  for(const e of changes.sort(pos)){
   const m=bucket(events,e.at+'/'+e.index,()=>({at:e.at,index:e.index,delta:new Map()})).delta;
   if(x!=='unbound')add(m,x,-balance);
   if(e.subject!==undefined)x=e.subject;else balance=B(e.value);
   if(x!=='unbound'){add(m,x,balance);add(open,x,0n)}
  }
 }
 const series=new Map(),out=new Map();
 for(const e of [...events.values()].sort(pos))for(const [x,d] of e.delta)bucket(series,x).push([B(e.at),d]);
 for(const [x,start] of open){
  const threshold=B(s.threshold??0);
  let last=B(t.start),v=start,lo=v,hi=v,area=0n,duration=0n,continuous=0n;
  for(const [at,d] of [...(series.get(x)??[]),[B(t.end),0n]]){
   const length=at-last;area+=v*length;
   if(v>=threshold){duration+=length;continuous+=length}
   v+=d;last=at;lo=min(lo,v);hi=max(hi,v);
   if(v<threshold)continuous=0n;
  }
  overflow(hi<=MAX&&lo>=0n);
  out.set(x,{min:lo,max:hi,average:area/(B(t.end)-B(t.start)),duration,continuous}[s.metric]);
  c.present.add(x);
 }
 return out;
}
function numeric(c,table,x,zero=false){
 const v=c.num.get(table).get(x);
 check(zero||v!==undefined,'E_MISSING');return v??0n;
}
function calc(c,s,a){
 const args=a.map(x=>s.args.map(r=>r.input?numeric(c,r.input,x,r.missing==='zero'):B(r.constant)));
 if(s.fn==='percentile'){
  const scores=args.map(r=>r[0]).sort(cmp),n=scores.length,map=new Map();
  for(let i=0,j;i<n;i=j){
   j=i+1;while(j<n&&scores[j]===scores[i])j++;
   map.set(scores[i],n===1?10000n:5000n*B(i+j-1)/B(n-1));
  }
  return args.map(r=>map.get(r[0]));
 }
 return args.map(r=>{
  const [x,y,z]=r;
  switch(s.fn){
   case 'add':return sum(r);
   case 'sub':return x-y;
   case 'mul':{
    if(r.includes(0n))return 0n;
    let v=1n;for(const k of r){v*=k;if(v>MAX||v< -MAX)break}return v;
   }
   case 'div':check(y>0n,'E_DOMAIN');return x/y-(x%y<0n?1n:0n);
   case 'min':return r.reduce(min);
   case 'max':return r.reduce(max);
   case 'sqrt':{
    check(x>=0n,'E_DOMAIN');
    let l=0n,h=1n<<128n;
    while(h-l>1n){const n=(l+h)/2n;if(n*n<=x)l=n;else h=n}return l;
   }
   case 'clamp':check(y<=z,'E_DOMAIN');return min(z,max(x,y));
  }
 });
}
function match(c,s){
 const rows=[],owner=new Map();
 for(const {input,seats} of s.groups){
  const a=c.seq.get(input);
  for(let n=0;n<a.length&&B(n)<B(seats);n++){
   const seat={group:input},q=[seat],prev=new Map([[seat,null]]);
   let found=false;
   search:for(const row of q)for(const x of c.seq.get(row.group)){
    const used=owner.get(x);
    if(used){
     if(!prev.has(used)){q.push(used);prev.set(used,row)}
    }else{
     let dest=row,value=x;
     while(dest){
      owner.set(value,dest);[dest.recipient,value]=[value,dest.recipient];dest=prev.get(dest);
     }
     found=true;break search;
    }
   }
   if(!found)break;
   rows.push(seat);
  }
 }
 c.result.matches??=[];c.result.matches.push({id:s.id,rows});
 return rows.map(r=>r.recipient);
}
function weights(c,s,a){
 const w=new Map(a.map(x=>[x,s.weights?numeric(c,s.weights,x):1n]));
 const values=[...w.values()];
 check(values.every(v=>v>0n),'E_WEIGHT');overflow(sum(values)<=MAX);
 return w;
}
function draw(c,s,a,k){
 const w=weights(c,s,a),pool=[...a].sort(),out=[];
 let total=sum([...w.values()]),counter=0n;
 while(out.length<k){
  const h=B('0x'+hash('janus:2:draw:'+s.seed+':'+s.id+':'+counter++));
  if(h>=(MAX+1n)/total*total)continue;
  let ticket=h%total;
  for(let i=0;i<pool.length;i++){
   const x=pool[i];ticket-=w.get(x);
   if(ticket<0n){out.push(x);pool.splice(i,1);total-=w.get(x);break}
  }
 }
 return out;
}
function split(c,s,a){
 const w=weights(c,s,a),out=new Map();
 let cap=B(s.cap),total=sum([...w.values()]);
 if(c.p.perRecipient!==undefined){
  const order=[...a].sort((x,y)=>cmp(c.room(x)*w.get(y),c.room(y)*w.get(x)));
  for(const x of order){
   const room=c.room(x);
   if(cap*w.get(x)<room*total)break;
   out.set(x,room);cap-=room;total-=w.get(x);w.delete(x);
  }
 }
 const rem=new Map();let left=cap;
 for(const [x,weight] of w){
  const n=cap*weight;out.set(x,n/total);left-=n/total;rem.set(x,n%total);
 }
 for(const x of [...w.keys()].sort((x,y)=>cmp(rem.get(y),rem.get(x))||cmp(x,y))){
  if(!left)break;
  add(out,x,1n);left--;
 }
 return out;
}
function grant(c,s,a){
 const d=new Map(a.map(x=>[x,s.amount?B(s.amount):numeric(c,s.quantities,x)]));
 check([...d.values()].every(v=>v>=0n),'E_DOMAIN');
 if(!s.rounds)return d;
 const cap=min(B(s.cap),c.remaining());
 for(const [x,v] of d)d.set(x,min(v,c.room(x)));
 const demands=[...d.values()].sort(cmp);
 let left=cap,rounds=0n,n=B(a.length);
 for(const v of demands){
  const cost=n*(v-rounds);
  if(cost>left){rounds+=left/n;left%=n;break}
  left-=cost;rounds=v;n--;
 }
 for(const [x,v] of d)if(v>rounds){
  d.set(x,rounds+(left?1n:0n));if(left)left--;
 }
 return d;
}
function award(c,s,a){
 const m=s.op==='grant'?grant(c,s,a):split(c,s,a),n=sum([...m.values()]);
 overflow(n+c.spent<=MAX);check(n<=B(s.cap),'E_CAP');check(n<=c.remaining(),'E_BUDGET');
 const phase=bucket(c.phases,s.phase,()=>new Map());
 for(const [x,v] of m)if(v){
  check(v<=c.room(x),'E_LIMIT');add(c.total,x,v);add(phase,x,v);
 }
 c.spent+=n;
 c.result.grants.push({id:s.id,awarded:String(n),unused:String(B(s.cap)-n)});
 return a.filter(x=>m.get(x)>0n);
}
function execute(c,s){
 const {seq,num,edges,tables}=c;
 const a=seq.get(s.from),sources=s.sources?.map(x=>seq.get(x));
 function output(m,order=sorted(m.keys())){
  for(const v of m.values())overflow(v>=-MAX&&v<=MAX);
  num.set(s.id,m);return order;
 }
 const map=f=>output(new Map(a.map((x,i)=>[x,f(x,i)])),a);
 switch(s.op){
  case 'measure':return output(holding(c,s));
  case 'union':return [...new Set(sources.flat())];
  case 'intersect':{
   const rest=sources.slice(1).map(x=>new Set(x));return sources[0].filter(x=>rest.every(r=>r.has(x)));
  }
  case 'exclude':{
   const remove=new Set(s.remove.flatMap(x=>seq.get(x)));return a.filter(x=>!remove.has(x));
  }
  case 'filter':return a.filter(x=>{const v=numeric(c,s.input,x);return v>=B(s.min)&&v<=B(s.max??MAX)});
  case 'rank':{
   const scores=new Map(),tie=new Map();
   for(const x of a){
    scores.set(x,s.by.map(b=>numeric(c,b.input,x)*(b.direction==='asc'?1n:-1n)));
    if(s.tieSeed)tie.set(x,hash('janus:2:tie:'+s.tieSeed+':'+s.id+':'+x));
   }
   return [...a].sort((x,y)=>{
    for(let i=0;i<s.by.length;i++){const d=cmp(scores.get(x)[i],scores.get(y)[i]);if(d)return d}
    return cmp(tie.get(x),tie.get(y))||cmp(x,y);
   });
  }
  case 'take':case 'draw':{
   const n=B(a.length),k=Number(min(n,s.remaining?c.remaining():s.count?B(s.count):n*B(s.bps)/10000n));
   return s.op==='take'?a.slice(0,k):draw(c,s,a,k);
  }
  case 'calc':{const values=calc(c,s,a);return map((_,i)=>values[i])}
  case 'breadth':case 'portfolio':{
   const result=new Map(),portfolio=s.op==='portfolio';
   const scales=s.sources.map(k=>portfolio?B(decimals(tables.get(k))):0n),scale=scales.reduce(max);
   for(const [i,k] of s.sources.entries()){
    const factor=10n**(scale-scales[i]);
    for(const x of seq.get(k))add(result,x,portfolio?num.get(k).get(x)*factor:1n);
   }
   return output(result);
  }
  case 'time':return output(time(c,s));
  case 'participation':return map(x=>{
   let count=0n;
   for(const k of s.records){
    const e=edges.get(k);
    if(!e.entered.has(x))continue;
    const win=e.wins.has(x);
    if(s.metric==='losses'&&win)count=0n;
    else if(s.metric!=='wins'||win)count++;
   }
   return count;
  });
  case 'account':return map(x=>s.metric==='room'?c.room(x):s.metric==='remaining'?c.remaining():c.total.get(x)??0n);
  case 'match':return match(c,s);
  case 'split':case 'grant':return award(c,s,a);
 }
}
function replay(p){
 const c=prepare(p),result={janus,chain:p.chain,planHash:c.planHash,allocations:[],grants:[]};
 Object.assign(c,{result,total:new Map(),phases:new Map(),spent:0n,
  remaining:()=>B(p.budget??MAX)-c.spent,
  room:x=>B(p.perRecipient??MAX)-(c.total.get(x)??0n)});
 for(const s of p.steps)c.seq.set(s.id,execute(c,s));
 for(const [phase,m] of c.phases)for(const [recipient,v] of m)result.allocations.push({phase,recipient,amount:String(v)});
 result.allocations.sort(pair);
 if(p.delivery){
  result.deliveries=p.delivery.filter(r=>c.total.has(r.subject)).sort((x,y)=>cmp(x.subject,y.subject));
  check(result.deliveries.length===c.total.size,'E_DELIVERY');
 }
 if(p.decision){
  const {at,index,population}=p.decision;result.decision={at,index};
  if(population){
   const entered=new Set(c.seq.get(population));record([...c.total.keys()].every(x=>entered.has(x)));
   result.decision.entered=sorted(entered);
  }
 }
 c.resultHash=digest(result);c.key=key(p.chain,p.unit);return c;
}
function seeds(p,pin,eventAt){
 const c=pin===undefined?prepare(p):replay(p);
 const steps=[],projection={...p,steps:p.steps.map(s=>{
  if(!s.seed&&!s.tieSeed)return s;
  steps.push(s.id);return {...s,[s.seed?'seed':'tieSeed']:ZERO};
 })};
 check(steps.length,'E_SEED');
 const commitment=digest(projection);
 if(pin===undefined)return {janus,projection,commitment,steps};
 check(pin===commitment,'E_SEED');
 const out={janus,planHash:c.planHash,commitment,steps};
 if(eventAt!==undefined){
  remap('E_SEED',()=>uint(eventAt));check(p.decision&&B(eventAt)<=B(p.decision.at),'E_SEED');out.eventAt=eventAt;
 }
 return out;
}

function csv(kind,c,path){
 check(one(kind,'set list scores'),'E_CSV');remap('E_CSV',()=>chain(c));
 const data=read(path),lines=decode(data,'E_CSV').split(/\r?\n/);
 if(lines.at(-1)==='')lines.pop();
 // No valid header or scalar contains a comma or quote, even after unescaping.
 const header=kind==='scores'?['address','value']:['address'],rows=[];
 check(lines.length,'E_CSV');
 for(const [i,line] of lines.entries()){
  const fields=line.split(',').map(f=>/^"[^"]*"$/.test(f)?f.slice(1,-1):f);
  check(fields.length===header.length,'E_CSV');
  if(!i){check(same(fields,header),'E_CSV');continue}
  const [address,value]=fields;check(addr(c,address),'E_CSV');
  if(kind==='scores'){remap('E_CSV',()=>uint(value));rows.push({address,value})}
  else rows.push(address);
 }
 distinct(rows.map(raw));return {evidence:hash(data),rows};
}
function checkCsv(c,id,path){
 const t=c.tables.get(id);check(t?.snapshot?.kind==='csv','E_REF');
 const file=csv(t.kind,t.snapshot.chain,path);
 check(file.evidence===t.snapshot.evidence&&same(t.rows,file.rows),'E_EVIDENCE');
 return {...file,id,planHash:c.planHash};
}
const awardKey=a=>a.phase+'/'+(a.subject??a.recipient);
const rowKey=(h,a)=>h+'/'+awardKey(a);
const prefix=(old,now)=>old.length<=now.length&&old.every((x,i)=>same(x,now[i]));
function journal(c,j){
 const policy=c.p.claim;
 check(policy,'E_REF');root(j);shape(j,'janus planHash resultHash claims');dig(j.planHash);dig(j.resultHash);
 for(const a of arr(j.claims,true)){
  shape(a,'phase subject address at evidence');id(a.phase);uint(a.at);dig(a.evidence);
  check(addr(c.p.chain,a.subject)&&addr(policy.chain,a.address));
 }
 check(j.planHash===c.planHash&&j.resultHash===c.resultHash,'E_LINK');
 distinct(j.claims.map(awardKey));distinct(j.claims.map(a=>a.evidence));
 const awards=new Map(c.result.allocations.map(a=>[awardKey(a),a])),routes=[];
 let last=B(policy.opens);
 for(const r of j.claims){
  const k=awardKey(r);check(B(r.at)>=last&&B(r.at)<B(policy.until)&&awards.has(k),'E_CLAIM');
  last=B(r.at);routes.push({...r,amount:awards.get(k).amount});awards.delete(k);
 }
 return {janus,planHash:c.planHash,resultHash:c.resultHash,journalHash:digest(j),routes,unclaimed:[...awards.values()]};
}
function claims(c,path,old){
 check(c.p.claim,'E_REF');
 const j=load(path),receipt=journal(c,j);
 if(old!==undefined){
  const prev=load(old);journal(c,prev);
  check(j.claims.length>prev.claims.length&&prefix(prev.claims,j.claims),'E_PREFIX');
 }
 return receipt;
}
function envelope(b){
 root(b);shape(b,'janus id source inventory evidence plans','opening releases supersedes closing');
 id(b.id);text(b.source);check((b.supersedes===undefined)===(b.closing===undefined));
 maybe(b.supersedes,dig);maybe(b.closing,x=>arr(x,true).forEach(dig));
 maybe(b.opening,x=>{shape(x,'at index');position(x)});
 for(const t of arr(b.inventory)){
  shape(t,'chain unit capacity committed');
  check(native(t.chain)||external(t.chain)||(dec(t.chain)&&t.chain!=='0'));
  unitShape(t.unit);check(dec(t.capacity)&&dec(t.committed));
 }
 maybe(b.releases,x=>arr(x).forEach(r=>{
  shape(r,'planHash phase recipient amount evidence');dig(r.planHash);id(r.phase);anyAddress(r.recipient);positive(r.amount);dig(r.evidence);
 }));
 for(const p of [...arr(b.evidence,true),...arr(b.plans)])check(obj(p));
 remap('E_STOCK',()=>{
  for(const t of b.inventory){
   chain(t.chain);uint(t.capacity,unitLimit(t.chain,t.unit));uint(t.committed,B(t.capacity));
  }
 });
 distinct(b.inventory.map(t=>key(t.chain,t.unit)));
}
const link=x=>check(x,'E_LINK'),committed=x=>check(x,'E_COMMITTED');
function graph(cs){const bounds=bindings(cs);decisions(cs,bounds)}
function bookLinks(b,all,charged){
 const byHash=new Map(all.map(c=>[c.planHash,c])),n=b.evidence.length;
 for(const [i,c] of all.entries()){
  c.evidenceIndex=i<n?i:-1;c.activeIndex=i-n;
  c.parents=[];
  for(const {t} of c.edges.values()){
   const parent=byHash.get(t.result.planHash);
   link(parent&&same(parent.result,t.result)&&(!t.expectedUnit||same(parent.p.unit,t.expectedUnit)));
   const j=all.indexOf(parent);if(i<n&&j<n)link(j<i);
   c.parents.push(parent);
  }
 }
 const seen=new Set(),visiting=new Set();
 function walk(c){
  if(seen.has(c))return;
  link(!visiting.has(c));visiting.add(c);
  c.maxActive=-1;
  for(const p of c.parents){
   walk(p);c.maxActive=Math.max(c.maxActive,p.activeIndex,p.maxActive);
  }
  if(c.activeIndex>=0)link(c.maxActive<c.activeIndex);
  visiting.delete(c);seen.add(c);
 }
 for(const c of all.slice(n))walk(c);
 if(b.supersedes)for(const c of charged)walk(c);
 link(seen.size===all.length);
 graph(all);
}
function book(b){
 envelope(b);
 const families=new Map(),stock=new Map();
 function family({chain,unit:u}){
  if(!u.contract&&u.kind!=='nft6529')return;
  const k=chain+'/'+(u.contract??u.workId+'/'+u.classIndex),v=u.contract?u.kind:u.serial==='0';
  check(!families.has(k)||families.get(k)===v,'E_ASSET');families.set(k,v);
 }
 for(const t of b.inventory){family(t);stock.set(key(t.chain,t.unit),{t,attributed:0n,debit:0n})}
 const evidence=remap('E_PLAN',()=>b.evidence.map(replay)),active=remap('E_PLAN',()=>b.plans.map(replay));
 const all=[...evidence,...active];distinct(all.map(c=>c.planHash));
 const charged=evidence.filter(c=>stock.has(c.key)&&c.spent>0n);
 bookLinks(b,all,charged);
 for(const c of evidence){
  family(c.p);const row=stock.get(c.key);
  if(row)check(same(c.p.unit,row.t.unit),'E_ASSET');
 }
 const releases=new Map(),awards=new Map();
 for(const c of charged){
  committed(b.opening&&c.p.decision&&pos(c.p.decision,b.opening)<=0&&c.maxActive<0);
  stock.get(c.key).attributed+=c.spent;
  for(const a of c.result.allocations)awards.set(rowKey(c.planHash,a),{a,c});
 }
 for(const r of b.releases??[]){
  const k=rowKey(r.planHash,r),x=awards.get(k);
  committed(x&&!releases.has(k)&&B(r.amount)<=B(x.a.amount));
  stock.get(x.c.key).attributed-=B(r.amount);releases.set(k,r);
 }
 for(const {t,attributed} of stock.values())committed(attributed<=B(t.committed));
 for(const c of active)committed(c.p.decision&&(!b.opening||pos(c.p.decision,b.opening)>0));
 const entries=[];
 for(const c of active){
  family(c.p);const row=stock.get(c.key);check(row,'E_UNLISTED');check(same(c.p.unit,row.t.unit),'E_ASSET');
  row.debit+=c.spent;
  entries.push({planHash:c.planHash,resultHash:c.resultHash,awarded:String(c.spent)});
 }
 const balances=[],openingEvidence=[];
 for(const {t,debit,attributed} of stock.values()){
  const remaining=B(t.capacity)-B(t.committed)-debit;check(remaining>=0n,'E_INVENTORY');
  balances.push({...t,awarded:String(debit),remaining:String(remaining)});
  openingEvidence.push({chain:t.chain,unit:t.unit,committed:t.committed,attributed:String(attributed),unattributed:String(B(t.committed)-attributed)});
 }
 const unlistedEvidence=evidence.filter(c=>!stock.has(c.key)&&c.spent).map(c=>({planHash:c.planHash,awarded:String(c.spent)}));
 const bookHash=digest(b),receipt={janus,bookHash,entries,balances};
 return {b,bookHash,all,active,evidence,charged,releases,openingEvidence,unlistedEvidence,receipt};
}
function extend(oldPath,newPath){
 const now=book(load(newPath)),old=book(load(oldPath));
 const {plans,evidence,...base}=old.b,{plans:p,evidence:e,...candidate}=now.b;
 check(same(base,candidate)&&prefix(plans,p)&&plans.length<p.length&&prefix(evidence,e)&&now.charged.length===old.charged.length,'E_PREFIX');
 return now.receipt;
}
const closing=x=>check(x,'E_CLOSING');
const claimable=c=>!!c.p.claim;
function closePrefix(book,c,j){
 const b=book.b,list=book.charged.filter(claimable);
 closing(b.opening&&b.closing.length===list.length);
 const claims=j.claims.filter(x=>B(x.at)<=B(b.opening.at));
 closing(digest({...j,claims})===b.closing[list.findIndex(x=>x.planHash===c.planHash)]);
}
function carry(data,cPath,jPath){
 const c=replay(load(cPath));
 check(data.b.supersedes&&data.b.opening&&data.charged.some(x=>x.planHash===c.planHash)&&c.p.claim,'E_REF');
 const j=load(jPath),receipt=journal(c,j);
 closePrefix(data,c,j);
 const release=a=>data.releases.get(rowKey(c.planHash,a))?.amount??'0';
 check(receipt.routes.every(r=>release(r)==='0'),'E_RELEASED');
 const outstanding=receipt.unclaimed.map(a=>{
  const released=release(a),remaining=String(B(a.amount)-B(released));
  return {...a,released,remaining,blockedByRelease:released==='0'?'0':remaining};
 });
 return {janus,bookHash:data.bookHash,receipt,outstanding};
}
function replace(old,now,paths){
 const prev=old.b,b=now.b;
 const units=x=>x.inventory.map(t=>[t.chain,t.unit]);
 check(b.supersedes===old.bookHash&&b.opening&&(!prev.opening||pos(b.opening,prev.opening)>0)&&same(units(prev),units(b)),'E_REPLACE');
 const prior=[...old.charged,...old.active.filter(c=>c.spent)],required=prior.filter(claimable);
 closing(required.length===paths.length&&b.closing.length===paths.length);
 const journals=new Map(),routes=new Set();
 for(const [i,c] of required.entries()){
  const j=remap('E_CLOSING',()=>load(paths[i]));
  const receipt=remap('E_CLOSING',()=>journal(c,j));
  closing(receipt.journalHash===b.closing[i]&&receipt.routes.every(r=>B(r.at)<=B(b.opening.at)));
  journals.set(c.planHash,j);
  for(const r of receipt.routes)routes.add(rowKey(c.planHash,r));
 }
 if(prev.supersedes){
  const claims=old.charged.filter(claimable);closing(prev.opening&&claims.length===prev.closing.length);
  for(const c of claims)closePrefix(old,c,journals.get(c.planHash));
 }
 const capacities=prev.inventory.map(({chain,unit,capacity},i)=>({chain,unit,capacityBefore:capacity,capacityAfter:b.inventory[i].capacity}));
 const hashes=now.charged.map(c=>c.planHash),lineage=same(hashes,prior.map(c=>c.planHash));
 const reserves=old.openingEvidence.every((o,i)=>B(o.unattributed)<=B(now.openingEvidence[i].unattributed));
 const awards=[];
 for(const c of prior)for(const a of c.result.allocations){
  const h=c.planHash,k=rowKey(h,a),x=old.releases.get(k),y=now.releases.get(k);
  const before=x?.amount??'0',after=y?.amount??'0',routed=routes.has(k),missing=!hashes.includes(h);
  const carried=missing?'0':String(B(a.amount)-B(after));
  let state;
  if(missing)state='missing';
  else if(routed&&(x||y))state='routedConflict';
  else if(B(after)<B(before)||(x&&y&&((before===after)!==(x.evidence===y.evidence))))state='revisionConflict';
  else state=y?'released':'carried';
  awards.push({planHash:h,...a,before,after,carried,routed,state,blockedByRelease:state==='released'&&claimable(c)?carried:'0'});
 }
 const status=lineage&&reserves&&awards.every(r=>one(r.state,'carried released'))?'reconciled':'disagreement';
 return {janus,previousHash:old.bookHash,bookHash:now.bookHash,status,awards,capacities,lineage,reserves};
}

function warnings(c){
 const out={};
 const so=sorted([...c.successor.keys()].filter(x=>c.present.has(x)));
 const edges=[...c.edges.values()];
 const um=sorted(edges.flatMap(e=>[...e.entered].filter(x=>c.groups.has(x))));
 const uu=edges.filter(e=>!e.t.expectedUnit).map(e=>e.t.id).sort();
 if(so.length)out.successorSources=so;
 if(um.length)out.unmergedSubjects=um;
 if(uu.length)out.uncheckedUnits=uu;
 if(c.spent&&!c.p.decision)out.undated=true;
 if(c.total.size&&c.result.decision?.entered?.length===c.total.size)out.winnersOnly=true;
 return out;
}
function sources(cs){
 const byHash=new Map(cs.map(c=>[c.planHash,c.p]));
 return [...byHash].sort(([a],[b])=>cmp(a,b)).flatMap(([planHash,p])=>p.inputs.map(t=>t.id).sort().map(id=>({planHash,id,status:'unchecked'})));
}
function details(cs){
 const planWarnings=[],positions=new Map();let n=0,k=0;
 for(const c of cs){
  const w=warnings(c);
  if(Object.keys(w).length)planWarnings.push({planHash:c.planHash,...w});
  for(const {t} of c.edges.values()){n++;if(t.result.decision?.entered)k++}
  if(c.p.decision){
   const {at,index}=c.p.decision;
   bucket(positions,at+'/'+index,()=>({at,index,planHashes:[]})).planHashes.push(c.planHash);
  }
 }
 planWarnings.sort((a,b)=>cmp(a.planHash,b.planHash));
 const sharedPositions=[...positions.values()].filter(x=>x.planHashes.length>1).sort(pos);
 sharedPositions.forEach(x=>x.planHashes.sort());
 return {sharedPositions,planWarnings,entry:!n?'none':!k?'uncommitted':k===n?'committed':'partial'};
}
function traverse(report,root,paths){
 if(root.edges.size)report.ancestry='incomplete';
 const pool=new Map(),seen=new Map([[root.planHash,root]]),visiting=new Set();
 let limited=false;
 for(const path of paths){
  try{
   const p=load(path),h=obj(p)&&digest(p);if(h)pool.set(h,p);
  }catch(e){if(!(e instanceof Fault))throw e;if(e.message==='limit')limited=true}
 }
 function visit(c){
  visiting.add(c.planHash);
  for(const {t} of c.edges.values()){
   const h=t.result.planHash;
   function fail(reason){
    report.failedLink={planHash:c.planHash,id:t.id,parentHash:h,reason};
    throw new Fault(reason==='missing'?'unavailable':'disagreement');
   }
   if(visiting.has(h))fail('cycle');
   let parent=seen.get(h);
   if(!parent){
    if(!pool.has(h)){check(!limited,'limit');fail('missing')}
    try{parent=replay(pool.get(h))}
    catch(e){if(e instanceof Fault&&e.message.startsWith('E_'))fail('rejected');throw e}
   }
   if(!same(t.result,parent.result))fail('result');
   if(t.expectedUnit&&!same(t.expectedUnit,parent.p.unit))fail('unit');
   if(!seen.has(h)){seen.set(h,parent);visit(parent)}
  }
  visiting.delete(c.planHash);
 }
 visit(root);
 const cs=[...seen.values()],parentHashes=cs.slice(1).map(c=>c.planHash).sort();
 const {entry,...arrays}=details(cs);
 Object.assign(report,arrays,{parentHashes,parents:parentHashes.length,unused:paths.length-parentHashes.length,sources:sources(cs)});
 try{graph(cs)}
 catch(e){
  if(e instanceof Fault&&one(e.message,'E_BINDING E_RECORD')){report.error=e.message;throw new Fault('inconsistent')}
  throw e;
 }
 if(root.edges.size)report.ancestry='verified';
 report.entry=entry;
}
const verifyNames='verify verify-book verify-claims verify-replacement';
function review(cmd){
 const r={sources:[],authority:'unchecked',settlement:'unchecked'};
 if(cmd!=='verify')r.concurrentAcceptance='unchecked';
 if(one(cmd,'verify-book verify-replacement'))r.supplyEvidence='unchecked';
 if(one(cmd,'verify-claims verify-replacement')){r.authorization='unchecked';r.fulfillment='unchecked'}
 return r;
}
const usage=x=>check(x,'usage');
const option=x=>x.startsWith('--');
function options(cmd,args){
 let links;
 const index=args.indexOf('--links');
 if(index>=0){
  links=args.slice(index+1);usage(cmd==='verify'&&!links.some(option));args=args.slice(0,index);
 }
 const start=args.findIndex(option),docs=start<0?args:args.slice(0,start),tokens=args.slice(docs.length);
 const allowed={
  verify:'plan result','verify-book':'book receipt','verify-claims':'plan result journal receipt',
  'verify-replacement':'previous book receipt'
 }[cmd];
 const pins=new Map();
 for(let i=0;i<tokens.length;i+=2){
  const pin=tokens[i],value=tokens[i+1];
  usage(words(allowed).some(k=>pin==='--'+k+'-hash')&&!pins.has(pin)&&value!==undefined&&!option(value));
  pins.set(pin,value);
 }
 const n=docs.length;
 usage(cmd==='verify-replacement'?n>=3:cmd==='verify-claims'?n===3:n===2||(cmd==='verify'&&n===1&&links));
 return {docs,links,pin:k=>pins.get('--'+k+'-hash')};
}
function verify(cmd,args,r){
 const {docs,links,pin}=options(cmd,args);
 const plan=cmd==='verify',claim=cmd==='verify-claims',inventory=cmd==='verify-book';
 const pub=docs[plan||inventory?1:2];
 let c,data,computed;
 try{
  if(plan||claim){
   c=replay(load(docs[0],pin('plan')));
   Object.assign(r,{planHash:c.planHash,resultHash:c.resultHash,sources:sources([c])});
   if(c.edges.size)r.ancestry='unchecked';
   if(plan){
    computed=c.result;Object.assign(r,warnings(c));
    if(pub===undefined&&pin('result')!==undefined)check(pin('result')===r.resultHash,'integrity');
   }else{
    if(pin('result')!==undefined)check(pin('result')===r.resultHash,'integrity');
    check(c.p.claim,'E_REF');
    computed=journal(c,load(docs[1],pin('journal')));
    r.journalHash=computed.journalHash;r.receiptHash=digest(computed);
   }
  }else if(inventory){
   data=book(load(docs[0],pin('book')));computed=data.receipt;
   Object.assign(r,{sources:sources(data.all),bookHash:data.bookHash,receiptHash:digest(computed)});
  }else{
   const now=book(load(docs[1],pin('book'))),old=book(load(docs[0],pin('previous')));
   computed=replace(old,now,docs.slice(3));
   Object.assign(r,{sources:sources([...old.all,...now.all]),previousHash:old.bookHash,bookHash:now.bookHash,receiptHash:digest(computed)});
  }
 }catch(e){
  if(!(e instanceof Fault)||!e.message.startsWith('E_'))throw e;
  r.error=e.message;computed={error:r.error};
 }
 if(pub!==undefined){
  const supplied=load(pub,pin(plan?'result':'receipt'),true);
  r.comparison=same(supplied,computed)?'matched':'disagreement';
  if(r.comparison==='disagreement'&&validDigest(supplied))r.suppliedHash=digest(supplied);
 }
 check(!r.error,'rejected');
 check(r.comparison!=='disagreement'&&computed.status!=='disagreement','disagreement');
 if(inventory)Object.assign(r,details(data.all),{openingEvidence:data.openingEvidence,unlistedEvidence:data.unlistedEvidence,continuity:'unchecked'});
 if(links)traverse(r,c,links);
 return {ok:true,status:pub===undefined?'linked':'matched',...r};
}
function command(args){
 const cmd=Array.isArray(args)?args[0]:undefined;
 const verification=one(cmd,verifyNames),r=verification?review(cmd):{};
 try{
  usage(Array.isArray(args)&&args.every(str));
  const rest=args.slice(1);
  if(verification)return verify(cmd,rest,r);
  const [x,y,z]=rest,n=rest.length;
  usage(!rest.some(option));
  if(one(cmd,'plan digest book commit-seeds'))usage(n===1);
  else if(one(cmd,'extend claims'))usage(n===2);
  else if(one(cmd,'carry csv check-csv extend-claims'))usage(n===3);
  else if(cmd==='replace')usage(n>=2);
  else if(cmd==='check-seeds')usage(n===2||n===3);
  else usage(false);
  switch(cmd){
   case 'digest':{const h=digest(load(x));check(h,'E_DIGEST');return {digest:h}}
   case 'plan':return replay(load(x)).result;
   case 'commit-seeds':case 'check-seeds':return seeds(load(x),y,z);
   case 'book':return book(load(x)).receipt;
   case 'extend':return extend(x,y);
   case 'carry':return carry(book(load(x)),y,z);
   case 'replace':{
    const now=book(load(y));return replace(book(load(x)),now,rest.slice(2));
   }
   case 'csv':return csv(x,y,z);
   case 'check-csv':return checkCsv(replay(load(x)),y,z);
   case 'claims':return claims(replay(load(x)),y);
   case 'extend-claims':return claims(replay(load(x)),z,y);
  }
 }catch(e){
  if(e instanceof RangeError&&e.message==='Maximum call stack size exceeded')return {ok:false,status:'limit',...r};
  if(!(e instanceof Fault))throw e;
  return e.message.startsWith('E_')?{error:e.message}:{ok:false,status:e.message,...r};
 }
}
module.exports={command};
function line(buf){
 let request;
 try{request=JSON.parse(decode(buf,'usage'))}catch{request=undefined}
 return JSON.stringify(command(request))+'\n';
}
async function batch(){
 let pending=Buffer.alloc(0);
 for await(const chunk of process.stdin){
  const bytes=Buffer.concat([pending,chunk]);let start=0,end;
  while((end=bytes.indexOf(10,start))>=0){
   if(!process.stdout.write(line(bytes.subarray(start,end))))await require('node:events').once(process.stdout,'drain');
   start=end+1;
  }
  pending=bytes.subarray(start);
 }
 if(pending.length)process.stdout.write(line(pending));
}
if(require.main===module){
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==='batch')batch().catch(e=>{console.error(e);process.exitCode=2});
 else{
  const result=command(args);console.log(JSON.stringify(result));
  if(result.error||result.ok===false||result.status==='disagreement')process.exitCode=1;
 }
}
