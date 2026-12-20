import {test,expect,beforeEach,afterEach} from "bun:test"
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync,linkSync,renameSync} from "node:fs"
import {join} from "node:path"
import {tmpdir} from "node:os"
import {prepare,execute,waitForExit} from "../fuck-anthropic-in-one-prompt/scripts/change"
import {digest,render} from "../fuck-anthropic-in-one-prompt/scripts/licenses"
import {audit} from "../fuck-anthropic-in-one-prompt/scripts/audit"

let base:string,root:string,state:string
const web={kind:"robots",path:"robots.txt"}
const block={kind:"guard",path:".claude/settings.local.json"}
const route={kind:"gateway",path:"gateway.json"}
const config=JSON.stringify({model_list:[
  {model_name:"keep",litellm_params:{model:"openai/test"}},
  {model_name:"drop",litellm_params:{model:"anthropic/claude-test"}}]})
beforeEach(()=>{
  base=mkdtempSync(join(tmpdir(),"faiop-"))
  root=base+"/example"
  state=base+"/personal"
  mkdirSync(root)
})
afterEach(()=>rmSync(base,{recursive:true,force:true}))
const file=(name:string)=>readFileSync(name,"utf8")
const apply=(token:string)=>execute("finish",state,token,true)
const undo=(token:string)=>execute("rollback",state,token)

test("independent processes: session alive → exit → apply → verify → no-op → restore",async()=>{
  writeFileSync(root+"/gateway.json",config)
  const session=Bun.spawn([process.execPath,"-e","await Bun.sleep(15000)"],{stdout:"ignore"})
  const script=join(import.meta.dir,"../fuck-anthropic-in-one-prompt/scripts/change.ts")
  const call=(...args:string[])=>Bun.spawnSync([process.execPath,script,...args],{cwd:base})
  let token=""
  try {
    writeFileSync(base+"/spec",JSON.stringify({pid:session.pid,operations:[route,web,block]}))
    const result=call("prepare",root,state,base+"/spec")
    expect(result.exitCode,result.stderr.toString()).toBe(0)
    token=JSON.parse(result.stdout.toString()).token
    expect(call("finish",state,token,"--after-exit").exitCode).not.toBe(0)
    expect(file(root+"/gateway.json")).toBe(config)
  } finally {session.kill();await session.exited}
  expect(call("finish",state,token).exitCode).not.toBe(0)
  const applied=call("finish",state,token,"--after-exit")
  expect(applied.exitCode,applied.stderr.toString()).toBe(0)
  expect(file(root+"/gateway.json")).not.toContain("claude")
  expect(file(root+"/"+block.path)).toContain("PreToolUse")
  expect(call("verify",state,token).exitCode).toBe(0)
  expect(JSON.parse(call("finish",state,token,"--after-exit").stdout.toString()).writes).toBe(0)
  expect(file(state+"/RECOVERY.txt")).toContain(token)
  expect(call("rollback",state,token).exitCode).toBe(0)
  expect(file(root+"/gateway.json")).toBe(config)
  expect(existsSync(root+"/.claude")).toBe(false)
  expect(existsSync(root+"/robots.txt")).toBe(false)
  expect(undo(token).ok).toBe(true)
  expect(()=>apply(token)).toThrow()
})

test("one-shot independent waiter observes actual child exit before writing, then verifies",async()=>{
  const session=Bun.spawn([process.execPath,"-e","await Bun.sleep(15000)"])
  const {token}=prepare(root,state,{pid:session.pid,operations:[block]})
  const script=join(import.meta.dir,"../fuck-anthropic-in-one-prompt/scripts/change.ts")
  const waiter=Bun.spawn([process.execPath,script,"wait",state,token,"--on-exit"],{cwd:base,stdout:"pipe",stderr:"pipe"})
  try {
    const line=await waiter.stderr.getReader().read()
    expect(new TextDecoder().decode(line.value)).toContain("Waiting for reviewed PID")
    expect(existsSync(root+"/.claude")).toBe(false)
  } finally {session.kill();await session.exited}
  expect(await waiter.exited).toBe(0)
  const result=JSON.parse(await new Response(waiter.stdout).text())
  expect(result.applied.writes).toBe(1)
  expect(result.verification.ok).toBe(true)
  expect(undo(token).ok).toBe(true)
})

