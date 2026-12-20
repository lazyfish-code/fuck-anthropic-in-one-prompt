import { clients, check } from "./web"
import { request } from "node:http"

export const probes=[...clients,"Mozilla/5.0 (compatible; ExampleBrowser)","GPTBot"]
type Status = (agent:string,path:string)=>Promise<number>

// This transport never binds a port. Supply only a trusted test server socket.
export function unix(socketPath:string):Status {
  return (agent,path)=>new Promise((done,fail)=>{
    const req=request({socketPath,path,method:"GET",headers:{Host:"example.invalid","User-Agent":agent}},
      res=>{done(res.statusCode!);res.destroy()})
    req.on("error",fail)
    req.setTimeout(4000,()=>req.destroy(Error("timeout")))
    req.end()
  })
}

function live(site:string):Status {
  const root=new URL(site)
  check(root.protocol==="https:" && !root.username && !root.password && !root.port &&
    root.pathname==="/" && !root.search && !root.hash,"Expected an authorized HTTPS origin")
  return async(agent,path)=>{
    const url=new URL(path,root)
    check(url.origin===root.origin,"Origin changed")
    const res=await fetch(url,{method:"GET",redirect:"manual",signal:AbortSignal.timeout(5000),headers:{"User-Agent":agent}})
    await res.body?.cancel()
    return res.status
  }
}

export async function matrix(status:Status,path:string) {
  check(/^\/[a-z0-9_/-][a-z0-9_./-]*$/i.test(path) && !path.startsWith("//") && path!=="/robots.txt","Choose a known public 200 path")
  const rows=[]
  for(const agent of probes) {
    const ua=clients.includes(agent) ? "Mozilla/5.0 ("+agent+"/1.0)" : agent
    const content=await status(ua,path), robots=await status(ua,"/robots.txt")
    rows.push({agent,content,robots,ok:content===(clients.includes(agent)?403:200) && robots===200})
  }
  return {ok:rows.every(r=>r.ok),scope:"declared UA / HTTP status only",rows}
}

if(import.meta.main) {
  const [mode,where,path]=process.argv.slice(2)
  check(where && path && ["--unix","--authorized-https"].includes(mode),"--unix SOCKET PATH | --authorized-https ORIGIN PATH")
  const result=await matrix(mode==="--unix"?unix(where):live(where),path)
  console.log(JSON.stringify(result,null,2))
  if(!result.ok) process.exitCode=2
}
