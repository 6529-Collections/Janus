'use strict'
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const base=__dirname
process.chdir(base)
const reader=require(path.join(base,'reader.cjs'))
const original=reader.run
const dir=process.argv[2]
if (!dir || !path.isAbsolute(dir) || fs.readdirSync(dir).length) throw Error('Expected an empty temporary directory')
const seen=new Map()
function copy(token){
  if(!path.isAbsolute(token)||!token.startsWith(base+path.sep))return token
  if(!fs.existsSync(token))return path.join(dir,'absent')
  const raw=fs.readFileSync(token)
  const out=path.join(dir,crypto.createHash('sha256').update(raw).digest('hex'))
  fs.writeFileSync(out,raw)
  return out
}
reader.run=function(cmd){
 const res=original(cmd)
 if(res.status!=='usage'){
   const args=cmd.map(copy)
   seen.set(JSON.stringify(args),[args,structuredClone(res)])
 }
 return res
}
require(path.join(base,'test.cjs'))
fs.writeFileSync(path.join(dir,'requests.json'),JSON.stringify([...seen.values()]))
console.log('unique command inputs',seen.size)
