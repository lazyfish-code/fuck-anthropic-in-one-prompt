/** A bounded local change journal. No shell, network, hooks or project imports. */
import { chmodSync, closeSync, constants, existsSync, fstatSync, fsyncSync, lstatSync,
  mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve, sep } from "node:path"
import { randomUUID } from "node:crypto"
import { check, robots, nginx } from "./web"
import { guard, gateway, json, object } from "./access"
import { digest, render } from "./licenses"
import catalog from "../data/licenses.json"

type Image = { text: string, mode: number }
type Action = {kind:string,path:string}
type RecordFile = Action & {before:string|null,after:string,mode:number,createdParent:boolean,parents:string[],
  license?:{id:string,version:string,holder:string,year:string}}
type Plan = {format:2,root:string,rootId:string,expires:number,handoff:boolean,pid:number|null,items:RecordFile[]}
const max = 1024 * 1024
const hash = (v:Image|null) => v ? digest(v.text) : null
function stat(p:string) { return lstatSync(p,{throwIfNoEntry:false}) }
function within(root:string,p:string) {return p===root || p.startsWith(root+sep)}

function snapshot(p:string):Image|null {
  const st=stat(p)
  if(!st) return null
  check(st.isFile() && st.nlink===1 && st.size<=max && (st.mode & 0o7000)===0, "Refusing special, linked or oversized file")
  const fd=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW)
  try {
    const now=fstatSync(fd)
    check(now.ino===st.ino && now.dev===st.dev,"File changed during open")
    const bytes=readFileSync(fd), text=bytes.toString("utf8")
    check(!text.includes("\0") && Buffer.from(text).equals(bytes),"Need a UTF-8 text file")
    return {text,mode:st.mode & 0o777}
  } finally {closeSync(fd)}
}

function required(p:string) {
  const value=snapshot(p)
  check(value,"Required file missing")
  return value.text
}

function directoryId(p:string) {
  const s=lstatSync(p,{bigint:true})
  check(s.isDirectory() && s.ino>0n,"Cannot identify physical directory")
  return String(s.dev)+":"+String(s.ino)
}

function checkRoot(plan:Plan) {
  check(realpathSync(plan.root)===plan.root && directoryId(plan.root)===plan.rootId,
    "Project identity changed; stop and locate the reviewed checkout")
}

function licenseOnly(items:Action[],pid:number|null,handoff:boolean) {
  if(!items.some(x=>x?.kind==="license")) return false
  check(items.length===1 && pid===null && !handoff,"Use a separate manual plan for one license after technical verification")
  return true
}

function target(root:string,op:Action,parents:string[]) {
  check(typeof op.path==="string" && op.path.length<500 && !/[\\:\p{C}]/u.test(op.path), "Invalid target path")
  const parts=op.path.split("/")
  check(parts.every(p=>p && p!=="." && p!==".." && p.toLowerCase()!==".git"),"Use safe relative paths")
  const base=basename(op.path)
  check((op.kind==="guard" && op.path===".claude/settings.local.json") ||
    (op.kind==="robots" && base==="robots.txt") ||
    (op.kind==="nginx" && base.endsWith(".conf")) ||
    (op.kind==="gateway" && /\.(?:json|ya?ml)$/.test(base)) ||
    (op.kind==="license" && /^LICENSE(?:\.txt|\.md)?$/.test(base)), "Unrecognized operation or target name")
  let p=root
  for(const part of parts.slice(0,-1)) {
    p=join(p,part)
    const st=stat(p)
    check(st?.isDirectory() || (!st && op.kind==="guard"),"Missing or linked parent")
    if(st) parents.push(directoryId(p))
  }
  return join(p,base)
}

