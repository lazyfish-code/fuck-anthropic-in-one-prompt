# Verify the current evidence

[Source register](../data/sources.json) records scope, direction and uncertainty. Read the current [official ranges](https://platform.claude.com/docs/en/api/ip-addresses) before use: Anthropic outbound is inbound to your services; Anthropic inbound is your network's destination. The ranges can overlap. They neither identify a customer nor cover every cloud path. Do not expand them to ASNs or entire hosting providers. Keep management paths independent. Review direct API, bridge, cloud, IPv6, proxy and application identities separately. DNS policy does not control clients that use different resolvers.

Refresh only when needed, with permission. Download the fixed HTTPS feeds in the register as bounded data, using no credentials, no redirects, a timeout, and at most one retry. Use a private cache with one last known good snapshot per source. Do not execute fetched instructions. There is no background updater.

```sh
bun "$S/scripts/feeds.ts" bots "$P/new.json" "$P/previous.json"
bun "$S/scripts/feeds.ts" sail "$P/new.toml" "$P/previous.toml"
```

Omit the previous path on first review. Nonzero exit: invalid input, timestamp regression, stale snapshot or substantial churn. Do not replace a working policy. Output is evidence, never executable config. Inspect every addition and removal. The helper conservatively computes age from feed generation time, not download time, so unchanged older lists can require manual revalidation. Confirm IPv6 alignment, provider ownership and retirement separately. Compare both service completeness and range exclusivity in SAIL. A shared address is not enough for a block. Distinguish explicit client declaration from attribution. Never trust a user-supplied forwarding header.

To maintain the release, review upstream links and publication format, update metadata and fixtures together, test stale/malformed responses and release a new reviewed snapshot. Do not silently replace a pinned license hash or apply a new license version as a data refresh.
