import {test,expect} from "bun:test"
import {guard,guardCommand,gateway,json} from "../fuck-anthropic-in-one-prompt/scripts/access"
import {robots,nginx,cloudflare,crawlers} from "../fuck-anthropic-in-one-prompt/scripts/web"
import {inspect} from "../fuck-anthropic-in-one-prompt/scripts/feeds"
import {render} from "../fuck-anthropic-in-one-prompt/scripts/licenses"
import {matrix} from "../fuck-anthropic-in-one-prompt/scripts/probe"

test("robots preserves wildcard, CRLF, unrelated agents, sitemap and whitespace",()=>{
  const original="User-agent: *\r\nAllow: /\r\nUser-agent: GPTBot\r\nDisallow: /private\r\nSitemap: https://example.invalid/map"
  const next=robots(original)
  expect(next.startsWith(original)).toBe(true)
  for(const name of crawlers) expect(next).toContain("User-agent: "+name+"\r\nDisallow: /")
  expect(next).not.toContain("Claude-Agent")
  expect(robots(next)).toBe(next)
})
test("existing exact policy stays unchanged; mixed explicit exceptions are never overridden",()=>{
  const exact=crawlers.map(x=>"User-agent: "+x).join("\n")+"\nDisallow: /"
  expect(robots(exact)).toBe(exact)
  for(const s of ["User-agent: gptbot\nUSER-agent: cLAUDEbot\nAllow: /docs # old rule",
    robots("")+"User-agent: Claude-User\nAllow: /path","Allow: /", "a".repeat(512001)])
    expect(()=>robots(s)).toThrow()
})
test("a dangling unrelated user agent cannot inherit a newly inserted deny",()=>{
  expect(()=>robots("User-agent: Other\n# no rule yet\n")).toThrow()
  expect(()=>robots("User-agent: Other\n"+robots(""))).toThrow()
})
test("nginx rejects ambiguous scope, name collisions and damaged markers",()=>{
  const s="server {\n}\n", result=nginx(s)
  expect(nginx(result)).toBe(result)
  for(const raw of [s+s,"stream {\n"+s+"}",s+"# $faiop_reject",result.replace("403","200")])
    expect(()=>nginx(raw)).toThrow()
})
test("scoped Cloudflare preview and denied cross-origin sample path",async()=>{
  const plan=cloudflare("DOCS.example.org")
  expect(plan.expression).toContain('http.host eq "docs.example.org"')
  expect(plan.expression).not.toContain("gptbot")
  expect(()=>cloudflare('a" or true.example')).toThrow()
  expect(()=>cloudflare("*.example.org")).toThrow()
  await expect(matrix(async()=>200,"//other.example/")).rejects.toThrow()
  expect((await matrix(async()=>403,"/asset")).ok).toBe(false)
})
test("guard adds blocking commands that actually exit 2; does not overwrite concurrent hooks",()=>{
  const input='{"permissions":{"deny":["Custom"],"allow":["Read"]},"env":{"PUBLIC":"example"}}'
  const out=guard(input), value=JSON.parse(out)
  expect(guard(out)).toBe(out)
  expect(value.permissions.deny).toContain("Custom")
  expect(value.env.PUBLIC).toBe("example")
  for(const key of ["UserPromptSubmit","PreToolUse"]) {
    const command=value.hooks[key][0].hooks[0].command
    expect(command).toBe(guardCommand)
    const run=Bun.spawnSync(["/bin/sh","-c",command],{stdin:Buffer.from('{"prompt":"synthetic-data"}')})
    expect(run.exitCode).toBe(2)
    expect(run.stderr.toString()).not.toContain("synthetic-data")
  }
  expect(()=>guard('{"hooks":{"PreToolUse":[{"hooks":[]}]}}')).toThrow()
  expect(()=>guard('{"disableAllHooks":true}')).toThrow()
  expect(()=>json('{"deny":1,"d\\u0065ny":2}')).toThrow()
})

