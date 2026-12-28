'use strict'
const reader=require('./reader.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const dir=path.join(__dirname,'cases')
fs.mkdirSync(dir,{recursive:true})
function canon(o){
  if(Array.isArray(o))return o.map(canon)
  return o&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,canon(o[k])])):o
}
const sha=x=>crypto.createHash('sha256').update(x).digest('hex'),digest=x=>sha(JSON.stringify(canon(x)))
function raw(s,ext='json'){
  const file=path.join(dir,sha(s)+'.'+ext)
  fs.writeFileSync(file,s)
  return file
}
const doc=x=>raw(JSON.stringify(x)),missing=path.join(dir,'absent.json')
let calls=0
const run=(...args)=>{calls++;return reader.command(args)}
const eq=assert.deepStrictEqual
const err=(expected,...args)=>eq(run(...args),{error:'E_'+expected})
const janus='2.0-wd19',U=2n**256n-1n,hex=n=>BigInt(n).toString(16).padStart(64,'0')
const w=n=>'0x'+hex(n).slice(-40),[A,B,C,D,E]=[1,2,3,4,5].map(w)
const P=hex(1),Q=hex(2),N='6529:'+hex(23),X='external:'+hex(42),X1='x:'+hex(1),X2='x:'+hex(2)
const spot={kind:'spot',id:'pass'},cash={kind:'native',decimals:'2'},supply={kind:'right',id:'meal'}
const dec=(at,population,index=0)=>({at:String(at),index:String(index),...(population?{population}:{})})
const table=(id,kind,rows,extra)=>({kind,source:'s',id,rows,method:'m',...extra})
const list=(rows,id='q')=>table(id,'list',rows)
const scores=(tuples,id='scores')=>table(id,'scores',tuples.map(([address,v])=>({address,value:String(v)})))
const grant=(from='q',extra={},id='award')=>({id,op:'grant',from,phase:'a',cap:'99',amount:'1',...extra})
const variable=(from,quantities,extra)=>grant(from,{amount:undefined,quantities,...extra})
const step=(id,op,from,extra)=>({id,op,from,...extra})
const plan=(inputs=[list([C,A,B])],steps=[grant()],extra={})=>({janus,id:'round',chain:'1',unit:spot,inputs,steps,...extra})
const evaluate=p=>run('plan',doc(p))
function good(p){
  const r=evaluate(p)
  eq(r.planHash,digest(p),JSON.stringify(r.error??r.status))
  return r
}
function amounts(p,expect){
  const r=good(p)
  eq(r.allocations.map(a=>[a.recipient,a.amount]),expect.map(([a,v])=>[a,String(v)]))
  return r
}
const bad=(p,code='SCHEMA')=>err(code,'plan',doc(p))
const base=plan(),simple=amounts(base,[[A,1],[B,1],[C,1]])
eq(simple.grants,[{id:'award',awarded:'3',unused:'96'}])
for(const s of ['{}{}','{"x":1,"\\u0078":2}','{"x":"\\udfff"}','\ufeff{}','[1,]','"\\q"',Buffer.from([0xed,0xa0,0x80])])err('JSON','plan',raw(s))
for(let depth of [127,128,129])err(depth<=128?'SCHEMA':'JSON','plan',raw('['.repeat(depth)+'0'+']'.repeat(depth)))
err('VERSION','plan',raw('{"janus":null}'))
for(let x of [null,true,1,'bad',{},[],{...base,id:'Upper'},{...base,delivery:null},{...base,chain:'0'}, {...base,unit:{...cash,decimals:'256'},budget:'1'}])bad(x)
for(let v of ['0','-0','+10','01','','1 ','1\n','1e5',1,null,true,String(U+1n)])bad(plan(undefined,[grant('q',{amount:v})]))
bad({...base,inputs:[list([A,A]),list([])]},'ID')
bad(plan([list([A,A])],[grant('later')]),'REF')
bad(plan([list([A,A])]),'DUPLICATE')
bad(plan([list([A]),table('g','groups',[{address:A,representative:A}])]),'GROUP')
bad(plan(undefined,[grant()],{delivery:[],decision:dec(3,'award')}),'DELIVERY')
bad(plan(undefined,[step('none','take','q',{count:'0'}),grant()],{decision:dec(0,'none')}),'RECORD')
const delivery=[A,B,C,D].map(subject=>({subject,wallet:E})).reverse()
eq(good({...base,delivery}).deliveries.map(x=>x.subject),[A,B,C])
const score=scores([[A,6],[B,6],[C,3]]),queue=list([C,B,A]),sq=[queue,score]
const calc=(fn,args,from='q',id='calc')=>step(id,'calc',from,{fn,args:args.map(x=>typeof x==='object'?x:{constant:String(x)})})
const input={input:'scores'}
const arithmetic=(op,args)=>plan(sq,[calc(op,args),variable('calc','calc')])
amounts(arithmetic('sqrt',[input]),[[A,2],[B,2],[C,1]])
amounts(arithmetic('clamp',[input,4,5]),[[A,5],[B,5],[C,4]])
amounts(arithmetic('mul',[input,2]),[[A,12],[B,12],[C,6]])
amounts(arithmetic('min',[input,4]),[[A,4],[B,4],[C,3]])
amounts(arithmetic('max',[input,4]),[[A,6],[B,6],[C,4]])
amounts(plan(sq,[calc('div',[-1,2]),calc('sub',[1,{input:'calc'}],'q','diff'),variable('q','diff')]),[[A,2],[B,2],[C,2]])
amounts(plan(sq,[calc('percentile',[input]),variable('q','calc',{cap:'20000'})]),[[A,7500],[B,7500]])
amounts(plan([queue,scores([[A,1]])],[calc('add',[{...input,missing:'zero'},2]),variable('q','calc')]),[[A,3],[B,2],[C,2]])
bad(arithmetic('sqrt',[-1]),'DOMAIN')
bad(arithmetic('div',[1,0]),'DOMAIN')
bad(arithmetic('add',[U,1]),'OVERFLOW')
bad(arithmetic('sub',[1,3]),'DOMAIN')
bad({...arithmetic('div',[input,0]),inputs:[queue,scores([[C,1]])]},'MISSING')
bad(plan([queue,scores([[A,1]])],[step('pick','draw','q',{weights:'scores',seed:P,count:'0'}),grant()]),'MISSING')
const zero=scores([[A,0],[B,1],[C,2]])
bad(plan([queue,zero],[step('draw','draw','q',{seed:P,count:'0',weights:'scores'}),grant()]),'WEIGHT')
const split={id:'pay',op:'split',weights:'scores',from:'q',cap:'11',phase:'a'}
const fund={unit:cash,budget:'11'}
amounts(plan(sq,[split],fund),[[A,5],[B,4],[C,2]])
amounts(plan(sq,[split],{...fund,perRecipient:'4'}),[[A,4],[B,4],[C,3]])
bad(plan([queue,scores([[A,U],[B,1],[C,1]])],[{...split,cap:'0'}],fund),'OVERFLOW')
bad(plan(sq,[split],{...fund,budget:'10'}),'BUDGET')
bad(plan(undefined,[grant('q',{cap:'2'})],{budget:'1',perRecipient:'0'}),'CAP')
bad(plan(undefined,[grant()],{perRecipient:'0'}),'LIMIT')
bad(plan(undefined,[grant('q',{cap:'1',amount:String(U)})]),'OVERFLOW')
amounts(plan(sq,[variable('q','scores',{rounds:true,cap:'8'})]),[[A,2],[B,3],[C,3]])
const huge=grant('q',{rounds:true,amount:String(U),cap:String(U)})
amounts(plan([list([B,A])],[huge]),[[A,U/2n],[B,U/2n+1n]])
amounts(plan(sq,[grant(),step('rest','account','q',{metric:'room'}),variable('q','rest',{rounds:true,id:'more'})],{budget:'5',perRecipient:'2'}),[[A,1],[B,2],[C,2]])
amounts(plan(sq,[grant(),step('last','take','q',{remaining:true}),grant('last',{},'next')],{budget:'4'}),[[A,1],[B,1],[C,2]])
bad(plan(sq,[step('last','take','q',{remaining:true}),grant()]),'REF')
const lots=[list([A,B]),list([A],'a'),list([C,B],'b')]
const matching={id:'m',op:'match',groups:['q','a','b'].map(input=>({input,seats:'1'}))}
eq(good(plan(lots,[matching,grant('m')])).matches[0].rows.map(r=>r.recipient),[B,A,C])
const setop=(op,sources)=>({id:op,op,sources})
amounts(plan(lots,[setop('breadth',['q','a','b']),variable('breadth','breadth')]),[[A,2],[B,2],[C,1]])
amounts(plan(lots,[setop('union',['q','b']),setop('intersect',['union','b']),step('rest','exclude','intersect',{remove:['q']}),grant('rest')]),[[C,1]])
const draw=step('lottery','draw','q',{weights:'scores',count:'2',seed:Q})
const rank=step('order','rank','lottery',{tieSeed:P,by:[{input:'scores',direction:'asc'}]})
const seeded=plan(sq,[draw,rank,step('pick','take','order',{bps:'5000'}),grant('pick')],{decision:dec(8,'q')})
let pool=[A,B,C],weights=[6n,6n,3n],picked=[]
for(let i=0;i<2;i++){
  let target=BigInt('0x'+sha('janus:2:draw:'+Q+':lottery:'+i))%weights.reduce((x,y)=>x+y)
  let index=weights.findIndex(x=>(target-=x)<0n)
  picked.push(pool.splice(index,1)[0]);weights.splice(index,1)
}
const tie=a=>sha('janus:2:tie:'+P+':order:'+a)
amounts(seeded,[[picked.includes(C)?C:tie(A)<tie(B)?A:B,1]])
const commitment=digest({...seeded,steps:[{...draw,seed:hex(0)},{...rank,tieSeed:hex(0)},...seeded.steps.slice(2)]})
eq(run('check-seeds',doc(seeded),commitment,'8'),{janus,planHash:digest(seeded),commitment,steps:['lottery','order'],eventAt:'8'})
err('SEED','check-seeds',doc(seeded),commitment,'9')
err('SEED','check-seeds',doc(base),digest(base))

