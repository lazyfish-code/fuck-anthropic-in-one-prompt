import { check } from "./web"
import { isDeepStrictEqual as equal } from "node:util"

export function object(x: unknown): asserts x is Record<string, any> {
  check(x && typeof x === "object" && !Array.isArray(x), "Expected an object")
}

// JSON.parse alone silently accepts duplicate keys, including escaped names.
export function json(text: string) {
  let result
  try { result = JSON.parse(text) } catch { throw Error("Expected strict JSON (no comments or trailing commas)") }
  const stack: Set<string>[] = []
  for (const m of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (m[0] === "{") stack.push(new Set())
    else if (m[0] === "}") stack.pop()
    else if (m[0].endsWith(":")) {
      const key = JSON.parse(m[0].slice(0,-1))
      const keys = stack.at(-1)!
      check(key !== "__proto__" && !keys.has(key), "Unsafe or duplicate JSON key")
      keys.add(key)
    }
  }
  object(result)
  return result
}

export const guardCommand = "echo 'Local project policy: Claude prompts and tools are disabled.' >&2; exit 2"

export function guard(s: string) {
  const cfg = json(s || "{}")
  check(!cfg.disableAllHooks && !cfg.allowManagedHooksOnly, "Local hooks disabled")
  const before = JSON.stringify(cfg)
  if (!("hooks" in cfg)) cfg.hooks = {}
  object(cfg.hooks)
  for (const event of ["UserPromptSubmit", "PreToolUse"]) {
    const entries = cfg.hooks[event] ??= []
    check(Array.isArray(entries), "Unrecognized project hook shape")
    const rule = { hooks: [{ type: "command", command: guardCommand }] }
    if (!entries.length) entries.push(rule)
    check(entries.length === 1 && equal(entries[0], rule), "Other prompt or tool hooks can run concurrently; resolve before installing")
  }
  if (!("permissions" in cfg)) cfg.permissions = {}
  object(cfg.permissions)
  const deny = cfg.permissions.deny ??= []
  check(Array.isArray(deny) && deny.every((x:any) => typeof x==="string"), "Invalid deny list")
  for (const tool of ["Read","Edit","Write","Bash","Glob","Grep","WebFetch","WebSearch","Agent"]) {
    if (!deny.includes(tool)) deny.push(tool)
  }
  return before === JSON.stringify(cfg) ? s : JSON.stringify(cfg,null,2) + "\n"
}

const forbidden = /(?:^|[^a-z0-9])(?:anthropic|claude)(?:[^a-z0-9]|$)/i
const fallbackKeys = ["fallbacks","context_window_fallbacks","content_policy_fallbacks"]
const allowed = (s:string) => typeof s === "string" && /^[a-z0-9_.:/-]+$/i.test(s) && !/os\.environ/i.test(s)

function filterRoutes(cfg: any) {
  object(cfg)
  check(Array.isArray(cfg.model_list) && cfg.model_list.length > 0, "Missing model_list")
  for (const k of Object.keys(cfg)) check(["model_list","router_settings","litellm_settings","general_settings"].includes(k), "Unknown top-level LiteLLM option")
  const all = new Set<string>(), keep = new Set<string>()
  const mask = cfg.model_list.map((entry:any) => {
    object(entry)
    object(entry.litellm_params)
    const {model, custom_llm_provider, api_base} = entry.litellm_params
    check(allowed(entry.model_name) && allowed(model) && (!custom_llm_provider || allowed(custom_llm_provider)), "Dynamic or wildcard route: inspect manually")
    check(!Object.keys(entry.litellm_params).some(k=>/fallback|alias|router|deployment|model_list/.test(k)), "Nested routes need review")
    all.add(entry.model_name)
    if ([model, custom_llm_provider, api_base].some(value=>typeof value === "string" && forbidden.test(value))) return false
    check(!forbidden.test(entry.model_name), "Ambiguous alias pointing to another provider")
    keep.add(entry.model_name)
    return true
  })
  check(keep.size, "Policy would remove every route")
  cfg.model_list = cfg.model_list.filter((_:any,i:number)=>mask[i])
  for (const parent of ["router_settings","litellm_settings","general_settings"]) {
    if (!(parent in cfg)) continue
    const section = cfg[parent]
    object(section)
    for (const [k,v] of Object.entries(section)) {
      if (!fallbackKeys.includes(k)) {
        check(!/model|alias|fallback|deployment|pass_through|default_team|store_.*db|callback|router|proxy|provider/i.test(k), "Indirect LiteLLM setting needs manual review")
        continue
      }
      check(parent !== "general_settings" && Array.isArray(v), "Unsupported fallback type")
      const routes = new Set<string>()
      section[k] = v.flatMap((rule:any) => {
        object(rule)
        const pairs = Object.entries(rule)
        check(pairs.length === 1,"Use single-source fallback entries")
        const [source, targets] = pairs[0]
        check(!routes.has(source) && all.has(source) && Array.isArray(targets) && targets.every(x=>all.has(x)), "Unresolved or duplicate fallback alias")
        routes.add(source)
        const next = targets.filter(t=>keep.has(t))
        return keep.has(source) && next.length ? [{[source]:next}] : []
      })
    }
  }
  return mask
}

