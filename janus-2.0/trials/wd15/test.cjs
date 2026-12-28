'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {spawnSync}=require('node:child_process')
const {request,digest,canonical}=require('./reader.cjs')
const assert=require('node:assert/strict')
const temp=fs.mkdtempSync(path.join(__dirname,'wd15-test-'))
let checks=0,counter=0
const eq=(a,b,why)=>{ assert.deepStrictEqual(a===undefined?a:JSON.parse(JSON.stringify(a)),b,why); checks++ }
const file=(data,raw=false)=>{
  const name=path.join(temp,String(counter++))
  fs.writeFileSync(name,raw?data:JSON.stringify(data))
  return name
}
const clone=structuredClone
const d=x=>x.repeat(64)
const w=x=>'0x'+x.repeat(40)
const [A,B,C,D,E]=['1','2','3','4','5'].map(w)
const [P,Q]=[d('1'),d('2')], N='6529:'+d('0'),X='external:'+d('1'),Y='x:'+d('2')
const janus='2.0-wd15'
const rows=[C,B,A]
const unit={kind:'spot',id:'pass'}
const input=(kind,rows,id='s',extra={})=>({id,kind,rows,source:'test',method:'observed',...extra})
const grant=(from='s',extra={})=>({id:'a',op:'grant',from,phase:'open',amount:'1',cap:'3',...extra})
const plan=(inputs=[input('set',rows)],steps=[grant()],extra={})=>({janus,id:'sale',chain:'1',unit,inputs,steps,...extra})
const result=p=>request(['plan',file(p)])
const error=(p,code)=>eq(result(p),{error:'E_'+code},code)
const allocation=(recipient,amount='1')=>({phase:'open',recipient,amount})
const awards=(p,expected)=>{
  const r=result(p)
  if(r.error) throw new Error(r.error+' instead of '+JSON.stringify(expected))
  eq(r.allocations,expected)
}
const score=(values,keys=[A,B,C],id='s')=>input('scores',values.map((v,i)=>({address:keys[i],value:String(v)})),id)
const variable=(from,quantities=from,cap='100')=>({id:'a',op:'grant',from,phase:'open',quantities,cap})
const verify=(p,r,...extra)=>request(['verify',file(p),file(r),...extra])
const here=(at='10',index='0')=>({at,index})
const record=(id,r,extra={})=>({id,source:'test',method:'replay',kind:'record',at:r.decision?.at??'10',
  result:r,resultHash:digest(r),...extra})
