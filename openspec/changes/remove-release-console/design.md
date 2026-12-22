# Design

## Context

See proposal.md for why. The branch starts from `fa0086f`, the final commit of #1143, which carries the reviewed `release/` security overrides; it is rebased onto main after #1143 is squash-merged. Branch protection on `main` requires "Typecheck and tests" and "Web exports render and isolate catalog data". `deploy-hosting.yml` and `dependabot-maintenance.yml` run after the workflow named `CI`. The Dependabot scripts keep their own list of checks an update must pass, which named the console job, and `scripts/main-ci.mjs validate` requires the same list before a Hosting deployment.

## Goals / Non-Goals

**Goals:**

- Keep every EAS CLI path (`deploy-hosting.yml`, `yarn deploy:hosting`, `yarn deploy:hosting:prod`, `yarn eas`) on a frozen, reviewed dependency graph.
- Leave branch protection, the required check names and the `CI` workflow name unchanged.

**Non-Goals:**

- Upgrading EAS CLI, or reviewing its transitive versions again; this change moves them unchanged.
- Changing the live privacy preflight, which still runs before production Android EAS builds.

## Decisions

**A standalone manifest instead of `npx` or a workspace.** The Hosting deployment holds `EXPO_TOKEN` and `SENTRY_AUTH_TOKEN`; an unlocked `npx eas-cli` would resolve transitive versions afresh on every run. A Yarn workspace would merge EAS CLI's graph and overrides into the app's lockfile. `tools/eas-cli` has its own `package.json` and `yarn.lock` and is not listed in the root `workspaces`, so the app's install never reads it. The `tooling/` workspace already holds compiler aliases, so a separate `tools/` directory keeps the two apart.

**Prune the reviewed lockfile instead of resolving afresh.** The new lockfile started as `release/yarn.lock` at `fa0086f` and an offline install with only `eas-cli` 27.11.0 pruned it. Each of its 449 entries is identical to an entry in the console lockfile, so the 16 December advisory review still covers it, and no override changes a version.

**Keep only overrides that still match.** 19 of the console's 22 resolutions match a package under EAS CLI and move unchanged. `esbuild` served only tsx. `adm-zip` and `parse-duration` matched no dependency in the console lockfile, so their entries there were already unreferenced. The `eas-cli/minimatch` compatibility record moves with its override.

**Port only the archive test.** The project archive test covers the tar 8 override, the one with a behaviour change EAS CLI depends on for builds. It moves as plain JavaScript run by `node --test`, because the tool no longer carries tsx. The console's other compatibility tests, which ran in its TypeScript harness, are listed in the pin review as not carried over.

**Treat the new CI job like the console job.** "Test locked EAS CLI" takes the console job's place in the Dependabot and main-CI check lists, so EAS CLI updates merge, and Hosting deploys, only after the frozen install, the archive test and `scripts/eas.sh --version` pass. It is not added to branch protection, as the console job was not. The alternative, leaving it out of those lists, would let an EAS CLI update merge and deploy without the job that exercises it.

**Remove Play-only paths, keep shared ones.** Every candidate was searched for callers before deletion. The production AAB verifier, its candidate file, the emulator scripts and `play-upload.sh` had no caller outside the removed workflow. `scripts/check-android-native-libs.mjs` stays for compile-only QA, the R8 artifact test stays, and `scripts/setup-eas-credentials.sh` stays for local signing of EAS production builds. The eas.json build profiles stay; only the submit profiles go.

## Risks / Trade-offs

- [Lost console compatibility coverage for EAS CLI schemas, Nano ID, diff, Xcode identifiers, provisioning profiles, bunyan log rotation and ws] → A future EAS CLI update or override change needs those consumers reviewed again, as the pin review records.
- [A stale `Typecheck and test release console` reference in GitHub settings] → Branch protection was read on 2026-12-22 and requires only the two unchanged checks.
- [Installed apps cannot receive an OTA built from main] → The release documentation states the runtime rule and requires the owner's explicit approval for any OTA.

## Migration Plan

Rebase onto main after #1143 is squash-merged, open the PR and merge after the required checks and the new EAS CLI job pass. The next main CI deploys both web sites with EAS CLI from `tools/eas-cli`; confirm that Hosting run succeeds. Roll back by reverting the squash commit, which restores the console and its lockfile.
