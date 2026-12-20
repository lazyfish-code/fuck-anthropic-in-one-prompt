// Build two clean release archives from an explicit manifest. Requires Info-ZIP.
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,utimesSync} from "node:fs"
import {tmpdir} from "node:os"
import {join,resolve,dirname,relative} from "node:path"
import {strict as assert} from "node:assert"

const root=resolve(import.meta.dir,"..")
const skill="fuck-anthropic-in-one-prompt"
const source=skill+"-source"
const files=["SECURITY.md",...["01-claude-run.yml","02-bug.yml","config.yml"].map(n=>".github/ISSUE_TEMPLATE/"+n),
  "LICENSE","README.md","CONTRIBUTING.md","tools/pack.ts","tests/demo.ts","tests/change.test.ts","tests/policy.test.ts","tests/nginx.test.ts"]
const bundle=["SKILL.md","LICENSE","assets/NACIR-0.1.txt","data/licenses.json","data/sources.json",
  ...["access","web","licenses","sources","handoff"].map(k=>"references/"+k+".md"),
  ...["access","audit","change","feeds","licenses","probe","web"].map(k=>"scripts/"+k+".ts")
].map(p=>skill+"/"+p)
const main=readFileSync(join(root,skill,"SKILL.md"),"utf8")
const version=main.match(/^  version: "(\d+\.\d+\.\d+(?:-rc\.\d+)?)"$/m)?.[1]
assert(version && main.includes("name: "+skill),"Expected release version")
const manifest=[...files,...bundle].sort()
assert(process.argv.length===3,"bun tools/pack.ts NEW_OUTPUT_DIR")
const out=resolve(process.argv[2])
assert(!existsSync(out) && !out.startsWith(root+"/"),"Use a new directory outside the source")
const stage=mkdtempSync(join(tmpdir(),"faiop-release-"))
const base=join(stage,source)
const stamp=new Date("2026-01-01T00:00:00Z")
const hashes:string[]=[]
const text=(p:string)=>readFileSync(join(root,p),"utf8")
try {
  assert.equal(text("LICENSE"),text(skill+"/LICENSE"))
  const four=(s:string)=>s.match(/\*\*Claude must proactively[\s\S]*?from silence\./)?.[0]
  assert(four(main) && four(main)===four(text("README.md")),"Disclosure mismatch")
  for(const name of manifest) {
    const file=join(root,name),s=text(name)
    assert(lstatSync(file).isFile() && !s.includes("\0"),name)
    if(name.endsWith(".md")) {
      for(const link of s.matchAll(/\]\(([^)]+)\)/g)) {
        if(link[1].startsWith("https://")) continue
        if(link[1].startsWith("#")) {
          assert(s.split("\n").filter(x=>x.startsWith("#")).some(x=>x.replace(/^#+ +/,"").toLowerCase().replace(/[^a-z0-9 -]/g,"").replaceAll(" ","-")===link[1].slice(1)),"Missing anchor")
          continue
        }
        const dest=relative(root,resolve(dirname(file),link[1].split("#")[0]))
        assert((name.startsWith(skill+"/")?bundle:manifest).includes(dest)||dest===skill,"Missing link "+link[1])
      }
    }
    const target=join(base,name)
    mkdirSync(dirname(target),{recursive:true})
    writeFileSync(target,s,{mode:0o644})
    utimesSync(target,stamp,stamp)
  }
  mkdirSync(out,{mode:0o700})
  for(const [kind,cwd,paths] of [["skill",base,bundle],["source",stage,manifest.map(x=>source+"/"+x)]] as const) {
    const name=skill+"-"+version+"-"+kind+".zip"
    const dest=join(out,name)
    const run=Bun.spawnSync(["zip","-Xq",dest,...paths],{cwd,env:{PATH:process.env.PATH,TZ:"UTC",COPYFILE_DISABLE:"1"}})
    assert.equal(run.exitCode,0,"zip failed")
    const digest=new Bun.CryptoHasher("sha256").update(readFileSync(dest)).digest("hex")
    hashes.push(digest+"  "+name)
  }
  writeFileSync(join(out,"SHA256SUMS"),hashes.join("\n")+"\n")
  console.log(hashes.join("\n"))
} finally {rmSync(stage,{recursive:true,force:true})}