const book=(plans,evidence=[],extra={})=>({janus,id:'stock',source:'declared',inventory:[{chain:'1',unit,capacity:'8',committed:'0'}],evidence,plans,...extra})
const checkBook=b=>request(['book',file(b)])
const stockError=(b,code)=>eq(checkBook(b),{error:'E_'+code})
const MAX=String((1n<<256n)-1n)
function encoding() {
  eq(canonical({'20':true,'3':false}), '{"20":true,"3":false}')
  eq(digest({}), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a')
  for(const data of ['{"a": {}, "\\u0061": {}}','{"id":"\\ud800"}','\ufeff{}','[] []','{"a":5,}',Buffer.from([192,128])]) {
    eq(request(['plan',file(data,true)]),{error:'E_JSON'})
  }
  for(const data of [null,0,'',{},[],{inputs:[]}]) error(data,'SCHEMA')
  error({janus:null},'VERSION')
  const p=plan(), r=result(p)
  eq(r,{janus,chain:'1',planHash:digest(p),allocations:[A,B,C].map(a=>allocation(a)),grants:[{id:'a',awarded:'3',unused:'0'}]})
  const copy=clone(p);copy.inputs[0].rows.reverse()
  eq(result(copy).allocations,r.allocations)
  eq(r.planHash!==result(copy).planHash,true)
  error(plan([input('set',[A+'\n'])]),'SCHEMA')
  error(plan([input('list',[A,A])],[grant('unknown')]),'REF')
  error(plan([input('set',[A]),input('set',[B])],[grant('unknown')]),'ID')
  error(plan([input('set',[A])],[{...grant('unknown'),extra:true}]),'SCHEMA')
  error(plan([input('set',[A,A])]),'DUPLICATE')
  error(plan(undefined,[grant('s',{cap:'1'})],{perRecipient:'0',budget:'1'}),'CAP')
  error(plan(undefined,[grant()],{perRecipient:'0',budget:'1'}),'BUDGET')
  error(plan(undefined,[grant()],{perRecipient:'0'}),'LIMIT')
  error(plan(undefined,[grant()],{delivery:[]}), 'DELIVERY')
  error(plan(undefined,[grant()],{budget:'01'}),'SCHEMA')
  error(plan(undefined,[grant()],{unit:{kind:'right',id:'pass'}}),'SCHEMA')
  error(plan(undefined,[grant()],{unit:{kind:'erc721',contract:A,tokenId:'0'},budget:'2'}),'SCHEMA')
  const names=Array.from({length:10000},(_,i)=>'0x'+(i+1).toString(16).padStart(40,'0'))
  const large=result(plan([input('list',names)],[grant('s',{cap:'10000'})]))
  eq(large.allocations.length,10000)
  eq(large.allocations.at(-1),allocation(names.at(-1)))
}
function operations() {
  const take=(from,extra={count:'1'})=>({id:'t',op:'take',from,...extra})
  const draw={op:'draw',id:'pick',seed:d('0'),count:'3',from:'s'}
  for(const [nums,order] of [[undefined,[C,B,A]],[[1,2,4],[C,A,B]],[[1n<<254n,1n,1n<<255n],[A,C,B]]]) {
    const p=plan(nums?[score(nums)]:undefined,[nums?{...draw,weights:'s'}:draw,take('pick'),grant('t')])
    for(let i=1;i<=3;i++) {
      p.steps[1].count=String(i)
      awards(p,order.slice(0,i).sort().map(a=>allocation(a)))
    }
  }
  error(plan([score([MAX,1,0])],[{...draw,count:'0',weights:'s'},grant()]),'WEIGHT')
  error(plan([score([MAX,1,1])],[{...draw,count:'0',weights:'s'},grant()]),'OVERFLOW')
  const calc=(fn,args)=>({op:'calc',id:'v',from:'s',fn,args})
  const x={input:'s'}, con=n=>({constant:String(n)})
  const compute=(fn,args,nums=[1,2,3])=>plan([score(nums)],[calc(fn,args),variable('v','v',MAX)])
  awards(compute('percentile',[x],[1,1,2]),[allocation(A,'2500'),allocation(B,'2500'),allocation(C,'10000')])
  awards(compute('sqrt',[x],[0,1,17]),[allocation(B),allocation(C,'4')])
  awards(compute('clamp',[x,con(2),con(2)]),[A,B,C].map(a=>allocation(a,'2')))
  awards(compute('mul',[x,con(MAX),con(0)]),[])
  error(compute('div',[x,con(0)]),'DOMAIN')
  error(compute('sub',[x,con(2)]),'DOMAIN')
  error(compute('add',[x,con(MAX)]),'OVERFLOW')
  awards(plan([score([1,2,3])],[calc('div',[con(-1),con(2)]),{op:'filter',from:'v',id:'f',input:'v',min:'-1',max:'-1'},grant('f')]),[A,B,C].map(a=>allocation(a)))
  error(plan([score([1,2,3]),score([0],[A],'z')],[calc('div',[x,{input:'z'}]),grant()]),'MISSING')
  awards(plan([score([])], [calc('sqrt',[con(-3)]),grant('v')]),[])
  const asset={unit:{kind:'native',decimals:'18'},budget:'10'}
  const split={op:'split',id:'award',from:'s',phase:'open',cap:'10',weights:'s'}
  awards(plan([score([1,1,1])],[split],asset),[allocation(A,'4'),allocation(B,'3'),allocation(C,'3')])
  awards(plan([score([99,1,1])],[split],{...asset,perRecipient:'4'}),[allocation(A,'4'),allocation(B,'3'),allocation(C,'3')])
  awards(plan([score([99,1,1])],[split],{...asset,perRecipient:'1'}),[A,B,C].map(a=>allocation(a)))
  awards(plan([input('list',[B,C,A])],[grant('s',{amount:MAX,cap:'5',rounds:true})]),[allocation(A),allocation(B,'2'),allocation(C,'2')])
  const one=plan([input('list',[B,C,A])],[grant('s',{id:'first',cap:'1',rounds:true}),
    {op:'account',id:'acct',from:'s',metric:'room'},take('acct',{remaining:true}),variable('t','acct')],{budget:'3',perRecipient:'1'})
  awards(one,[allocation(B),allocation(C)])
  const lists=[input('list',[A,B]),input('list',[B,C],'b'),input('list',[A,B],'c')]
  const match={id:'m',op:'match',groups:['s','b','c'].map(input=>({input,seats:'1'}))}
  const r=result(plan(lists,[match,take('m'),grant('t')]))
  eq(r.matches[0].rows.map(x=>x.recipient),[A,C,B])
  eq(r.allocations,[allocation(A)])
  const union={id:'u',op:'union',sources:['b','s']}
  const intersect={id:'i',op:'intersect',sources:['b','s']}
  const exclude={id:'e',op:'exclude',from:'u',remove:['i']}
  awards(plan(lists,[union,intersect,exclude,take('e'),grant('t')]),[allocation(C)])
  awards(plan(lists,[{...union,op:'breadth'},variable('u')]),[allocation(A),allocation(B,'2'),allocation(C)])
}
function observations() {
  const snapshot={chain:'1',number:'1',hash:'0x'+P,blockTime:'20'}
  const asset={kind:'native',decimals:'1'}
  const balances=(id,amount,snap=snapshot)=>input('balances',[{address:A,value:amount}],id,{snapshot:snap,asset})
  const s=balances('s','10'), t=balances('t','11')
  error(plan([s,t]),'BINDING')
  error(plan([s],undefined,{decision:here('19')}),'SCHEMA')
  error(plan([s,balances('t','10',{...snapshot,blockTime:undefined})]),'BINDING')
  const cross={...balances('t','1',{...snapshot,chain:'2'}),mapping:[{address:A,recipient:A}],asset:{...asset,decimals:'0'}}
  const port={op:'portfolio',id:'v',sources:['s','t'],policy:'equal'}
  awards(plan([s,cross],[port,variable('v')]),[allocation(A,'20')])
  error(plan([s,{...cross,mapping:[]}]),'MAP')
  error(plan([s,{...s,id:'t'}],[port,grant()]),'PORTFOLIO')
  const groups=input('groups',[{address:B,representative:A}],'g')
  const holdings=input('holdings',[[A,'0','2'],[B,'1','4'],[B,'0','1']].map(([address,tokenId,quantity])=>({address,tokenId,quantity})),'h',
    {snapshot,asset:{kind:'erc1155',contract:E}})
  const measure={op:'measure',id:'v',from:'h',metric:'sets',tokenIds:['0','1']}
  awards(plan([groups,holdings],[measure,variable('v')],{groups:'g'}),[allocation(A,'3')])
  error(plan([groups,score([MAX,1,2])],undefined,{groups:'g'}),'OVERFLOW')
  const state={chain:N,height:'2',root:Q,rules:'test',at:'finalized'}
  const coin=input('coin6529',[{address:A,value:'3'},{address:B,value:'4'}],'s',
    {state,assetId:P,decimals:'2',mapping:[A,B].map(address=>({address,recipient:P}))})
  const metric=input('metric6529',[{address:P,value:'-1'},{address:Q,value:'1'}],'metric',{state,metric:'rep'})
  const extra={chain:N,unit:{kind:'coin6529',assetId:Q,decimals:'0'},budget:'10',delivery:[{subject:P,wallet:C}]}
  const filtered={id:'filter',op:'filter',from:'s',input:'metric',min:'-1'}
  awards(plan([coin,metric],[filtered,variable('filter','s')],extra),[allocation(P,'7')])
  awards(plan([{...coin,walletMin:'4'},metric],[filtered,variable('filter','s')],extra),[allocation(P,'4')])
  error(plan([coin,{...metric,metric:'tdh',tdhDay:'none'}],undefined,extra),'SCHEMA')
  const nativeHolding=input('nft6529',[{address:A,serial:'1',quantity:'1'}],'h',{state,mapping:[coin.mapping[0]],workId:P,classIndex:'1'})
  awards(plan([nativeHolding],[{...measure,tokenIds:['1']},variable('v')],extra),[allocation(P)])
}


function histories() {
  const interval={network:'1',start:'0',end:'100'}
  const calendar=input('bindings',[{address:A,openingSubject:A,changes:[{...here('50'),subject:B}]}],'cal',
    {...interval,evidence:P})
  const hist=input('history',[{address:A,opening:'10',changes:[{...here('65'),value:'0'},{...here('65','1'),value:'10'}]}],
    'hist',{...interval,bindings:'cal'})
  const time=(metric,extra={})=>({op:'time',id:'t',history:'hist',metric,...extra})
  const trial=t=>plan([calendar,hist],[t,variable('t')])
  awards(trial(time('average')),[allocation(A,'5'),allocation(B,'5')])
  awards(trial(time('duration',{threshold:'10'})),[allocation(A,'50'),allocation(B,'50')])
  awards(trial(time('continuous',{threshold:'10'})),[allocation(B,'35')])
  awards(trial(time('min')),[])
  error(plan([calendar,{...hist,start:'1',end:'101'}],[time('max'),grant('t')]),'TIMELINE')
  const unique={kind:'erc721',contract:D,tokenId:'9'}
  const owner=(id,address,opening,value,index='0')=>input('history',[{address,opening,changes:[{...here('90',index),value}]}],id,{...interval,asset:unique})
  const s=input('set',[A])
  awards(plan([s,owner('h',A,'1','0'),owner('g',B,'0','1')]),[allocation(A)])
  error(plan([s,owner('h',A,'1','0','1'),owner('g',B,'0','1')]),'BINDING')
  error(plan([s,owner('h',A,'1','0'),owner('g',A,'1','0','1')]),'BINDING')
}
function graph() {
  const root=plan([input('set',[A,B]),input('set',[A],'only')],[grant('only')],{decision:{...here(),population:'s'}})
  const r=result(root)
  const i=record('prev',r)
  const participation={id:'n',op:'participation',from:'s',records:['prev'],metric:'losses'}
  const child=plan([input('set',[A,B]),i],[participation,variable('n')],{id:'child',decision:here('11')})
  const rc=result(child)
  eq(rc.allocations,[allocation(B)])
  const linked=verify(child,rc,'--links',file(root),file(root))
  eq([linked.ok,linked.ancestry,linked.entry,linked.parents,linked.unused,linked.uncheckedUnits],[true,'verified','committed',1,1,['prev']])
  eq(verify(child,rc,'--links').failedLink,{planHash:rc.planHash,id:'prev',parentHash:r.planHash,reason:'missing'})
  const wrongUnit=clone(child)
  wrongUnit.inputs[1].expectedUnit={kind:'spot',id:'wrong'}
  eq(request(['verify',file(wrongUnit),'--links',file(root)]).failedLink.reason,'unit')
  const wrongResult=clone(child)
  wrongResult.inputs[1].result.grants[0].unused='100'
  wrongResult.inputs[1].resultHash=digest(wrongResult.inputs[1].result)
  eq(request(['verify',file(wrongResult),'--links',file(root)]).failedLink.reason,'result')
  const broken=clone(child)
  broken.inputs[1].result.allocations[0].amount='3'
  error(broken,'RECORD')
  const badTime=clone(child); badTime.decision=here('10')
  error(badTime,'SCHEMA')
  const prior=clone(root); delete prior.decision
  prior.inputs[0].snapshot={kind:'register',chain:'1',at:'12',evidence:Q}
  const badGraph=plan([record('s',result(prior))])
  const report=request(['verify',file(badGraph),'--links',file(prior)])
  eq([report.status,report.error,report.parents,report.ancestry,report.sources.length],['inconsistent','E_RECORD',1,'incomplete',3])
  const simple=plan([input('list',[A])])
  const paths=[file(simple)]
  let last=result(simple)
  for(let j=1;j<100;j++) {
    const next=plan([record('s',last,{at:String(j),expectedUnit:unit})])
    paths.push(file(next))
    last=result(next)
  }
  const top=paths.pop()
  const long=request(['verify',top,'--result-hash',digest(last),'--links',...paths])
  eq([long.status,long.parents,long.entry,long.sources.length],['linked',99,'uncommitted',100])
  const b=book([child],[root],{opening:here(),releases:[{planHash:r.planHash,phase:'open',recipient:A,amount:'1',evidence:Q}]})
  const receipt=checkBook(b)
  eq(receipt.balances[0].remaining,'7')
  const review=request(['verify-book',file(b),file(receipt)])
  eq([review.status,review.entry,review.openingEvidence[0].attributed],['matched','committed','0'])
  stockError({...b,releases:undefined},'COMMITTED')
  stockError({...b,opening:undefined},'COMMITTED')
  stockError({...b,plans:[wrongUnit]},'LINK')
  stockError({...b,plans:[root]},'DUPLICATE')
  stockError(book([root,root]),'DUPLICATE')
  stockError(book([{}]),'PLAN')
  stockError(book([root],[],{inventory:[{...b.inventory[0],capacity:'0'}]}),'INVENTORY')
  stockError(book([root],[],{inventory:[{...b.inventory[0],capacity:MAX+'1'}]}),'STOCK')
  const old=book([root]),next=book([root,child])
  eq(request(['extend',file(old),file(next)]).balances[0].remaining,'6')
  eq(request(['extend',file(old),file(old)]),{error:'E_PREFIX'})
}
function imports() {
  const raw='"address","value"\r\n"'+Y+'",1\r\n'
  const f=file(raw,true)
  const imp=request(['csv','scores',X,f])
  eq(imp.rows,[{address:Y,value:'1'}])
  eq(request(['csv','scores','1',f]),{error:'E_CSV'})
  eq(request(['csv','set','1',file('address\n'+A+'\n'+A,true)]),{error:'E_DUPLICATE'})
  eq(request(['csv','set','1',file('address\n'+A+'\n'+A+'\n\n',true)]),{error:'E_CSV'})
  const snap={kind:'csv',evidence:imp.evidence,at:'2',chain:X}
  const p=plan([input('scores',imp.rows,'s',{snapshot:snap})],[grant()],{chain:X,unit:{kind:'right',id:'right'},budget:'1',
    claim:{chain:N,opens:'4',until:'5',method:'approval'}})
  const r=result(p)
  eq(request(['check-csv',file(p),'s',f]),{...imp,id:'s',planHash:r.planHash})
  eq(request(['check-csv',file(p),'s',file(raw.replaceAll('\r',''),true)]),{error:'E_EVIDENCE'})
  const row={phase:'open',subject:Y,address:P,at:'4',evidence:Q}
  const j={janus,planHash:r.planHash,resultHash:digest(r),claims:[row]}
  const old={...j,claims:[]}
  const receipt=request(['claims',file(p),file(j)])
  eq(receipt.routes,[{...row,amount:'1'}])
  eq(receipt.unclaimed,[])
  eq(request(['extend-claims',file(p),file(old),file(j)]),receipt)
  eq(request(['verify-claims',file(p),file(j),file(receipt),'--journal-hash',digest(j)]).status,'matched')
  eq(request(['claims',file(p),file({...j,claims:[row,row]})]),{error:'E_DUPLICATE'})
  eq(request(['claims',file(p),file({...j,claims:[{...row,at:'5'}]})]),{error:'E_CLAIM'})
  const failpin=request(['verify-claims',file(p),'missing','missing','--result-hash','bad'])
  eq([failpin.status,failpin.planHash,failpin.resultHash],['integrity',r.planHash,j.resultHash])
}
function verification() {
  const p=plan(),r=result(p),f=file(p),g=file(r)
  eq(request(['verify',f,g,'--plan-hash',digest(p),'--result-hash',digest(r)]).status,'matched')
  eq(request(['verify',f,'--links']).entry,'none')
  eq(request(['verify',f,g,'--links','--result-hash',digest(r)]).status,'usage')
  eq(request(['verify',f,'--plan-hash','--links']).status,'usage')
  eq(request(['verify',f,g,'--plan-hash','bad','--plan-hash','bad']).status,'usage')
  eq(request(['verify',f,file(1)]).status,'disagreement')
  eq(request(['verify',f,file(null)]).suppliedHash,undefined)
  eq(request(['verify',f,file(null),'--result-hash','bad']).status,'integrity')
  eq(request(['verify',f,'\0']).status,'unavailable')
  eq(request(['verify',f,file('[',true)]).status,'integrity')
  const bad=file('[',true)
  const neg=request(['verify',bad,file({error:'E_JSON'})])
  eq([neg.status,neg.error,neg.comparison],['rejected','E_JSON','matched'])
  eq(request(['verify',bad,g,'--plan-hash','bad']).status,'integrity')
  const refused=request(['verify',bad,'missing'])
  eq([refused.status,refused.error],['unavailable','E_JSON'])
  const child=(args,input='')=>spawnSync(process.execPath,['reader.cjs',...args],{cwd:__dirname,input,encoding:'utf8',stdio:'pipe'})
  const batch=child(['batch'],[['plan'],['verify',f,g],['plan',f]].map(x=>JSON.stringify(x)).join('\n'))
  eq(batch.status,0)
  const replies=batch.stdout.trim().split('\n').map(x=>JSON.parse(x))
  eq([replies.length,replies[0].status,replies[1].status,replies[2].planHash],[3,'usage','matched',digest(p)])
  eq(child(['plan',f]).status,0)
  eq(child(['plan',bad]).status,1)
}
function structural() {
  const initial=plan([input('set',[A,B])],[{op:'match',id:'m',groups:[{input:'s',seats:'1'}]},grant('m')],
    {decision:{...here(),population:'s'},delivery:[{subject:A,wallet:C}]})
  const prior=result(initial)
  const snapshot={chain:'2',number:'5',blockTime:'9',hash:'0x'+P}
  const data=input('balances',[{address:B,value:'3'}],'bal',{snapshot,asset:{kind:'erc20',contract:C,decimals:'3'},
    mapping:[{address:B,recipient:A}],walletMin:'1'})
  const hist=input('history',[{address:A,opening:'1',changes:[{...here('2'),value:'2'}]}],'hist',
    {network:'1',start:'0',end:'9',asset:{kind:'erc1155',contract:D,tokenId:'1'}})
  const i=record('r',prior,{index:'0',expectedUnit:unit})
  const p=plan([i,data,hist],[{id:'t',op:'time',metric:'duration',history:'hist',threshold:'1'},
    {id:'z',op:'calc',fn:'add',args:[{constant:'-1'},{input:'bal',missing:'zero'}],from:'t'},
    {id:'rk',op:'rank',by:[{input:'z',direction:'desc'}],from:'z',tieSeed:P},
    {id:'f',op:'filter',from:'rk',input:'z',min:'-1',max:'4'},
    grant('f',{rounds:true})],{decision:{...here('11'),population:'f'},perRecipient:'5',budget:'3',
      claim:{chain:X,opens:'12',until:'13',method:'route'}})
  awards(p,[allocation(A)])
  function walk(o) {
    for(const k of Object.keys(o)) {
      const prev=o[k]
      o[k]=null
      error(p,o===p && k==='janus'?'VERSION':'SCHEMA')
      o[k]=prev
      if(typeof prev==='object') walk(prev)
    }
  }
  walk(p)
  const links=verify(p,result(p),'--links',file(initial))
  eq([links.entry,links.winnersOnly,links.parents,links.planWarnings.length],['committed',true,1,1])
  const badAddress=clone(i)
  badAddress.result.matches[0].rows[0].recipient=P
  badAddress.resultHash=digest(badAddress.result)
  error(plan([badAddress],[grant('r')]),'RECORD')
  badAddress.result.matches[0].rows[0].recipient='error'
  error(plan([badAddress],[grant('unknown')]),'SCHEMA')
  const depth=file('['.repeat(200)+'true'+']'.repeat(200),true)
  eq(request(['plan',depth]),{ok:false,status:'limit'})
  eq(request(['verify',file(p),'--links',depth]).status,'limit')
  eq(request(['verify',file(p),'--links',depth,file(initial)]).status,'linked')
  const lim=request(['verify',file(p),depth])
  eq([lim.status,lim.ancestry,lim.winnersOnly,lim.planHash],['limit','unchecked',true,digest(p)])
  const rejectedParent=clone(initial)
  rejectedParent.steps=[]
  const cited=clone(i)
  cited.result.planHash=digest(rejectedParent)
  cited.resultHash=digest(cited.result)
  const badParent=plan([cited],[grant('r')])
  eq(request(['verify',file(badParent),'--links',file(rejectedParent)]).failedLink.reason,'rejected')
}
function moreGraphs() {
  const s=input('set',[A,B])
  const orig=plan([s,input('list',[A],'winning')],[grant('winning')],{decision:{...here(),population:'s'}})
  const r=result(orig)
  const i=record('r',r)
  const group=(address,representative,id)=>input('groups',[{address,representative}],id)
  const child=plan([s,i,group(B,D,'g'),group(A,C,'z')],[grant('s')],{groups:'g',successor:'z'})
  const report=verify(child,result(child),'--links',file(orig))
  eq([report.unmergedSubjects,report.successorSources,report.uncheckedUnits],[[B],[A],['r']])
  const other={...i,id:'prev',historicalGroups:'g'}
  error({...child,inputs:[...child.inputs,other]},'RECORD')
  const cal=input('bindings',[
    {address:A,openingSubject:B,changes:[{...here(),subject:A}]},
    {address:B,openingSubject:B,changes:[]}
  ],'calendar',{network:'1',start:'0',end:'11',evidence:P})
  const dated={...i,index:'0',bindings:'calendar'}
  const follow={...child,inputs:[s,cal,dated,group(B,D,'g'),group(A,C,'z')],steps:[grant('r')]}
  awards(follow,[allocation(C)])
  const history=input('history',[],'h',{bindings:'calendar',start:'0',end:'11'})
  error({...follow,inputs:[...follow.inputs,history]},'GROUP')
  const unbound=clone(follow); unbound.inputs[1].rows[1].openingSubject='unbound'
  error(unbound,'TIMELINE')
  const calendarConflict=clone(follow)
  calendarConflict.id='different'
  calendarConflict.inputs[1].rows[0].openingSubject=D
  stockError(book([orig,follow,calendarConflict]),'BINDING')
  const winnerView={chain:'1',number:'5',hash:'0x'+P}
  const initial=plan([{...s,snapshot:winnerView}])
  const fork=plan([record('r',result(initial)),{...s,snapshot:{...winnerView,hash:'0x'+Q}}])
  const collision=verify(fork,result(fork),'--links',file(initial))
  eq([collision.comparison,collision.status,collision.error,collision.ancestry,collision.entry??'-'],
    ['matched','inconsistent','E_BINDING','incomplete','-'])
  const shared=plan([s],undefined,{id:'parallel',decision:here()})
  const combined=book([orig,shared])
  const rr=request(['verify-book',file(combined),file(checkBook(combined))])
  eq(rr.sharedPositions,[{...here(),planHashes:[digest(orig),digest(shared)].sort()}])
  const b=book([orig,child])
  stockError({...b,plans:[child,orig]},'LINK')
  const em={chain:'1',unit:{kind:'erc20',contract:A,decimals:'2'},capacity:'1',committed:'0'}
  const otherAsset={...em,unit:{kind:'erc721',contract:A,tokenId:'3'}}
  stockError({...b,inventory:[em,otherAsset]},'ASSET')
  stockError({...b,inventory:[em,{...em,unit:{...em.unit,decimals:'4'}}]},'DUPLICATE')
  stockError({...b,inventory:[em]},'UNLISTED')
  const small={...b.inventory[0],capacity:'1'}
  stockError({...b,inventory:[small]},'INVENTORY')
  const priced={...orig,unit:{kind:'right',id:'ticket'},budget:'3'}
  const ticket=plan([record('s',result(priced))])
  const unlisted=book([ticket],[priced])
  const u=request(['verify-book',file(unlisted),file(checkBook(unlisted))])
  eq(u.unlistedEvidence,[{planHash:digest(priced),awarded:'1'}])
  const reserved={...small,capacity:'6',committed:'2'}
  const opened=book([child],[orig],{opening:here(),inventory:[reserved]})
  stockError(opened,'COMMITTED')
  const next={...child,decision:here('10','1')}
  const held={...opened,plans:[next]}
  const ver=request(['verify-book',file(held),file(checkBook(held))])
  eq(ver.openingEvidence,[{chain:'1',unit,committed:'2',attributed:'1',unattributed:'1'}])
}
function model() {
  // Compare optimized grant and split procedures to two literal small models.
  const people=[A,B,C], budgets=[0,1,2,4,6,13]
  for(const vals of [[1,1,1],[8,3,2],[2,4,5],[4,2,4]]) for(const cap of budgets) for(const limit of [1,3,9]) {
    const constraints={perRecipient:String(limit),budget:String(cap)}
    const expected=amounts=>people.flatMap((a,j)=>amounts[j]?[allocation(a,String(amounts[j]))]:[])
    const roundStep={...variable('s','s',String(cap)),rounds:true}
    const amounts=[0,0,0]
    let left=cap
    for(let round=0;round<limit && left;round++) for(let i=0;i<3 && left;i++) {
      if(vals[i]>round) { amounts[i]++; left-- }
    }
    awards(plan([score(vals)],[roundStep],constraints),expected(amounts))
    const s={op:'split',id:'part',from:'s',phase:'open',cap:String(cap),weights:'s'}
    amounts.fill(0)
    let active=[0,1,2]
    left=cap
    while(active.length) {
      const total=active.reduce((a,i)=>a+vals[i],0)
      const saturated=active.filter(i=>left*vals[i]>=total*limit)
      if(saturated.length) {
        for(const i of saturated) { amounts[i]=limit; left-=limit }
        active=active.filter(i=>!saturated.includes(i))
        continue
      }
      const budget=left
      for(const i of active) { amounts[i]=Math.floor(budget*vals[i]/total); left-=amounts[i] }
      active.sort((a,b)=>(budget*vals[b])%total-(budget*vals[a])%total||a-b)
      for(const i of active.slice(0,left)) amounts[i]++
      break
    }
    awards(plan([score(vals)],[s],{...constraints,unit:{kind:'native',decimals:'1'}}),expected(amounts))
  }
}
try {
  for(const section of [encoding,operations,observations,histories,graph,imports,verification,structural,moreGraphs,model]) {
    section()
    console.log(section.name,checks)
  }
  console.log('passed',checks)
} finally {
  if(path.dirname(fs.realpathSync(temp))===fs.realpathSync(__dirname)) {
    for(const name of fs.readdirSync(temp)) fs.unlinkSync(path.join(temp,name))
    fs.rmdirSync(temp)
  }
}
