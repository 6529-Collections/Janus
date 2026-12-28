'use strict';
const reader=require('./reader.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'cases');fs.mkdirSync(dir,{recursive:true});
const janus='2.0-wd22',z='0'.repeat(64),dig=i=>String(i).repeat(64);
const w=n=>'0x'+n.toString(16).padStart(40,'0'),[A,B,C,D]=[1,2,3,4].map(w);
const P=dig(1),Q=dig(2),X='x:'+dig(3),Y='x:'+dig(4),ext='external:'+dig(5),net='6529:'+dig(6);
const spot={kind:'spot',id:'access'},at=(n,index=0)=>({at:String(n),index:String(index)});
const source='synthetic',method='constructed',desc={source,method};
const list=(id,rows,kind='list')=>({kind,id,source,rows});
const scores=(id,values)=>({...list(id,values.map((value,i)=>({address:w(i+1),value:String(value)})),'scores'),method});
const grant=(from,id='pay',amount='1',cap='10000')=>({op:'grant',id,from,amount,cap,phase:'a'});
const plan=(inputs=[list('all',[C,A,B])],steps=[grant('all')],more={})=>({janus,id:'sale',chain:'1',unit:spot,inputs,steps,...more});
const rec=(id,result,resultHash,n,more={})=>({kind:'record',id,...desc,result,resultHash,at:String(n),...more});
const take=(from,count='1',id='first')=>({id,op:'take',from,count});
const huge=String((1n<<256n)-1n);
const reqs=[];
let next=0;
function save(data,name){
 const file=path.join(dir,name??'case-'+(++next)+'.json');
 fs.writeFileSync(file,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data));
 return file;
}
function ask(...args){reqs.push(args);return reader.command(args)}
const hash=file=>ask('digest',file).digest;
function run(p){return ask('plan',save(p))}
function err(code,...args){assert.deepEqual(ask(...args),{error:'E_'+code})}
const bad=(p,code)=>err(code,'plan',save(p));
function success(x){assert.ok(!x.error&&x.ok!==false,JSON.stringify(x).slice(0,200));return x}
function rows(x){return success(x).allocations.map(a=>[a.recipient,a.amount])}
function awards(p,expected){assert.deepEqual(rows(run(p)),expected)}
function status(s,...args){const r=ask(...args);assert.equal(r.status,s);assert.equal(r.ok,['linked','matched'].includes(s));return r}
function publish(p){
 const file=save(p),result=success(ask('plan',file)),published=save(result),h=hash(published);
 return {p,file,result,published,h,ref:(id,n,more)=>rec(id,result,h,n,more)};
}
assert.equal(hash(save('{}')),'44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a');
for(const x of ['{"id":true,"\\u0069d":false}','"\\udc00"','null true','\uFEFF{}','[',Buffer.from([255]),'['.repeat(129)+']'.repeat(129)])err('JSON','digest',save(x));
err('DIGEST','digest',save('{"a":[null]}'));
err('DIGEST','digest',save('1.5'));
assert.ok(hash(save('['.repeat(128)+']'.repeat(128))));
assert.equal(hash(save('{"2":"hello","1":true}')),hash(save(' {"1":true, "2":"hello"} ')));
status('usage','verify',7);status('usage','verify-book','--book-hash');
status('usage','plan','--unknown');status('usage','batch');
const missing=path.join(dir,'absent.json');
status('unavailable','plan',missing);
bad({janus:null},'VERSION');bad({},'SCHEMA');bad(plan([],[]),'SCHEMA');
bad(plan([list('a',[A,A])],[grant('a','a')]),'ID');
bad(plan([list('a',[A,A])]),'REF');
bad(plan([list('all',[A,A])]),'DUPLICATE');
bad(plan(undefined,[take('all')]),'REF');
bad(plan(undefined,[grant('all','pay','0')]),'SCHEMA');
bad(plan(undefined,[grant('all','pay','1','2')]),'CAP');
bad(plan(undefined,undefined,{budget:'1',perRecipient:'0'}),'BUDGET');
bad(plan(undefined,undefined,{perRecipient:'0'}),'LIMIT');
bad(plan(undefined,undefined,{delivery:[]}),'DELIVERY');
bad(plan(undefined,[grant('all','pay',huge,huge)]),'OVERFLOW');
const groups={kind:'groups',id:'g',...desc,rows:[{address:B,representative:A}]};
bad(plan([list('all',[]),{...groups,rows:[...groups.rows,{address:A,representative:D}]}]),'GROUP');
bad(plan([scores('all',[huge,1]),groups],undefined,{groups:'g'}),'OVERFLOW');
const inp=[list('all',[C,A,B]),scores('v',[1,4,4])];
const rank={id:'sort',op:'rank',from:'all',by:[{input:'v',direction:'desc'}]};
awards(plan(inp,[rank,take('sort'),grant('first')]),[[B,'1']]);
const composites=[{id:'u',op:'union',sources:['all','v']},{id:'i',op:'intersect',sources:['u','v']},
 {id:'f',op:'filter',from:'i',input:'v',min:'4'},{id:'e',op:'exclude',from:'all',remove:['f']},
 {id:'b',op:'breadth',sources:['all','f','e']},{id:'g',op:'grant',quantities:'b',from:'e',cap:'5',phase:'a'}];
