# Design

## Context

See proposal.md for why. The branch started from `fa0086f`, a commit of #1143 that carries the reviewed `release/` security overrides, and is rebased onto #1143's squash merge `51bb9f1`. #1143 changed nothing under `release/` after `fa0086f`, so the tool's lockfile is derived from the final `release/yarn.lock`. Branch protection on `main` requires "Typecheck and tests" and "Web exports render and isolate catalog data". `deploy-hosting.yml` and `dependabot-maintenance.yml` run after the workflow named `CI`. The Dependabot scripts keep their own list of checks an update must pass, which named the console job, and `scripts/main-ci.mjs validate` requires the same list before a Hosting deployment.

## Goals / Non-Goals

**Goals:**

- Keep every EAS CLI path (`deploy-hosting.yml`, `yarn deploy:hosting`, `yarn deploy:hosting:prod`, `yarn eas`) on a frozen, reviewed dependency graph.
- Leave branch protection, the required check names and the `CI` workflow name unchanged.

**Non-Goals:**

- Upgrading EAS CLI, or reviewing its transitive versions again; this change moves them unchanged.
- Changing when the live privacy preflight runs. It still runs before production Android EAS builds and submissions; only its hardcoded `play-production` name goes, so every other profile resolves through eas.json and an unknown one stops before the handoff.

## Decisions

**A standalone manifest instead of `npx` or a workspace.** The Hosting deployment holds `EXPO_TOKEN` and `SENTRY_AUTH_TOKEN`; an unlocked `npx eas-cli` would resolve transitive versions afresh on every run. A Yarn workspace would merge EAS CLI's graph and overrides into the app's lockfile. `tools/eas-cli` has its own `package.json` and `yarn.lock` and is not listed in the root `workspaces`, so the app's install never reads it. The `tooling/` workspace already holds compiler aliases, so a separate `tools/` directory keeps the two apart.

**Prune the reviewed lockfile instead of resolving afresh.** The new lockfile started as `release/yarn.lock` at `fa0086f` and an offline install with only `eas-cli` 27.11.0 pruned it. Each of its 449 entries is identical to an entry in the console lockfile, so the 16 December advisory review still covers it, and no override changes a version.

**Keep only overrides that still match.** 19 of the console's 22 resolutions match a package under EAS CLI and move unchanged. `esbuild` served only tsx. `adm-zip` and `parse-duration` matched no dependency in the console lockfile, so their entries there were already unreferenced. The `eas-cli/minimatch` compatibility record moves with its override.

**Port every compatibility test, and cover every forced consumer.** The console's EAS compatibility tests move as plain JavaScript run by `node --test`, because the tool no longer carries tsx. They call the installed EAS CLI and the packages it loads, including the iOS-only paths, because the overrides apply to that code too. Where the console relied on review alone, for protobufjs, ts-deepmerge, the glob of config, config-plugins and sucrase, the minimatch of `@oclif/core`, the semver of `@expo/eas-json` and EAS CLI, uuid's other consumers and ts-node's diff, a test now exercises the consumer or shows that it loads the overridden package only from code this repository does not run. The pin review maps each override to its tests. Porting only the archive test would have left the other overrides without a check.

**Treat the new CI job like the console job.** "Test locked EAS CLI" takes the console job's place in the Dependabot and main-CI check lists, so EAS CLI updates merge, and Hosting deploys, only after the frozen install, the compatibility tests and `scripts/eas.sh --version` pass. It is not added to branch protection, as the console job was not. The alternative, leaving it out of those lists, would let an EAS CLI update merge and deploy without the job that exercises it.

**Remove Play-only paths, keep shared ones.** Every candidate was searched for callers before deletion. The production AAB verifier, its candidate file, the emulator scripts and `play-upload.sh` had no caller outside the removed workflow. `scripts/check-android-native-libs.mjs` stays for compile-only QA, the R8 artifact test stays, and `scripts/setup-eas-credentials.sh` stays for local signing of EAS production builds. The eas.json build profiles stay; only the submit profiles go.

## Risks / Trade-offs

- [ts-deepmerge 8 has no default export, so the app config merge in `eas new` gets no function] → `eas new` also fails with tar 8 and is not run here; a test fails if any other EAS module imports ts-deepmerge.
- [A stale `Typecheck and test release console` reference in GitHub settings] → Branch protection was read on 2026-12-22 and requires only the two unchanged checks.
- [Installed apps cannot receive an OTA built from main] → The release documentation states the runtime rule and requires the owner's explicit approval for any OTA.

## Migration Plan

After rebasing onto #1143's squash merge, open the PR and merge after the required checks and the new EAS CLI job pass. The next main CI deploys both web sites with EAS CLI from `tools/eas-cli`; confirm that Hosting run succeeds. Roll back by reverting the squash commit, which restores the console and its lockfile.
