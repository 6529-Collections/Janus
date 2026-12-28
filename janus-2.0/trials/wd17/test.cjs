'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {command,digest,canonical,successful}=require('./reader.cjs');
const dir=fs.mkdtempSync(path.join(__dirname,'self-test-'));
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const file=(name,data)=>{const p=path.join(dir,name);fs.writeFileSync(p,data);return p};
let count=0,files=0;
const doc=x=>file(String(++files),JSON.stringify(x));
const run=(...args)=>JSON.parse(JSON.stringify(command(args)));
const eq=(actual,expected,label)=>{assert.deepEqual(actual,expected,label);count++};
const err=(code,...args)=>eq(run(...args),{error:code},args[0]+' '+code);
const plan=p=>run('plan',doc(p)), reject=(code,p)=>err(code,'plan',doc(p));
const V='2.0-wd17',A='0x'+'1'.repeat(40),B='0x'+'2'.repeat(40),C='0x'+'3'.repeat(40),D='0x'+'4'.repeat(40);
const P='1'.repeat(64),Q='2'.repeat(64),R='3'.repeat(64),Z='0'.repeat(64),X='x:'+P,Y='x:'+Q;
const nat='6529:'+Z,ext='external:'+Q,MAX=String((1n<<256n)-1n),too=String(1n<<256n);
const spot={kind:'spot',id:'seat'},coin={kind:'native',decimals:'0'};
const decision=(at,population,index='0')=>({at:String(at),index,...(population?{population}:{})});
const grant=(from='who',amount='1',cap='9',id='pay')=>({id,op:'grant',phase:'p',from,amount,cap});
const set=(id='who',rows=[A,B,C],kind='set')=>({id,kind,source:'test',rows});
const scores=(id,ns,accounts=[A,B,C])=>({...set(id,ns.map((value,i)=>({address:accounts[i],value:String(value)})),'scores'),method:'test'});
const base=(extra={})=>({janus:V,id:'trial',chain:'1',unit:spot,inputs:[set()],steps:[grant()],...extra});
const alloc=(recipient,amount='1',phase='p')=>({phase,recipient,amount:String(amount)});
const amounts=p=>plan(p).allocations;
const report=(p,r,...options)=>run('verify',doc(p),doc(r),...options);
const record=(r,id='past',at=r.decision?.at??'0')=>({id,kind:'record',source:'test',method:'test',at,result:r,resultHash:digest(r)});
const amountGrant=(from,quantities=from,cap=MAX)=>({id:'pay',op:'grant',from,quantities,cap,phase:'p'});
const group=(id,addresses,representative)=>({...set(id,addresses.map(address=>({address,representative})),'groups'),method:'test'});
const block=(chain='1',number='9')=>({chain,number,hash:'0x'+P});
const balance=(id,rows,extra={})=>({...set(id,rows.map(([address,value])=>({address,value})),'balances'),asset:coin,snapshot:block(),...extra});
const map=(...pairs)=>pairs.map(([address,recipient])=>({address,recipient}));
const state={chain:nat,height:'7',root:P,at:'finalized',rules:'local'};
const missing=path.join(dir,'absent');
try{
  eq(canonical({z:['π','\t'],a:{'Ｘ':'a','🟢':'b'}}),'{"a":{"🟢":"b","Ｘ":"a"},"z":["π","\\t"]}');
  const p=base(), r=plan(p);
  eq(r,{janus:V,planHash:digest(p),chain:'1',allocations:[alloc(A),alloc(B),alloc(C)],grants:[{id:'pay',awarded:'3',unused:'6'}]});
  eq(successful(r),true);
  for(const s of ['{"id":"a","\\u0069d":"a"}','[1,]','{"x":1}true','\ufeff{}','"\\ud800"','"\\udef0"','['.repeat(129)+']'.repeat(129),Buffer.from([0xff])]){
    err('E_JSON','plan',file('bad',s));
  }
  err('E_SCHEMA','plan',file('ok','['.repeat(128)+']'.repeat(128)));
  reject('E_VERSION',{janus:false});
  for(const x of [null,1,true,[],{},'str',{...p,unit:{kind:'right',id:'gift'}},{...p,extra:null},{...p,id:'who\n'},{...p,chain:'01'}])reject('E_SCHEMA',x);
  reject('E_ID',base({inputs:[set(),set()],steps:[grant('missing')]}));
  reject('E_REF',base({steps:[grant('missing')],inputs:[set('who',[A,A])]}));
  reject('E_DUPLICATE',base({inputs:[set('who',[A,A])]}));
  reject('E_DUPLICATE',base({steps:[{id:'x',op:'breadth',sources:['who','who']},grant()]}));
  reject('E_REF',base({steps:[{id:'x',op:'take',from:'who',remaining:true},grant()]}));
  reject('E_DELIVERY',base({delivery:[],decision:decision(8,'empty'),inputs:[set(),set('empty',[])]}));
  reject('E_RECORD',base({decision:decision(8,'empty'),inputs:[set(),set('empty',[])]}));
  reject('E_CAP',base({perRecipient:'0',budget:'0',steps:[grant('who','1','2')]}));
  reject('E_BUDGET',base({perRecipient:'0',budget:'0'}));
  reject('E_LIMIT',base({perRecipient:'0'}));
  reject('E_OVERFLOW',base({steps:[grant('who',MAX,'0')]}));
  assert.throws(()=>require('./reader.cjs').execute(base({budget:'0'})),e=>{
    eq(e.detail,{step:'pay',pointer:'/steps/0',explanation:'The total award exceeds the plan budget.'});
    return e.message==='E_BUDGET';
  });
  const priority=base({inputs:[set('who',[C,B,A],'list')],decision:decision(10,'who'),delivery:[{subject:C,wallet:D},{subject:B,wallet:D}],
    steps:[{op:'take',from:'who',bps:'6667',id:'two'},grant('two')]});
  eq(plan(priority).deliveries,[{subject:B,wallet:D},{subject:C,wallet:D}]);
  eq(plan(priority).decision.entered,[A,B,C]);
  eq(report(priority,plan(priority)).winnersOnly,undefined);
  eq(report(p,r).undated,true);
  eq(report(p,r,'--links').entry,'none');
  eq(report(p,r,'--links').parents,0);
  eq(report(p,r,'--links',missing,doc(p)).unused,2);
  eq(report(p,r,'--plan-hash',digest(p),'--result-hash',digest(r)).status,'matched');
  eq(report(p,r,'--result-hash',P).status,'integrity');
  eq(report(p,null).comparison,'disagreement');
  eq(report(p,null).suppliedHash,undefined);
  eq(report(p,{}).suppliedHash,hash('{}'));
  eq(report(p,r,'--links','--result-hash',P).status,'usage');
  eq(run('verify',missing,'--links').status,'unavailable');
  eq(run('verify',missing,'--links','--links').status,'usage');
  eq(run('verify',missing,missing,'--plan-hash',P,'--plan-hash',P).status,'usage');
  eq(run('verify',missing,missing,'--book-hash',P).status,'usage');
  eq(run('verify',missing).status,'usage');
  eq(run('plan',missing,'--links'),{ok:false,status:'usage'});
  eq(run('plan',missing),{ok:false,status:'unavailable'});
  eq(run('verify','\x00','--links').status,'unavailable');
  const bad=file('invalid','{');
  eq(run('verify',bad,doc({error:'E_JSON'})).comparison,'matched');
  eq(run('verify',bad,doc({error:'E_JSON'})).status,'rejected');
  eq(run('verify',bad,missing).error,'E_JSON');
  eq(run('verify',bad,missing,'--plan-hash',P).status,'integrity');
  eq(run('verify',doc(p),bad).resultHash,digest(r));
  eq(run('verify',doc(p),bad).status,'integrity');
  eq(run('verify',doc({}),bad).error,'E_SCHEMA');
  eq(run('verify',doc({}),'--result-hash',P,'--links').status,'rejected');
  const pick={op:'draw',from:'who',id:'pick',seed:Z,count:'3'};
  const take=(from,count='1')=>({id:'first',op:'take',from,count});
  const drawPlan=(ns,count='1')=>base({inputs:[scores('who',ns)],steps:[{...pick,weights:'who'},take('pick',count),grant('first')]});
  eq(amounts(base({steps:[pick,take('pick'),grant('first')]})),[alloc(C)]);
  eq(amounts(drawPlan([1,2,4],'2')),[alloc(A),alloc(C)]);
  eq(amounts(drawPlan([1n<<254n,1,1n<<255n],'2')),[alloc(A),alloc(C)]);
  reject('E_WEIGHT',drawPlan([0,1,1]));
  reject('E_OVERFLOW',drawPlan([MAX,1]));
  const rank={op:'rank',id:'rank',by:[{input:'who',direction:'desc'}],from:'who',tieSeed:R};
  const ranked=base({inputs:[scores('who',[1,1,1])],steps:[rank,{...pick,seed:Q},grant('rank')]});
  const commitment=digest({...ranked,steps:[{...rank,tieSeed:Z},pick,grant('rank')]});
  eq(run('check-seeds',doc(ranked),commitment),{janus:V,planHash:digest(ranked),commitment,steps:['rank','pick']});
  err('E_SEED','check-seeds',doc(p),digest(p));
  err('E_SCHEMA','check-seeds',doc({}),P);
  const calc=(fn,args,from='who',id='value')=>({op:'calc',id,fn,args:args.map(x=>typeof x==='object'?x:{constant:String(x)}),from});
  const derived=(s,inputs=[set()])=>base({inputs,steps:[s,amountGrant(s.id)]});
  for(const [fn,args,n] of [['add',[1,2],3],['sub',[5,2],3],['mul',[2,3,4],24],['sqrt',[27],5],['min',[1,2],1],['max',[3,8],8],['clamp',[1,4,6],4]]){
    eq(amounts(derived(calc(fn,args))),[alloc(A,n),alloc(B,n),alloc(C,n)]);
  }
  eq(amounts(derived(calc('percentile',[{input:'who'}]),[scores('who',[1,1,3])])),[alloc(A,2500),alloc(B,2500),alloc(C,10000)]);
  eq(amounts(base({steps:[calc('div',[-1,2]),calc('add',[2,{input:'value'}],'who','out'),amountGrant('out')]})),r.allocations);
  reject('E_MISSING',derived(calc('div',[{input:'s'},0]),[set(),scores('s',[1])]));
  reject('E_DOMAIN',derived(calc('div',[1,0])));
  reject('E_DOMAIN',derived(calc('sqrt',[-1])));
  reject('E_OVERFLOW',derived(calc('mul',[MAX,2])));
  eq(amounts(derived(calc('sqrt',[-1]),[set('who',[])])),[]);
  const multi=base({budget:'5',perRecipient:'2',steps:[{...grant('who',MAX,MAX),rounds:true}]});
  eq(amounts(multi),[alloc(A,2),alloc(B,2),alloc(C)]);
  const divide={op:'split',id:'divide',from:'who',weights:'who',cap:'10',phase:'p'};
  eq(amounts(base({inputs:[scores('who',[1,1,1])],steps:[divide],unit:coin,budget:'10'})),[alloc(A,4),alloc(B,3),alloc(C,3)]);
  eq(amounts(base({inputs:[scores('who',[10,1,1])],steps:[divide],unit:coin,perRecipient:'4',budget:'10'})),[alloc(A,4),alloc(B,3),alloc(C,3)]);
  const match={id:'seats',op:'match',groups:['a','b','c'].map(input=>({input,seats:'1'}))};
  const mp=base({inputs:[set('a',[A,B]),set('b',[B,C]),set('c',[A,B])],steps:[match,grant('seats')]});
  eq(plan(mp).matches[0].rows,[{group:'a',recipient:A},{group:'b',recipient:C},{group:'c',recipient:B}]);
  const sets=base({inputs:[set('a',[A,B]),set('b',[B,C]),set('c',[B])],
    steps:[{id:'ab',op:'union',sources:['a','b']},{id:'bc',op:'intersect',sources:['ab','b']},
      {id:'d',op:'exclude',from:'bc',remove:['c']},grant('d')]});
  eq(amounts(sets),[alloc(C)]);
  eq(amounts(derived({id:'v',op:'breadth',sources:['a','b','c']},sets.inputs)),[alloc(A),alloc(B,3),alloc(C)]);
  eq(amounts(base({budget:'6',steps:[grant(),{op:'account',id:'rem',from:'who',metric:'awarded'},amountGrant('rem')].map((s,i)=>i===0?{...s,id:'g'}:s)})),[alloc(A,2),alloc(B,2),alloc(C,2)]);


  const balances=[balance('low',[[A,'1'],[B,'3']],{walletMin:'2'}),balance('high',[[A,'1']],{
    asset:{kind:'erc20',contract:D,decimals:'2'},snapshot:block('2'),mapping:map([A,A])}),group('g',[B],A)];
  const portfolio={id:'all',op:'portfolio',sources:['low','high'],policy:'par'};
  const pp=base({...derived(portfolio,balances),groups:'g'});
  eq(amounts(pp),[alloc(A,301)]);
  reject('E_MAP',{...pp,inputs:[balances[0],{...balances[1],mapping:[]},balances[2]]});
  reject('E_SCHEMA',{...pp,inputs:[balances[0],{...balances[1],mapping:undefined},balances[2]]});
  reject('E_PORTFOLIO',derived(portfolio,[balances[0],{...balances[0],id:'high'}]));
  reject('E_BINDING',derived(portfolio,[balances[0],balance('high',[[A,'2']])]));
  reject('E_BINDING',base({inputs:[set(),balances[0],balance('x',[],{snapshot:block('1','8'),asset:{...coin,decimals:'8'}})]}));
  reject('E_SCHEMA',base({decision:decision(1),inputs:[set(),{...balances[0],snapshot:{...block(),blockTime:'2'}}]}));
  reject('E_GROUP',base({inputs:[set(),group('g',[A],A)]}));
  const nft={...set('n',[{address:A,tokenId:'0',quantity:'3'},{address:B,tokenId:'1',quantity:'2'}],'holdings'),
    asset:{kind:'erc1155',contract:D},snapshot:block()};
  const measured=(metric,tokenIds=['0','1'])=>({...derived({id:'m',op:'measure',from:'n',metric,tokenIds},[nft,group('g',[B],A)]),groups:'g'});
  eq(amounts(measured('copies')),[alloc(A,5)]);
  eq(amounts(measured('sets')),[alloc(A,2)]);
  eq(amounts(measured('distinct')),[alloc(A,2)]);
  eq(amounts(measured('sets',['1','2'])),[]);
  const coin6529={...scores('coins',[2,4],[A,B]),kind:'coin6529',assetId:Z,decimals:'0',state,mapping:map([A,P],[B,P])};
  const metric={...scores('rep',[-2,3],[P,Q]),kind:'metric6529',metric:'rep',state};
  const nativePlan=base({chain:nat,inputs:[coin6529,metric],steps:[{id:'ok',op:'filter',from:'coins',input:'rep',min:'-2'},amountGrant('ok','coins')]});
  eq(amounts(nativePlan),[alloc(P,6)]);
  const nativeNFT={...set('class',[{address:A,serial:'0',quantity:'5'}],'nft6529'),method:'test',state,workId:R,classIndex:'1',mapping:map([A,P])};
  eq(amounts({...nativePlan,inputs:[...nativePlan.inputs,nativeNFT],steps:[{op:'measure',id:'m',metric:'copies',from:'class'},amountGrant('m')]}),[alloc(P,5)]);
  reject('E_BINDING',{...nativePlan,inputs:[...nativePlan.inputs,{...nativeNFT,mapping:map([A,Q])}]});
  reject('E_GROUP',{...nativePlan,groups:'g',inputs:[...nativePlan.inputs,group('g',[P],Q)]});
  reject('E_SCHEMA',{...nativePlan,inputs:[coin6529,{...metric,metric:'tdh',tdhDay:'none'}]});
  reject('E_SCHEMA',{...nativePlan,unit:{kind:'coin6529',decimals:'1',assetId:P},budget:String(1n<<128n)});
  const cal={kind:'bindings',id:'calendar',network:'1',source:'test',method:'test',evidence:Z,start:'0',end:'10',
    rows:[{address:A,openingSubject:P,changes:[{...decision(4),subject:Q},{...decision(8),subject:'unbound'}]}]};
  const h={kind:'history',id:'history',network:'1',source:'test',method:'test',start:'0',end:'10',asset:coin,
    rows:[{address:A,opening:'10',changes:[]}],bindings:'calendar'};
  const time=(metric,inputs=[h,cal])=>({...derived({id:'m',op:'time',history:'history',metric,...(['duration','continuous'].includes(metric)?{threshold:'1'}:{})},inputs),chain:nat});
  eq(amounts(time('average')),[alloc(P,4),alloc(Q,4)]);
  eq(amounts(time('min')),[]);
  eq(amounts(time('max')),[alloc(P,10),alloc(Q,10)]);
  eq(amounts(time('duration')),[alloc(P,4),alloc(Q,4)]);
  eq(amounts(time('continuous')),[]);
  const dip={...h,rows:[{address:A,opening:'1',changes:[{...decision(7),value:'0'},{...decision(7,undefined,'1'),value:'1'}]}]};
  eq(amounts(time('continuous',[dip,{...cal,rows:[{address:A,openingSubject:P,changes:[]}]}])),[alloc(P,3)]);
  reject('E_TIMELINE',time('min',[h,{...cal,end:'9'}]));
  reject('E_BINDING',time('max',[h,cal,{...dip,id:'overlap'}]));
  reject('E_GROUP',{...time('min',[h,cal,group('g',[P],Q)]),groups:'g'});
  const unique={kind:'erc721',contract:D,tokenId:'0'};
  const transfer={...h,asset:unique,bindings:undefined,rows:[
    {address:A,opening:'1',changes:[{...decision(2),value:'0'}]},
    {address:B,opening:'0',changes:[{...decision(2),value:'1'}]}]};
  eq(amounts(base({inputs:[set(),transfer]})),r.allocations);
  reject('E_BINDING',base({inputs:[set(),{...transfer,rows:[{address:A,opening:'1',changes:[]},transfer.rows[1]]}]}));
  const parent=base({decision:decision(4,'who'),inputs:[set('who',[A,B])],steps:[take('who'),grant('first')]});
  const prior=plan(parent),past=record(prior);
  const part={op:'participation',id:'n',from:'who',records:['past'],metric:'losses'};
  const child=derived(part,[set(),past]);
  eq(amounts(child),[alloc(B)]);
  eq(report(child,plan(child)).ancestry,'unchecked');
  const linked=run('verify',doc(child),'--links',doc(parent),doc(parent),bad,missing);
  eq([linked.status,linked.ancestry,linked.parents,linked.unused,linked.entry],['linked','verified',1,3,'committed']);
  eq(linked.uncheckedUnits,['past']);
  eq(linked.parentHashes,[digest(parent)]);
  eq(linked.sources.length,3);
  eq(run('verify',doc(child),'--links').failedLink,{planHash:digest(child),id:'past',parentHash:digest(parent),reason:'missing'});
  const wrongUnit={...child,inputs:[set(),{...past,expectedUnit:coin}]};
  eq(run('verify',doc(wrongUnit),'--links',doc(parent)).failedLink.reason,'unit');
  const wrongResult={...prior,allocations:[alloc(B)]};
  eq(run('verify',doc({...child,inputs:[set(),record(wrongResult)]}),'--links',doc(parent)).failedLink.reason,'result');
  const later=base({inputs:[set(),past,group('g',[B],A)],successor:'g',steps:child.steps});
  eq(amounts(later),[]);
  eq(report(later,plan(later)).successorSources,[B]);
  eq(report({...later,successor:undefined,groups:'g'},plan({...later,successor:undefined,groups:'g'})).unmergedSubjects,[B]);
  const dated=base({chain:nat,inputs:[cal,{...record(plan(base({inputs:[set('who',[A])],decision:decision(4,'who')}))),index:'0',bindings:'calendar'}],steps:[grant('past')]});
  eq(amounts(dated),[alloc(Q)]);
  const earlier=base({inputs:[set(),{...balances[0],snapshot:{...block(),blockTime:'8'}}]});
  const tooSoon=base({inputs:[set(),record(plan(earlier),'early','7')]});
  const conflict=run('verify',doc(tooSoon),'--links',doc(earlier));
  eq([conflict.error,conflict.status,conflict.ancestry,conflict.parents],['E_RECORD','inconsistent','incomplete',1]);
  const inherited=base({decision:decision(7),inputs:[set(),balances[0],record(plan(earlier),'early','6')]});
  eq(run('verify',doc(inherited),'--links',doc(earlier)).error,'E_BINDING');
  const data='address,value\r\n"'+X+'","4"\r\n'+Y+',1\r\n', csv=file('data.csv',data);
  const imported={evidence:hash(data),rows:[{address:X,value:'4'},{address:Y,value:'1'}]};
  eq(run('csv','scores',ext,csv),imported);
  err('E_CSV','csv','bad','1',missing);
  err('E_CSV','csv','set','1',file('bad.csv','address\n'+A+'\n'+A+'\n \n'));
  err('E_DUPLICATE','csv','set','1',file('bad.csv','address\n'+A+'\n'+A));
  const csvInput={...scores('who',[4,1],[X,Y]),snapshot:{kind:'csv',at:'1',chain:ext,evidence:imported.evidence}};
  const ticket={kind:'right',id:'entry'},claim={chain:'1',opens:'3',until:'20',method:'test'};
  const ticketPlan=base({inputs:[csvInput],chain:ext,unit:ticket,budget:'5',claim,decision:decision(2,'who'),steps:[amountGrant('who')]});
  const tp=doc(ticketPlan),tr=plan(ticketPlan);
  eq(run('check-csv',tp,'who',csv),{...imported,id:'who',planHash:digest(ticketPlan)});
  err('E_EVIDENCE','check-csv',tp,'who',file('diff.csv',data.trimEnd()));
  err('E_REF','check-csv',tp,'x',missing);
  const j0={janus:V,planHash:digest(ticketPlan),resultHash:digest(tr),claims:[]};
  const row={phase:'p',subject:X,address:A,at:'4',evidence:P};
  const j1={...j0,claims:[row]},j2={...j0,claims:[row,{...row,at:'6',subject:Y,evidence:Q}]};
  const receipt={janus:V,planHash:j0.planHash,resultHash:j0.resultHash,journalHash:digest(j1),routes:[{...row,amount:'4'}],unclaimed:[alloc(Y)]};
  eq(run('claims',tp,doc(j1)),receipt);
  eq(run('extend-claims',tp,doc(j0),doc(j1)),receipt);
  err('E_PREFIX','extend-claims',tp,doc(j1),doc(j1));
  err('E_DUPLICATE','claims',tp,doc({...j1,claims:[row,row]}));
  err('E_REF','claims',doc(p),missing);
  eq(run('verify-claims',tp,doc(j1),doc(receipt),'--journal-hash',digest(j1)).status,'matched');
  eq(run('verify-claims',tp,missing,missing,'--result-hash',P).status,'integrity');

  const supply=(plans,extra={})=>({janus:V,id:'book',source:'test',inventory:[{chain:'1',unit:spot,capacity:'8',committed:'0'}],evidence:[],plans,...extra});
  const first=supply([p]), both=supply([p,{...p,id:'next'}]);
  const bookR=run('book',doc(first));
  eq(bookR,{janus:V,bookHash:digest(first),entries:[{planHash:digest(p),resultHash:digest(r),awarded:'3'}],balances:[{...first.inventory[0],awarded:'3',remaining:'5'}]});
  eq(run('extend',doc(first),doc(both)),run('book',doc(both)));
  err('E_PREFIX','extend',doc(first),doc(first));
  err('E_PLAN','book',doc(supply([{}])));
  err('E_SCHEMA','book',doc(supply([null])));
  err('E_STOCK','book',doc(supply([{}],{inventory:[{...first.inventory[0],capacity:too}]})));
  err('E_DUPLICATE','book',doc(supply([p,p])));
  err('E_LINK','book',doc(supply([child,parent])));
  err('E_COMMITTED','book',doc(supply([child],{evidence:[parent]})));
  err('E_INVENTORY','book',doc(supply([p,{...p,id:'second'},{...p,id:'third'}])));
  const bookCheck=run('verify-book',doc(first),doc(bookR));
  eq(bookCheck.entry,'none');
  eq(bookCheck.openingEvidence,[{chain:'1',unit:spot,committed:'0',attributed:'0',unattributed:'0'}]);
  eq(bookCheck.planWarnings,[{planHash:digest(p),undated:true}]);
  const reserved={chain:ext,unit:ticket,capacity:'10',committed:'0'};
  const original=supply([ticketPlan],{inventory:[reserved]});
  const addition={...ticketPlan,id:'new',decision:decision(7)};
  delete addition.claim;
  const replacement=supply([addition],{inventory:[{...reserved,committed:'5'}],evidence:[ticketPlan],supersedes:digest(original),opening:decision(5),closing:[digest(j1)]});
  const old=doc(original),next=doc(replacement);
  const rep=run('replace',old,next,doc(j1));
  eq(rep,{janus:V,previousHash:digest(original),bookHash:digest(replacement),status:'reconciled',lineage:true,reserves:true,awards:[
    {planHash:j0.planHash,...alloc(X,4),before:'0',after:'0',carried:'4',routed:true,state:'carried'},
    {planHash:j0.planHash,...alloc(Y),before:'0',after:'0',carried:'1',routed:false,state:'carried'}
  ]});
  eq(run('carry',next,tp,doc(j2)),run('claims',tp,doc(j2)));
  err('E_CLOSING','carry',next,tp,doc(j0));
  err('E_CLOSING','replace',old,next);
  err('E_CLOSING','replace',old,next,bad);
  eq(run('verify-replacement',old,next,doc(rep),doc(j1),'--previous-hash',digest(original),'--book-hash',digest(replacement),'--receipt-hash',digest(rep)).status,'matched');
  const releases=[{planHash:j0.planHash,phase:'p',recipient:X,amount:'1',evidence:P}];
  const released=doc({...replacement,releases});
  const mismatch=run('replace',old,released,doc(j1));
  eq(mismatch.awards[0].state,'routedConflict');
  eq(successful(mismatch),false);
  const vrep=run('verify-replacement',old,released,doc(mismatch),doc(j1));
  eq([vrep.comparison,vrep.status,vrep.ok,vrep.sources.length],['matched','disagreement',false,2]);
  err('E_RELEASED','carry',released,tp,doc(j2));
  // Multiple requests share a transport only. None share executor state.
  const stream=new (require('node:stream').PassThrough)(), replies=[];
  require('./reader.cjs').batch(stream,line=>replies.push(JSON.parse(line)));
  const request=JSON.stringify(['verify',tp,doc(tr),'--links']);
  stream.write('not json\n[]\r\n'+JSON.stringify(['plan',bad])+'\r\n'+request.slice(0,6));
  stream.write(request.slice(6)+'\n'+JSON.stringify(['plan',tp])+'\n');
  stream.end();
  eq(replies.length,5);
  eq(replies.map(r=>r.status??r.error??r.planHash),['usage','usage','E_JSON','matched',digest(ticketPlan)]);
  const big=file('large','');
  fs.truncateSync(big,32*1024*1024+1);
  eq(run('plan',big),{ok:false,status:'limit'});
  const incomplete=run('verify',doc(child),'--links',big,missing);
  eq([incomplete.status,incomplete.ancestry,incomplete.failedLink,incomplete.sources.length],['limit','incomplete',undefined,2]);
  eq(run('verify',doc(child),'--links',big,doc(parent)).status,'linked');
  eq(run('verify',doc(p),big).resultHash,digest(r));
  eq(run('verify-claims',tp,big,missing).resultHash,digest(tr));
  eq(run('verify-replacement',old,next,big,doc(j1)).receiptHash,digest(rep));
  err('E_JSON','plan',file('too deep','{"janus":1,"deep":'+'['.repeat(128)+']'.repeat(128)+'}'));
  const noDigest=doc({a:1});
  eq(run('verify',noDigest,doc({error:'E_SCHEMA'}),'--plan-hash',hash('{"a":1}')).status,'integrity');
  const bookInvalid=doc({...first,plans:[{janus:'wd16'}]});
  err('E_PLAN','book',bookInvalid);
  eq(run('verify-book',bookInvalid,doc({error:'E_PLAN'})).comparison,'matched');
  eq(run('verify-replacement',missing,bookInvalid,doc({error:'E_PLAN'})).comparison,'matched');
  err('E_PLAN','extend',missing,bookInvalid);
  err('E_PLAN','replace',missing,bookInvalid);
  err('E_PLAN','carry',bookInvalid,missing,missing);
  err('E_JSON','extend-claims',tp,missing,bad);
  eq(run('verify-claims',tp,doc({...j0,janus:'old'}),doc({error:'E_VERSION'})).comparison,'matched');
  err('E_LINK','claims',tp,doc({...j1,resultHash:Z}));
  err('E_CLAIM','claims',tp,doc({...j1,claims:[{...row,at:claim.until}]}));
  eq(run('verify',doc(p),doc(r),'--result-hash',digest(r),'--links',doc(r)).unused,1);
  const shared=base({decision:decision(3,'who')});
  const shared2={...shared,id:'another'};
  const sharedBook=supply([shared2,shared]);
  const sharedReport=run('verify-book',doc(sharedBook),doc(run('book',doc(sharedBook))));
  eq(sharedReport.sharedPositions,[{at:'3',index:'0',planHashes:[digest(shared),digest(shared2)].sort()}]);
  eq(sharedReport.planWarnings.map(w=>w.winnersOnly),[true,true]);
  // Systematically replace every nested member in a sample of valid documents
  // with a forbidden null. Check the public path rejects without exceptions.
  const scratch=file('mutation','');
  function prohibitNull(root,target=root){
    for(const name of Object.keys(target)){
      const previous=target[name];target[name]=null;
      fs.writeFileSync(scratch,JSON.stringify(root));
      eq(run('plan',scratch).error,target===root&&name==='janus'?'E_VERSION':'E_SCHEMA');
      target[name]=previous;
      if(previous&&typeof previous==='object')prohibitNull(root,previous);
    }
  }
  for(const doc of [nativePlan,measured('sets'),dated,pp,time('average'),ticketPlan,mp,ranked,priority,derived(calc('sqrt',[4])),child]){
    prohibitNull(JSON.parse(JSON.stringify(doc)));
  }
  // Compare the indexed draw to a literal candidate scan, and bulk rounds
  // to unit-by-unit grants. All populations and seeds are deterministic.
  for(let n=1;n<=12;n++){
    const addresses=Array.from({length:n},(_,i)=>'0x'+(n-i).toString(16).padStart(40,'0'));
    const weight=addresses.map((a,i)=>(i+1)**2);
    const pop=scores('weights',weight,addresses);
    const ordered=set('priority',addresses,'list');
    const seed=hash('synthetic draw '+n);
    const draw={id:'sample',op:'draw',seed,from:'priority',count:String(n),weights:'weights'};
    const match={id:'m',op:'match',groups:[{input:'sample',seats:String(n)}]};
    const selection=base({inputs:[pop,ordered],steps:[draw,match,grant('m','1','12')]});
    const left=addresses.map((a,i)=>({a,w:BigInt(weight[i])})).reverse();
    let total=left.reduce((s,x)=>s+x.w,0n),counter=0;
    const expected=[];
    while(left.length){
      const range=1n<<256n;
      const rnd=BigInt('0x'+hash('janus:2:draw:'+seed+':sample:'+counter++));
      if(rnd>=range-range%total)continue;
      let offset=rnd%total,i=0;
      while(offset>=left[i].w)offset-=left[i++].w;
      const [winner]=left.splice(i,1);
      expected.push(winner.a);
      total-=winner.w;
    }
    eq(plan(selection).matches[0].rows.map(x=>x.recipient),expected);
    const tie={...rank,from:'priority',by:[{input:'equal',direction:'desc'}]};
    const tieOrder=addresses.slice().sort((a,b)=>{
      const k=a=>hash('janus:2:tie:'+R+':rank:'+a);
      return k(a)<k(b)?-1:1;
    });
    const tied={...selection,inputs:[ordered,scores('equal',addresses.map(()=>1),addresses)],
      steps:[tie,{...match,groups:[{input:'rank',seats:String(n)}]},grant('m','1','12')]};
    eq(plan(tied).matches[0].rows.map(x=>x.recipient),tieOrder);
    for(const cap of [0,1,7,28,80]){
      const round={...amountGrant('priority','weights',String(cap)),rounds:true};
      const roundPlan=base({inputs:[ordered,pop],steps:[round],perRecipient:'5',budget:'39'});
      const count=addresses.map(()=>0);
      let budget=Math.min(cap,39);
      for(let k=0;k<5;k++)for(let i=0;i<n&&budget;i++){
        if(count[i]<weight[i]){count[i]++;budget--}
      }
      eq(amounts(roundPlan),addresses.flatMap((a,i)=>count[i]?[alloc(a,count[i])]:[]).reverse());
    }
  }
  const values=[MAX,MAX,'0'];
  eq(amounts(derived(calc('mul',values))),[]);
  // A later record without a decision can only assert a position at or
  // before its own claim opening. Every parent edge checks the expected unit.
  const undated={...parent,decision:undefined,claim};
  const undatedRecord=record(plan(undated),'past','4');
  const late=base({inputs:[set(),undatedRecord]});
  const early=base({inputs:[set(),{...undatedRecord,at:'3'}]});
  eq(run('verify',doc(late),'--links',doc(undated)).error,'E_RECORD');
  eq(run('verify',doc(early),'--links',doc(undated)).entry,'uncommitted');
  const repeated=base({inputs:[set(),past,{...past,id:'second',expectedUnit:coin}]});
  eq(run('verify',doc(repeated),'--links',doc(parent)).failedLink.id,'second');
  err('E_LINK','book',doc(supply([parent,repeated])));
  const rejectedParent=doc({bad:true});
  const rejectedRecord=record({...prior,planHash:digest({bad:true})});
  eq(run('verify',doc(base({inputs:[set(),rejectedRecord]})),'--links',rejectedParent).failedLink.reason,'rejected');
  const day={...scores('day',[0],[P]),kind:'metric6529',state,metric:'tdh',tdhDay:'none'};
  const level={...day,id:'level',metric:'level',rows:[{address:P,value:'201'}]};
  const standing=base({chain:nat,inputs:[day,level],steps:[grant('level')]});
  eq(amounts(standing),[alloc(P)]);
  reject('E_BINDING',{...standing,inputs:[day,{...level,tdhDay:'1'}]});
  reject('E_SCHEMA',{...standing,inputs:[day,{...level,metric:'category-rep',tdhDay:undefined,category:'f'.repeat(64)}]});
  const nativeUnit={kind:'nft6529',workId:R,classIndex:'1',serial:'1'};
  reject('E_SCHEMA',{...standing,unit:nativeUnit,budget:'2'});
  const natives=[coin6529,{...coin6529,id:'coins2',rows:[],mapping:[],decimals:'1'}];
  reject('E_BINDING',{...nativePlan,inputs:[...natives,metric]});
  const cross={...csvInput,mapping:map([X,A],[Y,B])};
  const sso={...cross,id:'login',snapshot:{...cross.snapshot,kind:'sso',evidence:Z},mapping:map([X,B],[Y,B])};
  reject('E_BINDING',base({inputs:[cross,sso]}));
  reject('E_BINDING',base({inputs:[cross,{...cross,id:'more',rows:cross.rows.slice().reverse()}]}));
  const alternate={...sso,snapshot:{...sso.snapshot,at:'2'}};
  eq(amounts(base({inputs:[cross,alternate]})),[alloc(A),alloc(B)]);
  const after=doc({...replacement,closing:[digest(j0)],releases});
  const releaseReport=run('replace',old,after,doc(j0));
  eq([releaseReport.status,releaseReport.awards[0].state,releaseReport.awards[0].carried],['reconciled','released','3']);
  const secondNew={...replacement,opening:decision(9),supersedes:releaseReport.bookHash,closing:[digest(j0)],evidence:[ticketPlan,addition],
    inventory:[{...reserved,capacity:'16',committed:'11'}],plans:[{...addition,id:'third',decision:decision(10)}]};
  const revision=run('replace',after,doc(secondNew),doc(j0));
  eq([revision.status,revision.awards[0].state],['disagreement','revisionConflict']);
  err('E_CLOSING','replace',after,doc({...secondNew,closing:[digest(j1)]}),doc(j1));
  const unlinked={...replacement,evidence:[]};
  const dropped=run('replace',old,doc(unlinked),doc(j1));
  eq([dropped.status,dropped.lineage,dropped.awards[0].state],['disagreement',false,'missing']);
  const many=base({inputs:[set('who',Array.from({length:10000},(_,i)=>'0x'+(i+1).toString(16).padStart(40,'0')))],steps:[grant('who','1','10000')]});
  eq(plan(many).allocations.length,10000);
  const ancestors=[];
  let item=base({inputs:[set('who',[A])],decision:decision(0,'who')});
  for(let i=1;i<=100;i++){
    const res=plan(item);ancestors.push(doc(item));
    item=base({inputs:[record(res)],decision:decision(i,'past'),steps:[grant('past')]});
  }
  const ancestry=run('verify',doc(item),'--links',...ancestors.reverse());
  eq([ancestry.status,ancestry.parents,ancestry.sources.length,ancestry.entry],['linked',100,101,'committed']);
  console.log('Passed '+count+' assertions including 10000 recipients and 100 ancestors.');
}finally{
  for(const item of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,item));
  fs.rmdirSync(dir);
}