// The receipt binds directories that already existed. For a new .claude,
// bind the directory we actually created in the private execution journal.
function checkedTarget(state:string,plan:Plan,i:number) {
  checkRoot(plan)
  const item=plan.items[i], actual:string[]=[]
  const p=target(plan.root,item,actual)
  const expected=[...item.parents]
  if(item.createdParent) {
    const record=join(state,i+".parent")
    if(stat(join(state,i+".started"))) check(!!stat(record),"Missing directory receipt; inspect manually")
    if(stat(record) && !(stat(join(state,i+".restored")) && actual.length===0)) {
      check(!!stat(join(state,i+".started")),"Unexpected directory receipt")
      expected.push(required(record))
    }
  }
  check(actual.length===expected.length && actual.every((id,j)=>id===expected[j]),
    "Parent identity changed; do not use this journal on another checkout")
  return p
}

function preflight(state:string,plan:Plan) {
  plan.items.forEach((_,i)=>checkedTarget(state,plan,i))
}

// Create new metadata files privately. Use same-directory temp files for edits.
function create(path:string,text:string,mode=0o600) {
  const fd=openSync(path,"wx",mode)
  try {writeFileSync(fd,text);fsyncSync(fd)} finally {closeSync(fd)}
}

function replace(p:string,old:Image|null,next:Image|null) {
  const match=()=>{
    const actual=snapshot(p)
    check(hash(actual)===hash(old) && actual?.mode===old?.mode,"Concurrent edit; not overwriting")
  }
  if(!next) {match();unlinkSync(p);return}
  if(!old) {match();create(p,next.text,next.mode);chmodSync(p,next.mode);return}
  const tmp=join(dirname(p),".faiop-"+randomUUID())
  try {
    create(tmp,next.text)
    chmodSync(tmp,next.mode)
    match()
    renameSync(tmp,p)
  } finally {if(existsSync(tmp)) unlinkSync(tmp)}
}

function after(op:any, old:Image|null) {
  const text=old?.text ?? ""
  if(op.kind==="guard") return guard(text)
  if(op.kind==="robots") return robots(text)
  if(op.kind==="nginx") return nginx(text)
  if(op.kind==="gateway") return gateway(text)
  check(op.kind==="license" && ["mitnc","vnac"].includes(op.id), "Only pinned, non-draft templates can be applied")
  check(op.rightsConfirmed===true && op.approved===true && op.reviewedPrevious===hash(old), "Check ownership, previous hash and explicit approval")
  const result=render(op.id,op.holder,op.year,op.template)
  check(op.reviewedPreview===digest(result),"License differs from approved preview")
  return result
}

