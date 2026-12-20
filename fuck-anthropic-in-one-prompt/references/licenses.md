# The owner's licensing choice

Your project keeps its existing license by default. Changing it requires separate, explicit approval of the exact text and scope. The Skill's own User-Directed Skill License is separate. See [catalog](../data/licenses.json) or run `bun "$S/scripts/licenses.ts" list` for the upstream texts, versions, permissions and supported actions.

| Owner wants | Consider | Important difference |
| --- | --- | --- |
| Exclude Anthropic while leaving independent users their tool choice | MITNC 1.0 | Flow-down exists. Not an absolute ban on user-directed Claude work. |
| Exclude Claude models and coding agents, including downstream combined programs | VNAC 1.2 | Prohibits Claude Code even with other models. Does not require source publication. |
| All Anthropic products kept away, obligations inherited without mandatory source disclosure | [NACIR 0.1](../assets/NACIR-0.1.txt) | Independent review draft only. |
| Written exceptions for Claude | MNC 2.0 | Draft, compare only. |
| File-level source duties | PerryLink MPLNC 1.0 | Compare only. |
| Strong public source duties | SCNC 1.0 | Includes sustained public source availability. Compare only. |
| Exclude specified personnel even outside work | NAPL 1.0 | Wider than a use-based exclusion. Compare only. |

Default: keep all existing licenses. Inventory ownership, contributors, prior releases, license scope, embedded notices, third-party terms, assignment and exceptions. Administrative access and a single Git author prove none of these. Do not impose new restrictions on third-party GPL material or strip upstream notices. Existing grants are not withdrawn. Resolve incompatibility first or use technical measures alone. Never offer a permissive alternative for the same material if it would defeat the intended restriction. Record exactly which directories, releases and owners are covered. For non-code assets distinguish rights in text, data, media, weights and service access. A declaration alone does not establish assent or prevent copying.

## Separate local template review

No restricted upstream text is bundled. A non-Anthropic operator obtains the exact pinned raw URL in the catalog with HTTPS, without forwarding credentials, after checking current upstream terms. Do not load VNAC into Claude: section 9 preserves its own processing restrictions. Use a clean permitted terminal, with snapshots outside the target and away from model context. Run, for example:

```sh
bun "$S/scripts/licenses.ts" vnac "Example Owner" 2026 "$P/proposal.preview" "$P/VNAC.txt"
```

Use mitnc instead for its pinned template. For inherit omit the last argument. Rendering verifies third-party bytes, fills only year/holder and creates a new preview; it does not overwrite files. Verify the resulting text and local diff yourself. Do not send a protected diff back to Claude.

Only for approved MITNC or VNAC deployments, add a journal row with these fields: kind license, path LICENSE (or a scoped subdirectory), id mitnc or vnac, **string** year, holder, template (absolute local path), rightsConfirmed true, approved true, reviewedPrevious (SHA-256 of old bytes, or JSON null only for a new file), reviewedPreview (SHA-256 returned above). These fields document a real explicit decision; never invent consent. Obtain digests with a trusted local checksum tool. Recheck the holder, approved version, effective date and scope. A fresh plan is necessary if bytes change. Update package metadata, data cards, notices and documentation only within approved scope. Use LicenseRef where supported, never plain MIT. Restoring a file cannot undo grants already delivered.

## Separate manual application

Complete and check any technical changes first. If only changing a license, no technical plan is required. From a permitted environment, use a **new** journal for exactly one license operation with the fields above, no PID and no handoff. Follow the [prepare instructions](handoff.md) using that single-operation spec. Never add this row to a technical plan. Never schedule license changes with wait, an exit hook or a background process.

The owner should first run the following in a private terminal. Without approval, finish prints a local review summary and **refuses** to write. Check the destination, holder, year, version, previous digest and final text against the independently reviewed preview. A null previous digest means a new file. Do not send this output to a model.

```sh
bun "$S/scripts/change.ts" finish "$J" "$TOKEN"
```

Only after that separate decision, the owner supplies the SHA-256 of the independently approved preview as APPROVED_SHA256. Do not derive it from the staged plan or let an agent fill it in. It is distinct from the plan receipt.

```sh
bun "$S/scripts/change.ts" finish "$J" "$TOKEN" --approve-license "$APPROVED_SHA256"
bun "$S/scripts/change.ts" verify "$J" "$TOKEN"
```

The check binds the approved bytes. It cannot establish ownership, prove who typed a digest, or verify an external deployment.