const snap={chain:'1',number:'4',hash:'0x'+P,blockTime:'12'}
const mapping=(...pairs)=>pairs.map(([address,recipient])=>({address,recipient}))
const group=table('g','groups',[{address:A,representative:C},{address:B,representative:C}])
const balances={...scores([[A,10],[B,30]],'fund'),kind:'balances',asset:cash,snapshot:snap}
const remote={...scores([[D,2]],'foreign'),kind:'balances',asset:{...cash,decimals:'1'},snapshot:{...snap,chain:'2'},mapping:mapping([D,C])}
const portfolio={...setop('portfolio',['fund','foreign']),policy:'pari'}
const combined=plan([group,balances,remote],[portfolio,variable('portfolio','portfolio')],{groups:'g'})
amounts(combined,[[C,60]])
amounts({...combined,inputs:[group,{...balances,walletMin:'11'},remote]},[[C,50]])
bad({...combined,inputs:[group,balances,{...remote,mapping:[]}]},'MAP')
bad({...combined,inputs:[group,balances,{...remote,mapping:undefined}]})
bad({...combined,decision:dec(11)})
bad({...combined,steps:[{...portfolio,sources:['fund','fund']},grant('fund')]},'DUPLICATE')
bad({...combined,inputs:[group,balances,{...balances,id:'foreign'}]},'PORTFOLIO')
bad({...combined,inputs:[group,balances,{...balances,id:'foreign',asset:{...cash,decimals:'3'}}]},'BINDING')
bad({...combined,inputs:[group,balances,remote,{...remote,mapping:mapping([D,A]),id:'other'}]},'BINDING')
bad(plan([group,scores([[A,U],[B,3]])],[grant('scores')],{groups:'g'}),'OVERFLOW')
const nft=table('hold','holdings',[[A,0,2],[B,1,4],[B,0,1]].map(([address,t,q])=>({address,tokenId:String(t),quantity:String(q)})),{asset:{kind:'erc1155',contract:D},snapshot:snap})
for(let [metric,n] of [['copies',7],['sets',3],['distinct',2]]){
  amounts(plan([group,nft],[step('m','measure','hold',{metric,tokenIds:['0','1']}),variable('m','m')],{groups:'g'}),[[C,n]])
}
const state={chain:N,height:String(2n**64n-1n),root:P,at:'finalized',rules:'rules'}
const coin={kind:'coin6529',assetId:hex(4),decimals:'3'}
const nativeCoin=table('coins','coin6529',[{address:A,value:'1'},{address:B,value:'5'}],{state,...coin,mapping:mapping([A,P],[B,P])})
const nativeMetric=table('metric','metric6529',[{address:P,value:'-2'},{address:Q,value:'1'}],{state,metric:'rep'})
const nativeNft=table('photos','nft6529',[{address:B,serial:'0',quantity:'4'}],{state,workId:P,classIndex:'255',mapping:mapping([B,P])})
const nativePlan=plan([nativeCoin,nativeMetric,nativeNft],[step('copies','measure','photos',{metric:'copies'}),calc('add',[{input:'metric'},{input:'copies'}],'coins'),variable('calc','calc')],{chain:N,unit:coin,budget:'50'})
amounts(nativePlan,[[P,2]])
bad({...nativePlan,unit:{...coin,decimals:'4'}},'BINDING')
bad({...nativePlan,inputs:[nativeCoin,nativeMetric,{...nativeNft,mapping:mapping([B,Q])}]},'BINDING')
bad({...nativePlan,budget:String(2n**128n)})
bad({...nativePlan,inputs:[...nativePlan.inputs,{...nativeMetric,id:'other',metric:'level',tdhDay:'none',rows:[]},{...nativeMetric,id:'third',metric:'tdh',tdhDay:'0',rows:[]}]},'BINDING')
bad({...nativePlan,inputs:[...nativePlan.inputs,{...nativeNft,id:'other',rows:[{address:B,quantity:'1',serial:'1'}]}]},'BINDING')
bad({...nativePlan,inputs:[...nativePlan.inputs,table('g','groups',[{address:Q,representative:P}])],groups:'g'},'GROUP')
const event=(at,index,extra)=>({at:String(at),index:String(index),...extra})
const interval={start:'0',end:'10',network:'1'}
const h=table('h','history',[{address:A,opening:'4',changes:[event(5,0,{value:'0'}),event(5,1,{value:'4'})]}],{...interval,asset:cash})
const timed=(inputs,metric,extra)=>plan(inputs,[{op:'time',id:'age',history:'h',metric,...(['duration','continuous'].includes(metric)?{threshold:'1'}:{})},variable('age','age')],extra)
for(let [m,count] of [['continuous',5],['duration',10],['max',4],['average',4],['min',0]])amounts(timed([h],m),count?[[A,count]]:[])
const cal=table('timeline','bindings',[{address:A,openingSubject:P,changes:[event(5,1,{subject:Q})]}],{...interval,evidence:P})
const dated={...h,bindings:'timeline'}
amounts(timed([dated,cal],'average',{chain:N}),[[P,2],[Q,2]])
bad(timed([dated,{...cal,rows:[]}],'duration',{chain:N}),'TIMELINE')
bad(timed([h,{...h,id:'other',rows:[{address:A,opening:'4',changes:[]}]}],'average'),'BINDING')
const token={kind:'erc721',contract:D,tokenId:'0'}
const owner=(address,opening,value,index)=>({address,opening,changes:[event(5,index,{value})]})
const transfer={...h,asset:token,rows:[owner(A,'1','0',0),owner(B,'0','1',0)]}
amounts(timed([transfer],'duration'),[[A,5],[B,5]])
bad(timed([{...transfer,rows:[owner(A,'1','0',1),owner(B,'0','1',0)]}],'duration'),'BINDING')
const sourceCsv='"address","value"'+'\r\n'+X1+',4\n'+X2+',"0"\n'
const file=raw(sourceCsv,'csv')
const csvInput={...scores([[X1,4],[X2,0]]),snapshot:{kind:'csv',chain:X,evidence:sha(sourceCsv),at:'8'}}
const claim={chain:'1',opens:'10',until:'21',method:'desk'}
const festival=plan([csvInput],[variable('scores','scores')],{chain:X,unit:supply,budget:'4',claim,decision:dec(9,'scores')})
const issued=amounts(festival,[[X1,4]])
eq(run('csv','scores',X,file),{evidence:sha(sourceCsv),rows:csvInput.rows})
eq(run('check-csv',doc(festival),'scores',file),{evidence:sha(sourceCsv),rows:csvInput.rows,planHash:digest(festival),id:'scores'})
err('EVIDENCE','check-csv',doc(festival),'scores',raw(sourceCsv.trimEnd(),'csv'))
err('CSV','csv','bad',X,missing)
err('CSV','csv','set','1',raw('address\n'+A+'\n'+A+'\n\n','csv'))
err('DUPLICATE','csv','set','1',raw('address\n'+A+'\n'+A,'csv'))
const j0={janus,claims:[],planHash:digest(festival),resultHash:digest(issued)}
const route={subject:X1,address:D,at:'10',phase:'a',evidence:P}
const j1={...j0,claims:[route]}
const routed=run('claims',doc(festival),doc(j1))
eq(routed,{janus,planHash:digest(festival),resultHash:digest(issued),journalHash:digest(j1),routes:[{...route,amount:'4'}],unclaimed:[]})
eq(run('extend-claims',doc(festival),doc(j0),doc(j1)),routed)
err('PREFIX','extend-claims',doc(festival),doc(j1),doc(j1))
err('CLAIM','claims',doc(festival),doc({...j1,claims:[{...route,at:'21'}]}))
err('DUPLICATE','claims',doc(festival),doc({...j1,claims:[route,route]}))
const checked=run('verify-claims',doc(festival),doc(j1),doc(routed),'--journal-hash',digest(j1),'--receipt-hash',digest(routed))
eq(checked.status,'matched')
eq(checked.authorization,'unchecked')
const noJournal=run('verify-claims',doc(festival),missing,missing,'--result-hash',Q)
eq(noJournal.resultHash,digest(issued));eq(noJournal.status,'integrity')

