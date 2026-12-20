# Website and edge playbook

Determine the hostname, canonical routes, build source, CDN precedence, cache, true origin and download host from authorized configuration. No probing unrelated hosts. Work at the authoritative layer, not a generated build directory that disappears on deploy.

## Site preferences

Check the effective /robots.txt on each scheme, hostname and port. Read [Anthropic's current guidance](https://support.claude.com/en/articles/8896518) and [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309). ClaudeBot is for training collection; Claude-SearchBot indexes for search; Claude-User performs user-directed retrieval. A dedicated group for each with Disallow: / expresses the intended opt-out. This is voluntary. A repository file cannot set policy on github.com.

Use kind robots in the [change journal](handoff.md). Existing explicit Allow paths can beat a blanket Disallow. If the helper stops, inspect all matching groups. For shared groups preserve other agents' rules, split out the target, and separately review any removal of an existing exception. Do not just append a competing group. Do not add a blanket TDM reservation, general AI signal or universal deny.

## Edge enforcement

[Claude-Agent](https://support.claude.com/en/articles/18234133) is a hosted browser token, not a fourth robots preference. Treat it separately. Never infer identity from a UA alone. Keep /robots.txt public and make sure that path returns only the intended file, not a sensitive dynamic resource. Restrict only the requested host(s). Confirm normal health checks, authorized downloads and management access.

- Nginx: kind nginx patches a reviewed, dedicated HTTP server block with a standalone opening line. It sets a private variable and returns 403 before redirects on matching client tokens except the robots path. No reload. Confirm the single block serves only intended hosts and that all other includes leave its behavior intact. Avoid stream blocks, shared default servers and unrelated aliases. Inspect existing rewrites, internal redirects, custom error pages and cache. Use an isolated full config and trusted modules for nginx -t, then the owner's normal rollout. After any rollback revalidate and reload.
- Cloudflare: inspect [single crawler controls](https://developers.cloudflare.com/ai-crawl-control/features/manage-ai-crawlers/) and [bot IDs](https://developers.cloudflare.com/ai-crawl-control/reference/bots/). Prefer native per-crawler actions for just the three names if they can preserve the robots path and host scope. Verify hosted browser treatment separately. For a per-host WAF **preview**:
  `bun "$S/scripts/web.ts" docs.example.org`
  This prints a custom rule expression, not an API payload to upload blindly. The portable substring match can overmatch. Review existing skip rules, plan availability, scope, exclusions, bot identity data and representative traffic before switching from observation to block. Save the prior version, rule ID and placement. Never enable a zone-wide all-AI switch for this task. Revert only your rule if its version still matches.
- Other servers: use native header and path matchers. For private assets prefer identity and authorization over UA/IP. Check only known authorized origin routes. Never trust arbitrary forwarding headers; consult [network direction](sources.md).

## Evidence

Only with permission to make requests on the exact origin, choose one short, public, non-mutating path returning 200 without cookies or redirects. A synthetic agent string will appear in access logs. This sends 12 sequential GETs, cancels response bodies, does not follow redirects and expects a 403 policy. An existing restriction on another client must not be relaxed to satisfy this test.

```sh
bun "$S/scripts/probe.ts" --authorized-https https://docs.example.org /public-test
```

Compare before/after, including allowed clients. Separately inspect robots body, reported edge action and origin behavior. Check cached and uncached responses and relevant IPv6 or proxy paths. For authorized Unix socket fixtures use --unix SOCKET /public-test. A 200 robots status alone says nothing about its content. For another baseline or intended response, use equivalent native controls and record any unresolved difference.
