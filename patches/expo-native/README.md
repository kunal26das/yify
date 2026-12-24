# Expo native patches

`scripts/expo-native-compat.mts` runs from `postinstall`. It checks that the installed React Native version equals `reactNative` in `manifest.json`, then applies every entry in `files` to `node_modules`. Each entry names the package, its exact version, the target file, the SHA-256 of the file before and after the patch, the patch file in this folder and the upstream reference. An unexpected package version or source digest fails the install before any file is written, and a repeated install is a no-op.

`yarn check:pins` runs the same check in `--check` mode, so a missing patch fails CI.

## Reanimated 4.8.1 `NodesManager` teardown

`reanimated-nodes-lifecycle.patch` (before `de8e3dcb…`, after `9e6c32e0…`) serialises Reanimated's Android `NodesManager` callbacks with native teardown and clears its nullable event handler, so frame, event and queued callbacks cannot reach a destroyed native proxy. It fixes the teardown SIGABRT tracked in [Reanimated issue 10279](https://github.com/software-mansion/react-native-reanimated/issues/10279). `scripts/check-reanimated-lifecycle.mts` and `tests/fixtures/reanimated-lifecycle/` compile the real Kotlin sources and exercise the patched lifecycle in the `Native crash guards` CI job.

Reanimated 4.8.1 applies the non-layout operations of an event at once and defers its layout work to the next draw pass or frame: a new `DrawPassObserver` calls `performDeferredLayoutOperations` before the next draw, and NativeProxy's new `flushDeferredOperations` applies the deferred updates. NodesManager still keeps callbacks and events after native teardown, so the patch is rebased onto 4.8.1 with the same transformation, and the new `deferLayoutOperations` and `performDeferredLayoutOperations` entry points take the same lifecycle gate. The patch file is main's, and applied to the published 4.8.1 source it gives the recorded after digest. The lifecycle fixture stubs the draw-pass observer and extracts the new flush, defer and backend members.

## expo-router 58.1.2 loader keys

`expo-router-loader-keys-array-groups.patch` (before `607db5e4…`, after `9e2ef2dc…`) strips group segments in `build/loaders/resolveLoaderPath.js`, so the loader key the client derives for a shared route such as `/(tabs)/(home,search,library,you)/title/movie/603-the-matrix` matches the key the server writes under the concrete group. A hydrating title page then reads the server's loader data instead of fetching `/_expo/loaders/...`. `tests/web/loaderKeys.test.mts` checks that every concrete group resolves to the same key and that parameter values and the query keep their parentheses. Drop the entry and its patch once expo-router keys shared routes by the concrete route.

Since Fix W no route has a loader, so the patch changes nothing the app runs. It stays until a kit stage removes the entry, because removing it changes the installed tree.

## expo-router 58.1.2 stack anchors

`expo-router-anchor-layout-params.patch` (before `153b8052…`, after `9c3e9433…`) changes what `build/global-state/createSeededNavigationState.js` gives the anchor route that a cold link puts under the linked screen. The URL parser gives every route of the matched chain all of the URL's path parameters, and the seeded anchor copied its parent's, so a cold `/title/movie/38698-the-matrix-resurrections` started the Home stack as `index {id}`, then the linked movie. Navigate up, Android's back and a second press on the Home tab returned to that anchor, and the web URL became `/?id=38698-the-matrix-resurrections`. The browser seeds an entry it holds no state for, such as one restored after a reload, the same way. With the patch an anchor gets only the parameters of its own layout's dynamic segments and of the layouts above it: none in this app, `{org}` under a `[org]` layout. An anchor that navigation creates in the app already got none. `tests/web/stackAnchors.test.mts` seeds the app's real route tree and a nested dynamic one. Upstream 59.0.7 seeds anchors the same way, so the entry stays when SDK 59 lands, rebased onto 59's source; drop it once expo-router stops copying the linked route's parameters to the anchor.

## Upgrading a patched package

When a patched package changes version, rebase the patch onto the new upstream source, record the new `before` and `after` digests and version in `manifest.json`, and run the native crash guards. Remove the entry and its patch when upstream ships the fix.
