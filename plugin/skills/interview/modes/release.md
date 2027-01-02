# Release and rollout

- Trace how the project actually reaches its users. Distinguish a merged change, a deployed change and a change somebody can use successfully.
- Identify who or what else relies on the changed behavior. Plan a check of the actual user journey, including any older data or links that must keep working.
- Identify where the team can observe the result and compare it with a baseline. One working link proves little about the usual completion rate. If the dashboard only counts sends, show how to check completed joins by link type or flag the missing measurement. If observation started after release, say what remains unknown. Check again after meaningful use.
- Ask “New invitations work, but older ones have stopped working. What should make us pause?” Identify who can act and what evidence would justify continuing.
- Walk through the proposed recovery. Explain how to protect new work and what cannot be undone, such as messages already sent.
- Finish when the person running the release can decide whether to proceed, pause or recover and can verify the result.

## Evidence

[gstack’s deployment](https://github.com/garrytan/gstack/blob/main/land-and-deploy/SKILL.md) and [canary](https://github.com/garrytan/gstack/blob/main/canary/SKILL.md) workflows distinguish release from observation. [Two deployment cases](https://github.com/garrytan/gstack/pull/5918) reportedly passed once each. The [offline canary test](https://github.com/garrytan/gstack/blob/main/test/skill-e2e-deploy.test.ts) checks simulated output. It cannot establish live recovery.
