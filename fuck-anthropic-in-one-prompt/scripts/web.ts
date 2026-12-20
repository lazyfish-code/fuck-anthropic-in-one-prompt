/** Only the policy's named clients. Never expand a shared IP block to a provider. */
export const crawlers = ["ClaudeBot", "Claude-User", "Claude-SearchBot"]
export const clients = [...crawlers, "Claude-Agent"]
const ua = "(?:^|[^A-Za-z0-9_-])(?:" + clients.join("|") + ")(?:$|[^A-Za-z0-9_-])"
const prefix = "# BEGIN FAIOP "
const end = "# END FAIOP "

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

function linesOf(s: string) {
  check(!s.includes("\0") && !/\r(?!\n)/.test(s), "Unexpected file encoding")
  return s.includes("\r\n") ? "\r\n" : "\n"
}

function marker(kind: string, contents: string[], nl: string) {
  return [prefix + kind, ...contents, end + kind, ""].join(nl)
}

function present(s: string, block: string, kind: string) {
  const exists = s.includes(block)
  for (const tag of [prefix, end]) {
    check(s.split(tag + kind).length === (exists ? 2 : 1), "Managed block changed or duplicated")
  }
  return exists
}

export function robots(s: string): string {
  const nl = linesOf(s)
  const block = marker("robots", crawlers.flatMap(bot => ["User-agent: " + bot, "Disallow: /", ""]), nl)
  const managed = present(s, block, "robots")
  if (managed) {
    const start = s.indexOf(block)
    check(start === 0 || s[start-1] === "\n", "Broken managed group boundary")
    const prior = s.slice(0,start).split(/\r?\n/).filter(l=>/^\s*(user-agent|allow|disallow)\s*:/i.test(l)).at(-1)
    check(!prior || !/^\s*user-agent\s*:/i.test(prior), "Prior agent would inherit managed rules")
  }
  const restricted = new Set<string>()
  let names: string[] = [], seenRule = false
  for (const raw of s.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.split("#", 1)[0].trim()
    if (!line) continue
    const field = /^([^:]+):\s*(.*)$/.exec(line)
    check(field, "Malformed robots field; review before merging")
    const key = field[1].trim().toLowerCase(), value = field[2].trim()
    if (key === "user-agent") {
      if (seenRule) names = []
      seenRule = false
      const id = value.toLowerCase()
      check(!/claude/i.test(id) || clients.some(b => b.toLowerCase() === id), "Ambiguous Claude agent in robots")
      names.push(id)
    } else if (key === "allow" || key === "disallow") {
      seenRule = true
      check(names.length, "Orphan robots rule")
      const targets = crawlers.filter(bot => names.includes(bot.toLowerCase()))
      check(!targets.length || key !== "allow" || !value, "Explicit Claude Allow conflicts; review that group, including shared agents")
      if (key === "disallow" && value === "/") targets.forEach(bot => restricted.add(bot))
    }
  }
  // An unmatched trailing UA would otherwise join the first inserted group.
  if (!managed && restricted.size !== crawlers.length)
    check(!names.length || seenRule, "Incomplete trailing User-agent group; resolve it before merging")
  const out = managed || restricted.size === crawlers.length ? s :
    s + (s && !s.endsWith("\n") ? nl : "") + block
  check(Buffer.byteLength(out) <= 500 * 1024, "robots exceeds the conservative parsing limit")
  return out
}

// Install first in one server, before server-level redirects. No unrelated hosts.
export function nginx(s: string) {
  const nl = linesOf(s)
  const block = marker("nginx", [
    "    set $faiop_reject 0;",
    '    if ($http_user_agent ~* "' + ua + '") { set $faiop_reject 1; }',
    "    if ($uri = /robots.txt) { set $faiop_reject 0; }",
    "    if ($faiop_reject) { return 403; }",
  ], nl)
  const matches = [...s.matchAll(/^[ \t]*server[ \t]*\{[ \t]*(?:#[^\r\n]*)?\r?\n/gm)]
  check(matches.length === 1 && !/^\s*(?:stream|mail)\s*\{/m.test(s), "Need exactly one HTTP server block with a standalone opening line")
  const at = matches[0].index! + matches[0][0].length
  if (present(s, block, "nginx")) {
    check(s.startsWith(block, at), "Managed block no longer first")
    return s
  }
  check(!s.includes("$faiop_reject"), "Nginx variable collision")
  return s.slice(0, at) + block + s.slice(at)
}

export function cloudflare(host: string) {
  check(host.length < 254 && host.includes(".") && host.split(".").every(l =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(l)), "Expected one DNS hostname")
  return {mode:"preview-only", action:"block", description:"FAIOP: declared Claude clients",
    expression:'(http.host eq "' + host.toLowerCase() + '" and http.request.uri.path ne "/robots.txt" and (' +
      clients.map(c => 'lower(http.user_agent) contains "' + c.toLowerCase() + '"').join(" or ") + '))',
    warning:"Substring match can overmatch. Check real samples and rule order before enabling."}
}

if (import.meta.main) console.log(JSON.stringify(cloudflare(process.argv[2] || ""), null, 2))
