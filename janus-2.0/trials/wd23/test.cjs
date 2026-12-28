'use strict';
const {command,batchLine}=require('./reader.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const dir=path.join(__dirname,'cases'),requests=[];
fs.mkdirSync(dir,{recursive:true});
const json=JSON.stringify,sha=s=>crypto.createHash('sha256').update(s).digest('hex');
function bytes(name,content){
  const p=path.join(dir,name);fs.writeFileSync(p,content);return p
}
const file=(name,v)=>bytes(name+'.json',json(v)+'\n');
function run(...args){
  requests.push(args);
  const r=JSON.parse(json(command(args)));
  assert.deepEqual(JSON.parse(json(batchLine(Buffer.from(json(args))))),r);
  return r
}
const err=(code,...args)=>assert.deepEqual(run(...args),{error:'E_'+code});
const status=(s,...args)=>{const r=run(...args);assert.equal(r.status,s,json(r).slice(0,300));return r};
const digest=f=>run('digest',f).digest;
const janus='2.0-wd23',z='0'.repeat(64),h=n=>n.toString(16).padStart(64,'0'),w=n=>'0x'+n.toString(16).padStart(40,'0');
const [a,b,c,d]=[1,2,3,4].map(w),chain='1',unit={kind:'spot',id:'pass'},base={janus,id:'entry',chain,unit};
const input=(id,kind,rows,opts={})=>({id,kind,source:'synthetic',method:'controlled',rows,...opts});
const list=input('guests','list',[c,b,a]),decision={at:'10',index:'2',population:'guests'};
const grant=(from='guests',amount='1',cap='3')=>({id:'pay',op:'grant',from,phase:'entry',amount,cap});
const P={...base,decision,inputs:[list],steps:[grant()]};
const plan=(id,p)=>{const f=file(id,p),r=run('plan',f);assert.ok(r.planHash,id+' '+json(r));return r};
const bad=(id,p,e)=>err(e,'plan',file(id,p));
const alloc=r=>r.allocations.map(v=>[v.recipient,v.amount]);
const missing=path.join(dir,'absent');
const unknown=bytes('bad.txt','{"a":true,"\\u0061":false}');
err('JSON','digest',unknown);
for(const [i,line] of ['"\u0000"','"\\ud800"','\ufefftrue','false,','00','[1,]','{"x":NaN}','[1 2]',Buffer.from([0xff]),'['.repeat(129)+']'.repeat(129)].entries())
  err('JSON','digest',bytes('malformed'+i+'.txt',line));
for(const [i,line] of ['0','1e9999','null','{"ok":[null]}','9'.repeat(5000)].entries())
  err('DIGEST','digest',bytes('number'+i+'.txt',line));
const depth='['.repeat(128)+']'.repeat(128);
assert.equal(digest(bytes('depth.txt',depth)),sha(depth));
assert.equal(digest(bytes('utf16.txt','{"\\ue000":true,"😀":false,"10":[],"2":{}}')),sha('{"10":[],"2":{},"😀":false,"\ue000":true}'));
assert.equal(digest(bytes('key.txt','{"__proto__":true}')),sha('{"__proto__":true}'));
for(const line of ['','["verify",NaN]','["verify","\\udfff"]','["verify",{"a":true,"a":false}]','\ufeff["verify"]','{}','["verify",+1]'])
  assert.deepEqual(batchLine(Buffer.from(line)),{ok:false,status:'usage'});
for(const line of ['9'.repeat(5000),'1e9999','['.repeat(10000)+']'.repeat(10000)])
  assert.equal(batchLine(Buffer.from('["verify",'+line+']')).authority,'unchecked');
for(const name of ['verify','verify-claims','verify-book','verify-replacement']){
  assert.equal(status('usage',name,7).settlement,'unchecked');
  status('usage',name,missing,'--foo','1')
}
status('usage','batch');status('usage','plan',missing,'--bogus');status('usage','verify',missing,'--plan-hash','x');
status('usage','verify',missing,'--links','--plan-hash','bad');status('usage','verify',missing,missing,'--result-hash','x','--result-hash','y');
status('unavailable','plan',missing);status('unavailable','verify','\u0000','--links');
const basic=file('basic',P),result=plan('basic',P),published=file('basic-result',result);
assert.deepEqual(result.decision.entered,[a,b,c]);assert.equal(result.planHash,digest(basic));
assert.equal(status('linked','verify',basic,'--links').entry,'none');
assert.equal(status('matched','verify',basic,published,'--result-hash',digest(published),'--plan-hash',digest(basic)).winnersOnly,true);
status('integrity','verify',basic,'--result-hash','bad','--links');
status('integrity','verify',unknown,'--plan-hash','bad','--links');
status('rejected','verify',unknown,file('bad-result',{error:'E_JSON'}));
assert.equal(status('unavailable','verify',unknown,missing).error,'E_JSON');
assert.equal(status('integrity','verify',unknown,unknown).error,'E_JSON');
assert.equal(status('disagreement','verify',basic,file('numeric',[false,1])).suppliedHash,undefined);
assert.ok(status('disagreement','verify',basic,file('boolean',true)).suppliedHash);
err('SEED','commit-seeds',basic);
bad('version',{...P,janus:null},'VERSION');
bad('shape',{...P,extra:'x'},'SCHEMA');
bad('id',{...P,steps:[grant(),grant('missing')]},'ID');
bad('ref',{...P,steps:[grant('missing')]},'REF');
bad('duplicate',{...P,inputs:[{...list,rows:[b,a,b]}]},'DUPLICATE');
bad('delivery',{...P,delivery:[]},'DELIVERY');
bad('cap',{...P,steps:[grant('guests','2')]},'CAP');
bad('budget',{...P,budget:'2'},'BUDGET');
bad('limit',{...P,perRecipient:'0'},'LIMIT');
const MAX=String((1n<<256n)-1n);
bad('overflow',{...P,steps:[grant('guests',MAX,MAX)]},'OVERFLOW');
const scores=(id,ns)=>input(id,'scores',ns.map((v,i)=>({address:w(i+1),value:String(v)})));
const draw={id:'pick',op:'draw',seed:z,from:'guests',count:'3'};
const rounds={...grant('pick','3','6'),rounds:true};
for(const [i,ns,order] of [[0,null,[c,b,a]],[1,[1,2,4],[c,a,b]],[2,[1n<<254n,1,1n<<255n],[a,c,b]]]){
  const p={...P,inputs:ns?[list,scores('w',ns)]:[list],steps:[ns?{...draw,weights:'w'}:draw,{...rounds,cap:'1'}]};
  const r=plan('draw'+i,p);assert.equal(r.allocations[0].recipient,order[0]);
  const q=plan('draw2nd'+i,{...p,steps:[p.steps[0],{...rounds,cap:'2'}]});
  assert.deepEqual(q.allocations.map(a=>a.recipient),order.slice(0,2).sort())
}
const seeded={...P,inputs:[list,scores('w',[2,2,2])],steps:[{id:'ordered',op:'rank',from:'guests',by:[{input:'w',direction:'asc'}],tieSeed:h(1)},{...draw,from:'ordered',seed:h(2)},rounds]};
const seedPath=file('seeded',seeded),commit=run('commit-seeds',seedPath);
assert.deepEqual(commit.steps,['ordered','pick']);assert.equal(commit.commitment,digest(file('projected',commit.projection)));
for(const when of ['01','11','-1'])err('SEED','check-seeds',seedPath,commit.commitment,when);
assert.equal(run('check-seeds',seedPath,commit.commitment,'10').eventAt,'10');
err('SEED','check-seeds',seedPath,z);err('SEED','check-seeds',basic,z);
const weightPlan=ns=>({...P,inputs:[list,scores('w',ns)],steps:[{...draw,weights:'w',count:'0'},grant()]});
bad('missing',weightPlan([0]),'MISSING');bad('weight',weightPlan([0,MAX,1]),'WEIGHT');bad('weight-sum',weightPlan([1,MAX,1]),'OVERFLOW');
const calc=(id,fn,...args)=>({id,op:'calc',fn,from:'guests',args:args.map(s=>/^-?\d+$/.test(s)?{constant:s}:{input:s})});
const variable=(quantities,from='guests')=>({id:'award',op:'grant',phase:'a',from,quantities,cap:'30000'});
const scorePlan={...P,inputs:[list,scores('w',[2,3,3])],steps:[calc('q','div','-1','2'),calc('s','add','q','w'),calc('v','percentile','s'),variable('v')]};
assert.deepEqual(alloc(plan('pct',scorePlan)),[[b,'7500'],[c,'7500']]);
bad('domain',{...P,steps:[calc('q','div','1','0'),grant()]},'DOMAIN');
bad('negative',{...P,steps:[calc('q','div','-1','2'),variable('q')]},'DOMAIN');
const splitPlan={...P,unit:{kind:'native',decimals:'18'},budget:'100',perRecipient:'50',inputs:[list,scores('w',[8,1,1])],
 steps:[{id:'p',op:'split',from:'guests',weights:'w',phase:'x',cap:'100'}]};
assert.deepEqual(alloc(plan('split',splitPlan)),[[a,'50'],[b,'25'],[c,'25']]);
const groups=[[a,b],[b,c],[a,b]],m={...base,inputs:groups.map((rows,i)=>input('g'+i,'list',rows)),steps:[
 {op:'match',id:'match',groups:groups.map((_,i)=>({input:'g'+i,seats:'1'}))},grant('match')]};
assert.deepEqual(plan('match',m).matches[0].rows.map(r=>r.recipient),[a,c,b]);
const snapshot={chain,number:'9',hash:'0x'+h(2),blockTime:'7'};
const coin=(id,rows,contract=a)=>input(id,'balances',scores(id,rows).rows,{asset:{kind:'erc20',contract,decimals:'2'},snapshot});
const g=input('g','groups',[{address:b,representative:a}]);
const coins={...base,inputs:[coin('u',[1,2]),coin('v',[3,4],c),g],groups:'g',steps:[{op:'portfolio',id:'sum',sources:['u','v'],policy:'equal'},variable('sum','sum')]};
assert.deepEqual(alloc(plan('portfolio',coins)),[[a,'10']]);
bad('portfolio-dupe',{...coins,inputs:[coins.inputs[0],coin('v',[1,2]),g]},'PORTFOLIO');
bad('overlap',{...coins,inputs:[coins.inputs[0],coin('v',[1,3]),g]},'BINDING');
bad('group',{...coins,inputs:[...coins.inputs,input('bad','groups',[{address:a,representative:a}])]},'GROUP');
bad('map',{...P,inputs:[list,{...coin('bal',[1]),snapshot:{...snapshot,chain:'2'},mapping:[]}]},'MAP');
const hist=input('hist','history',[{address:a,opening:'1',changes:[{at:'4',index:'0',value:'0'},{at:'4',index:'1',value:'1'}]}],{start:'0',end:'10'});
const time={id:'t',op:'time',history:'hist',metric:'continuous',threshold:'1'};
assert.deepEqual(alloc(plan('time',{...base,inputs:[hist],steps:[time,variable('t','t')]})),[[a,'6']]);
const cal=input('cal','bindings',[{address:a,openingSubject:c,changes:[{at:'3',index:'0',subject:b}]}],{start:'0',end:'11',network:chain,evidence:z});
const dated={...base,inputs:[cal,{...hist,bindings:'cal'}],steps:[{...time,metric:'duration'},variable('t','t')]};
assert.deepEqual(alloc(plan('dated',dated)),[[b,'7'],[c,'3']]);
bad('timeline',{...dated,inputs:[{...cal,rows:[]},dated.inputs[1]]},'TIMELINE');
const asset={kind:'erc721',contract:d,tokenId:'0'},h1={...hist,asset,network:chain};
bad('two-owners',{...P,inputs:[list,h1,{...h1,id:'other',rows:[{...hist.rows[0],address:b}]}]},'BINDING');
const nat='6529:'+z,state={chain:nat,height:'1',root:z,at:'finalized',rules:'test'},mapping=[{address:a,recipient:h(1)},{address:b,recipient:h(1)}];
const nativeInputs=[input('coin','coin6529',scores('c',[1,2]).rows,{state,mapping,decimals:'0',assetId:z}),
 input('nft','nft6529',mapping.map((m,i)=>({address:m.address,serial:String(i+1),quantity:'1'})),{state,mapping,workId:z,classIndex:'1'}),
 input('rep','metric6529',[{address:h(1),value:'-2'}],{state,metric:'rep'})];
const nativePlan={...base,chain:nat,inputs:nativeInputs,steps:[{id:'sets',op:'measure',metric:'sets',tokenIds:['1','2'],from:'nft'},
 {...calc('points','add','sets','coin','rep'),from:'sets'},variable('points','points')],delivery:[{subject:h(1),wallet:b}]};
assert.deepEqual(alloc(plan('native',nativePlan)),[[h(1),'2']]);
const external='external:'+h(3),alias='x:'+h(9);
const csv=bytes('data.csv','"address","value"\r\n"'+alias+'","10"\r\n');
const imported=run('csv','scores',external,csv);
assert.equal(imported.evidence,sha(fs.readFileSync(csv)));
err('CSV','csv','set','01',missing);err('DUPLICATE','csv','set',chain,bytes('dup.csv','address\n'+a+'\n'+a));
const ext={...base,chain:external,unit:{kind:'right',id:'x'},budget:'3',inputs:[input('register','scores',imported.rows,{snapshot:{kind:'csv',chain:external,at:'1',evidence:imported.evidence}})],steps:[grant('register')]};
const extPath=file('external',ext);
assert.equal(run('check-csv',extPath,'register',csv).evidence,imported.evidence);
err('EVIDENCE','check-csv',extPath,'register',bytes('different.csv','address,value\n'+alias+',10'));

function record(id,result,hash,more={}){
  return {id,kind:'record',source:'synthetic',method:'replay',at:result.decision?.at??'10',index:result.decision?.index??'0',result,resultHash:hash,...more}
}
const parentRec=record('prev',result,digest(published));
const child={...base,id:'child',decision:{at:'11',index:'0'},inputs:[parentRec,list],
 steps:[{op:'participation',from:'guests',id:'count',metric:'wins',records:['prev']},variable('count')]};
const childPath=file('child',child),childResult=plan('child',child);
const childPub=file('child-result',childResult);
const link=(p,...parents)=>['verify',p,'--links',...parents];
const linked=status('linked',...link(childPath,missing,unknown,basic,basic));
assert.equal(linked.ancestry,'verified');assert.equal(linked.parents,1);assert.equal(linked.unused,3);assert.equal(linked.entry,'committed');
assert.deepEqual(linked.uncheckedUnits,['prev']);
assert.equal(status('unavailable',...link(childPath)).failedLink.reason,'missing');
assert.equal(status('matched','verify',childPath,childPub,'--links',basic).sources.length,3);
assert.equal(status('disagreement','verify',childPath,published,'--links').ancestry,'unchecked');
const badUnit=file('wrong-unit',{...child,inputs:[{...parentRec,expectedUnit:{kind:'right',id:'pass'}},list]});
assert.equal(status('disagreement',...link(badUnit,basic)).failedLink.reason,'unit');
const forged=file('wrong-result',{...result,grants:[{...result.grants[0],unused:'1'}]});
const forgedChild=file('forged-child',{...child,inputs:[record('prev',JSON.parse(fs.readFileSync(forged)),digest(forged)),list]});
assert.equal(status('disagreement',...link(forgedChild,basic)).failedLink.reason,'result');
bad('wrong-pos',{...child,inputs:[{...parentRec,index:'1'},list]},'RECORD');
const observed={...P,inputs:[list,coin('obs',[1])]},observedPath=file('observed',observed);
const observedResult=plan('observed',observed),obsRec=record('prev',observedResult,digest(file('obs-result',observedResult)));
const conflict={...child,inputs:[obsRec,list,coin('obs',[3])]};
assert.equal(status('inconsistent',...link(file('conflict',conflict),observedPath)).error,'E_BINDING');
const current={...child,inputs:[parentRec,list,g,input('g2','groups',[{address:c,representative:b}])],groups:'g',successor:'g2'};
const warnings=status('linked',...link(file('warnings',current),basic));
assert.deepEqual(warnings.successorSources,[c]);assert.deepEqual(warnings.unmergedSubjects,[b]);
const undated={...base,inputs:[list],steps:[grant()]},uPath=file('undated',undated);
const uResult=plan('undated',undated),undatedRec=record('prev',uResult,digest(file('undated-result',uResult)));
assert.equal(status('linked',...link(uPath)).undated,true);
bad('uncommitted-loss',{...child,inputs:[undatedRec,list],steps:[{...child.steps[0],metric:'losses'},variable('count')]},'RECORD');
const inventory=[{chain,unit,capacity:'12',committed:'0'}];
const B={janus,id:'box',source:'issuer',inventory,evidence:[],plans:[P]};
const oldPath=file('book',B),receipt=run('book',oldPath);assert.equal(receipt.balances[0].remaining,'9');
const bookPub=file('receipt',receipt);
assert.equal(status('matched','verify-book',oldPath,bookPub,'--book-hash',digest(oldPath),'--receipt-hash',digest(bookPub)).continuity,'unchecked');
const appended=file('extended',{...B,plans:[P,child]});
assert.equal(run('extend',oldPath,appended).balances[0].remaining,'6');
err('PREFIX','extend',oldPath,oldPath);
err('LINK','book',file('reverse',{...B,plans:[child,P]}));
err('LINK','book',file('unused',{...B,evidence:[undated]}));
err('PLAN','book',file('bad-plan',{...B,plans:[{...P,janus:true}]}));
err('COMMITTED','book',file('undated-book',{...B,plans:[undated]}));
err('UNLISTED','book',file('unlisted',{...B,plans:[{...P,unit:{...unit,id:'alternative'}}]}));
err('DUPLICATE','book',file('dupe',{...B,inventory:inventory.concat(inventory)}));
err('INVENTORY','book',file('too-many',{...B,inventory:[{...inventory[0],capacity:'2'}]}));
err('STOCK','book',file('stock',{...B,inventory:[{...inventory[0],capacity:'1',committed:'2'}]}));
err('SCHEMA','book',file('bad-stock',{...B,inventory:[{...inventory[0],unit:{kind:'native',decimals:'256'}}]}));
err('ASSET','book',file('mismatch',{...B,inventory:inventory.concat([asset,coin('bal',[1],d).asset].map(unit=>({...inventory[0],unit,capacity:'1'})))}));
const claim={chain:external,opens:'10',until:'30',method:'simulated'},C={...P,claim,steps:[grant('guests','2','6')]},cf=file('claim',C),cr=plan('claim',C);
const journal={janus,planHash:digest(cf),resultHash:digest(file('claim-result',cr)),claims:[]};
const j0=file('empty',journal);
const route={at:'11',phase:'entry',subject:a,address:alias,evidence:h(1)},j1=file('claim-one',{...journal,claims:[route]});
const j2=file('claim-two',{...journal,claims:[route,{...route,subject:b,evidence:h(2),at:'13'}]});
const jr=run('claims',cf,j1);assert.equal(jr.routes[0].amount,'2');assert.equal(jr.unclaimed.length,2);
assert.deepEqual(run('extend-claims',cf,j0,j1),jr);err('PREFIX','extend-claims',cf,j1,j1);
err('REF','claims',basic,missing);
err('CLAIM','claims',cf,file('late',{...journal,claims:[{...route,at:'30'}]}));
err('DUPLICATE','claims',cf,file('double',{...journal,claims:[route,route]}));
err('LINK','claims',cf,file('unlinked',{...journal,resultHash:z}));
const jp=file('claims-receipt',jr);
assert.equal(status('matched','verify-claims',cf,j1,jp,'--journal-hash',digest(j1),'--result-hash',journal.resultHash).authorization,'unchecked');
assert.equal(status('integrity','verify-claims',cf,j1,missing,'--result-hash',z).resultHash,journal.resultHash);
assert.equal(status('unavailable','verify-claims',cf,missing,jp).planHash,journal.planHash);
const previous={...B,plans:[C]},previousPath=file('prior',previous);
const release={planHash:journal.planHash,phase:'entry',recipient:b,amount:'1',evidence:h(3)};
const revision={...B,supersedes:digest(previousPath),closing:[digest(j1)],evidence:[C],opening:{at:'12',index:'0'},
 plans:[{...P,decision:{at:'13',index:'0'}}],inventory:[{...inventory[0],committed:'5'}],releases:[release]};
const nextPath=file('next',revision),handover=run('replace',previousPath,nextPath,j1);
assert.equal(handover.status,'reconciled',json(handover));assert.equal(handover.awards[1].blockedByRelease,'1');
const hp=file('handover',handover);
assert.equal(status('matched','verify-replacement',previousPath,nextPath,hp,j1,'--previous-hash',digest(previousPath),'--receipt-hash',digest(hp)).supplyEvidence,'unchecked');
const carry=run('carry',nextPath,cf,j1);assert.equal(carry.outstanding[0].remaining,'1');
err('RELEASED','carry',nextPath,cf,j2);err('CLOSING','carry',nextPath,cf,j0);
err('CLOSING','replace',previousPath,nextPath);err('CLOSING','replace',previousPath,nextPath,j2);
status('unavailable','replace',previousPath,nextPath,missing);err('REPLACE','replace',previousPath,oldPath);
const riskPath=file('routed-conflict',{...revision,releases:[{...release,recipient:a}]});
const conflictReport=status('disagreement','replace',previousPath,riskPath,j1);
assert.equal(conflictReport.awards[0].state,'routedConflict');
assert.equal(status('disagreement','verify-replacement',previousPath,riskPath,file('conflict-report',conflictReport),j1).comparison,'matched');
const nextReceipt=run('book',nextPath);
assert.equal(status('matched','verify-book',nextPath,file('next-receipt',nextReceipt)).openingEvidence[0].attributed,'5');
const second={...revision,supersedes:digest(nextPath),opening:{at:'14',index:'0'},evidence:[C,...revision.plans],plans:[{...P,decision:{at:'15',index:'0'}}],
 inventory:[{...inventory[0],committed:'8'}]};
assert.equal(run('replace',nextPath,file('second',second),j1).status,'reconciled');
// Ordering, missing-value policy, grouping, tied remainder and budget interactions.
const mix={...P,decision:{...decision,population:'joined'},budget:'4',perRecipient:'2',inputs:[list,input('other','set',[d,a]),scores('points',[1,4])],steps:[
 {id:'joined',op:'union',sources:['guests','other']},
 {id:'both',op:'intersect',sources:['guests','other']},
 {id:'count',op:'breadth',sources:['guests','other']},
 {id:'two',op:'filter',from:'joined',input:'count',min:'2',max:'2'},
 {...grant('both','1'),id:'start'},
 {id:'rest',op:'exclude',from:'joined',remove:['two']},
 {id:'free',op:'account',metric:'room',from:'joined'},
 {id:'spent',op:'account',metric:'awarded',from:'joined'},
 {id:'left',op:'account',metric:'remaining',from:'rest'},
 {id:'all',op:'take',from:'rest',remaining:true},
 {id:'some',op:'take',from:'all',bps:'6700'},
 {id:'pay',op:'grant',from:'some',quantities:'free',phase:'entry',cap:'9',rounds:true}]};
assert.deepEqual(alloc(plan('mix',mix)),[[a,'1'],[b,'1'],[c,'2']]);
bad('ceiling-ref',{...mix,perRecipient:undefined},'REF');
bad('remaining-ref',{...mix,budget:undefined},'REF');
bad('invalid-population',{...mix,decision:{...decision,population:'other'}},'RECORD');
bad('dupe-breadth',{...P,steps:[{id:'n',op:'breadth',sources:['guests','guests']},grant()]},'DUPLICATE');
bad('missing-rank',{...P,inputs:[list,scores('a',[1,2,3]),scores('b',[])],steps:[{op:'rank',id:'order',from:'guests',by:[{input:'a',direction:'desc'},{input:'b',direction:'asc'}]},grant()]},'MISSING');
const fnMix={...P,inputs:[list,scores('points',[1,9])],steps:[
 {...calc('root','sqrt','points'),args:[{input:'points',missing:'zero'}]},
 calc('v','mul','root','2'),calc('m','max','v','2'),calc('k','min','m','5'),
 calc('x','sub','k','1'),calc('q','clamp','x','2','3'),variable('q')]};
assert.deepEqual(alloc(plan('calc',fnMix)),[[a,'2'],[b,'3'],[c,'2']]);
const holdings=input('wallet','holdings',[
 {address:a,tokenId:'0',quantity:'4'},{address:b,tokenId:'0',quantity:'1'},{address:b,tokenId:'1',quantity:'3'},
 {address:c,tokenId:'0',quantity:'1'}],{snapshot,asset:{kind:'erc1155',contract:c}});
const editions={...base,inputs:[holdings,g],groups:'g',steps:[
 {op:'measure',id:'copies',metric:'copies',from:'wallet',tokenIds:['0','1'],requireAll:true},
 {op:'measure',id:'distinct',metric:'distinct',from:'wallet'},
 {op:'measure',id:'sets',metric:'sets',from:'wallet',tokenIds:['1','0']},
 {...calc('amt','add','copies','distinct','sets'),from:'sets'},variable('amt','sets')]};
assert.deepEqual(alloc(plan('editions',editions)),[[a,'13']]);
const rat={...splitPlan,perRecipient:undefined,inputs:[list,scores('w',[1,1,1])],steps:[{...splitPlan.steps[0],cap:'10'}]};
assert.deepEqual(alloc(plan('tie',rat)),[[a,'4'],[b,'3'],[c,'3']]);
const noWinner={...P,inputs:[{...list,rows:[]}],steps:[calc('invalid','sqrt','-9'),grant()]};
assert.deepEqual(alloc(plan('empty-domain',noWinner)),[]);
const groupOverflow={...base,inputs:[g,scores('combined',[MAX,1])],groups:'g',steps:[grant('combined')]};
bad('group-overflow',groupOverflow,'OVERFLOW');
const overflowingHist={...hist,rows:[{address:a,opening:MAX,changes:[]},{address:b,opening:'1',changes:[]}]};
const groupedHistory={...P,inputs:[list,g,overflowingHist],groups:'g'};
plan('unused-history',groupedHistory);bad('used-history',{...groupedHistory,steps:[time,grant()]},'OVERFLOW');
const dates={...P,inputs:[list,{...coin('obs',[1,2]),snapshot:{...snapshot,blockTime:'11'}}]};
bad('future',dates,'SCHEMA');
const splitBefore={...seeded,steps:[seeded.steps[1],grant('pick','1','0')]};
const seedOnly={...splitBefore,steps:[{...draw,seed:h(5)},splitBefore.steps[1]]};
const seedOnlyPath=file('seed-only',seedOnly);
assert.equal(run('commit-seeds',seedOnlyPath).steps.length,1);
err('CAP','check-seeds',seedOnlyPath,z);
const day=(id,metric,tdhDay)=>input(id,'metric6529',[],{state,metric,tdhDay});
bad('tdh-day',{...nativePlan,inputs:nativeInputs.concat(day('level','level','none'),day('tdh','tdh','1'))},'BINDING');
bad('zero-category',{...nativePlan,inputs:nativeInputs.concat(input('rep2','metric6529',[],{state,metric:'category-rep',category:z}))},'SCHEMA');
const nAward={...nativePlan,budget:'1',unit:{kind:'nft6529',classIndex:'1',workId:z,serial:'1'},steps:[grant('rep')]};
plan('serial',nAward);bad('serial-budget',{...nAward,budget:'2'},'SCHEMA');
const declaration={...ext.inputs[0],snapshot:{...ext.inputs[0].snapshot,kind:'sso'},mapping:[{address:alias,recipient:a}]};
const mapped={...base,inputs:[declaration],steps:[grant('register')]};
assert.deepEqual(alloc(plan('sso',mapped)),[[a,'1']]);
bad('declaration-conflict',{...mapped,inputs:[declaration,{...declaration,id:'other',snapshot:{...declaration.snapshot,kind:'register',evidence:h(7)},mapping:[{address:alias,recipient:b}]}]},'BINDING');
const noOpHistory={...h1,id:'slice',start:'2',rows:[{...h1.rows[0],changes:[{at:'3',index:'0',value:'1'},...h1.rows[0].changes]}]};
plan('overlap-ok',{...P,inputs:[list,h1,noOpHistory]});
const xTime={...undated,inputs:[list,{...coin('one',[1]),snapshot:{...snapshot,blockTime:undefined}}]},xTimeResult=plan('source-time',xTime);
const timedRecord=record('prev',xTimeResult,digest(file('source-time-result',xTimeResult)),{at:'6'});
const timedChild=file('timed-child',{...child,inputs:[list,timedRecord,coin('one',[1])]});
assert.equal(status('inconsistent',...link(timedChild,file('source-time',xTime))).error,'E_RECORD');
const matchedParent=plan('match-parent',m),mr=file('match-parent-result',matchedParent);
const altered={...matchedParent,matches:[{id:'match',rows:[{group:'g0',recipient:alias}]}]};
const matchRec=record('prev',altered,digest(file('foreign-match',altered)));
bad('wrong-match-domain',{...child,inputs:[list,matchRec]},'RECORD');
const many={...base,inputs:[input('all','set',Array.from({length:10000},(_,i)=>w(10000-i)))],steps:[grant('all','1','10000')]};
assert.equal(plan('many',many).allocations.length,10000);
let prior,priorHash;const paths=[];
for(let i=0;i<100;i++){
  const p={...base,id:'node'+i,decision:{at:String(i+1),index:'0'},inputs:prior?[record('one',prior,priorHash,{expectedUnit:unit})]:[input('one','set',[a])],steps:[grant('one')]};
  const f=file('node'+i,p);paths.push(f);prior=command(['plan',f]);assert.ok(prior.planHash);
  priorHash=command(['digest',file('result'+i,prior)]).digest
}
const graph=status('linked',...link(paths.pop(),...paths));assert.equal(graph.parents,99);assert.equal(graph.sources.length,100);
bytes('requests.jsonl',requests.map(r=>json(r)).join('\n')+'\n');
console.log(process.version,requests.length,'saved direct requests passed, mirrored via batch decoding. Largest plan 10000 rows, ancestry 100 plans.');
