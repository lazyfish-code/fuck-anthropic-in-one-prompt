# Local, repository and model paths

Start with a permitted environment. If this client is prohibited from reading a target, use [handoff](handoff.md) instead. Preserve a non-Claude administrative path. Determine how each consumer gets its data and which integration actually has access.

## Inventory

`bun "$S/scripts/audit.ts" "$ROOT"` reads a bounded set of project configs and immediate workflow files. No values, URLs or line contents are emitted. Paths and signal names can themselves be sensitive. It skips symlinks and nonregular files, large files, credential files such as .env and unknown paths. Inspect skipped/truncated coverage locally. Names in comments, lists of blocked clients and lockfiles are not proof. There is no Git history or account enumeration. Never dump environment variables, private keys, entire CI logs or remote URLs.

Trace files and scoped settings also outside the shortlist, only where authorized:

1. **Git and CI.** Distinguish a dependency from a live hook. Follow trusted configuration to included workflows, PR/fork triggers, scheduled review, artifacts and secret *names*. Inspect installed apps, Git access grants, deploy keys, connectors and webhook permissions. Remove the selected service's grant or narrow its repository scope. Prefer disabling just its job to discarding an entire workflow. Inspect [Copilot model policy](https://docs.github.com/en/copilot/concepts/models/overview) and [GitLab Duo selection](https://docs.gitlab.com/user/gitlab_duo/model_selection/) across automatic selection and background tasks. Use a synthetic change and execution evidence. Never reject a contributor based solely on a sign-off.
2. **Local readers.** Identify the actual IDE workspace, extension scope, active review jobs, caches, model chooser and destination of tool output. Revoke only authorized MCP integrations; remote connectors can originate in the provider cloud, local tools can forward material from the user's machine. Disable automatic context collection and indexing for the target. Prefer separate identities and sandbox mounts; if a process can still read the workspace, label that residual risk. Ignore files and assistant instructions are not access control.
3. **Cloud and proxies.** Trace final deployment IDs through aliases, cross-region inference profiles, automatic retries, small helper models, embeddings, traces and evaluations. Use tenant-native controls for [Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html), [Google](https://docs.cloud.google.com/gemini/platform/models/control-model-access) and [Foundry](https://learn.microsoft.com/en-us/azure/foundry/how-to/model-deployment-policy). Disable only identified deployments; verify existing grants as well as future deployment policy. Do not ban a shared endpoint wholesale. Do not infer that absence of an Anthropic SDK means absence of Claude.

## Claude Code guard

After closing the session, kind guard writes .claude/settings.local.json (strict JSON). Check whether it would be tracked by Git. Never commit local settings with secrets. On a trusted POSIX installation it adds [blocking hooks](https://code.claude.com/docs/en/hooks) for UserPromptSubmit and PreToolUse, both exiting 2, and explicit deny entries for common tools. No telemetry, input capture or credentials. Preserve existing settings. Incompatible hooks stop automated installation. Do not force trust for a project or bypass managed settings.

This is a cooperative local stop, not isolation: a client can load context before a prompt, disable hooks, run outside the project or ignore the file. Inspect higher-priority policy, onboarding and other hook sources. Never start Claude inside a protected project to prove denial. Validate hooks on synthetic material before use. Use OS-level separation and scoped credential revocation for independent enforcement.

## LiteLLM static routes

Kind gateway reads a dedicated [LiteLLM proxy config](https://docs.litellm.ai/docs/proxy/configs). It removes explicit Anthropic/Claude deployments and prunes edges to removed aliases, preserving aliases with surviving providers. It refuses a last-route deletion. Supports strict JSON (also YAML), or simple two-space block YAML with model_name first, scalar parameters and inline JSON fallback lists. Example before:

```yaml
model_list:
  - model_name: primary
    litellm_params:
      model: openai/public-model
  - model_name: backup
    litellm_params:
      model: bedrock/anthropic.claude-example
router_settings:
  fallbacks: [{"primary":["backup"]}]
```

After: primary stays, backup is removed and fallbacks is empty. The names above are synthetic. Wildcards, unfamiliar mappings, templates, runtime aliases or custom plugins require manual review. A neutral-looking model ID or api_base may still hide the destination. Review the exact diff, verify all other deployment sources (including databases, default passthrough and cloud routers), then use the existing safe configuration rollout. A configuration test is not a live gateway test. Exercise the active route with a synthetic request and simulate a primary failure in an isolated copy. Observe final destinations without logging content. Do not send material to Claude as a negative test. Failure or an approved alternate is acceptable; unexpected fallback is not. Roll back via the journal and redeploy only after reviewing newer edits.
