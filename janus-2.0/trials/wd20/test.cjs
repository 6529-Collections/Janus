'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),reader=require('./reader.cjs');
const dir=path.join(__dirname,'cases');
fs.mkdirSync(dir,{recursive:true});
let calls=0,next=0;
function file(data){
  const name=path.join(dir,'input-'+next++);
  fs.writeFileSync(name,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data));
  return name;
}
function call(...args){calls++;return reader.command(args)}
function equal(a,b){assert.deepStrictEqual(a,b)}
const hash=x=>call('digest',file(x)).digest;
const sha=x=>createHash('sha256').update(x).digest('hex');
const janus='2.0-wd20',z='0'.repeat(64),h='a'.repeat(64),t='b'.repeat(64);
const addr=i=>'0x'+i.toString(16).padStart(40,'0');
const [a,b,c,d]=[1,2,3,4].map(addr),chain='1',unit={kind:'spot',id:'badge'},source='synthetic',method='declared';
const set={id:'pool',kind:'set',rows:[b,a,c],source};
const grant={id:'award',op:'grant',phase:'p',amount:'1',cap:'3',from:'pool'};
const basic={janus,chain,unit,id:'sale',inputs:[set],steps:[grant]};
const run=p=>call('plan',file(p)), rows=p=>run(p).allocations;
const err=(p,error)=>equal(run(p),{error:'E_'+error});
const second=at=>({at:String(at),index:'0'});
const decision={...second(10),population:'pool'};
const sample={...basic,decision};
const base=file(sample),answer=call('plan',base),published=file(answer);
equal(answer.decision.entered,[a,b,c]);
equal(answer.allocations.map(r=>r.recipient),[a,b,c]);
equal(answer.planHash,hash(sample));
equal(call('digest',file('{"2":true,"10":false}')).digest,sha('{"10":false,"2":true}'));
equal(call('digest',file('false')).digest,sha('false'));
for(const bad of ['','{}[]','\uFEFF{}','"\\ud800"','{"a":true,"\\u0061":true}',Buffer.from([255]),'['.repeat(129)+']'.repeat(129)])
  equal(call('digest',file(bad)),{error:'E_JSON'});