awards(plan(inp,composites),[[A,'2']]);
const calc=(fn,args,from='all')=>({id:'q',op:'calc',fn,args:args.map(x=>typeof x==='number'?{constant:String(x)}:x),from});
const qGrant={op:'grant',id:'award',from:'all',phase:'test',quantities:'q',cap:huge};
const vx={input:'v'};
for(const [fn,args,expected] of [
 ['add',[vx,1],[2,5,5]],['mul',[vx,2],[2,8,8]],['min',[vx,3],[1,3,3]],['max',[vx,2],[2,4,4]],
 ['sqrt',[vx],[1,2,2]],['clamp',[vx,2,3],[2,3,3]],['percentile',[vx],[0,7500,7500]],['sub',[vx,1],[0,3,3]],
 ['div',[vx,2],[0,2,2]]]){
 awards(plan(inp,[calc(fn,args),qGrant]),expected.map((v,i)=>[w(i+1),String(v)]).filter(x=>x[1]!=='0'));
}
awards(plan(inp,[calc('div',[-1,2]),{...composites[2],from:'all',input:'q',min:'-1',max:'-1'},grant('f')]),[[A,'1'],[B,'1'],[C,'1']]);
bad(plan(inp,[calc('sqrt',[-1]),qGrant]),'DOMAIN');
bad(plan([inp[0],scores('v',[1])],[calc('div',[vx,0]),qGrant]),'MISSING');
bad(plan(inp,[calc('mul',[{constant:huge},2]),qGrant]),'OVERFLOW');
awards(plan([list('all',[])],[calc('sqrt',[-1]),qGrant]),[]);
const draw={op:'draw',id:'lottery',from:'all',seed:dig(7),count:'3',weights:'v'};
const seeded=plan(inp,[draw,{...rank,tieSeed:dig(8)},take('lottery'),grant('first')],{decision:at(10)});
const seedFile=save(seeded),commit=success(ask('commit-seeds',seedFile));
assert.equal(commit.projection.steps[0].seed,z);assert.equal(hash(save(commit.projection)),commit.commitment);
assert.equal(success(ask('check-seeds',seedFile,commit.commitment,'10')).eventAt,'10');
err('SEED','check-seeds',seedFile,commit.commitment,'11');err('SEED','commit-seeds',save(plan()));
const invalidDraw=save({...seeded,inputs:[inp[0],scores('v',[0,1,2])]});
success(ask('commit-seeds',invalidDraw));err('WEIGHT','check-seeds',invalidDraw,z);
bad(plan([inp[0],scores('v',[huge,1,1])],[{...draw,count:'0'},grant('lottery')]),'OVERFLOW');
const match={id:'m',op:'match',groups:[{input:'all',seats:'1'},{input:'one',seats:'1'}]};
const matched=success(run(plan([inp[0],list('one',[C])],[match,grant('m')])));
assert.deepEqual(matched.matches[0].rows.map(x=>x.recipient),[A,C]);
const rounds={...qGrant,quantities:'v',rounds:true,cap:'4'};
awards(plan(inp,[rounds]),[[A,'1'],[B,'1'],[C,'2']]);
awards(plan(inp,[grant('all'),{op:'account',id:'q',metric:'room',from:'all'},qGrant],{perRecipient:'2'}),[[A,'1'],[B,'1'],[C,'1'],[A,'1'],[B,'1'],[C,'1']]);
const split={id:'split',op:'split',weights:'v',from:'all',cap:'7',phase:'a'};
awards(plan(inp,[split],{unit:{kind:'native',decimals:'18'},budget:'7',perRecipient:'3'}),[[A,'1'],[B,'3'],[C,'3']]);
const snap={chain:'1',number:'2',hash:'0x'+dig(9)};
const bal={...scores('bal',[1,2]),kind:'balances',asset:{kind:'native',decimals:'1'},snapshot:snap};
const bal2={...bal,id:'cross',asset:{kind:'erc20',contract:D,decimals:'2'},snapshot:{...snap,chain:'2'},mapping:[{address:A,recipient:C},{address:B,recipient:B}]};
const portfolio={op:'portfolio',id:'q',policy:'test',sources:['bal','cross']};
awards(plan([bal,bal2],[portfolio,{...qGrant,from:'q'}]),[[A,'10'],[B,'22'],[C,'1']]);
bad(plan([bal,{...bal2,mapping:[]}],[grant('bal')]),'MAP');
bad(plan([bal,{...bal,id:'cross'}],[portfolio,grant('bal')]),'PORTFOLIO');
bad(plan([bal,{...bal,id:'cross',snapshot:{...snap,hash:'0x'+z}}],[grant('bal')]),'BINDING');
const holdings={kind:'holdings',id:'h',source,snapshot:snap,asset:{kind:'erc1155',contract:D},
 rows:[{address:A,tokenId:'0',quantity:'3'},{address:B,tokenId:'1',quantity:'2'}]};
