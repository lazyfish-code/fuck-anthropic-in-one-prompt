import { isIP } from "node:net"
import { readFileSync, lstatSync } from "node:fs"
import { check } from "./web"
import { json, object } from "./access"
import sources from "../data/sources.json"

function prefix(raw:string,family:number) {
  check(typeof raw==="string" && /^[\dA-Fa-f:.]+(?:\/\d{1,3})?$/.test(raw),"Invalid IP string")
  const [ip,mask]=raw.split("/")
  const n=Number(mask ?? (family===4?32:128))
  check(isIP(ip)===family && n>=(family===4?20:48) && n<=(family===4?32:128),"Oversized or invalid prefix")
  if(family===4) {
    const [a,b]=ip.split(".").map(Number)
    check(a>0 && a!==10 && a!==127 && a<224 && !(a===169&&b===254) && !(a===172&&b>=16&&b<=31)
      && !(a===192&&b===168) && !(a===100&&b>=64&&b<128),"Non-public prefix")
    const v=ip.split(".").reduce((t,x)=>t*256+Number(x),0)
    check(v%2**(32-n)===0,"Unaligned IPv4 prefix")
  } else check(/^[23]/.test(ip),"Non-global IPv6 prefix")
  return ip.toLowerCase()+"/"+n
}

export function inspect(id:string,text:string,now=Date.now()) {
  const meta=sources.feeds.find(f=>f.id===id)
  check(meta && text.length<=131072,"Unknown or oversized feed")
  let ttl=meta.maxAgeSeconds,time:string
  const entries:string[]=[]
  if(id==="bots") {
    const feed=json(text)
    time=feed.creationTime
    check(Array.isArray(feed.prefixes),"Invalid bot feed")
    for(const row of feed.prefixes) {
      object(row)
      const key=Object.keys(row)[0]
      check(Object.keys(row).length===1 && ["ipv4Prefix","ipv6Prefix"].includes(key),"Unexpected prefix field")
      entries.push("shared/incomplete "+prefix(row[key],key==="ipv4Prefix"?4:6))
    }
  } else {
    let feed:any
    try {feed=Bun.TOML.parse(text)} catch {throw Error("Invalid SAIL TOML")}
    check(feed.schema==="draft-kelley-webbotauth-sail-00" && Array.isArray(feed.services) && Array.isArray(feed.prefix_sets),"Review new SAIL schema")
    time=String(feed.modified)
    check(Number.isInteger(feed.expires_after) && feed.expires_after>0,"Invalid feed lifetime")
    ttl=Math.min(ttl,feed.expires_after)
    const sets=new Map<string,any>()
    for(const set of feed.prefix_sets) {
      check(typeof set.name==="string" && !sets.has(set.name) && typeof set.exclusive==="boolean","Bad prefix set")
      sets.set(set.name,set)
    }
    for(const product of meta.products) {
      const services=feed.services.filter((v:any)=>v.name===product)
      check(services.length===1 && typeof services[0].exhaustive==="boolean" && Array.isArray(services[0].prefix_sets),"Missing or duplicate service")
      const svc=services[0],count=entries.length
      for(const key of svc.prefix_sets) {
        const set=sets.get(key)
        check(set && Array.isArray(set.ipv4_prefixes) && Array.isArray(set.ipv6_prefixes),"Unknown prefix set")
        for(const family of [4,6]) for(const ip of set["ipv"+family+"_prefixes"]) {
          check(entries.length<2048,"Oversized expansion")
          entries.push([product,set.exclusive?"exclusive":"shared",svc.exhaustive?"complete":"incomplete",prefix(ip,family)].join(" "))
        }
      }
      check(entries.length>count,"Empty service")
    }
  }
  const generated=Date.parse(time)
  check(Number.isFinite(generated) && generated<=now+300000 && entries.length>0 && entries.length<=2048,"Empty, undated or future feed")
  const validUntil=generated+ttl*1000
  return {source:meta.url,reviewOnly:true,generated,validUntil,stale:validUntil<=now,entries:[...new Set(entries)].sort()}
}

if(import.meta.main) {
  const [id,path,previous]=process.argv.slice(2)
  function read(p:string) {
    const st=lstatSync(p)
    check(st.isFile() && st.size<=131072,"Expected small regular feed file")
    return inspect(id,readFileSync(p,"utf8"))
  }
  const report=read(path),current=new Set(report.entries)
  const old=previous?read(previous):undefined
  const past=new Set(old?.entries)
  check(!old || old.generated<=report.generated,"Feed timestamp regression")
  const added=report.entries.filter(x=>!past.has(x))
  const removed=[...past].filter(x=>!current.has(x))
  const large=!!old && (added.length+removed.length)>past.size*0.25
  console.log(JSON.stringify({...report,entries:undefined,added,removed,large},null,2))
  if(report.stale || large) process.exitCode=2
}