equal(call('digest',file('['.repeat(128)+']'.repeat(128))).digest,sha('['.repeat(128)+']'.repeat(128)));
for(const x of ['null','1.0','[{"value":0}]'])equal(call('digest',file(x)),{error:'E_DIGEST'});
err({...basic,janus:null},'VERSION');
err({...basic,janus:undefined},'SCHEMA');
err({...basic,inputs:[set,set]},'ID');
err({...basic,steps:[{...grant,from:'later'}]},'REF');
err({...basic,inputs:[{...set,rows:[a,a]}]},'DUPLICATE');
err({...basic,delivery:[]},'DELIVERY');
err({...basic,perRecipient:'0'},'LIMIT');
err({...basic,budget:'2'},'BUDGET');
err({...basic,steps:[{...grant,cap:'2'}]},'CAP');
err({...basic,steps:[{...grant,amount:String(2n**255n)}]},'OVERFLOW');
const list={...set,kind:'list',rows:[b,c,a]},scores={id:'score',kind:'scores',source,method,rows:[a,b,c].map((address,i)=>({address,value:String(1<<i)}))};
const grantQ={...grant,amount:undefined,quantities:'score',cap:'9'};
const calc={op:'calc',id:'n',fn:'div',from:'pool',args:[{constant:'-1'},{constant:'2'}]};
const make=(steps,inputs=[list,scores],extra={})=>({...basic,inputs,steps,...extra});
const qResult=(step,inputs,extra)=>make([step,{...grantQ,from:step.id,quantities:step.id,cap:'99999'}],inputs,extra);
err(qResult(calc),'DOMAIN');
err(qResult({...calc,args:[{input:'score'},{constant:'0'}]},[list,{...scores,rows:[]}]),'MISSING');
const pct={...calc,fn:'percentile',args:[{input:'score'}]};
equal(rows(qResult(pct)).map(r=>r.amount),['5000','10000']);
equal(rows(qResult({...pct,fn:'sqrt'})).map(r=>r.amount),['1','1','2']);
const rank={id:'best',op:'rank',from:'pool',by:[{input:'score',direction:'desc'}]};
const take={op:'take',id:'first',count:'1',from:'best'};
equal(rows(make([rank,take,{...grant,from:'first'}]))[0].recipient,c);
const pick={id:'pick',op:'draw',seed:z,count:'3',from:'pool'};
const seeded=make([pick,{...take,from:'pick'},{...grant,from:'first'}],undefined,{decision});
equal(rows(seeded)[0].recipient,c);
const commit=call('commit-seeds',file(seeded));
equal(commit.commitment,hash(seeded));equal(commit.steps,['pick']);
equal(call('check-seeds',file(seeded),commit.commitment,'10').eventAt,'10');
equal(call('check-seeds',file(seeded),commit.commitment,'11'),{error:'E_SEED'});
const over=make([pick,{...grant,cap:'0'}]);
equal(call('commit-seeds',file(over)).steps,['pick']);equal(call('check-seeds',file(over),z),{error:'E_CAP'});
const heavy=make([{...pick,weights:'score'},{...take,from:'pick'},{...grant,from:'first'}],[set,{...scores,rows:[a,b,c].map((address,i)=>({address,value:String([2n**254n,1n,2n**255n][i])}))}]);
equal(rows(heavy)[0].recipient,a);
equal(rows(make([{...grantQ,cap:'5',rounds:true}])).map(r=>r.amount),['1','2','2']);
const split={id:'pooling',op:'split',from:'pool',cap:'10',weights:'score',phase:'p'};
const coin={unit:{kind:'native',decimals:'18'},budget:'10'};
equal(rows(make([split],undefined,coin)).map(r=>r.amount),['1','3','6']);
equal(rows(make([split],undefined,{...coin,perRecipient:'4'})).map(r=>r.amount),['2','4','4']);
const groups=[[a,b],[b,c],[a,b]].map((rows,i)=>({...list,rows,id:'list'+i}));
const matched=run(make([{op:'match',id:'m',groups:groups.map(g=>({input:g.id,seats:'1'}))},{...grant,from:'m'}],groups));
equal(matched.matches[0].rows.map(r=>r.recipient),[a,c,b]);
const evm={chain,number:'4',hash:'0x'+z};
const holding={kind:'holdings',id:'nft',source,snapshot:evm,asset:{kind:'erc1155',contract:d},
  rows:[{address:a,tokenId:'1',quantity:'3'},{address:b,tokenId:'2',quantity:'2'}]};
const group={kind:'groups',id:'g',source,method,rows:[{address:b,representative:a}]};
equal(rows(qResult({op:'measure',id:'v',from:'nft',metric:'sets',tokenIds:['1','2']},[holding,group],{groups:'g'}))[0].amount,'2');
const balance={kind:'balances',id:'bal',source,snapshot:evm,asset:coin.unit,rows:[{address:a,value:'1'}]};
const other={...balance,id:'other',asset:{kind:'erc20',contract:d,decimals:'17'}};
const portfolio={op:'portfolio',id:'sum',sources:['bal','other'],policy:'equal'};
equal(rows(qResult(portfolio,[balance,other]))[0].amount,'11');
err(qResult(portfolio,[balance,{...balance,id:'other'}]),'PORTFOLIO');
err(qResult(portfolio,[balance,{...other,snapshot:{...evm,hash:'0x'+h}}]),'BINDING');
const history={id:'hist',kind:'history',source,method,start:'0',end:'10',
  rows:[{address:a,opening:'5',changes:[{...second(4),value:'0'},{at:'4',index:'1',value:'5'}]}]};
const time={id:'duration',op:'time',history:'hist',metric:'continuous',threshold:'1'};
equal(rows(qResult(time,[history]))[0].amount,'6');
const cal={id:'cal',kind:'bindings',source,method,start:'0',end:'10',network:'1',evidence:h,
  rows:[{address:a,openingSubject:b,changes:[{...second(5),subject:c}]}]};