const measure={op:'measure',id:'q',from:'h',metric:'sets',tokenIds:['0','1']};
awards(plan([holdings,groups],[measure,{...qGrant,from:'q'}],{groups:'g'}),[[A,'2']]);
const state={chain:net,height:'4',at:'finalized',root:z,rules:'fixture',blockTime:'20'};
const mapping=[{address:A,recipient:P},{address:B,recipient:P},{address:C,recipient:Q}];
const coin={kind:'coin6529',id:'all',assetId:dig(3),decimals:'2',state,...desc,mapping,walletMin:'2',rows:scores('r',[1,2,3]).rows};
const metric={kind:'metric6529',id:'v',state,...desc,metric:'level',tdhDay:'none',rows:[{address:P,value:'120'},{address:Q,value:'121'}]};
const nft={kind:'nft6529',id:'h',state,...desc,workId:z,classIndex:'1',mapping,rows:[A,B,C].map((address,i)=>({address,serial:String(i+1),quantity:'1'}))};
const native={chain:net,unit:{kind:'coin6529',assetId:dig(3),decimals:'2'},budget:'10',decision:at(20)};
awards(plan([coin,metric,nft],[rank,split],native),[[P,'3'],[Q,'4']]);
awards(plan([coin,metric,nft],[{...measure,tokenIds:['1','2']},{...qGrant,from:'q'}],native),[[P,'1']]);
bad(plan([coin,metric,{...metric,id:'other',tdhDay:'1'}],undefined,native),'BINDING');
bad(plan([coin,metric],undefined,{...native,decision:at(19)}),'SCHEMA');
const changes=[{...at(6),value:'0'},{...at(6,1),value:'10'}];
const hist={kind:'history',id:'hist',network:'1',asset:bal.asset,...desc,start:'0',end:'10',rows:[{address:A,opening:'10',changes}]};
const cal={kind:'bindings',id:'cal',network:'1',...desc,start:'0',end:'10',evidence:z,rows:[{address:A,openingSubject:P,changes:[{...at(4),subject:Q}]}]};
const time={op:'time',id:'q',history:'hist',metric:'continuous',threshold:'1'};
awards(plan([hist],[time,{...qGrant,from:'q'}]),[[A,'4']]);
awards(plan([{...hist,bindings:'cal'},cal],[{op:'time',id:'q',metric:'average',history:'hist'},{...qGrant,from:'q'}],{chain:net}),[[P,'4'],[Q,'6']]);
bad(plan([{...hist,bindings:'cal'},{...cal,rows:[]}],[time,grant('q')],{chain:net}),'TIMELINE');
bad(plan([hist,{...hist,id:'other',rows:[{...hist.rows[0],opening:'1'}]}],[time,grant('q')]),'BINDING');
const erc721={kind:'erc721',contract:D,tokenId:'1'};
bad(plan([{...hist,asset:erc721,rows:[A,B].map(address=>({address,opening:'1',changes:[]}))}],[time,grant('q')]),'BINDING');