export function gateway(s: string) {
  // JSON is valid YAML. For block YAML, edit only known records, then
  // independently reparse and compare all preserved deployment parameters.
  if (s.trimStart().startsWith("{")) {
    const obj = json(s), before = JSON.stringify(obj)
    filterRoutes(obj)
    return before===JSON.stringify(obj) ? s : JSON.stringify(obj,null,2)+"\n"
  }
  const nl = s.includes("\r\n") ? "\r\n" : "\n"
  const lines = s.split(nl)
  let parent = "", section = "", count = 0, skip = false
  const seen = new Set<string>()
  for (const line of lines) {
    if (!line.trim() || /^ *#/.test(line)) continue
    check(!/[\t\r]|[!&*|>]|<<:|^\s*---/.test(line), "Unsupported YAML syntax")
    const match = /^( *)(- )?([a-zA-Z0-9_.-]+):(?: +(.*))?$/.exec(line)
    check(match,"Use simple two-space YAML or strict JSON; complex syntax refused")
    const [,indent,item,key,value] = match
    if (!indent) {parent=key; section="";check(!value && !item,"Expected YAML block")}
    else if (parent==="model_list") {
      if (item) {check(indent.length===2 && key==="model_name","Expected deployment starting with model_name");count++;section=""}
      else if(indent.length===4) section=key
      else check(indent.length===6 && ["litellm_params","model_info"].includes(section), "Unrecognized deployment shape")
      check(value ? !/^\s*[[{]/.test(value) : ["litellm_params","model_info"].includes(key),"Unsupported nested YAML")
    } else {
      check(indent.length===2 && !item && value, "Use inline JSON lists for fallback settings")
      if(fallbackKeys.includes(key)) json('{"list":'+value+'}')
    }
    const tag = [parent,count && parent==="model_list" ? count:0,indent.length,indent.length===6?section:"",key].join("/")
    check(!seen.has(tag), "Duplicate YAML key")
    seen.add(tag)
  }
  function parse(input:string) {
    try { return Bun.YAML.parse(input) as any } catch { throw Error("Invalid YAML") }
  }
  const cfg = parse(s), before=structuredClone(cfg), mask=filterRoutes(cfg)
  check(count===mask.length,"Unexpected list shape")
  let index=0
  const result=lines.flatMap(line=>{
    if (/^[a-zA-Z_]/.test(line)) {parent=line.split(":")[0];skip=false}
    if (parent==="model_list" && /^  - /.test(line)) skip=!mask[index++]
    if (skip && line.trim() && !/^ *#/.test(line)) return []
    const key=/^  (\w+):/.exec(line)?.[1]
    if(key && fallbackKeys.includes(key) && !equal(before[parent][key], cfg[parent][key])) return ["  "+key+": "+JSON.stringify(cfg[parent][key])]
    return [line]
  }).join(nl)
  check(equal(parse(result),cfg),"Reparsed policy diverged")
  return result
}
