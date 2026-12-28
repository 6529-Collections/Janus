'use strict'
const reader=require('./reader.cjs')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const dir=path.join(__dirname,'cases')
fs.mkdirSync(dir,{recursive:true})
let n=0,i=0
function save(data){
  const name=path.join(dir,String(++i)+'.json')
  fs.writeFileSync(name,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data))
  return name
}
function run(...args){return reader.command(args)}
function eq(actual,expected){assert.deepStrictEqual(actual,expected);n++}
function sha(s){return crypto.createHash('sha256').update(s).digest('hex')}
function hash(obj){return run('digest',save(obj)).digest}
function error(code,...args){eq(run(...args),{error:'E_'+code})}
const janus='2.0-wd21',zero='0'.repeat(64),one='1'.repeat(64),two='2'.repeat(64)
const addr=n=>'0x'+n.toString(16).padStart(40,'0')
const [A,B,C,D]=[1,2,3,4].map(addr)
const base={source:'lab',method:'fiction'}
const set=(rows,id='all',kind='set')=>({id,kind,...base,rows})
const scores=(values,id='scores')=>set(values.map((value,i)=>({address:addr(i+1),value:String(value)})),id,'scores')
const position=(at,index=0)=>({at:String(at),index:String(index)})
const unit={kind:'spot',id:'door'}
const grant=(from='all',cap=100)=>({id:'grant',op:'grant',phase:'x',amount:'1',from,cap:String(cap)})
const basePlan={janus,chain:'1',unit,id:'round',inputs:[set([C,A,B])],steps:[grant()]}
const plan=(over={})=>({...basePlan,...over})
const exec=p=>run('plan',save(p))
const amounts=p=>{const r=exec(p);if(r.error) throw Error(r.error);return r.allocations.map(x=>x.amount)}
const reject=(code,over)=>error(code,'plan',save(plan(over)))
const alloc=(recipient,amount='1')=>({recipient,amount,phase:'x'})
const missing=path.join(dir,'missing.json')
function transport(){
  const good=save('{"2":true,"10":false,"a":["{","]"]}')
  eq(run('digest',good).digest,sha('{"10":false,"2":true,"a":["{","]"]}'))
  eq(run('digest',save('true')).digest,sha('true'))
  for(const s of ['{"x":true,"\\u0078":false}','"\\udfff"',Buffer.from([0xff]),'[false,]','\ufeff{}','{}{}','['.repeat(129)+'false'+']'.repeat(129)]) error('JSON','digest',save(s))
  const depth='['.repeat(128)+'true'+']'.repeat(128)
  eq(run('digest',save(depth)),{digest:sha(depth)})
  for(const s of ['0','null','[false,1.0]']) error('DIGEST','digest',save(s))
  for(const args of [['plan',missing,'--foo'],['verify',missing],['verify',missing,'--links','--plan-hash','bad'],['verify-claims','a','b','c','--receipt-hash','--book-hash'],['verify-book','a','b','--book-hash','a','--book-hash','a']]) eq(run(...args).status,'usage')
  eq(run('verify',missing,'--links').status,'unavailable')
  eq(run('verify',good,'--plan-hash','bad','--links').status,'integrity')
  eq(run('plan',good),{error:'E_SCHEMA'})
  reject('VERSION',{janus:'x'})
  reject('SCHEMA',{id:'A'})
  reject('ID',{inputs:[set([]),set([])]})
  reject('REF',{steps:[grant('missing')]})
  reject('DUPLICATE',{inputs:[set([A,A])]})
  reject('DELIVERY',{delivery:[]})
  const p=save(plan()),r=run('plan',p)
  eq(r.allocations,[A,B,C].map(x=>alloc(x)))
  eq(run('verify',p,save(r)).status,'matched')
  const mismatch=run('verify',p,save('null'))
  eq(mismatch.status,'disagreement');eq('suppliedHash' in mismatch,false)
  const neg=run('verify',good,save({error:'E_SCHEMA'}))
  eq([neg.status,neg.comparison,neg.error],['rejected','matched','E_SCHEMA'])
  const absent=run('verify',good,missing)
  eq([absent.status,absent.error],['unavailable','E_SCHEMA'])
  eq(run('verify',p,save('not json')).status,'integrity')
}
function selection(){
  const cut={id:'cut',op:'take',from:'pick',count:'1'}
  const pick={id:'pick',op:'draw',from:'scores',seed:zero,count:'3',weights:'scores'}
  const draw=values=>plan({inputs:[scores(values)],steps:[pick,cut,grant('cut')],decision:position(10)})
  const p=draw([1,2,4]),file=save(p)
  eq(exec(p).allocations,[alloc(C)])
  eq(exec(draw([2n**254n,1,2n**255n])).allocations,[alloc(A)])
  const commit=run('commit-seeds',file)
  eq(commit.commitment,hash(p))
  eq(run('check-seeds',file,commit.commitment,'10').eventAt,'10')
  error('SEED','check-seeds',file,commit.commitment,'11')
  error('SEED','commit-seeds',save(plan()))
  eq(exec(draw([0,1,2])),{error:'E_WEIGHT'})
  eq(exec(draw([2n**255n,2n**255n])),{error:'E_OVERFLOW'})
  const lists=[[A,B],[B,C],[A,B]].map((rows,i)=>set(rows,'s'+i,'list'))
  const groups=lists.map(t=>({input:t.id,seats:'1'}))
  const match={id:'pick',op:'match',groups}
  const m=exec(plan({inputs:lists,steps:[match,cut,grant('cut')]}))
  eq(m.matches[0].rows.map(r=>r.recipient),[A,C,B])
  eq(m.allocations,[alloc(A)])
  const split={id:'pay',op:'split',from:'scores',phase:'x',weights:'scores',cap:'10'}
  eq(amounts(plan({unit:{kind:'native',decimals:'18'},budget:'10',inputs:[scores([8,1,1])],steps:[split],perRecipient:'4'})),['4','3','3'])
  const variable={id:'out',op:'grant',phase:'x',from:'scores',quantities:'scores',rounds:true,cap:'8'}
  eq(amounts(plan({inputs:[scores([10,1,8])],steps:[variable]})),['4','1','3'])
  const calc={id:'v',op:'calc',from:'scores',fn:'percentile',args:[{input:'scores'}]}
  eq(amounts(plan({inputs:[scores([1,1,4])],steps:[calc,{...variable,from:'v',quantities:'v',cap:'15000'}]})),['2500','2500','10000'])
  const rank={id:'rank',op:'rank',from:'scores',by:[{input:'scores',direction:'desc'}]}
  eq(exec(plan({inputs:[scores([1,3,2])],steps:[rank,{...cut,from:'rank'},grant('cut')]})).allocations,[alloc(B)])
  reject('MISSING',{inputs:[set([A,B]),scores([2])],steps:[{...calc,from:'all',fn:'div',args:[{input:'scores'},{constant:'0'}]},grant()]})
  reject('DOMAIN',{inputs:[scores([1])],steps:[{...calc,fn:'sqrt',args:[{constant:'-1'}]},grant('scores')]})
  reject('CAP',{steps:[grant('all',2)],budget:'1'})
  reject('BUDGET',{budget:'2',perRecipient:'0'})
  reject('LIMIT',{perRecipient:'0'})
  reject('RECORD',{inputs:[set([A]),set([],'roster')],decision:{...position(10),population:'roster'}})
  const ops=[{id:'b',op:'breadth',sources:['s0','s1']},{id:'u',op:'union',sources:['s1','s0']},
    {id:'in',op:'intersect',sources:['u','s0']},{id:'out',op:'exclude',from:'u',remove:['in']},
    {...grant('out',1),id:'first'},{id:'bal',op:'account',from:'b',metric:'room'},
    {id:'f',op:'filter',from:'in',input:'bal',min:'1'},grant('f')]
  eq(amounts(plan({inputs:lists,perRecipient:'1',steps:ops})),['1','1','1'])
}
function assets(){
  const chain='6529:'+one, state={chain,at:'finalized',root:two,rules:'test',height:'1'}
  const mapping=[A,B].map(address=>({address,recipient:one}))
  const coin={...scores([4,2],'coin'),kind:'coin6529',state,mapping,assetId:two,decimals:'1'}
  const standing={...set([{address:one,value:'-2'}],'rep','metric6529'),metric:'rep',state}
  const gate={op:'filter',from:'coin',input:'rep',min:'-3',id:'gate'}
  const native=plan({inputs:[coin,standing],chain,steps:[gate,grant('gate')]})
  eq(exec(native).allocations,[alloc(one)])
  reject('MAP',{...native,inputs:[{...coin,mapping:[]},standing]})
  reject('BINDING',{...native,inputs:[coin,standing,{...coin,id:'other',walletMin:'99',mapping:mapping.map(x=>({...x,recipient:two}))}]})
  const nft={...set([A,B].map((address,i)=>({address,serial:String(i+1),quantity:'1'})),'art','nft6529'),state,mapping,classIndex:'1',workId:two}
  const measure={op:'measure',id:'count',from:'art',metric:'sets',tokenIds:['1','2']}
  eq(exec(plan({chain,inputs:[nft],steps:[measure,grant('count')]})).allocations,[alloc(one)])
  const snapshot={chain:'1',hash:'0x'+zero,number:'10'}
  const bal={...scores([2],'coin'),kind:'balances',asset:{kind:'native',decimals:'0'},snapshot}
  const other={...bal,id:'second',asset:{kind:'erc20',contract:D,decimals:'1'}}
  const portfolio={op:'portfolio',id:'portfolio',policy:'equivalent',sources:['coin','second']}
  const variable={id:'out',op:'grant',phase:'x',from:'portfolio',quantities:'portfolio',cap:'50'}
  eq(amounts(plan({inputs:[bal,other],steps:[portfolio,variable]})),['22'])
  reject('PORTFOLIO',{inputs:[bal,{...bal,id:'second'}],steps:[portfolio,variable]})
  reject('BINDING',{inputs:[bal,{...bal,id:'second',snapshot:{...snapshot,number:'20'},asset:{...bal.asset,decimals:'2'}}],steps:[portfolio,variable]})
  eq(amounts(plan({inputs:[{...scores([1],'a'),snapshot},{...scores([2],'b'),snapshot}],steps:[grant('a')]})),['1'])
  const group=set([{address:B,representative:A}],'groups','groups')
  reject('GROUP',{inputs:[set([A]),{...group,rows:[{address:A,representative:A}]}]})
  const history={...set([{address:A,opening:'10',changes:[]}],'hist','history'),network:'1',start:'0',end:'10',asset:bal.asset}
  const bindings={...set([{address:A,openingSubject:B,changes:[{...position(4),subject:C}]}],'cal','bindings'),
    network:'1',start:'0',end:'10',evidence:zero}
  const t={id:'time',op:'time',metric:'average',history:'hist'}
  const histPlan=plan({inputs:[bindings,{...history,bindings:'cal'}],steps:[t,{...variable,from:'time',quantities:'time'}]})
  eq(exec(histPlan).allocations,[alloc(B,'4'),alloc(C,'6')])
  reject('TIMELINE',{...histPlan,inputs:[{...bindings,start:'1'},histPlan.inputs[1]]})
  reject('SCHEMA',{...histPlan,chain,inputs:[{...history,rows:[{address:one,opening:'0',changes:[]}]}]})
  reject('TIMELINE',{...histPlan,chain,inputs:[history]})
  reject('BINDING',{...histPlan,inputs:[history,{...history,id:'copy',rows:[{address:A,opening:'9',changes:[]}]}]})
  const single={...history,asset:{kind:'erc721',contract:D,tokenId:'0'}}
  const transfer=[{address:A,opening:'1',changes:[{...position(2),value:'0'}]},{address:B,opening:'0',changes:[{...position(2),value:'1'}]}]
  eq(amounts(plan({inputs:[{...single,rows:transfer}],steps:[t,grant('time')]})),['1','1'])
  reject('BINDING',{inputs:[{...single,rows:transfer.map(r=>({...r,opening:'1'}))}],steps:[t,grant('time')]})
}

