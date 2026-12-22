# Tasks

## 1. Locked EAS CLI

- [x] 1.1 Create `tools/eas-cli` with only `eas-cli` 27.11.0 and the 19 console overrides that match a package under it; its lockfile is `release/yarn.lock` pruned by an offline install, all 449 entries are identical to entries there, a frozen install from scratch leaves it unchanged, and each kept override matches a package in the new tree.
- [x] 1.2 Point `scripts/eas.sh` and the Hosting deployment at `tools/eas-cli`, keeping the `EXPO_TOKEN` order and the Sentry wrapper; `EXPO_TOKEN=dummy bash scripts/eas.sh --version` reports `eas-cli/27.11.0` and `--help` lists the commands.
- [x] 1.3 Port the console's EAS compatibility tests to `tools/eas-cli/*.test.mjs`, adding tests where the console relied on review alone, so every consumer an override moves outside its declared range is exercised or shown to load it only from code this repository does not run; all 31 tests pass, and the archive keeps the read-only directory as mode 0755.
- [x] 1.4 Add the "Test locked EAS CLI" CI job (frozen install, compatibility tests, locked version through `scripts/eas.sh`); every workflow parses and the Hosting test asserts the new install directory.

## 2. Dependency automation

- [x] 2.1 Replace Dependabot's `/release` entry with `/tools/eas-cli` (monthly, one minor and patch group, security group); the Dependabot configuration tests pass.
- [x] 2.2 Retarget the clean reinstall, lockfile automation, refresh, main CI, dependency watch and exact-pin checks to the `eas-cli` scope and `tools/eas-cli/package.json`; their tests pass, including a clean reinstall that removes only the tool's installation and a rejected `release` scope.
- [x] 2.3 Move the `eas-cli/minimatch` pin review to `tools/eas-cli/package.json` and record the kept and dropped overrides and each override's tests in the pin review; the dependency watch tests pass with the real policy.

## 3. Removal

- [x] 3.1 Remove the production AAB verification workflow, its verifier, candidate file and emulator scripts, and `scripts/play-upload.sh`, after confirming no other caller; the root test script no longer lists their tests.
- [x] 3.2 Remove `release/`, `yarn release`, the console CI job, its tsconfig exclude, and the 1.8.14 OTA workflow and controller; the Dependabot and main CI check lists name "Test locked EAS CLI", every listed name exists in `ci.yml`, and branch protection still requires only the two unchanged checks.
- [x] 3.3 Remove the `submit:android` scripts and the eas.json submit profiles; eas.json validates against EAS CLI 27.11.0's schema with its build profiles intact.
- [x] 3.4 Drop the hardcoded `play-production` name from the live privacy preflight; its tests keep a production-track submit profile, auto-submit and inheritance requiring the check through eas.json, and a new test stops the retired name and other unknown profiles before the check and the handoff.

## 4. Documentation

- [x] 4.1 Update `CLAUDE.md`, `AGENTS.md`, `README.md`, `docs/releases.md`, `docs/development.md`, `docs/dependency-automation.md`, `docs/sentry.md` and the native patch notes to describe web delivery, the locked EAS CLI, the absence of store publishing and the OTA runtime rule.
- [x] 4.2 Rename the monetization role to "Subscriptions and Advertising Specialist" without store listings, and record the removal in `docs/agents/state.md`; `node scripts/check-agent-team.mjs` and the agent team tests pass.
- [x] 4.3 Archive `release-android-1-8-25`, whose tasks were all complete, and `release-android-1-8-26` and `finish-android-crash-release`, whose remaining tasks are all store-release steps, with `--skip-specs`; each records a closure note, the unfinished tasks are marked not completed rather than checked, strict archived validation passes and the handoff links point to the archives.

## 5. Verification

- [x] 5.1 On 22 December, after rebasing onto #1143's squash merge, pass local gates: frozen installs from scratch of both manifests leave both lockfiles unchanged; exact pins, typecheck, 2,463 app tests (the environment-gated R8 artifact test skips), 51 workspace tests and the 31 EAS CLI tests, the update channel, the agent team policy, the online Expo doctor with only reviewed deviations, both web export checks, every workflow's YAML and strict OpenSpec validation of active and archived changes pass; the EAS CLI job's steps pass in a clean export without root dependencies.
- [x] 5.2 Pass the required checks, including the reviewed Expo doctor, and the EAS CLI job on the PR head: on PR #1145's head `ae111c1`, CI run 50943408450 passed "Typecheck and tests", "Web exports render and isolate catalog data", "Test locked EAS CLI" and "Verify dependency automation context", and compile-only Android QA 50943408426 and the HSDP dependency check 50943408541 passed.
- [x] 5.3 After merging, confirm that the main CI Hosting deployment installs EAS CLI from `tools/eas-cli` and succeeds: #1145 merged as `1ab29b3`, main CI 50948453866 passed, and Hosting deployment 50948933464 passed its "Install locked EAS CLI" and "Deploy to EAS Hosting" steps, with Pages deployment 50948933437 also passing. `node scripts/check-web-preview.mjs https://yify.expo.app/` passes against the live site.

## Closure

Every task is complete. The change was archived on 22 December 2026 without spec changes.