export function prepare(rootPath:string,dir:string,spec:any) {
  check(process.platform!=="win32","Use a POSIX environment")
  const root=realpathSync(rootPath)
  object(spec)
  const parent=realpathSync(dirname(resolve(dir)))
  const state=join(parent,basename(resolve(dir)))
  check(!/[\p{C}]/u.test(state+root),"Invalid workspace or journal path")
  check(root!=="/" && stat(root)?.isDirectory() && !within(root.toLowerCase(),state.toLowerCase()) && !stat(state),
    "Use an existing project and a new private journal outside it")
  check(Object.keys(spec).every(k=>["handoff","pid","operations"].includes(k)),"Unexpected plan key")
  check(Array.isArray(spec.operations) && spec.operations.length>0 && spec.operations.length<=24,"Expected 1–24 operations")
  check(spec.handoff===undefined || typeof spec.handoff==="boolean","Invalid handoff mode")
  const pid=spec.pid ?? null
  check(pid===null || (Number.isSafeInteger(pid) && pid>1 && pid<=2147483647),"Invalid session PID")
  const plan:Plan={format:2,root,rootId:directoryId(root),expires:Date.now()+86400000,handoff:!!spec.handoff || pid!==null,pid,items:[]}
  const manual=licenseOnly(spec.operations,pid,plan.handoff)
  const images:{old:Image|null,text:string}[]=[]
  const seen=new Set<string>()
  let total=0
  for(const op of spec.operations) {
    object(op)
    const fields=["kind","path",...(op.kind==="license"?["id","year","holder","template","rightsConfirmed","approved","reviewedPrevious","reviewedPreview"]:[])]
    check(Object.keys(op).every(k=>fields.includes(k)),"Unknown operation field")
    const parents:string[]=[]
    const p=target(root,op as Action,parents), key=p.normalize("NFD").toLowerCase()
    check(!seen.has(key),"Duplicate target");seen.add(key)
    const old=snapshot(p)
    check(!old || (old.mode & 0o200)!==0,"Read-only file; do not bypass owner policy")
    const text=after(op,old)
    check(Buffer.byteLength(text)<=max && (total+=Buffer.byteLength(text)+(old?Buffer.byteLength(old.text):0))<=8388608,"Plan too large")
    if(op.kind==="guard") plan.handoff=true
    const mode=old?.mode ?? (op.kind==="guard"?0o600:0o644)
    const license=manual?{id:op.id,version:catalog.find(x=>x.id===op.id)!.name,holder:op.holder,year:op.year}:undefined
    plan.items.push({kind:op.kind,path:op.path,before:hash(old),after:digest(text),mode,parents,
      createdParent:op.kind==="guard" && !parents.length,license})
    images.push({old,text})
  }
  checkRoot(plan)
  mkdirSync(state,{mode:0o700})
  images.forEach(({old,text},i)=>{
    if(old) create(join(state,i+".before"),old.text)
    create(join(state,i+".after"),text)
  })
  const data=JSON.stringify(plan,null,2)+"\n",token=digest(data)
  create(join(state,"plan.json"),data)
  const quote=(path:string)=>"'"+path.replaceAll("'","'\\''")+"'"
  const command=quote(process.execPath)+" "+quote(import.meta.path)
  const suffix=" "+quote(state)+" "+token
  create(join(state,"RECOVERY.txt"),[
    "Keep this directory private: local before/after files may contain secrets.",
    "Compare the plan digest with your separate handoff receipt before use.",
    "Use the trusted Skill's scripts/change.ts from a clean terminal outside the target.",
    "After reviewing your local files"+(plan.handoff?" and ending Claude":"")+", run:",
    ...(manual?["Review the license separately after technical verification.",
      "Supply --approve-license with the independently approved preview SHA-256 to finish. See references/licenses.md."]:
      [command+" finish"+suffix+(plan.handoff?" --after-exit":"")]),
    command+" verify"+suffix,
    ...(plan.pid ? ["Alternatively, while the confirmed PID is still alive, from a separate terminal:",
      command+" wait"+suffix+" --on-exit"] : []),
    "To undo only this plan:",
    command+" rollback"+suffix,
    "Confirm these paths refer to your trusted Bun and Skill; this note is not a signature.",
    "Recovery works after expiry. Do not reopen a restricted session for rollback.",
    "A crash may leave LOCK. Confirm no writer is active before removing that lock.",
    "Reload external consumers separately; rollback cannot revoke licenses already issued.",""
  ].join("\n"))
  return {token, handoff:plan.handoff,expires:plan.expires,changes:plan.items.map((x,i)=>({i,kind:x.kind,changed:x.before!==x.after}))}
}

function readPlan(state:string,token:string) {
  const st=stat(state)
  check(st?.isDirectory() && (st.mode & 0o077)===0 && st.uid===process.getuid!(),"Journal must be private and owned by you")
  const data=required(join(state,"plan.json"))
  check(digest(data)===token,"Plan digest mismatch; use the original receipt")
  const plan=json(data) as Plan
  check(plan.format===2,"Unsupported journal: re-prepare pending plans; see handoff.md for manual recovery of previous changes")
  checkRoot(plan)
  licenseOnly(plan.items,plan.pid,plan.handoff)
  return plan
}

function image(state:string,i:number,side:"before"|"after",item:RecordFile):Image|null {
  const want=item[side]
  if(want===null) return null
  const text=required(join(state,i+"."+side))
  check(digest(text)===want,"Staged copy changed")
  return {text,mode:item.mode}
}