const bound={...history,bindings:'cal'};
equal(rows(qResult({...time,metric:'duration'},[bound,cal])).map(r=>r.amount),['5','5']);
err(qResult(time,[bound,{...cal,rows:[]}]),'TIMELINE');
const net='6529:'+z,state={chain:net,height:'5',root:t,at:'finalized',rules:'test'};
const native={id:'coin',kind:'coin6529',source,method,state,assetId:z,decimals:'2',mapping:[{address:a,recipient:h},{address:b,recipient:h}],rows:[{address:a,value:'60'},{address:b,value:'40'}]};
const nativePlan=make([{...grantQ,quantities:'coin',from:'coin',cap:'100'}],[native],{chain:net});
equal(rows(nativePlan)[0].amount,'100');
err({...nativePlan,inputs:[{...native,mapping:[]}]},'MAP');
const metric={id:'met',kind:'metric6529',source,method,state,metric:'nic',rows:[{address:h,value:'-1'}]};
err({...nativePlan,inputs:[native,metric],steps:[{...grantQ,from:'coin',quantities:'met'}]},'DOMAIN');
const ext='external:'+h,alias='x:'+t,raw=file('"address","value"\r\n"'+alias+'","2"\r\n');
const imported=call('csv','scores',ext,raw);
equal(imported.rows,[{address:alias,value:'2'}]);
const csvTable={...scores,rows:imported.rows,snapshot:{chain:ext,kind:'csv',at:'5',evidence:imported.evidence},mapping:[{address:alias,recipient:a}]};
const csvPlan=file(make([{...grant,from:'score'}],[csvTable]));
equal(call('check-csv',csvPlan,'score',raw).rows,imported.rows);
equal(call('csv','list',chain,file('address\n'+a+'\n'+a)),{error:'E_DUPLICATE'});

const record={kind:'record',id:'past',source,method,at:'10',result:answer,resultHash:hash(answer),expectedUnit:unit};
const child=make([grant],[set,record],{id:'child',decision:second(11)});
const childPath=file(child);
equal(rows(qResult({op:'participation',id:'wins',from:'pool',records:['past'],metric:'entries'},child.inputs)).length,3);
const linked=call('verify',childPath,'--links',base,base,file('null'),path.join(dir,'missing'));
equal(linked.status,'linked');equal(linked.ancestry,'verified');equal(linked.entry,'committed');
equal([linked.unused,linked.parents,linked.sources.length],[3,1,3]);
equal(call('verify',childPath,'--links').failedLink.reason,'missing');
equal(call('verify',file({...child,inputs:[set,{...record,expectedUnit:coin.unit}]}),'--links',base).failedLink.reason,'unit');
equal(call('verify',childPath,file(run(child))).ancestry,'unchecked');
equal(call('verify',base,published,'--plan-hash',answer.planHash,'--result-hash',record.resultHash,'--links').status,'matched');
equal(call('verify',base,published,'--plan-hash',z).status,'integrity');
equal(call('verify',base,'--links','--plan-hash',z).status,'usage');
equal(call('verify',base,published,'--links').winnersOnly,true);
equal(call('verify',base,file('null')).status,'disagreement');
equal(call('verify',base,file('null')).suppliedHash,undefined);
equal(call('verify',base,file('{')).status,'integrity');
equal(call('verify',base,path.join(dir,'not\0readable')).status,'unavailable');
const rejection=call('verify',file('[]'),file({error:'E_SCHEMA'}));
equal([rejection.status,rejection.comparison,rejection.error],['rejected','matched','E_SCHEMA']);
const stock={unit,chain,capacity:'6',committed:'0'};
const volume={janus,id:'tickets',source,inventory:[stock],evidence:[],plans:[sample]};
const old=file(volume),receipt=call('book',old);
equal(receipt.balances[0].remaining,'3');
const bookCheck=call('verify-book',old,file(receipt),'--book-hash',receipt.bookHash);
equal(bookCheck.continuity,'unchecked');equal(bookCheck.planWarnings[0].winnersOnly,true);
const full=file({...volume,plans:[sample,child]});
equal(call('extend',old,full).balances[0].remaining,'0');
equal(call('extend',full,old),{error:'E_PREFIX'});
equal(call('book',file({...volume,inventory:[{...stock,capacity:'2'}]})),{error:'E_INVENTORY'});
equal(call('book',file({...volume,plans:[{}]})),{error:'E_PLAN'});
equal(call('book',file({...volume,plans:[child]})),{error:'E_LINK'});
equal(call('book',file({...volume,inventory:[{...stock,committed:'8'}]})),{error:'E_STOCK'});
const claimPlan={...sample,steps:[{...grant,amount:'2',cap:'6'}],claim:{opens:'10',until:'20',chain,method}};
const first=file(claimPlan),claimAnswer=run(claimPlan);
const planHash=claimAnswer.planHash,resultHash=hash(claimAnswer),journal={janus,planHash,resultHash,claims:[]};
const route={phase:'p',subject:b,address:d,at:'14',evidence:t};
const open=file(journal),closed=file({...journal,claims:[route]});
const routed=call('claims',first,closed);
equal(routed.routes[0].amount,'2');equal(routed.unclaimed.length,2);
equal(call('extend-claims',first,open,closed),routed);
equal(call('extend-claims',first,closed,open),{error:'E_PREFIX'});
equal(call('verify-claims',first,closed,file(routed)).status,'matched');
equal(call('verify-claims',first,closed,file(routed),'--result-hash',z).status,'integrity');
const original={...volume,plans:[claimPlan]},originalPath=file(original);
const release={planHash,phase:'p',recipient:a,amount:'1',evidence:h};
const newBook={...volume,inventory:[{...stock,capacity:'9',committed:'5'}],supersedes:hash(original),
  closing:[hash(journal)],opening:second(12),evidence:[claimPlan],releases:[release],plans:[{...sample,id:'changed',decision:second(13)}]};
