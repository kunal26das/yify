# Expo native patches

`scripts/expo-native-compat.mjs` runs from `postinstall`. It checks that the installed React Native version equals `reactNative` in `manifest.json`, then applies every entry in `files` to `node_modules`. Each entry names the package, its exact version, the target file, the SHA-256 of the file before and after the patch, the patch file in this folder and the upstream reference. An unexpected package version or source digest fails the install before any file is written, and a repeated install is a no-op.

`yarn check:pins` runs the same check in `--check` mode, so a missing patch fails CI.

## Reanimated 4.8.0 `NodesManager` teardown

`reanimated-nodes-lifecycle.patch` (before `dbb35ac7…`, after `482f7af2…`) serialises Reanimated's Android `NodesManager` callbacks with native teardown and clears its nullable event handler, so frame, event and queued callbacks cannot reach a destroyed native proxy. It fixes the teardown SIGABRT tracked in [Reanimated issue 10279](https://github.com/software-mansion/react-native-reanimated/issues/10279). `scripts/check-reanimated-lifecycle.mjs` and `tests/fixtures/reanimated-lifecycle/` compile the real Kotlin sources and exercise the patched lifecycle in the `Native crash guards` CI job.

## expo-router 58.1.1 loader keys

`expo-router-loader-keys-array-groups.patch` (before `607db5e4…`, after `9e2ef2dc…`) strips group segments in `build/loaders/resolveLoaderPath.js`, so the loader key the client derives for a shared route such as `/(tabs)/(home,search,library,you)/title/movie/603-the-matrix` matches the key the server writes under the concrete group. A hydrating title or person page then reads the server's loader data instead of fetching `/_expo/loaders/...`. `tests/web/loaderKeys.test.cjs` checks that every concrete group resolves to the same key and that parameter values and the query keep their parentheses. Drop the entry and its patch once expo-router keys shared routes by the concrete route.

## Upgrading a patched package

When a patched package changes version, rebase the patch onto the new upstream source, record the new `before` and `after` digests and version in `manifest.json`, and run the native crash guards. Remove the entry and its patch when upstream ships the fix.
