# Exit without stranding the owner

Use a clean terminal outside the target. Below, $S points to the trusted installed Skill, $ROOT to an authorized physical project, $P to a private directory outside all repositories, $J to a **new** child of $P. Use absolute paths. The Skill has no dependency installation step. Use Bun with TypeScript, YAML and TOML support (tested with 1.5.0) on macOS or Linux. Never run project-provided initialization, install hooks or project-local executables to load the helpers.

## Who touches the files?

- If Claude access is already forbidden or uncertain, do not run a tool inside that session to inspect or prepare target changes. Give the user the generic local recipe below or let a permitted agent do the work. Even auto-loaded workspace context can be exposure. Start in a separate directory.
- Otherwise, a Claude session can inventory, preview and prepare approved changes. Keep restricted templates outside that session. If changing the current control channel, use a handoff even when the agent is not Claude.
- First secure a working independent terminal, account access and a trusted copy of this release and Bun. Neither the target nor Claude may be the only place holding recovery instructions. Ensure the private directory is not indexed, synchronized, mounted into an agent or committed. Before/after copies may contain credentials. File permissions do not isolate programs sharing a user identity.

## Make a plan

Write only the relevant operations into $P/spec.json. Remove irrelevant rows; do not create a demonstration site in a user's project. File paths are relative to $ROOT. If an identified Claude Code process must exit, also set a numeric top-level `pid` to its observed PID (not a shell PID or a guess). This adds a liveness guard. Never terminate it from the helper.

```json
{
  "handoff": true,
  "operations": [
    {"kind":"robots","path":"public/robots.txt"},
    {"kind":"nginx","path":"config/site.conf"},
    {"kind":"gateway","path":"litellm.yaml"},
    {"kind":"guard","path":".claude/settings.local.json"}
  ]
}
```

```sh
bun "$S/scripts/change.ts" prepare "$ROOT" "$J" "$P/spec.json"
```

Preparation is local only. It writes a private plan, numbered snapshots, proposed files and RECOVERY.txt, not target changes. Record the **full** returned token separately. Compare each numbered .before and .after privately; absent .before means creation. Use native config validators against staged files and inspect conflicts. Never paste full diffs with secrets into chat. The SHA-256 receipt covers the plan and hashes; it is not a signature. A party controlling the computer or Skill can still tamper with execution. Reject untrusted state. Never take the token from a replacement plan. No shell commands are accepted in a spec.

## Cutover

For changes that do not affect the current session, set handoff false and omit --after-exit. A guard always requires handoff. For self-exclusion give the user the private journal location, receipt, recovery path, pending actions and expected results first. Close the actual session, stop its background tasks and any connected indexers, then run from the independent terminal:

```sh
bun "$S/scripts/change.ts" finish "$J" "$TOKEN" --after-exit
bun "$S/scripts/change.ts" verify "$J" "$TOKEN"
```

**Optional automatic finish:** if you have independently confirmed the exact live session PID, stop other background readers first. After approval and before ending that session, run `bun "$S/scripts/change.ts" wait "$J" "$TOKEN" --on-exit` in a separate, trusted foreground terminal instead of the two commands above. Then exit Claude. The waiter observes only the recorded PID, never kills it, rechecks the plan, applies it after exit and runs local verification. It backs off to ten-second intervals and gives up after 30 minutes. Ctrl-C while waiting cancels it. A PID is not proof of identity or of unrelated processes ending. Do not use this option for a shared worker or an uncertain PID.

RECOVERY.txt has the expanded commands. With no PID the flag is a human attestation, not detection. With a PID, it must also be gone. No detached shell scheduled by the model, no reopening the conversation. If the user's environment already provides a trusted post-exit runner, it can run these same fixed commands under the same conditions. In a hosted client without that capability, mark **pending**. One prompt starts the task; it does not silently assert session exit.

Verify checks local content, mode and policy stability, not effective runtime behavior. Reload reviewed services using their own approved deployment path; test web and model traffic independently. Revoke approved integration grants and stop background routes through their own management surfaces. Apply a separately approved restrictive license last, from a permitted environment. Save status locally. No callback to Claude.

## Recovery

```sh
bun "$S/scripts/change.ts" rollback "$J" "$TOKEN"
```

24-hour application limit; recovery and verification remain available. No concurrent writers: pause deployments, use a private checkout, and avoid shared or privileged paths. Regular UTF-8 files only (1 MiB each; 8 MiB snapshots total); no linked targets, managed metadata, ACL-dependent files or special permissions. Replacements retain ordinary mode bits, not extended metadata. Each change is journaled; a group is not a filesystem transaction. A crash can leave a LOCK; verify the process has ended, inspect the journal and remove only that stale lock before rollback. Untouched operations are skipped. Rollback restores exact originals or removes only an intact managed web block. Changed settings, gateway or license files require a manual three-way merge if edited later. A conflict index identifies the numbered snapshots. Never overwrite a later human edit. Reload and check services separately. Remove private snapshots when no longer needed; keep no unnecessary backup credentials.

## Checkout identity and migration from v0.1.0

Keep the same private checkout throughout. Format 2 receipts bind the root and existing parent directories by device and inode. A new guard directory gets a separate private identity record when created. Never copy a journal between checkouts, edit identity records, replace directories or allow concurrent writers. This detects replaced directories, not hostile races or reuse of filesystem identifiers. A mismatch stops the operation. Inspect the original checkout privately before retrying; after partial application check every started item.

Version 0.1.0 journals lack those identities. Stop pending waiters before upgrading. Discard unapplied plans and prepare again. For anything already applied or interrupted, retain the original receipt and private snapshots. Do not run old recovery commands on a replacement checkout. Locate the original independently, compare each started target with its before/after copies and receipt, and manually restore only unchanged applied bytes or merge later edits. If no before copy exists, remove only a confirmed creation. If uncertain, stop and keep the evidence. Never change the format number to reuse a plan.

License changes use a [separate manual plan](licenses.md) after technical checks. Never mix them into the cutover.
