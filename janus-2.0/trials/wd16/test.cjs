'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const cp=require('node:child_process')
const crypto=require('node:crypto')
const {run,digest,parse,canonical}=require('./reader.cjs')
const dir=fs.mkdtempSync(path.join(__dirname,'wd16-test-'))
const files=[]
let count=0
function file(o) {
  const f=path.join(dir,'case '+files.length+'.json')
  fs.writeFileSync(f,typeof o==='string'||Buffer.isBuffer(o)?o:JSON.stringify(o))
  files.push(f)
  return f
}
function eq(actual,expected,label='') {assert.deepEqual(JSON.parse(JSON.stringify(actual)),JSON.parse(JSON.stringify(expected)),label||undefined);count++}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const exec=(...args)=>run(args)
const err=(o,e)=>eq(exec('plan',file(o)),{error:'E_'+e})
const V='2.0-wd16',janus=V,Z='0'.repeat(64),D='d'.repeat(64),F='f'.repeat(64)
const A='0x'+'1'.repeat(40),B='0x'+'2'.repeat(40),C='0x'+'3'.repeat(40),X='0x'+'a'.repeat(40)
const P='1'.repeat(64),Q='2'.repeat(64),NC='6529:'+Z,EC='external:'+D,A1='x:'+P,A2='x:'+Q
const MAX=String((1n<<256n)-1n),big=String(1n<<256n)
const unit={kind:'spot',id:'pass'},source='fixture',method='own data'
const table=(id,rows,kind='list')=>({id,kind,source,rows})
const scores=(id,values)=>({...table(id,values.map((v,i)=>({address:[A,B,C][i],value:String(v)})),'scores'),method})
const grant=(from,k={})=>({id:'give',op:'grant',from,phase:'p',amount:'1',cap:'20',...k})
const pay=(from,k={})=>({id:'give',op:'grant',from,phase:'p',quantities:from,cap:MAX,...k})
const decision=(at,index='0',population)=>({at:String(at),index,...(population?{population}:{})})
const planOf=(inputs,steps,extra={})=>({janus,id:'one',chain:'1',unit,inputs,steps,...extra})
const base=planOf([table('in',[C,B,A])],[grant('in')])
const ok=o=>{const r=exec('plan',file(o));assert.equal(r.error,undefined);return r}
const short=o=>ok(o).allocations.map(a=>[a.recipient,a.amount])
const records=(id,r,at='10',extra={})=>({id,kind:'record',source,method,result:r,resultHash:digest(r),at,...extra})
const pos=(at,index='0')=>({at:String(at),index})
const grouped=(id='g',from=A,to=B)=>({...table(id,[{address:from,representative:to}],'groups'),method})
const bookOf=(plans,stock={},extra={})=>({janus,id:'ledger',source,inventory:[{chain:'1',unit,capacity:'50',committed:'0',...stock}],evidence:[],plans,...extra})
const state={chain:NC,height:'1',root:Z,at:'finalized',rules:'rules'}
const snap={chain:'1',hash:'0x'+D,number:'2'}
const currency={kind:'native',decimals:'6'}
const balance=(id,value,other={})=>({id,kind:'balances',snapshot:snap,asset:currency,source,rows:[{address:A,value}],...other})
const manyOrder=(inp,op)=>{
  const take=(from)=>({id:'first',op:'take',from,count:'1'})
  return short(planOf(inp,[op,take(op.id),grant('first')]))[0][0]
}
try {
  const initial=file(base),result=exec('plan',initial)
  eq(result,{janus,chain:'1',planHash:digest(base),allocations:[A,B,C].map(recipient=>({phase:'p',recipient,amount:'1'})),grants:[{id:'give',awarded:'3',unused:'17'}]})
  eq(canonical(parse(Buffer.from('{"\\uE000":"x","𐀀":["α","\\n"]}'))),'{"𐀀":["α","\\n"],"":"x"}')
  eq(digest({b:'z',a:false}),sha('{"a":false,"b":"z"}'))
  const pub=file(result),bad=file('not-json'),absent=path.join(dir,'absent')
  for(const s of ['{"id":"","\\u0069d":"x"}','"\\uDFFF"','{} garbage','{"x":1,}','[3,]',Buffer.from([0xc1,0xc1]),'\ufeff{}']) err(s,'JSON')
  for(const o of ['null','true','[]','0','{}',{...base,inputs:[]},{...base,chain:'01'},
    {...base,surprise:[]},{...base,inputs:[table('a',[A.toUpperCase()])]},
    {...base,budget:big},{...base,perRecipient:null},{...base,decision:{at:'10'}}]) err(o,'SCHEMA')
  err({...base,janus:'1',x:true},'VERSION')
  err({...base,steps:[grant('missing'),grant('in')]},'ID')
  err({...base,inputs:[table('in',[A,A])],steps:[grant('missing')]},'REF')
  err({...base,inputs:[table('in',[A,A])]},'DUPLICATE')
  err({...base,inputs:[{...base.inputs[0],snapshot:{...snap,chain:'2'},mapping:[]}]},'MAP')
  err({...base,delivery:[]},'DELIVERY')
  err({...base,inputs:[...base.inputs,grouped('g',A,A)]},'GROUP')
  err({...base,steps:[grant('in',{cap:'2'})],budget:'0'},'CAP')
  err({...base,budget:'2',perRecipient:'0'},'BUDGET')
  err({...base,perRecipient:'0'},'LIMIT')
  err({...base,steps:[grant('in',{amount:MAX,cap:'0'})]},'OVERFLOW')
  err({...base,inputs:[...base.inputs,scores('s',[1,MAX]),grouped()],groups:'g'},'OVERFLOW')
  eq(short({...base,inputs:[table('in',[C,B,A]),grouped()],groups:'g'}),[[B,'1'],[C,'1']])
  const numeric=scores('s',[1,2,4]),draw={op:'draw',id:'pick',from:'s',seed:Z,count:'3'}
  eq(manyOrder([numeric],draw),C)
  eq(manyOrder([numeric],{...draw,weights:'s'}),C)
  eq(manyOrder([scores('s',[1n<<254n,1,1n<<255n])],{...draw,weights:'s'}),A)
  const rank={op:'rank',id:'rk',from:'s',tieSeed:D,by:[{input:'s',direction:'desc'}]}
  const hashOrder=[A,B,C].sort((a,b)=>sha('janus:2:tie:'+D+':rk:'+a)<sha('janus:2:tie:'+D+':rk:'+b)?-1:1)
  eq(manyOrder([scores('s',[1,1,1])],rank),hashOrder[0])
  const select=(s,change={})=>planOf([s],[{...draw,weights:'s',count:'0'},grant('pick')],change)
  err(select(scores('s',[MAX,1])),'OVERFLOW')
  err(select(scores('s',[MAX,1,0])),'WEIGHT')
  const calc=(fn,args,from='s')=>({op:'calc',id:'n',from,fn,args})
  const percent=calc('percentile',[{input:'s'}])
  eq(short(planOf([scores('s',[2,2,3])],[percent,pay('n')])),[[A,'2500'],[B,'2500'],[C,'10000']])
  const c=n=>({constant:String(n)})
  const arithmetic=(fn,args)=>planOf([numeric],[calc(fn,args),pay('n')])
  eq(short(arithmetic('sqrt',[c(MAX)]))[0][1],String((1n<<128n)-1n))
  eq(short(arithmetic('clamp',[{input:'s'},c(2),c(3)])),[[A,'2'],[B,'2'],[C,'3']])
  const div=calc('div',[c(-1),c(2)])
  eq(short(planOf([numeric],[div,{...calc('sub',[c(0),{input:'n'}]),id:'neg'},pay('neg')]))[0][1],'1')
  err(arithmetic('sqrt',[c(-1)]),'DOMAIN')
  err(arithmetic('mul',[c(MAX),{input:'s'}]),'OVERFLOW')
  err(planOf([numeric,scores('q',[0])],[calc('div',[c(1),{input:'q'}]),grant('n')]),'MISSING')
  eq(short(planOf([table('s',[])],[calc('sqrt',[c(-1)]),grant('n')])),[])
  const mix=planOf([table('a',[A,B]),table('b',[B,C]),table('c',[A,B])],
    [{op:'match',id:'m',groups:['a','b','c'].map(input=>({input,seats:'1'}))},grant('m')])
  eq(ok(mix).matches[0].rows,[{group:'a',recipient:A},{group:'b',recipient:C},{group:'c',recipient:B}])
  const ops=planOf(mix.inputs,[
    {id:'both',op:'union',sources:['b','a']},{id:'single',op:'intersect',sources:['a','b']},
    {id:'rest',op:'exclude',from:'both',remove:['single']},{id:'width',op:'breadth',sources:['rest','b']},pay('width')])
  eq(short(ops),[[A,'1'],[B,'1'],[C,'2']])
  eq(short(planOf([numeric],[pay('s',{cap:'4',rounds:true})])),[[A,'1'],[B,'2'],[C,'1']])
  eq(short({...base,budget:MAX,steps:[grant('in',{amount:MAX,rounds:true,cap:MAX})]}).map(a=>a[1]),Array(3).fill(String(BigInt(MAX)/3n)))
  const split={id:'split',op:'split',from:'s',weights:'s',cap:'100',phase:'pool'}
  eq(short(planOf([scores('s',[10,1,1])],[split],{unit:currency,budget:'100',perRecipient:'50'})),[[A,'50'],[B,'25'],[C,'25']])
  const accounts=planOf([numeric],[grant('s',{id:'first'}),{id:'room',op:'account',metric:'room',from:'s'},pay('room')],{perRecipient:'3'})
  eq(short(accounts),[[A,'3'],[B,'3'],[C,'3']])
  const hold={id:'art',kind:'holdings',source,snapshot:snap,asset:{kind:'erc1155',contract:X},
    rows:[{address:A,tokenId:'1',quantity:'3'},{address:B,tokenId:'1',quantity:'1'},{address:B,tokenId:'2',quantity:'4'}]}
  const measure={id:'m',op:'measure',from:'art',metric:'sets',tokenIds:['1','2']}
  eq(short(planOf([hold,grouped()],[measure,pay('m')],{groups:'g'})),[[B,'4']])
  const port={id:'port',op:'portfolio',sources:['x','y'],policy:'same'}
  const bal1=balance('x','20'),bal2=balance('y','10',{asset:{kind:'erc20',contract:X,decimals:'4'}})
  eq(short(planOf([bal1,bal2],[port,pay('port')])),[[A,'1020']])
  err(planOf([bal1,balance('y','20')],[port,pay('port')]),'PORTFOLIO')
  err(planOf([bal1,balance('y','21')],[port,pay('port')]),'BINDING')
  err(planOf([bal1,balance('y','20',{asset:{...currency,decimals:'7'},snapshot:{...snap,number:'3'}})],[port,pay('port')]),'BINDING')
  const timed=balance('y','20',{snapshot:{...snap,blockTime:'4'}})
  err(planOf([timed],[grant('y')],{decision:pos(3)}),'SCHEMA')
  const nativeCoin={id:'x',kind:'coin6529',assetId:Z,decimals:'6',source,method,state,
    rows:[{address:A,value:'80'},{address:B,value:'20'}],mapping:[{address:A,recipient:P},{address:B,recipient:P}]}
  const coinUnit={kind:'coin6529',assetId:Z,decimals:'6'}
  const nativePlan=planOf([nativeCoin],[pay('x')],{unit:coinUnit,budget:'100',chain:NC})
  eq(short(nativePlan),[[P,'100']])
  eq(short({...nativePlan,inputs:[{...nativeCoin,walletMin:'21'}]}),[[P,'80']])
  err({...nativePlan,unit:{...coinUnit,decimals:'7'}},'BINDING')
  err({...nativePlan,inputs:[nativeCoin,{...nativeCoin,id:'y',rows:[{address:A,value:'3'}],mapping:[{address:A,recipient:P}]}]},'BINDING')
  const metric={kind:'metric6529',id:'m',metric:'rep',source,method,state,rows:[{address:P,value:'-10'},{address:Q,value:'5'}]}
  const mp=planOf([metric],[{id:'t',op:'filter',from:'m',input:'m',min:'-10',max:'0'},grant('t')],{chain:NC})
  eq(short(mp),[[P,'1']])
  err({...mp,inputs:[metric,grouped('g',P,Q)],groups:'g'},'GROUP')
  const nft={kind:'nft6529',id:'art',workId:F,classIndex:'255',source,method,state,mapping:nativeCoin.mapping,
    rows:[{address:A,quantity:'1',serial:'1'},{address:B,quantity:'1',serial:'2'}]}
  eq(short(planOf([nft],[measure,pay('m')],{chain:NC})),[[P,'1']])
  const cal={id:'cal',kind:'bindings',source,method,evidence:Z,start:'0',end:'100',network:'1',
    rows:[{address:A,openingSubject:P,changes:[{...pos(40),subject:Q},{...pos(85),subject:'unbound'}]}]}
  const h={id:'h',kind:'history',source,method,start:'0',end:'100',bindings:'cal',
    rows:[{address:A,opening:'100',changes:[]}]}
  const time={id:'t',op:'time',history:'h',metric:'average'}
  const window=planOf([h,cal],[time,pay('t')],{chain:NC})
  eq(short(window),[[P,'40'],[Q,'45']])
  err({...window,inputs:[h,{...cal,start:'1'}]},'TIMELINE')
  const dip={...h,rows:[{address:A,opening:'100',changes:[{...pos(30),value:'0'},{...pos(30,'1'),value:'5'}]}]}
  const always={...cal,rows:[{address:A,openingSubject:P,changes:[]}]}
  eq(short({...window,inputs:[dip,always],steps:[{...time,metric:'continuous',threshold:'1'},pay('t')]}),[[P,'70']])
  const history={...h,asset:{kind:'erc721',contract:X,tokenId:'10'},network:'1',rows:[{address:A,opening:'1',changes:[]}]}
  delete history.bindings
  const dual={...history,id:'h2',rows:[{address:B,opening:'1',changes:[]}]}
  err(planOf([history,dual],[time,pay('t')]),'BINDING')
  const transfer=e=>({...e,rows:[{address:A,opening:'1',changes:[{...pos(60),value:'0'}]},
    {address:B,opening:'0',changes:[{...pos(60),value:'1'}]}]})
  eq(short(planOf([transfer(history)],[time,pay('t')])),[])

  const parent=planOf([table('in',[A,B])],[{op:'take',id:'only',count:'1',from:'in'},grant('only')],{decision:decision(10,'0','in')})
  const prev=ok(parent),ref=records('prev',prev)
  const child=planOf([table('in',[A,B,C]),ref],[{op:'participation',id:'loss',records:['prev'],from:'in',metric:'losses'},pay('loss')],{id:'later',decision:pos(12)})
  eq(short(child),[[B,'1']])
  err({...child,inputs:[...child.inputs,{...ref,id:'again',at:'11'}]},'RECORD')
  err({...child,inputs:[...child.inputs,{...ref,id:'again',historicalGroups:'g'},grouped()]},'RECORD')
  err({...child,decision:pos(10)},'SCHEMA')
  const reassigned={...child,inputs:[...child.inputs,grouped('g',B,A)],successor:'g'}
  eq(short(reassigned),[])
  const fparent=file(parent),fchild=file(child),fchildResult=file(ok(child))
  const link=exec('verify',fchild,fchildResult,'--links',fparent,fparent,bad)
  eq([link.ok,link.parents,link.unused,link.ancestry,link.status,link.entry,link.sources.length],[true,1,2,'verified','matched','committed',3])
  eq(link.uncheckedUnits,['prev'])
  eq(exec('verify',file(reassigned),'--links',fparent).successorSources,[B])
  const incomplete=exec('verify',fchild,'--links',absent)
  eq([incomplete.status,incomplete.failedLink.reason,incomplete.ancestry,incomplete.sources.length],['unavailable','missing','incomplete',2])
  const wrong={...child,inputs:[child.inputs[0],{...ref,expectedUnit:currency}]}
  eq(exec('verify',file(wrong),'--links',fparent).failedLink.reason,'unit')
  const timedParent=planOf([timed],[grant('y')])
  const datedChild=planOf([records('prev',ok(timedParent),'3')],[grant('prev')])
  const inconsistent=exec('verify',file(datedChild),'--links',file(timedParent))
  eq([inconsistent.status,inconsistent.error,inconsistent.ancestry],['inconsistent','E_RECORD','incomplete'])
  const boundParent=planOf([timed],[grant('y')],{decision:pos(10)})
  const boundChild=planOf([records('prev',ok(boundParent))],[grant('prev')],{decision:pos(20)})
  const missingTime=planOf([bal1],[grant('x')],{decision:pos(3)})
  const conflict=bookOf([boundParent,missingTime])
  eq(exec('book',file(conflict)),{error:'E_BINDING'})
  const graphConflict=planOf([records('first',ok(boundParent)),records('second',ok(missingTime),'3')],[grant('first')])
  const badGraph=exec('verify',file(graphConflict),'--links',file(boundParent),file(missingTime))
  eq([badGraph.error,badGraph.status,badGraph.parents,badGraph.sources.length],['E_BINDING','inconsistent',2,4])
  eq(exec('verify',file(boundChild),'--links',file(boundParent)).status,'linked')
  eq(exec('verify',initial,pub,'--plan-hash',digest(base),'--result-hash',digest(result)).status,'matched')
  eq(exec('verify',initial,'--result-hash','bad','--links').status,'integrity')
  const rejected=exec('verify',bad,file({error:'E_JSON'}))
  eq([rejected.status,rejected.comparison,rejected.error],['rejected','matched','E_JSON'])
  eq(exec('verify',bad,pub,'--plan-hash',Z).status,'integrity')
  const noHash=exec('verify',initial,file({x:null}))
  eq([noHash.status,'suppliedHash' in noHash],['disagreement',false])
  eq(exec('verify',bad,bad).error,'E_JSON')
  eq(exec('verify',fchild,bad).ancestry,'unchecked')
  eq(exec('verify',fchild,absent).resultHash,digest(ok(child)))
  const usage={ok:false,status:'usage'}
  const scope={...usage,sources:[],authority:'unchecked',settlement:'unchecked'}
  const bookUsage={...scope,supplyEvidence:'unchecked',concurrentAcceptance:'unchecked'}
  const claimsUsage={...scope,authorization:'unchecked',fulfillment:'unchecked',concurrentAcceptance:'unchecked'}
  for(const args of [['plan',absent,'--links'],['replace',absent,'--plan-hash',Z],['bogus'],[]]) eq(run(args),usage)
  for(const args of [['verify',initial],['verify',absent,pub,'--foo'],['verify',absent,pub,'--book-hash',Z],
    ['verify',initial,'--links','--plan-hash',Z],['verify',initial,pub,'--result-hash',D,'--result-hash',D]])
    eq(run(args),scope)
  eq(exec('verify-claims',absent,absent,absent,'--links'),claimsUsage)
  eq(exec('verify-claims'),claimsUsage)
  eq(exec('verify-book',absent,absent,'--plan-hash',Z),bookUsage)
  eq(exec('verify-book',absent,null),bookUsage)
  eq(exec('verify-book'),bookUsage)
  const csvText='"address","value"\r\n'+A1+',4\n"'+A2+'","8"\r\n',csvPath=file(csvText)
  const csvDoc=exec('csv','scores',EC,csvPath)
  eq(csvDoc,{evidence:sha(csvText),rows:[{address:A1,value:'4'},{address:A2,value:'8'}]})
  eq(exec('csv','bad','0',absent),{error:'E_CSV'})
  eq(exec('csv','list','1',file('address\n'+A+'\n'+A)),{error:'E_DUPLICATE'})
  eq(exec('csv','list','1',file('address\n'+A+'\n'+A+'\n!')),{error:'E_CSV'})
  const csvInput={kind:'scores',id:'csv',source,method,rows:csvDoc.rows,snapshot:{kind:'csv',chain:EC,at:'1',evidence:csvDoc.evidence}}
  const right={kind:'right',id:'tickets'}
  const festival=planOf([csvInput],[grant('csv',{amount:'2'})],{chain:EC,unit:right,budget:'4',decision:decision(3,'0','csv'),
    claim:{chain:'1',opens:'4',until:'9',method}})
  const ffest=file(festival),tickets=ok(festival)
  eq(exec('check-csv',ffest,'csv',csvPath),{...csvDoc,planHash:tickets.planHash,id:'csv'})
  eq(exec('check-csv',ffest,'csv',file(csvText.replaceAll('\r',''))),{error:'E_EVIDENCE'})
  eq(exec('check-csv',ffest,'bad',absent),{error:'E_REF'})
  const empty={janus,planHash:tickets.planHash,resultHash:digest(tickets),claims:[]}
  const claim={phase:'p',subject:A1,address:A,at:'4',evidence:D}
  const journal={...empty,claims:[claim]},journalFile=file(journal)
  const receipt=exec('claims',ffest,journalFile)
  eq(receipt,{janus,planHash:tickets.planHash,resultHash:digest(tickets),journalHash:digest(journal),
    routes:[{...claim,amount:'2'}],unclaimed:tickets.allocations.slice(1)})
  eq(exec('claims',ffest,file({...journal,claims:[claim,claim]})),{error:'E_DUPLICATE'})
  eq(exec('claims',ffest,file({...journal,claims:[{...claim,at:'9'}]})),{error:'E_CLAIM'})
  eq(exec('extend-claims',ffest,file(empty),journalFile),receipt)
  eq(exec('extend-claims',ffest,journalFile,journalFile),{error:'E_PREFIX'})
  const vf=exec('verify-claims',ffest,journalFile,file(receipt),'--journal-hash',digest(journal),'--receipt-hash',digest(receipt))
  eq([vf.status,vf.authorization,vf.fulfillment,vf.receiptHash],['matched','unchecked','unchecked',digest(receipt)])
  const vfFail=exec('verify-claims',ffest,absent,absent,'--result-hash',Z)
  eq([vfFail.status,vfFail.resultHash],['integrity',digest(tickets)])
  const book1=bookOf([parent]),book2=bookOf([parent,child])
  const fb1=file(book1),fb2=file(book2),receipt2=exec('book',fb2)
  eq(receipt2.balances[0],{...book2.inventory[0],awarded:'2',remaining:'48'})
  eq(exec('extend',fb1,fb2),receipt2)
  eq(exec('extend',fb1,fb1),{error:'E_PREFIX'})
  eq(exec('book',file(bookOf([child]))),{error:'E_LINK'})
  eq(exec('book',file(bookOf([parent,parent]))),{error:'E_DUPLICATE'})
  eq(exec('book',file(bookOf([parent],{capacity:'0'}))),{error:'E_INVENTORY'})
  eq(exec('book',file(bookOf([parent],{capacity:big}))),{error:'E_STOCK'})
  eq(exec('book',file(bookOf([parent],{unit:{...currency,decimals:'256'}}))),{error:'E_SCHEMA'})
  eq(exec('book',file(bookOf([{...parent,budget:big}]))),{error:'E_PLAN'})
  eq(exec('book',file(bookOf([child],{committed:'1'},{evidence:[parent]}))),{error:'E_COMMITTED'})
  const openBook=bookOf([child],{committed:'2'},{opening:pos(11),evidence:[parent]})
  const fo=file(openBook),openReceipt=exec('book',fo)
  const vbook=exec('verify-book',fo,file(openReceipt))
  eq(vbook.openingEvidence,[{unit,chain:'1',committed:'2',attributed:'1',unattributed:'1'}])
  eq([vbook.status,vbook.entry,vbook.receiptHash,vbook.sources.length],['matched','committed',digest(openReceipt),3])
  const festBook=bookOf([festival],{chain:EC,unit:right})
  const prior=file(festBook)
  const carry={...festival,id:'carry',decision:pos(10)}
  delete carry.claim
  const replacement=bookOf([carry],{chain:EC,unit:right,committed:'4'},{opening:pos(8),supersedes:digest(festBook),closing:[digest(journal)],evidence:[festival]})
  const newFile=file(replacement)
  eq(exec('replace',prior,newFile),{error:'E_CLOSING'})
  eq(exec('replace',prior,newFile,absent),{error:'E_CLOSING'})
  const rep=exec('replace',prior,newFile,journalFile)
  eq([rep.status,rep.lineage,rep.reserves,rep.awards.map(r=>r.routed)],['reconciled',true,true,[true,false]])
  const release={planHash:tickets.planHash,phase:'p',recipient:A2,amount:'1',evidence:F}
  const changed={...replacement,releases:[release]}
  const reduced=exec('replace',prior,file(changed),journalFile)
  eq([reduced.status,reduced.awards[1].state,reduced.awards[1].carried],['reconciled','released','1'])
  const dispute=exec('replace',prior,file({...changed,releases:[{...release,recipient:A1}]}),journalFile)
  eq([dispute.status,dispute.awards[0].state],['disagreement','routedConflict'])
  const missing=exec('replace',prior,file({...replacement,evidence:[]}),journalFile)
  eq([missing.lineage,missing.awards[0].carried,missing.awards[0].state],[false,'0','missing'])
  const huge=planOf([table('in',Array.from({length:10000},(_,i)=>'0x'+(10000-i).toString(16).padStart(40,'0')),'set')],[grant('in',{cap:'10000'})])
  eq(ok(huge).allocations.length,10000)
  // Compare direct, small-state algorithms to the tree sampler and bounded rounds.
  for(let i=0;i<36;i++) {
    const keys=[A,B,C]
    const want=[(i*7+2)%11,(i*5+1)%9,(i*3)%5],budget=i%14,ceiling=i%6
    const model=[0,0,0]
    let left=budget
    for(let pass=0;pass<11;pass++) for(let j=0;j<3;j++) {
      if(left&&want[j]>model[j]&&model[j]<ceiling) {model[j]++;left--}
    }
    const p=planOf([scores('s',want)],[pay('s',{cap:'20',rounds:true})],{budget:String(budget),perRecipient:String(ceiling)})
    eq(short(p),keys.flatMap((a,j)=>model[j]?[[a,String(model[j])]]:[]))
    const weights=want.map(v=>1+v)
    const seed=sha(String(i))
    const remaining=keys.map((a,j)=>[a,weights[j]]),sample=[]
    for(let n=0;remaining.length;n++) {
      const sum=BigInt(remaining.reduce((sum,row)=>sum+row[1],0))
      const x=BigInt('0x'+sha('janus:2:draw:'+seed+':pick:'+n))
      if(x>=2n**256n/sum*sum) continue
      let t=Number(x%sum)
      const j=remaining.findIndex(row=>(t-=row[1])<0)
      sample.push(remaining.splice(j,1)[0][0])
    }
    const samplePlan=planOf([scores('s',weights)],[{...draw,seed,weights:'s'},pay('s',{id:'round',cap:'0',rounds:true}),
      grant('pick',{rounds:true,cap:'2'})])
    eq(short(samplePlan),sample.slice(0,2).sort().map(a=>[a,'1']))
  }
  const oversize=file('['.repeat(260)+'true'+']'.repeat(260))
  eq(exec('plan',oversize),{ok:false,status:'limit'})
  eq(exec('verify',fchild,'--links',oversize,fparent).status,'linked')
  const partial=exec('verify',fchild,'--links',oversize)
  eq([partial.status,'failedLink' in partial,partial.ancestry],['limit',false,'incomplete'])
  const lateLimit=exec('verify',fchild,oversize)
  eq([lateLimit.status,lateLimit.resultHash,lateLimit.ancestry],['limit',digest(ok(child)),'unchecked'])
  err({...base,inputs:[{...base.inputs[0],state:{chain:false},mapping:[{address:A,recipient:A}]}]},'SCHEMA')
  err({...base,inputs:[{...base.inputs[0],mapping:[]}]},'SCHEMA')
  err({...base,inputs:[{...base.inputs[0],snapshot:{...snap,chain:'2'},mapping:[{address:A,recipient:A},{address:A,recipient:B}]}]},'DUPLICATE')
  eq(exec('verify',initial,'--links').entry,'none')
  eq(exec('verify',initial,'--links').undated,true)
  eq(exec('verify',ffest,'--links').winnersOnly,true)
  eq(exec('verify',file({...child,inputs:[...child.inputs,grouped()],groups:'g'}),'--links',fparent).unmergedSubjects,[A])
  const shared=bookOf([parent,{...parent,id:'variant'}])
  const sharedPath=file(shared),sharedVerify=exec('verify-book',sharedPath,file(exec('book',sharedPath)))
  eq(sharedVerify.sharedPositions,[{at:'10',index:'0',planHashes:shared.plans.map(digest).sort()}])
  const revision={...changed,supersedes:digest(changed),opening:pos(11),evidence:[festival,carry],plans:[{...carry,id:'third',decision:pos(12)}],
    inventory:[{...changed.inventory[0],committed:'8'}]}
  const revisionOld=file(changed)
  const revised=exec('replace',revisionOld,file(revision),journalFile)
  eq([revised.status,revised.awards.length,revised.awards[1].before],['reconciled',4,'1'])
  const revisedBad=exec('replace',revisionOld,file({...revision,releases:[{...release,amount:'2'}]}),journalFile)
  eq([revisedBad.status,revisedBad.awards[1].state],['disagreement','revisionConflict'])
  const moved={...revision,closing:[digest(empty)]}
  eq(exec('replace',revisionOld,file(moved),file(empty)),{error:'E_CLOSING'})
  eq(exec('replace',fb1,fb2),{error:'E_REPLACE'})
  const incorrect={...prev,allocations:prev.allocations.map(item=>({...item,recipient:B}))}
  const forgery={...child,inputs:[child.inputs[0],records('prev',incorrect)]}
  eq(exec('verify',file(forgery),'--links',fparent).failedLink.reason,'result')
  const badSource={...parent,id:'!'}
  const rejectedLink={...child,inputs:[child.inputs[0],records('prev',{...prev,planHash:digest(badSource)})]}
  eq(exec('verify',file(rejectedLink),'--links',file(badSource)).failedLink.reason,'rejected')
  const noDelivery={...base,inputs:[...base.inputs,table('empty',[])],decision:decision(1,'0','empty')}
  err(noDelivery,'RECORD')
  err({...noDelivery,delivery:[]},'DELIVERY')
  const delivered={...parent,delivery:[{subject:A,wallet:X},{subject:B,wallet:X}]}
  eq(ok(delivered).deliveries,[{subject:A,wallet:X}])
  const malformedEmbedded={...prev,matches:[{id:'match',rows:[{group:'g',recipient:P}]}]}
  err(planOf([records('r',malformedEmbedded)],[grant('r')]),'RECORD')
  err(planOf([records('r',{...prev,janus:'2.0'})],[grant('r')]),'SCHEMA')
  const bothBound={...cal,rows:[...cal.rows,{address:B,openingSubject:Q,changes:[]}]}
  const dated=planOf([bothBound,{...ref,bindings:'cal',index:'0'}],[grant('prev')],{chain:NC})
  eq(short(dated),[[P,'1']])
  err({...dated,inputs:[cal,dated.inputs[1]]},'TIMELINE')
  const exchange={...bothBound,rows:[{address:A,openingSubject:P,changes:[{...pos(20),subject:Q}]},
    {address:B,openingSubject:Q,changes:[{...pos(20),subject:P}]}]}
  const mirrored={...h,rows:[...h.rows,{address:B,opening:'100',changes:[]}]}
  eq(short(planOf([exchange,mirrored],[{...time,metric:'min'},pay('t')],{chain:NC})),[[P,'100'],[Q,'100']])
  const td={...metric,metric:'tdh',tdhDay:'none',rows:[]}
  err(planOf([td,{...td,id:'l',metric:'level',tdhDay:'0'}],[grant('m')],{chain:NC}),'BINDING')
  err({...nativePlan,inputs:[nativeCoin,{...nativeCoin,id:'alt',mapping:nativeCoin.mapping.map(row=>({...row,recipient:Q}))}]},'BINDING')
  err({...nativePlan,inputs:[{...nativeCoin,rows:[{address:A,value:String(1n<<128n)}]}]},'SCHEMA')
  err({...festival,inputs:[csvInput,{...csvInput,id:'extra',rows:csvInput.rows.slice().reverse()}]},'BINDING')
  eq(exec('verify-claims',ffest,bad,file({error:'E_JSON'})).status,'rejected')
  eq(exec('verify-claims',ffest,bad,absent,'--journal-hash',D).status,'integrity')
  eq(exec('verify',bad,bad,'--result-hash',Z).status,'integrity')
  eq(exec('verify',initial,'bad\0file').status,'unavailable')
  eq(exec('verify',fchild,fchildResult,'--links','bad\0file',fparent).unused,1)
  eq(exec('verify',initial,file('{"a":null}'),'--result-hash',Z).status,'integrity')
  eq(exec('verify',fchild,file({error:'mismatch'})).suppliedHash,digest({error:'mismatch'}))
  const paths=[]
  let curr=planOf([table('in',[A])],[grant('in')],{decision:pos(1)})
  for(let i=1;i<=100;i++) {
    const r=ok(curr)
    paths.push(file(curr))
    curr=planOf([records('prior',r,String(i))],[grant('prior')],{id:'depth-'+i,decision:pos(i+1)})
  }
  const deep=exec('verify',file(curr),'--links',...paths)
  eq([deep.parents,deep.sources.length,deep.entry,deep.ancestry],[100,101,'uncommitted','verified'])
  const batch=cp.spawnSync(process.execPath,['reader.cjs','batch'],{input:['bad line','["verify"]','["verify-claims"]','["verify-book"]',JSON.stringify(['plan',bad]),JSON.stringify(['plan',initial])].join('\n'),encoding:'utf8'})
  eq(batch.status,0)
  eq(batch.stdout.trim().split('\n').map(x=>JSON.parse(x)),[usage,scope,claimsUsage,bookUsage,{error:'E_JSON'},result])
  const single=cp.spawnSync(process.execPath,['reader.cjs','plan',bad],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
  eq(single.status,1)
  const invalid=cp.spawnSync(process.execPath,['reader.cjs','verify-book'],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
  eq(invalid.status,1)
  eq(JSON.parse(invalid.stdout),bookUsage)
  console.log(count+' assertions passed, including 10,000 distinct accounts and 100 parents.')
} finally {
  for(const f of files) fs.unlinkSync(f)
  fs.rmdirSync(dir)
}