const updated=file(newBook),reconciled=call('replace',originalPath,updated,open);
equal(reconciled.status,'reconciled');equal(reconciled.awards[0].state,'released');equal(reconciled.awards[0].blockedByRelease,'1');
equal(call('verify-replacement',originalPath,updated,file(reconciled),open).status,'matched');
equal(call('replace',originalPath,updated),{error:'E_CLOSING'});
const carried=call('carry',updated,first,closed);
equal(carried.receipt,routed);equal(carried.bookHash,hash(newBook));
equal(carried.outstanding[0],{phase:'p',recipient:a,amount:'2',remaining:'1',released:'1',blockedByRelease:'1'});
equal(call('carry',updated,first,file({...journal,claims:[{...route,subject:a}]})),{error:'E_RELEASED'});
const mismatch=file({...newBook,evidence:[],releases:undefined});
const conflict=call('replace',originalPath,mismatch,open);
equal(conflict.status,'disagreement');
const conflictCheck=call('verify-replacement',originalPath,mismatch,file(conflict),open);
equal([conflictCheck.status,conflictCheck.comparison],['disagreement','matched']);
const graphParent={...sample,inputs:[set,balance]},graphRes=run(graphParent);
const conflictPlan={...child,inputs:[set,{...record,result:graphRes,resultHash:hash(graphRes)},{...balance,rows:[{address:a,value:'3'}]}]};
const inconsistency=call('verify',file(conflictPlan),'--links',file(graphParent));
equal([inconsistency.status,inconsistency.error],['inconsistent','E_BINDING']);
const many=Array.from({length:10000},(_,i)=>addr(i+1));
equal(rows(make([{...grant,cap:'10000'}],[{...set,rows:many}])).length,10000);
const parents=[];
let ancestor,head;
for(let i=1;i<=100;i++){
  const inputs=[{...set,rows:[a]}];
  if(ancestor)inputs.push({...record,result:ancestor,resultHash:hash(ancestor),at:String(i-1)});
  head=file({...basic,id:'round'+i,inputs,decision:second(i)});
  ancestor=call('plan',head);
  if(i<100)parents.push(head);
}
const replay=call('verify',head,'--links',...parents);
equal([replay.status,replay.parents,replay.sources.length],['linked',99,199]);
// Composite sequence order, accounting, exact limits, and diagnostics.
const ops=[
  {op:'filter',id:'high',from:'pool',input:'score',min:'2'},
  {op:'union',id:'together',sources:['high','pool']},
  {op:'intersect',id:'both',sources:['together','score']},
  {op:'exclude',id:'low',from:'both',remove:['high']},
  {op:'breadth',id:'count',sources:['both','low']},
  {...grant,from:'low',phase:'early'},
  {op:'account',id:'room',metric:'room',from:'both'},
  {op:'calc',id:'size',fn:'min',from:'both',args:[{input:'count'},{input:'room'}]},
  {...grantQ,id:'late',from:'both',quantities:'size'}
];
const composite=make(ops,undefined,{perRecipient:'2',budget:'4',delivery:[a,b,c].map(subject=>({subject,wallet:d}))});
equal(run(composite).grants.map(g=>g.awarded),['1','3']);
equal(run(composite).deliveries.map(g=>g.subject),[a,b,c]);
const nft6529={id:'work',source,method,kind:'nft6529',state,workId:h,classIndex:'1',
  mapping:native.mapping,rows:[{address:a,serial:'1',quantity:'1'},{address:b,serial:'2',quantity:'1'}]};
