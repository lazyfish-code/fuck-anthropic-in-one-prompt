import { constants, fstatSync, lstatSync, openSync, closeSync, opendirSync, readFileSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { check } from "./web"

// Deliberately no recursive document search, command execution or credential discovery.
const files=[
  ".git/config",".gitlab-ci.yml","azure-pipelines.yml","Jenkinsfile","bitbucket-pipelines.yml",
  "package.json","pyproject.toml","Cargo.toml","requirements.txt","go.mod",
  "opencode.json","opencode.jsonc","litellm_config.yaml","litellm.yaml","config.yaml","config.yml",
  ".claude/settings.json",".claude/settings.local.json","CLAUDE.md",".mcp.json",
  ".vscode/settings.json",".vscode/mcp.json",".cursor/mcp.json",".continue/config.yaml",
  "claude_desktop_config.json","devcontainer.json",".devcontainer/devcontainer.json",
  "Caddyfile","nginx.conf","robots.txt","public/robots.txt","static/robots.txt",
  "LICENSE","LICENSE.md","LICENSE.txt","COPYING","NOTICE","CONTRIBUTING.md"
]
const folders=[".github/workflows",".gitlab/ci",".github/agents",".github/actions","nginx/conf.d"]
const signals:Record<string,RegExp>={
  "provider-or-client": /anthropic|claude[-_ .:/]|claudecode|(?:^|\W)claude\b/i,
  "direct-endpoint": /(?:api\.anthropic\.com|claude\.ai|claude\.googleapis\.com|aws-external-anthropic)/i,
  "hosted-model": /bedrock|foundry|vertex_ai|aiplatform|claude\.googleapis/i,
  "router-or-proxy": /litellm|openrouter|model_list|base_?url|api_base|gateway|proxy_url/i,
  "fallback-or-alias": /fallback|model_group_alias|model_alias|auto[-_ ]?route/i,
  "review-or-index": /indexing|embeddings?|code[- _]?review|copilot|gitlab[_ -]?duo|pull_request/i,
  "tool-or-connector": /mcpservers|mcp_servers|webhook|connector|mcp-server/i,
  "protection-indicator": /ClaudeBot|Claude-User|Claude-SearchBot|Claude-Agent|FAIOP|deny.*Read/i,
  "restricted-license": /VNAC-|MITNC-|NACIR-|no anthropic contact|no.claude|SCNC-/i,
  "upstream-review": /general public license|GPL-|Apache License|copyright|licensed under/i,
}
export function audit(path:string) {
  const root=realpathSync(path)
  check(root!=="/" && lstatSync(root).isDirectory(),"Choose a scoped workspace")
  const findings:{path:string,signals:string[]}[]=[],skipped:string[]=[]
  const candidates=new Set(files)
  let total=0,truncated=false
  function lookup(relative:string) {
    let p=root
    for(const part of relative.split("/")) {
      p=join(p,part)
      const st=lstatSync(p,{throwIfNoEntry:false})
      if(!st) return
      if(st.isSymbolicLink()) throw Error()
    }
    return p
  }
  for(const dir of folders) {
    try {
      const p=lookup(dir)
      if(!p) continue
      const handle=opendirSync(p)
      try {
        for(let i=0;i<=100;i++) {
          const file=handle.readSync()
          if(!file) break
          if(i===100){truncated=true;break}
          if(/\.(?:ya?ml|md|json|conf)$/i.test(file.name) && !/[\p{C}]/u.test(file.name)) candidates.add(dir+"/"+file.name)
        }
      } finally {handle.closeSync()}
    } catch {skipped.push(dir)}
  }
  for(const name of candidates) {
    try {
      const p=lookup(name)
      if(!p) continue
      const st=lstatSync(p)
      if(!st.isFile() || st.nlink>1 || st.size>262144 || total+st.size>2097152){skipped.push(name);continue}
      const fd=openSync(p,constants.O_NOFOLLOW|constants.O_RDONLY)
      try {
        const f=fstatSync(fd)
        if(f.ino!==st.ino || f.dev!==st.dev || f.size!==st.size) throw Error()
        const data=readFileSync(fd,"utf8")
        total+=st.size
        findings.push({path:name,signals:Object.keys(signals).filter(k=>signals[k].test(data))})
      } finally {closeSync(fd)}
    } catch {skipped.push(name)}
  }
  return {scope:"local configuration hints; no inference about active use or rights",truncated,skipped,findings}
}
if(import.meta.main) {
  check(process.argv.length===3,"audit.ts ROOT")
  console.log(JSON.stringify(audit(process.argv[2]),null,2))
}