test("reject path escapes, duplicate targets, linked files and in-project state",()=>{
  mkdirSync(base+"/other")
  symlinkSync(base+"/other",root+"/outside")
  writeFileSync(base+"/secret","unrelated")
  linkSync(base+"/secret",root+"/robots.txt")
  for(const path of ["../robots.txt","/robots.txt","outside/robots.txt",".git/robots.txt","robots.txt"])
    expect(()=>prepare(root,state,{operations:[{kind:"robots",path}]})).toThrow()
  expect(()=>prepare(root,root+"/journal",{operations:[block]})).toThrow()
  expect(()=>prepare(root,state,{operations:[block,block]})).toThrow()
  expect(()=>prepare(root,state,{operations:[{...block,command:"untrusted"}]})).toThrow()
  expect(existsSync(state)).toBe(false)
})
test("token, tampered staged file and concurrent edits never cause partial application",()=>{
  writeFileSync(root+"/gateway.json",config)
  const {token}=prepare(root,state,{operations:[web,route]})
  expect(()=>apply("0".repeat(64))).toThrow()
  writeFileSync(root+"/gateway.json",config+"\n")
  expect(()=>apply(token)).toThrow()
  writeFileSync(root+"/gateway.json",config)
  writeFileSync(state+"/1.after","unexpected")
  expect(()=>apply(token)).toThrow()
  expect(existsSync(root+"/robots.txt")).toBe(false)
  expect(file(root+"/gateway.json")).toBe(config)
})
test("expiry closes apply but not recovery; foreign lock blocks writing",()=>{
  const {token}=prepare(root,state,{operations:[web]})
  writeFileSync(state+"/LOCK","1")
  expect(()=>apply(token)).toThrow()
  rmSync(state+"/LOCK")
  const path=state+"/plan.json",expired=JSON.stringify({...JSON.parse(file(path)),expires:1})
  writeFileSync(path,expired)
  expect(()=>apply(token)).toThrow()
  expect(()=>apply(digest(expired))).toThrow()
  expect(undo(digest(expired)).ok).toBe(true)
})
test("intact marker can be removed while unrelated later work survives",()=>{
  writeFileSync(root+"/robots.txt","User-agent: Other\nAllow: /\n")
  const {token}=prepare(root,state,{operations:[web]})
  apply(token)
  const p=root+"/robots.txt",manual="Sitemap: https://example.invalid/sitemap\n"
  writeFileSync(p,file(p)+manual)
  expect(execute("verify",state,token).ok).toBe(false)
  expect(undo(token).ok).toBe(true)
  expect(file(p)).toBe("User-agent: Other\nAllow: /\n"+manual)
})
test("edited gateway preserved; separate robot entry still rolls back",()=>{
  writeFileSync(root+"/gateway.json",config)
  const {token}=prepare(root,state,{operations:[web,route]})
  apply(token)
  writeFileSync(root+"/gateway.json","human")
  expect(undo(token)).toEqual({ok:false,action:"rollback",conflicts:[1]})
  expect(file(root+"/gateway.json")).toBe("human")
  expect(existsSync(root+"/robots.txt")).toBe(false)
})

