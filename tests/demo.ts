// No provider, account, network, or persistent service. Run from source root.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { strict as assert } from "node:assert"
import {audit} from "../fuck-anthropic-in-one-prompt/scripts/audit"

const base=mkdtempSync(join(tmpdir(),"faiop-demo-"))
const root=join(base,"synthetic"),journal=join(base,"journal")
const program=join(import.meta.dir,"../fuck-anthropic-in-one-prompt/scripts/change.ts")
function change(...args:string[]) {
  const p=Bun.spawnSync([process.execPath,program,...args],{cwd:base})
  assert.equal(p.exitCode,0,p.stderr.toString())
  return JSON.parse(p.stdout.toString())
}
const route="model_list:\n  - model_name: primary\n    litellm_params:\n      model: openai/example\n"+
  "  - model_name: secondary\n    litellm_params:\n      model: anthropic/claude-example\n"+
  'router_settings:\n  fallbacks: [{"primary":["secondary"]}]\n'
const robots="User-agent: Other\nAllow: /\n"
const spec=join(base,"spec.json")
const read=(name:string)=>readFileSync(join(root,name),"utf8")
try {
  mkdirSync(root)
  writeFileSync(join(root,"robots.txt"),robots)
  writeFileSync(join(root,"litellm.yaml"),route)
  writeFileSync(spec,JSON.stringify({handoff:true,operations:[
    {kind:"robots",path:"robots.txt"},
    {kind:"gateway",path:"litellm.yaml"},
    {kind:"guard",path:".claude/settings.local.json"}
  ]}))
  const risk=audit(root).findings.find(x=>x.path==="litellm.yaml")
  assert(risk?.signals.includes("fallback-or-alias"))
  console.log("AUDIT     secondary Claude route behind primary")
  const plan=change("prepare",root,journal,spec)
  assert.equal(read("litellm.yaml"),route)
  console.log("PREVIEW   3 changes; target untouched; preparing process has exited")
  const cutover=change("finish",journal,plan.token,"--after-exit")
  assert.equal(cutover.writes,3)
  const verify=change("verify",journal,plan.token)
  assert(verify.ok && verify.checks.length===3)
  assert(read("robots.txt").startsWith(robots))
  assert(!read("litellm.yaml").includes("secondary"))
  assert(read("litellm.yaml").includes("primary"))
  assert(read(".claude/settings.local.json").includes("UserPromptSubmit"))
  console.log("VERIFY    3 local policies match; primary preserved; fallback removed")
  assert.equal(change("finish",journal,plan.token,"--after-exit").writes,0)
  console.log("REPEAT    0 writes to target")
  const manual="Sitemap: https://example.invalid/sitemap.xml\n"
  writeFileSync(join(root,"robots.txt"),read("robots.txt")+manual)
  assert(change("rollback",journal,plan.token).ok)
  assert.equal(read("robots.txt"),robots+manual)
  assert.equal(read("litellm.yaml"),route)
  assert(!existsSync(join(root,".claude")))
  console.log("ROLLBACK  original gateway restored; later sitemap edit retained")
} finally {rmSync(base,{recursive:true,force:true})}