const stock={chain:X,unit:supply,capacity:'6',committed:'0'}
const book={janus,id:'events',source:'issuer',evidence:[],plans:[festival],inventory:[stock]}
const receipt=run('book',doc(book))
eq(receipt,{janus,bookHash:digest(book),entries:[{planHash:digest(festival),resultHash:digest(issued),awarded:'4'}],balances:[{...stock,awarded:'4',remaining:'2'}]})
const fresh=plan([list([X2])],[grant()],{chain:X,unit:supply,budget:'1',decision:dec(13)})
const extended={...book,plans:[festival,fresh]}
eq(run('extend',doc(book),doc(extended)).balances[0].remaining,'1')
err('PREFIX','extend',doc(book),doc(book))
err('INVENTORY','book',doc({...book,inventory:[{...stock,capacity:'3'}]}))
err('DUPLICATE','book',doc({...book,inventory:[stock,stock]}))
err('PLAN','book',doc({...book,plans:[{...festival,janus:'other'}]}))
err('STOCK','book',doc({...book,inventory:[{...stock,chain:N,unit:{...coin,decimals:'19'}}]}))
err('SCHEMA','book',doc({...book,inventory:[{...stock,chain:N,unit:{...coin,decimals:'256'}}]}))
err('LINK','book',doc({...book,evidence:[fresh]}))
const next={...book,id:'handover',supersedes:digest(book),closing:[digest(j0)],opening:dec(12),plans:[fresh],evidence:[festival],inventory:[{...stock,committed:'4'}]}
const release={planHash:digest(festival),phase:'a',recipient:X1,amount:'1',evidence:Q}
const reduced={...next,inventory:[{...stock,committed:'3'}],releases:[release]}
const later={...j1,claims:[{...route,at:'13'}]}
const handoff=b=>run('replace',doc(book),doc(b),doc(j0))
eq(handoff(next).status,'reconciled')
const report=handoff(reduced)
eq(report,{janus,previousHash:digest(book),bookHash:digest(reduced),status:'reconciled',reserves:true,lineage:true,awards:[{planHash:digest(festival),phase:'a',recipient:X1,amount:'4',state:'released',before:'0',after:'1',carried:'3',blockedByRelease:'3',routed:false}]})
eq(run('verify-replacement',doc(book),doc(reduced),doc(report),doc(j0),'--previous-hash',digest(book),'--book-hash',digest(reduced),'--receipt-hash',digest(report)).status,'matched')
const closed={...reduced,closing:[digest(j1)]}
const conflict=run('replace',doc(book),doc(closed),doc(j1))
eq(conflict.awards[0].state,'routedConflict')
const dispute=run('verify-replacement',doc(book),doc(closed),doc(conflict),doc(j1))
eq(dispute.status,'disagreement');eq(dispute.comparison,'matched')
err('CLOSING','replace',doc(book),doc(next))
err('REPLACE','replace',doc(book),doc(extended))
err('COMMITTED','book',doc({...next,inventory:reduced.inventory}))
eq(run('carry',doc(next),doc(festival),doc(later)),run('claims',doc(festival),doc(later)))
err('CLOSING','carry',doc(next),doc(festival),doc(j1))
err('RELEASED','carry',doc(reduced),doc(festival),doc(later))
const checkedBook=run('verify-book',doc(reduced),doc(run('book',doc(reduced))))
eq(checkedBook.status,'matched');eq(checkedBook.openingEvidence[0].attributed,'3')
const record=(result,at,id='past')=>({kind:'record',id,source:'s',method:'m',result,resultHash:digest(result),at:String(at)})
const first=plan([list([A,B])],[step('one','take','q',{count:'1'}),grant('one')],{decision:dec(4,'q')})
const firstResult=good(first),r=record(firstResult,4)
const history=plan([queue,r],[step('missed','participation','q',{metric:'losses',records:['past']}),variable('q','missed')],{decision:dec(6,'q')})
const lost=amounts(history,[[B,1]])
bad({...history,inputs:[queue,{...r,at:'3'}]},'RECORD')
bad({...history,inputs:[queue,{...r,resultHash:P}]},'RECORD')
bad({...history,inputs:[queue,{...r,bindings:'timeline'}]})
amounts({...history,inputs:[...history.inputs,group],successor:'g'},[])
const link=run('verify',doc(history),doc(lost),'--plan-hash',digest(history),'--result-hash',digest(lost),'--links',missing,doc(first),doc(first))
eq(link.ok,true);eq(link.entry,'committed');eq(link.parents,1);eq(link.unused,2);eq(link.ancestry,'verified');eq(link.uncheckedUnits,['past'])
eq(run('verify',doc(history),'--links').failedLink.reason,'missing')
const mismatch={...history,inputs:[queue,{...r,expectedUnit:cash}]}
eq(run('verify',doc(mismatch),'--links',doc(first)).failedLink.reason,'unit')
const wrong={...firstResult,planHash:digest({})}
eq(run('verify',doc({...history,inputs:[queue,record(wrong,4)]}),'--links',doc({})).failedLink.reason,'rejected')
const timedParent=plan([list([A]),{...balances,snapshot:{...snap,blockTime:undefined}}])
const timedRoot=plan([queue,balances,record(good(timedParent),4)])
const incompatible=run('verify',doc(timedRoot),'--links',doc(timedParent))
eq(incompatible.status,'inconsistent');eq(incompatible.error,'E_RECORD')
const fork={...timedRoot,inputs:[queue,{...balances,snapshot:{...snap,hash:'0x'+Q}},timedRoot.inputs[2]]}
eq(run('verify',doc(fork),'--links',doc(timedParent)).error,'E_BINDING')
const linkedBook={...book,inventory:[{...stock,chain:'1',unit:spot,committed:'1'}],opening:dec(5),plans:[history],evidence:[first]}
eq(run('book',doc(linkedBook)).entries[0].awarded,'1')
err('LINK','book',doc({...linkedBook,plans:[mismatch]}))
err('LINK','book',doc({...linkedBook,evidence:[],plans:[history,first]}))
const invalid=doc({...base,janus:'other'})
const reject=run('verify',invalid,doc({error:'E_VERSION'}))
eq(reject.status,'rejected');eq(reject.comparison,'matched')
eq(run('verify',invalid,missing).error,'E_VERSION')
eq(run('verify',invalid,raw('{')).status,'integrity')
eq(run('verify',raw('{'),doc({error:'E_JSON'}),'--plan-hash',P).status,'integrity')
const nullPublication=run('verify',doc(base),doc({...simple,flag:null}))
eq(nullPublication.status,'disagreement');eq(nullPublication.suppliedHash,undefined)
for(let args of [['verify',missing],['verify',missing,'--links','--links'],['verify',missing,missing,'--plan-hash',P,'--plan-hash',Q],['plan',missing,'--links'],['verify-claims',missing,missing,missing,'--links'],['verify-replacement',missing,missing,missing,'--result-hash',P],['book']])eq(run(...args).status,'usage')
const large=plan([table('q','set',Array.from({length:10000},(_,i)=>w(10000-i)))],[grant('q',{cap:'10000'})])
eq(good(large).allocations.length,10000)
let ancestor=plan([list([A])],[grant()],{id:'h0',decision:dec(0,'q')}),paths=[]
for(let n=1;n<=100;n++){
  paths.push(doc(ancestor))
  ancestor=plan([list([A]),{...record(good(ancestor),n-1),expectedUnit:spot}],[grant()],{id:'h'+n,decision:dec(n,'q')})
}
const ancestry=run('verify',doc(ancestor),'--links',...paths)
eq(ancestry.status,'linked');eq(ancestry.parents,100);eq(ancestry.sources.length,201)