function node(name:string,model:string) {return {model_name:name,litellm_params:{model}}}
const primary=node("main","openai/example"),safe=node("next","example/safe")
const blocked=node("backup","bedrock/us.anthropic.claude-protected-v1:0")
test("filter deployments, resolve shared aliases, exercise outage fallback with synthetic dispatch",()=>{
  const current={model_list:[primary,safe,blocked,node("next","openrouter/anthropic/claude")],
    router_settings:{fallbacks:[{main:["backup","next"]},{backup:["next"]}],context_window_fallbacks:[{main:["backup"]}]}}
  const policy=JSON.parse(gateway(JSON.stringify(current)))
  function outage(c:any) {
    const candidates=c.router_settings.fallbacks[0].main
    return candidates.flatMap((a:string)=>c.model_list.filter((m:any)=>m.model_name===a).map((m:any)=>m.litellm_params.model))
  }
  expect(outage(current)[0]).toContain("anthropic")
  expect(outage(policy)).toEqual(["example/safe"])
  expect(policy.model_list).toEqual([primary,safe])
  expect(policy.router_settings.context_window_fallbacks).toEqual([])
})
test("block YAML keeps comments, non-Claude settings and stable repeat",()=>{
  const yaml="# keep me\nmodel_list:\n  - model_name: a\n    litellm_params:\n      model: openai/a\n      api_key: os.environ/KEY\n  - model_name: b\n    litellm_params:\n      model: vertex_ai/claude-test\nrouter_settings:\n  fallbacks: [{\"a\":[\"b\"]}]\n"
  const text=gateway(yaml)
  expect(text).toContain("# keep me")
  expect(text).toContain("os.environ/KEY")
  expect(text).not.toContain("claude-test")
  expect(gateway(text)).toBe(text)
  expect(()=>gateway(yaml.replace("model: openai/a","model: a\n      model: openai/a"))).toThrow()
})
test("unresolved, last-route, wildcard, database and conflicting gateway policies stop",()=>{
  for(const cfg of [{model_list:[blocked]},{model_list:[primary,node("*","*")]},
    {model_list:[primary],general_settings:{store_model_in_db:true}},
    {model_list:[primary],router_settings:{fallbacks:[{main:["unknown"]}]}},
    {model_list:[primary,node("claude","openai/b")]}])
    expect(()=>gateway(JSON.stringify(cfg))).toThrow()
})
test("NACIR is previewable with literal replacement characters; no arbitrary licenses",()=>{
  const text=render("inherit","A $& B","2026")
  expect(text).toContain("2026 A $& B")
  expect(text).toContain("this Section\n4 in full")
  expect(()=>render("inherit","Bad\nHeader","2026")).toThrow()
  expect(()=>render("scnc","Example","2026")).toThrow()
  expect(()=>render("vnac","Example","2026",import.meta.path)).toThrow()
})
test("bot feed: age, new family, oversized network, bad provenance payload",()=>{
  const now=Date.now()
  const feed=(p:any)=>JSON.stringify({creationTime:new Date(now-90000000),prefixes:[p]})
  expect(inspect("bots",feed({ipv6Prefix:"2001:db8::/48"}),now).stale).toBe(true)
  for(const p of ["127.0.0.1","0.0.0.0/0","203.0.113.2/24","bad; execute","10.1.0.1"])
    expect(()=>inspect("bots",feed({ipv4Prefix:p}))).toThrow()
})
test("SAIL separates services and set exclusivity; new formats stop",()=>{
  const data='schema = "draft-kelley-webbotauth-sail-00"\nmodified = 2025-12-20T01:00:00Z\nexpires_after = 120\n'+
    '[[prefix_sets]]\nname="set"\nexclusive=false\nipv4_prefixes=["203.0.113.18"]\nipv6_prefixes=[]\n'+
    [...crawlers,"Claude-Agent"].map((name,i)=>'[[services]]\nname="'+name+'"\nexhaustive='+(i===3)+'\nprefix_sets=["set"]\n').join("")
  const report=inspect("sail",data)
  expect(report.entries).toContain("Claude-Agent shared complete 203.0.113.18/32")
  expect(report.stale).toBe(true)
  expect(()=>inspect("sail",data.replace("sail-00","sail-01"))).toThrow()
})