test.skipIf(process.getuid!()===0)("failed second write restores the first operation",()=>{
  mkdirSync(root+"/readonly",{mode:0o500})
  const {token}=prepare(root,state,{operations:[web,{...web,path:"readonly/robots.txt"}]})
  try {
    expect(()=>apply(token)).toThrow("Apply failed")
    expect(existsSync(root+"/robots.txt")).toBe(false)
    expect(existsSync(state+"/closed")).toBe(true)
  } finally {chmodSync(root+"/readonly",0o700)}
})
test("audit covers scoped signals but emits neither configuration nor credential values",()=>{
  mkdirSync(root+"/.github/workflows",{recursive:true})
  writeFileSync(root+"/.github/workflows/review.yml","uses: anthropics/claude-code-action@v1\nsecret: FAKE-PRIVATE-VALUE")
  writeFileSync(root+"/.mcp.json",'{"mcpServers":{"a":{"url":"https://api.anthropic.com"}}}')
  writeFileSync(root+"/.env","ANTHROPIC_API_KEY=FAKE-PRIVATE-VALUE")
  symlinkSync(root+"/.env",root+"/package.json")
  const r=audit(root)
  expect(r.findings.length).toBe(2)
  expect(r.skipped).toContain("package.json")
  expect(JSON.stringify(r)).toContain("direct-endpoint")
  expect(JSON.stringify(r)).not.toContain("FAKE-PRIVATE-VALUE")
})
test("license adoption fails without consent or for an unapproved draft",()=>{
  writeFileSync(root+"/LICENSE","existing")
  const op={kind:"license",path:"LICENSE",id:"vnac",holder:"Fiction",year:"2026"}
  expect(()=>prepare(root,state,{operations:[op]})).toThrow("approval")
  expect(()=>prepare(root,state,{operations:[{...op,id:"inherit",approved:true,rightsConfirmed:true}]})).toThrow("non-draft")
  expect(file(root+"/LICENSE")).toBe("existing")
})
for(const id of ["mitnc","vnac"]) {
  const template=process.env["FAIOP_"+id.toUpperCase()]
  test.skipIf(!template)(id+" verified external template and reversible deployment",()=>{
    const holder="Fictional Organization",year="2026"
    const preview=render(id,holder,year,template)
    const existing="original license\n"
    writeFileSync(root+"/LICENSE",existing)
    const op={kind:"license",path:"LICENSE",id,template,year,holder,approved:true,rightsConfirmed:true,
      reviewedPrevious:digest(existing),reviewedPreview:digest(preview)}
    expect(()=>prepare(root,state,{operations:[{...op,reviewedPreview:"forged"}]})).toThrow()
    const {token}=prepare(root,state,{operations:[op]})
    expect(()=>execute("finish",state,token)).toThrow("approve-license")
    expect(()=>execute("finish",state,token,false,"0".repeat(64))).toThrow("approved preview")
    expect(()=>execute("finish",state,token,true,digest(preview))).toThrow("no handoff")
    expect(file(root+"/LICENSE")).toBe(existing)
    expect(file(state+"/RECOVERY.txt")).not.toContain(digest(preview))
    const cli=join(import.meta.dir,"../fuck-anthropic-in-one-prompt/scripts/change.ts")
    const result=Bun.spawnSync([process.execPath,cli,"finish",state,token,"--approve-license",digest(preview)],{cwd:base})
    expect(result.exitCode,result.stderr.toString()).toBe(0)
    expect(JSON.parse(result.stderr.toString())).toMatchObject({holder,previous:digest(existing),preview:digest(preview)})
    expect(execute("verify",state,token).ok).toBe(true)
    expect(file(root+"/LICENSE")).toBe(preview)
    expect(preview).toContain(holder)
    undo(token)
    expect(file(root+"/LICENSE")).toBe(existing)
  })
}

