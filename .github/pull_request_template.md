## Change

Describe the concrete problem and the resulting behavior. Link the issue, the Sentry issue or the OpenSpec change when one exists.

## Acceptance

Show each acceptance criterion met: the exact command or case, the commit it ran on and what was observed. Keep automated, headless-browser, emulator, device and live-deployment results apart.

## Checks

Give the result of `yarn verify` on the head commit, and of `yarn export:web && yarn check:web` for a web-visible change. List only results actually obtained.

## Deferred checks

List every check that needs a deployment or a device, and who will run it. Write "None" when nothing is deferred.

## Security and privacy

Say what this changes for keys and secrets, payments and ads, and the data flows that `public/privacy.html` and `docs/privacy-processing-register.md` describe. Write "None" when nothing applies.