equal(rows(qResult({op:'measure',id:'copy',metric:'distinct',from:'work'},[nft6529],{chain:net}))[0].amount,'2');
const scaleErr=make([grant],[set,balance],{...coin,unit:{...coin.unit,decimals:'17'}});
err(scaleErr,'BINDING');
err({...scaleErr,steps:[{...grant,from:'missing'}]},'REF');
err({...scaleErr,steps:[{...grant,from:'missing',amount:'-1'}]},'SCHEMA');
const badCal={...cal,rows:[]};
err(qResult(time,[bound,badCal,{...balance,snapshot:{...evm,blockTime:'20'}}],{decision:second(10)}),'SCHEMA');
const bothOwners={...history,network:'1',asset:{kind:'erc721',contract:d,tokenId:'0'},rows:[a,b].map(address=>({address,opening:'1',changes:[]}))};
err(qResult(time,[bothOwners]),'BINDING');
const tdh={...metric,metric:'tdh',tdhDay:'none',rows:[]};
err({...nativePlan,inputs:[native,tdh,{...tdh,id:'lvl',metric:'level',tdhDay:'0'}]},'BINDING');
const aliasPlan=make([grant],[{...set,rows:[alias]}],{chain:ext,unit:{kind:'right',id:'ticket'},budget:'1'});
equal(rows(aliasPlan)[0].recipient,alias);
const tie={...rank,tieSeed:h};
equal(call('commit-seeds',file(make([tie,grant]))).projection.steps[0].tieSeed,z);
equal(call('plan',base,'--links'),{ok:false,status:'usage'});
equal(call('verify-replacement',originalPath,updated,file(reconciled),open,'--previous-hash',z).status,'integrity');
// A null in any scalar field prevents execution. Exercise nested closed variants.
function nullVariants(x,visit){
  for(const key of Object.keys(x)){
    const previous=x[key];
    if(previous&&typeof previous==='object')nullVariants(previous,visit);
    else{
      x[key]=null;
      visit();
      x[key]=previous;
    }
  }
}
for(const valid of [sample,composite,child,nativePlan,claimPlan,qResult(time,[bound,cal]),aliasPlan]){
  nullVariants(valid,()=>{
    const code=run(valid).error;
    assert.ok(code==='E_SCHEMA'||code==='E_VERSION',JSON.stringify(valid));
  });
}
console.log('WD20 synthetic checks passed, '+calls+' command calls, 10000 rows, 100 plans.');