function external(){
  const chain='external:'+one,who='x:'+two
  const bytes=save('"address","value"\r\n"'+who+'","8"\r\n')
  const data=run('csv','scores',chain,bytes)
  eq(data.rows,[{address:who,value:'8'}])
  error('CSV','csv','set','0',missing)
  error('DUPLICATE','csv','set','1',save('address\n'+A+'\n'+A))
  const snapshot={chain,kind:'csv',at:'1',evidence:data.evidence}
  const file=save(plan({chain,inputs:[{...set(data.rows,'all','scores'),snapshot}]}))
  eq(run('check-csv',file,'all',bytes).evidence,data.evidence)
  error('EVIDENCE','check-csv',file,'all',save('address,value\n'+who+',8'))
  return {chain,who}
}
function inventory(){
  const {chain,who}=external()
  const right={kind:'right',id:'vip'}
  const first=plan({chain,inputs:[set([who])],unit:right,budget:'3',steps:[{...grant(),amount:'3'}],
    decision:{...position(1),population:'all'},claim:{opens:'1',until:'20',chain:'1',method:'manual'}})
  const file=save(first),result=exec(first),planHash=hash(first),resultHash=hash(result)
  const journal={janus,planHash,resultHash,claims:[]}
  const claim={phase:'x',subject:who,address:A,evidence:one,at:'5'}
  const full={...journal,claims:[claim]},empty=save(journal),end=save(full)
  const receipt=run('claims',file,end)
  eq(receipt.routes,[{...claim,amount:'3'}])
  eq(run('extend-claims',file,empty,end),receipt)
  error('PREFIX','extend-claims',file,end,end)
  error('DUPLICATE','claims',file,save({...full,claims:[claim,claim]}))
  eq(run('verify-claims',file,end,save(receipt),'--result-hash',resultHash).status,'matched')
  const stock={chain,unit:right,capacity:'5',committed:'0'}
  const book={janus,id:'inventory',source:'sample',inventory:[stock],plans:[first],evidence:[]}
  const old=save(book),b=run('book',old)
  eq(b.balances,[{...stock,awarded:'3',remaining:'2'}])
  eq(run('verify-book',old,save(b)).continuity,'unchecked')
  const second={...first,id:'second',decision:position(7),claim:{...first.claim,opens:'7'},steps:[grant()]}
  const appended={...book,plans:[first,second]}
  eq(run('extend',old,save(appended)).entries.length,2)
  error('PREFIX','extend',old,old)
  error('PLAN','book',save({...book,plans:[{...first,janus:'x'}]}))
  error('STOCK','book',save({...book,inventory:[{...stock,committed:'6'}]}))
  error('INVENTORY','book',save({...book,inventory:[{...stock,capacity:'2'}]}))
  const replacement={...book,supersedes:b.bookHash,opening:position(3),closing:[hash(journal)],plans:[second],evidence:[first],
    inventory:[{...stock,capacity:'6',committed:'3'}]}
  const next=save(replacement)
  const report=run('replace',old,next,empty)
  eq(report.status,'reconciled')
  eq(report.capacities,[{chain,unit:right,capacityBefore:'5',capacityAfter:'6'}])
  eq(run('verify-replacement',old,next,save(report),empty,'--previous-hash',b.bookHash,'--book-hash',hash(replacement),'--receipt-hash',hash(report)).status,'matched')
  eq(run('carry',next,file,end).receipt,receipt)
  error('CLOSING','replace',old,next,end)
  const release={planHash,phase:'x',recipient:who,amount:'1',evidence:two}
  const partial=save({...replacement,releases:[release]})
  eq(run('replace',old,partial,empty).awards[0].blockedByRelease,'2')
  error('RELEASED','carry',partial,file,end)
  eq(run('carry',partial,file,empty).outstanding[0].remaining,'2')
  const conflict=save({...replacement,releases:[release],opening:position(5),closing:[hash(full)]})
  const computed=run('replace',old,conflict,end)
  eq(computed.awards[0].state,'routedConflict')
  const compare=run('verify-replacement',old,conflict,save(computed),end)
  eq([compare.status,compare.comparison,compare.ok],['disagreement','matched',false])
  const record={id:'past',kind:'record',...base,at:'1',result,resultHash,expectedUnit:right}
  const child={...second,inputs:[...second.inputs,record]}
  const ledger=run('book',save({...book,plans:[first,child]}))
  eq(ledger.entries.length,2)
  error('LINK','book',save({...book,plans:[child,first]}))
  const used=save({...book,evidence:[first],opening:position(3),plans:[child],inventory:[{...stock,committed:'3'}]})
  eq(run('book',used).balances[0].remaining,'1')
}
function ancestry(){
  const files=[]
  let p=plan({inputs:[set([A])],decision:{...position(0),population:'all'}})
  for(let j=0;j<100;j++){
    files.push(save(p))
    const result=run('plan',files.at(-1))
    eq(result.allocations,[alloc(A)])
    const t={...base,kind:'record',id:'prior',at:String(j),result,resultHash:hash(result),expectedUnit:unit}
    p=plan({id:'p'+j,inputs:[t],steps:[grant('prior')],decision:{...position(j+1),population:'prior'}})
  }
  const root=save(p)
  const v=run('verify',root,'--links',...files,files[0],missing)
  eq([v.status,v.parents,v.unused,v.ancestry,v.entry,v.winnersOnly],['linked',100,2,'verified','committed',true])
  eq(run('verify',root,'--links',files[0]).failedLink.reason,'missing')
  const wrong={...p,inputs:[{...p.inputs[0],expectedUnit:{kind:'spot',id:'wrong'}}]}
  eq(run('verify',save(wrong),'--links',files.at(-1)).failedLink.reason,'unit')
  const participation={id:'wins',op:'participation',from:'all',records:['prior'],metric:'wins'}
  const child={...p,inputs:[...p.inputs,set([A,B])],steps:[participation,{id:'award',op:'grant',phase:'x',from:'all',cap:'5',quantities:'wins'}]}
  eq(exec(child).allocations,[alloc(A)])
  const s={chain:'1',number:'1',hash:'0x'+zero}
  const parent=plan({inputs:[{...set([A]),snapshot:s}]})
  const result=exec(parent)
  const t={...base,kind:'record',id:'prior',at:'4',result,resultHash:hash(result)}
  const graph=snapshot=>run('verify',save(plan({inputs:[{...set([A]),snapshot},t]})),'--links',save(parent))
  eq(graph({...s,blockTime:'6'}).error,'E_RECORD')
  eq(graph({...s,hash:'0x'+one}).error,'E_BINDING')
  eq(graph(s).entry,'uncommitted')
  eq(exec(plan({inputs:[set(Array.from({length:10000},(_,i)=>addr(i+1)))],steps:[grant('all',10000)]})).allocations.length,10000)
}
function edges(){
  const basic=save(plan()),r=run('plan',basic)
  for(const bad of [null,0,true,{},[],['all']]){
    reject('SCHEMA',{unit:bad})
    reject('SCHEMA',{decision:bad})
    reject('SCHEMA',{chain:bad})
    reject('SCHEMA',{steps:[{...grant(),amount:bad}]})
    reject('SCHEMA',{inputs:[set([bad])]})
  }
  const hashes=run('verify',basic,missing)
  eq([hashes.status,hashes.planHash,hashes.resultHash],['unavailable',hash(plan()),hash(r)])
  eq(run('verify',basic,'--result-hash','bad','--links').status,'integrity')
  eq(run('verify',basic,save(r),'--result-hash',hash(r),'--links').entry,'none')
  eq(run('verify',basic,save(r),'--result-hash','bad').status,'integrity')
  eq(run('verify',basic,save('false')).suppliedHash,sha('false'))
  const large=save(Buffer.alloc(16*1024*1024+1,32))
  eq(run('plan',large).status,'limit')
  eq(run('verify',basic,'--links',large).status,'linked')
  const linked=plan({inputs:[{kind:'record',id:'all',at:'1',...base,result:r,resultHash:hash(r)}]})
  eq(run('verify',save(linked),'--links',large).status,'limit')
  const badVersion={...r,janus:'2.0-wd20'}
  reject('SCHEMA',{inputs:[{...linked.inputs[0],result:badVersion,resultHash:hash(badVersion)}]})
  const group=set([{address:A,representative:D}],'groups','groups')
  const successor=plan({successor:'groups',inputs:[group,set([A],'current'),...linked.inputs]})
  const report=run('verify',save(successor),'--links',basic)
  eq(report.successorSources,[A]);eq(report.uncheckedUnits,['all'])
  eq(exec(successor).allocations,[B,C,D].map(x=>alloc(x)))
  const divided={id:'quot',op:'calc',from:'all',fn:'div',args:[{constant:'-1'},{constant:'2'}]}
  const limits={id:'negative',op:'filter',from:'all',input:'quot',min:'-1',max:'-1'}
  eq(amounts(plan({steps:[divided,limits,grant('negative')]})),['1','1','1'])
  const max=String(2n**256n-1n)
  reject('OVERFLOW',{inputs:[scores([max,1])],steps:[{id:'pay',op:'grant',quantities:'scores',phase:'x',from:'scores',cap:'0'}]})
  const planFile=save(plan({delivery:[A,B,C,D].map(subject=>({subject,wallet:A}))}))
  eq(run('plan',planFile).deliveries.map(r=>r.subject),[A,B,C])
}
transport()
edges()
selection()
assets()
inventory()
ancestry()
console.log(process.version,n,'assertions passed, 100 parents, 10000 recipients')
