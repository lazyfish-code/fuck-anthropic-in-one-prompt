import {test,expect} from "bun:test"
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync} from "node:fs"
import {prepare,execute} from "../fuck-anthropic-in-one-prompt/scripts/change"
import {matrix,unix} from "../fuck-anthropic-in-one-prompt/scripts/probe"
import {clients} from "../fuck-anthropic-in-one-prompt/scripts/web"

const bin=process.env.FAIOP_NGINX || Bun.which("nginx")

test.skipIf(!bin)("real nginx: baseline → block → independent controls → restore over Unix socket",async()=>{
  const d=mkdtempSync("/tmp/faiop-web-"),root=d+"/site",journal=d+"/private",sock=d+"/n.sock"
  mkdirSync(root);mkdirSync(d+"/logs")
  const config="daemon off;\nmaster_process off;\nworker_processes 1;\nerror_log stderr;\npid nginx.pid;\nevents {}\n"+
    "http {\n  access_log off;\n  server {\n    listen unix:"+sock+";\n"+
    "    location = /robots.txt { return 200 'User-agent: *'; }\n"+
    "    location = /asset { return 200 'synthetic'; }\n  }\n}\n"
  writeFileSync(root+"/site.conf",config)
  async function run(body:()=>Promise<void>) {
    const cmd=[bin!,"-p",d+"/","-c",root+"/site.conf"]
    const pre=Bun.spawnSync([...cmd,"-t"])
    expect(pre.exitCode,pre.stderr.toString()).toBe(0)
    const child=Bun.spawn(cmd,{stdout:"ignore",stderr:"pipe"})
    try {
      for(let i=0;i<60 && !existsSync(sock) && child.exitCode===null;i++) await Bun.sleep(25)
      if(child.exitCode!==null) throw Error(await new Response(child.stderr).text())
      await body()
    } finally {child.kill("SIGTERM");await child.exited}
  }
  const get=unix(sock)
  try {
    await run(async()=>{expect((await matrix(get,"/asset")).rows.every(r=>r.content===200)).toBe(true)})
    const {token}=prepare(root,journal,{operations:[{kind:"nginx",path:"site.conf"}]})
    execute("finish",journal,token)
    await run(async()=>{
      const result=await matrix(get,"/asset")
      if(process.env.FAIOP_DEMO) console.log(JSON.stringify(result.rows))
      expect(result.ok).toBe(true)
      for(const bot of clients) expect(await get(bot.toUpperCase(),"/asset")).toBe(403)
      expect(await get("NotClaudeBotExample","/asset")).toBe(200)
    })
    execute("rollback",journal,token)
    expect(readFileSync(root+"/site.conf","utf8")).toBe(config)
    await run(async()=>{expect(await get("ClaudeBot","/asset")).toBe(200)})
  } finally {rmSync(d,{recursive:true,force:true})}
},15000)