const parent=publish(plan(undefined,[take('all'),grant('first')],{decision:{...at(3),population:'all'}}));
const participation={op:'participation',id:'q',from:'all',records:['past'],metric:'losses'};
const child=publish(plan([inp[0],parent.ref('past',3)],[participation,qGrant],{decision:at(4)}));
assert.deepEqual(rows(child.result),[[A,'1'],[B,'1']]);
bad(plan([inp[0],parent.ref('past',4)]),'RECORD');
bad(plan([inp[0],parent.ref('past',3,{resultHash:z})]),'RECORD');
const links=status('linked','verify',child.file,'--result-hash',child.h,'--links',parent.file,parent.file,missing);
assert.equal(links.parents,1);assert.equal(links.unused,2);assert.equal(links.entry,'committed');
assert.equal(links.ancestry,'verified');assert.deepEqual(links.uncheckedUnits,['past']);
assert.equal(status('unavailable','verify',child.file,child.published,'--links').failedLink.reason,'missing');
const wrongUnit=publish(plan([inp[0],parent.ref('past',3,{expectedUnit:{...spot,id:'other'}})]));
assert.equal(status('disagreement','verify',wrongUnit.file,'--links',parent.file).failedLink.reason,'unit');
const dated=publish(plan([parent.ref('past',3,{bindings:'cal',index:'0'}),{...cal,rows:[A,B,C].map(address=>({address,openingSubject:P,changes:[]}))}],[grant('past')],{chain:net}));
assert.deepEqual(rows(dated.result),[[P,'1']]);
status('matched','verify',dated.file,dated.published,'--links',parent.file);
const blockParent=publish(plan([bal],[grant('bal')]));
const blockChild=publish(plan([{...bal,snapshot:{...snap,blockTime:'2'}},blockParent.ref('old',1)],[grant('bal')]));
assert.equal(status('inconsistent','verify',blockChild.file,'--links',blockParent.file).error,'E_RECORD');
const forkChild=publish(plan([{...bal,snapshot:{...snap,hash:'0x'+z}},blockParent.ref('old',1)],[grant('bal')]));
assert.equal(status('inconsistent','verify',forkChild.file,'--links',blockParent.file).error,'E_BINDING');
status('usage','verify',parent.file);status('usage','verify',missing,'--links','--plan-hash',z);
status('integrity','verify',parent.file,parent.published,'--result-hash',z);
status('matched','verify',parent.file,parent.published,'--plan-hash',parent.result.planHash);
assert.equal(status('disagreement','verify',parent.file,save('null')).suppliedHash,undefined);
assert.equal(status('rejected','verify',save('['),save({error:'E_JSON'})).comparison,'matched');
assert.equal(status('integrity','verify',save('{}'),save('[')).error,'E_SCHEMA');
const csvFile=save('"address"\r\n"'+X+'"\r\n'+Y+'\r\n','aliases.csv');
const imported=success(ask('csv','list',ext,csvFile));
assert.deepEqual(imported.rows,[X,Y]);
err('CSV','csv','bad','1',missing);err('CSV','csv','list',ext,save('address\n'+X+'\n'+X+'\ninvalid'));
err('DUPLICATE','csv','list',ext,save('address\n'+X+'\n'+X));
const declared={...list('members',imported.rows),method,snapshot:{kind:'csv',chain:ext,at:'1',evidence:imported.evidence}};
const right={kind:'right',id:'festival'},claim={chain:'1',opens:'4',until:'100',method};
const issued=publish(plan([declared],[grant('members','tickets','2')],{chain:ext,unit:right,budget:'4',decision:{...at(2),population:'members'},claim}));
success(ask('check-csv',issued.file,'members',csvFile));
err('EVIDENCE','check-csv',issued.file,'members',save('address\n'+Y+'\n'+X));
const journal={janus,planHash:issued.result.planHash,resultHash:issued.h,claims:[]};
const row={phase:'a',subject:X,address:A,at:'4',evidence:dig(8)};
const j0=save(journal),j1=save({...journal,claims:[row]}),j2=save({...journal,claims:[row,{...row,subject:Y,at:'10',evidence:dig(9)}]});
const receipt=success(ask('claims',issued.file,j1));
assert.equal(receipt.routes[0].amount,'2');assert.equal(receipt.unclaimed.length,1);
assert.deepEqual(ask('extend-claims',issued.file,j0,j1),receipt);
err('PREFIX','extend-claims',issued.file,j1,j0);
err('CLAIM','claims',issued.file,save({...journal,claims:[{...row,at:'100'}]}));
status('matched','verify-claims',issued.file,j1,save(receipt),'--journal-hash',hash(j1));
status('integrity','verify-claims',issued.file,missing,missing,'--result-hash',z);
const stock={chain:ext,unit:right,capacity:'8',committed:'0'};
const book={janus,id:'event',source,inventory:[stock],plans:[issued.p],evidence:[]};
const old=save(book),bookReceipt=success(ask('book',old));
assert.equal(bookReceipt.balances[0].remaining,'4');
assert.equal(status('matched','verify-book',old,save(bookReceipt),'--book-hash',hash(old)).continuity,'unchecked');
const future={...issued.p,claim:undefined,id:'next',decision:at(9)};
const extended=save({...book,plans:[issued.p,future]});
assert.equal(success(ask('extend',old,extended)).balances[0].remaining,'0');
err('PREFIX','extend',extended,old);
err('STOCK','book',save({...book,inventory:[{...stock,capacity:huge+'0'}]}));
err('PLAN','book',save({...book,plans:[{}]}));
err('COMMITTED','book',save({...book,plans:[{...issued.p,decision:undefined}]}));
err('INVENTORY','book',save({...book,inventory:[{...stock,capacity:'1'}]}));
const release={planHash:issued.result.planHash,phase:'a',recipient:Y,amount:'1',evidence:dig(7)};
const revised={...book,supersedes:hash(old),opening:at(8),closing:[hash(j1)],inventory:[{...stock,committed:'3'}],plans:[future],evidence:[issued.p],releases:[release]};
const nextBook=save(revised),report=success(ask('replace',old,nextBook,j1));
assert.equal(report.status,'reconciled');assert.equal(report.awards[1].blockedByRelease,'1');
assert.equal(success(ask('carry',nextBook,issued.file,j1)).outstanding[0].remaining,'1');
err('RELEASED','carry',nextBook,issued.file,j2);err('CLOSING','carry',nextBook,issued.file,j0);
err('CLOSING','replace',old,nextBook);
status('matched','verify-replacement',old,nextBook,save(report),j1,'--previous-hash',hash(old),'--receipt-hash',hash(save(report)));
const conflict=save({...revised,releases:[{...release,recipient:X}]});
const conflictReport=ask('replace',old,conflict,j1);
assert.equal(conflictReport.awards[0].state,'routedConflict');
assert.equal(status('disagreement','verify-replacement',old,conflict,save(conflictReport),j1).comparison,'matched');
// Error precedence, simultaneous transfers and graph-wide warnings.
const capped={unit:{kind:'native',decimals:'2'},budget:'7',perRecipient:'3'};
awards(plan([inp[0],scores('v',[1000,1,1])],[split],capped),[[A,'3'],[B,'2'],[C,'2']]);
awards(plan([inp[0],scores('v',[huge,huge,huge])],[{...rounds,cap:'2'}]),[[A,'1'],[C,'1']]);
bad(plan([inp[0],scores('v',[huge,1,1])],[{...split,cap:'0'}],capped),'OVERFLOW');
bad(plan([inp[0],scores('v',[0])],[{...split,cap:'0'}],capped),'MISSING');
bad(plan([inp[0],scores('v',[huge,1,1])],[{...split,cap:'0'}],{...capped,perRecipient:'0'}),'OVERFLOW');
const transfer={...hist,asset:erc721,rows:[A,B].map((address,i)=>({address,opening:String(1-i),changes:[{...at(5),value:String(i)}]}))};
awards(plan([transfer,groups],[time,{...qGrant,from:'q'}],{groups:'g'}),[[A,'10']]);
bad(plan([transfer,{...transfer,id:'overlap',rows:[{address:B,opening:'0',changes:[]}]}],[time,grant('q')]),'BINDING');
const grouped=publish(plan([inp[0],groups,parent.ref('past',3)],[grant('all')],{groups:'g'}));
const warning=status('matched','verify',grouped.file,grouped.published,'--links',parent.file);
assert.deepEqual(warning.unmergedSubjects,[B]);assert.equal(warning.undated,true);
assert.deepEqual(warning.planWarnings.find(x=>x.planHash===grouped.result.planHash).unmergedSubjects,[B]);
const later=publish(plan([inp[0],groups,parent.ref('past',3)],[grant('all')],{successor:'g',decision:{...at(10),population:'all'}}));
const warning2=status('linked','verify',later.file,'--links',parent.file);
assert.deepEqual(warning2.successorSources,[B]);assert.equal(warning2.winnersOnly,true);
const tied={...book,plans:[issued.p,{...issued.p,id:'another'}]};
const tieFile=save(tied),tieReceipt=success(ask('book',tieFile));
const tieReport=status('matched','verify-book',tieFile,save(tieReceipt));
assert.equal(tieReport.sharedPositions[0].planHashes.length,2);assert.equal(tieReport.planWarnings.length,2);
const carriedReport=status('matched','verify-book',nextBook,save(success(ask('book',nextBook))));
assert.equal(carriedReport.openingEvidence[0].attributed,'3');
const malformed=save('{"janus":"2.0-wd22","id":true,"\\u0069d":true}');
err('JSON','book',malformed);status('integrity','verify',malformed,missing,'--plan-hash',z);
status('usage','verify-replacement',missing,missing,missing,'--book-hash',z,'--book-hash',z);
assert.equal(status('unavailable','verify',child.file,missing).ancestry,'unchecked');
assert.equal(status('disagreement','verify',child.file,save('{}'),'--links',parent.file).ancestry,'unchecked');
const many=plan([list('all',Array.from({length:10000},(_,i)=>w(i+1)),'set')]);
const big=save(many,'large.json');assert.equal(success(ask('plan',big)).allocations.length,10000);
let last;
const parents=[];
for(let i=0;i<=100;i++){
 const tables=[list('all',[A])];
 if(last){tables.push(last.ref('past',i,{expectedUnit:spot}));parents.push(last.file)}
 last=publish(plan(tables,undefined,{id:'round-'+i,decision:at(i+1)}));
}
const deep=status('matched','verify',last.file,last.published,'--links',...parents);
assert.equal(deep.parents,100);assert.equal(deep.sources.length,201);assert.equal(deep.entry,'uncommitted');
save(reqs.map(a=>JSON.stringify(a)).join('\n')+'\n','requests.jsonl');
console.log('Passed',reqs.length,'calls across',new Set(reqs.map(a=>a[0])).size,'commands. Node',process.version);