test("waiter will not apply to a replacement checkout at the same path",async()=>{
  const child=Bun.spawn([process.execPath,"-e","await Bun.sleep(15000)"])
  let waiting:ReturnType<typeof waitForExit>
  try {
    const {token}=prepare(root,state,{pid:child.pid,operations:[block]})
    waiting=waitForExit(state,token)
    renameSync(root,base+"/original")
    mkdirSync(root)
  } finally {child.kill();await child.exited}
  await expect(waiting!).rejects.toThrow("identity")
  expect(existsSync(root+"/.claude")).toBe(false)
  expect(existsSync(base+"/original/.claude")).toBe(false)
})
test("replacing an intermediate folder stops the whole batch even if the leaf survives",()=>{
  mkdirSync(root+"/site/www",{recursive:true})
  const {token}=prepare(root,state,{operations:[web,{...web,path:"site/www/robots.txt"}]})
  renameSync(root+"/site",base+"/old")
  mkdirSync(root+"/site")
  renameSync(base+"/old/www",root+"/site/www")
  expect(()=>apply(token)).toThrow("identity")
  expect(existsSync(root+"/robots.txt")).toBe(false)
  expect(existsSync(root+"/site/www/robots.txt")).toBe(false)
})
test("a new parent belongs to the journal; identical bytes elsewhere never qualify",()=>{
  const {token}=prepare(root,state,{operations:[block,web]})
  apply(token)
  const parent=root+"/.claude",path=root+"/"+block.path,copy=file(path)
  renameSync(parent,base+"/before")
  mkdirSync(parent)
  writeFileSync(path,copy,{mode:0o600})
  expect(execute("verify",state,token).ok).toBe(false)
  expect(()=>undo(token)).toThrow("identity")
  expect(file(path)).toBe(copy)
  expect(existsSync(root+"/robots.txt")).toBe(true)
  renameSync(parent,base+"/other")
  renameSync(base+"/before",parent)
  expect(undo(token).ok).toBe(true)
  expect(undo(token).ok).toBe(true)
})
test("same files in another checkout are neither verified nor restored",()=>{
  const {token}=prepare(root,state,{operations:[web]})
  apply(token)
  const path=root+"/robots.txt",bytes=file(path)
  renameSync(root,base+"/original");mkdirSync(root)
  writeFileSync(path,bytes)
  expect(()=>execute("verify",state,token)).toThrow("identity")
  expect(()=>undo(token)).toThrow("identity")
  expect(file(path)).toBe(bytes)
})
test("previous receipts and mixed saved plans cannot authorize changes",async()=>{
  const {token}=prepare(root,state,{operations:[web]})
  const path=state+"/plan.json",plan=JSON.parse(file(path))
  const rewrite=(obj:any)=>{const s=JSON.stringify(obj);writeFileSync(path,s);return digest(s)}
  const previous=rewrite({...plan,format:1})
  expect(()=>apply(previous)).toThrow("Unsupported journal")
  expect(()=>undo(previous)).toThrow("Unsupported journal")
  const mixed=rewrite({...plan,items:[...plan.items,{kind:"license",path:"LICENSE"}]})
  expect(()=>apply(mixed)).toThrow("separate manual")
  await expect(waitForExit(state,mixed)).rejects.toThrow("separate manual")
  expect(existsSync(root+"/robots.txt")).toBe(false)
})
test("license cannot be batched or scheduled, even as the first operation",()=>{
  const license={kind:"license",path:"LICENSE"}
  for(const spec of [{operations:[license,web]},{operations:[web,license]},
    {operations:[license,{...license,path:"LICENSE.md"}]},
    {operations:[license],handoff:true},{operations:[license],pid:process.pid}]) {
    expect(()=>prepare(root,state,spec)).toThrow("separate manual")
  }
  expect(existsSync(state)).toBe(false)
})

test("missing directory receipt refuses recovery, even with identical guard bytes",()=>{
  const {token}=prepare(root,state,{operations:[block]})
  apply(token)
  const path=root+"/"+block.path,guard=file(path)
  rmSync(state+"/0.parent")
  expect(()=>undo(token)).toThrow("Missing directory receipt")
  expect(file(path)).toBe(guard)
})
test("a parent that appears before execution is left alone",()=>{
  const {token}=prepare(root,state,{operations:[web,block]})
  mkdirSync(root+"/.claude")
  expect(()=>apply(token)).toThrow("identity")
  expect(existsSync(root+"/robots.txt")).toBe(false)
  expect(existsSync(root+"/"+block.path)).toBe(false)
})