// Cross-domain participation, group warnings and event-order controls.
const calendarForRound={...cal,rows:[{address:A,openingSubject:Q,changes:[event(4,0,{subject:P})]},{address:B,openingSubject:Q,changes:[]}]}
const historical=plan([calendarForRound,{...r,index:'0',bindings:'timeline'}],[grant('past')],{chain:N})
amounts(historical,[[P,1]])
eq(run('verify',doc(historical),'--links',doc(first)).status,'linked')
bad({...historical,inputs:[cal,historical.inputs[1]]},'TIMELINE')
const merged={...history,inputs:[queue,r,group],successor:'g'}
eq(run('verify',doc(merged),'--links',doc(first)).successorSources,[A,B])
const unmerged={...history,inputs:[queue,r,group],groups:'g'}
eq(run('verify',doc(unmerged),'--links',doc(first)).unmergedSubjects,[A,B])
const updated={...history,inputs:[queue,r,group,{...r,id:'again',historicalGroups:'g'}]}
bad(updated,'RECORD')
const target=plan([list([C]),group,record(firstResult,4)],[grant('past')],{successor:'g'})
amounts(target,[[C,1]])
const seeds2=plan(sq,[{...draw,count:'0'},grant('lottery')])
amounts(seeds2,[])
const rare=scores([[A,2n**255n],[B,1],[C,2n**254n]])
const rareDraw={...draw,seed:hex(8),count:'1'}
let attempts=0,x,den=(2n**255n)+(2n**254n)+1n
do{x=BigInt('0x'+sha('janus:2:draw:'+rareDraw.seed+':lottery:'+attempts++))}while(x>=den)
amounts(plan([queue,rare],[rareDraw,grant('lottery')]),[[x<2n**255n?A:x===2n**255n?B:C,1]])
bad(plan(sq,[calc({},[3]),grant()]))
const priorFull={...next,opening:dec(14),supersedes:digest(reduced),evidence:[festival,fresh],closing:[digest(j0)],inventory:[{...stock,committed:'4'}],plans:[{...fresh,id:'later',decision:dec(15)}],releases:[release]}
eq(run('replace',doc(reduced),doc(priorFull),doc(j0)).status,'reconciled')
const revision={...priorFull,releases:[{...release,evidence:hex(5)}]}
eq(run('replace',doc(reduced),doc(revision),doc(j0)).awards[0].state,'revisionConflict')
const omitted={...next,evidence:[]}
eq(handoff(omitted).awards[0].state,'missing')
const zeroAward=plan([list([])],[grant()],{decision:dec(12,'q')})
eq(good(zeroAward).decision.entered,[])
eq(run('verify',doc(zeroAward),'--links').entry,'none')
eq(run('verify',doc(zeroAward),'--links').ancestry,undefined)
console.log('PASS',calls,'command calls, 10000 recipients and 100 linked ancestors')