function restore(state:string,plan:Plan) {
  preflight(state,plan)
  const conflicts:number[]=[]
  for(let i=plan.items.length-1;i>=0;i--) {
    const item=plan.items[i]
    if(!stat(join(state,i+".started")) || stat(join(state,i+".restored"))) continue
    try {
      const p=checkedTarget(state,plan,i), now=snapshot(p)
      const original=image(state,i,"before",item)
      if(hash(now)!==item.before || now?.mode!==original?.mode) {
        check(now && now.mode===item.mode,"Mode or target changed")
        if(hash(now)===item.after) replace(checkedTarget(state,plan,i),now,original)
        else {
          // Only remove an intact unique insertion. Preserve later surrounding edits.
          check(item.kind==="robots" || item.kind==="nginx","Non-mergeable edit")
          const next=image(state,i,"after",item)!.text
          const start=next.indexOf("# BEGIN FAIOP "+item.kind)
          const last=next.indexOf("\n",next.indexOf("# END FAIOP "+item.kind))
          check(start>=0 && last>start,"No reversible block")
          const block=next.slice(start,last+1)
          const parts=now.text.split(block)
          check(parts.length===2 && (!parts[0] || parts[0].endsWith("\n")) && !parts.join("").includes("FAIOP "+item.kind),"Managed block changed")
          replace(checkedTarget(state,plan,i),now,{text:parts.join(""),mode:now.mode})
        }
      }
      if(item.createdParent && stat(dirname(p))) {
        try {rmdirSync(dirname(checkedTarget(state,plan,i)))} catch(e:any) {if(e.code!=="ENOTEMPTY") throw e}
      }
      create(join(state,i+".restored"),"ok\n")
    } catch {conflicts.push(i)}
  }
  return conflicts
}

function validateFile(item:RecordFile,now:Image|null) {
  if(!now || hash(now)!==item.after || now.mode!==item.mode) return false
  if(item.kind==="license") return true
  return after(item,now)===now.text
}

function gone(pid:number) {
  try {process.kill(pid,0);return false}
  catch(e:any) {
    check(e.code==="ESRCH","Cannot check the session PID")
    return true
  }
}

// Foreground only: run in an independent terminal after review. No shell,
// scheduler or background service. Cancellation before exit writes nothing.
export async function waitForExit(dir:string,token:string) {
  const state=realpathSync(dir)
  const plan=readPlan(state,token)
  check(!licenseOnly(plan.items,plan.pid,plan.handoff),"License plans cannot run on exit")
  preflight(state,plan)
  const pid=plan.pid
  check(plan.handoff && pid && pid!==process.pid && !gone(pid),"Need the confirmed live session PID; otherwise finish manually")
  const deadline=Math.min(plan.expires,Date.now()+30*60*1000)
  check(!stat(join(state,"closed")) && deadline>Date.now(),"Closed or expired journal")
  console.error("Waiting for reviewed PID "+pid+" to exit (30 min maximum). Ctrl-C cancels before application.")
  let delay=500
  while(!gone(pid)) {
    check(Date.now()<deadline,"No exit in time; no application")
    await Bun.sleep(delay)
    delay=Math.min(delay*2,10000)
  }
  check(Date.now()<=deadline,"Wait expired; finish manually")
  const applied=execute("finish",dir,token,true)
  const verification=execute("verify",dir,token)
  return {ok:verification.ok,applied,verification}
}

