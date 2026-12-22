# Tasks

- [x] 1. Audit all purchase entrypoints and independently reproduce direct anonymous checkout on native and web.
- [x] 2. Enforce current identified-account and SDK-identity guards at purchase entry and execution without changing offer/recovery flows.
- [x] 3. Cover anonymous/unresolved/blank/failed identities, SDK mismatch, queued account changes, sign-in completion and stale UI actions.
- [x] 4. Pass focused and full checks, both exports, strict specs and independent final security/source review and QA.
- [x] 5. Merge through required CI and verify automatic web plus compatible Android OTA publication, distinguishing device and transaction evidence. The [PR #1009 closure](https://github.com/kunal26das/yify/pull/1009#issuecomment-6234818569) records the merge as `7b68989`, required PR CI 39038087310, main CI 39038406039, Hosting 39038670459, Pages 39038670620 and Android Production OTA group `62b30fef-f6a3-4583-ba6d-58c1ce417cdf`; no installed-device receipt or real transaction was observed.
- [x] 6. Reconcile delivery evidence and clean task-owned branches/helpers while preserving unrelated work. The same closure reconciles the evidence and records the cleanup.

## Closure

Tasks 5 and 6 were reconciled on 22 December from the PR #1009 closure, which recorded the delivery in place of a documentation-only deployment. The change was archived on 22 December 2026, and its requirements form the new `purchase-authentication` spec.