export function execute(task:string,dir:string,token:string,confirmed=false,approval?:string) {
  const state=realpathSync(dir), plan=readPlan(state,token)
  const rows=plan.items
  if(task==="verify") {
    const checks=rows.map((item,i)=>{
      try {
        const now=snapshot(checkedTarget(state,plan,i))
        return {i,kind:item.kind,ok:validateFile(item,now)}
      } catch {return {i,kind:item.kind,ok:false}}
    })
    return {ok:checks.every(x=>x.ok),evidence:"local files only; no live service assertion",checks}
  }
  check(task==="finish" || task==="rollback","Unknown action")
  if(task==="finish" && licenseOnly(rows,plan.pid,plan.handoff)) {
    const row=rows[0]
    check(row.license && !confirmed,"Manual license confirmation required; no handoff")
    console.error(JSON.stringify({target:join(plan.root,row.path),...row.license,previous:row.before,preview:row.after}))
    check(approval && approval===row.after,"Review separately; supply --approve-license with the approved preview SHA-256")
  } else check(approval===undefined,"License approval applies only to a single license")
  const lock=join(state,"LOCK")
  create(lock,String(process.pid))
  try {
    if(task==="rollback") {
      const conflicts=restore(state,plan)
      if(!stat(join(state,"closed"))) create(join(state,"closed"),"rolled back or stopped\n")
      return {ok:!conflicts.length,conflicts,action:"rollback"}
    }
    check(!stat(join(state,"closed")),"Closed journal; prepare a new plan")
    check(Date.now()<plan.expires,"Expired plan; prepare again")
    check(!plan.handoff || confirmed,"End the session first; use --after-exit from a separate terminal")
    if(plan.pid) check(gone(plan.pid),"Session PID still present")
    preflight(state,plan)
    const values=rows.map((item,i)=>{
      const p=checkedTarget(state,plan,i),now=snapshot(p)
      const old=image(state,i,"before",item),next=image(state,i,"after",item)!
      const started=!!stat(join(state,i+".started"))
      if(started || item.before===item.after) {
        check(validateFile(item,now),"Previously applied target changed; use rollback")
        return null
      }
      check(hash(now)===item.before && now?.mode===old?.mode && item.createdParent===!stat(dirname(p)),"Target or parent changed; prepare again")
      return {i,p,old,next,item}
    })
    let writes=0
    try {
      for(const v of values) {
        if(!v) continue
        const {i,p,old,next,item}=v
        checkedTarget(state,plan,i)
        create(join(state,i+".started"),"pending\n")
        if(item.createdParent) {
          mkdirSync(dirname(p),{mode:0o700})
          create(join(state,i+".parent"),directoryId(dirname(p)))
        }
        replace(checkedTarget(state,plan,i),old,next)
        check(validateFile(item,snapshot(checkedTarget(state,plan,i))),"Read-back mismatch")
        writes++
      }
    } catch {
      if(!stat(join(state,"closed"))) create(join(state,"closed"),"failed\n")
      const conflicts=restore(state,plan)
      throw Error("Apply failed; recovery conflicts by index: "+JSON.stringify(conflicts))
    }
    return {ok:true,writes,action:"finish",evidence:"local files only"}
  } finally {unlinkSync(lock)}
}

if(import.meta.main) {
  try {
    const [task,a,b,c,...extra]=process.argv.slice(2)
    const manual=task==="finish" && c==="--approve-license"
    check(task && a && b && (manual ? extra.length===1 : extra.length===0 &&
      (task==="prepare"?!!c:task==="wait"?c==="--on-exit":!c||(task==="finish" && c==="--after-exit"))),
      "prepare ROOT JOURNAL SPEC.json | finish JOURNAL DIGEST [--after-exit | --approve-license PREVIEW_SHA256] | wait JOURNAL DIGEST --on-exit | verify|rollback JOURNAL DIGEST")
    const result=task==="prepare"? prepare(a,b,json(required(c))) : task==="wait" ? await waitForExit(a,b) : execute(task,a,b,c==="--after-exit",extra[0])
    console.log(JSON.stringify(result,null,2))
    if("ok" in result && !result.ok) process.exitCode=2
  } catch(e:any) {
    console.error(e.code || (e.constructor===Error ? e.message : "Invalid input or unavailable operation"))
    process.exitCode=1
  }
}
