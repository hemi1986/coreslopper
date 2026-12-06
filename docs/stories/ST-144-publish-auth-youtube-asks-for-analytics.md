---
id: ST-144
title: publish-auth youtube asks for the analytics scope
type: task
ui: false
priority: could
size: null
risk: null
depends_on: []
labels: [feature:short-hooks, auth]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
The pull of ST-145 reads the YouTube Analytics API, which the publish consent does not cover: `publish-auth youtube`
asks for `youtube.upload` and `youtube.force-ssl` (`packages/providers/src/publish/youtube.ts`). Add
`https://www.googleapis.com/auth/yt-analytics.readonly` to the scopes it asks for (`CMD-AuthorizePlatform` in
`docs/domain/events.yaml`; user, 2026-12-06, Q14).

Google's `reports.query` page names `yt-analytics.readonly` in its scope table and examples and `youtube.readonly`
in one sentence (F5 in `docs/research/shorts-retention-analytics.md`). Decided by recommendation, not reviewed by
the user (HS-279): ask for `yt-analytics.readonly` only.

A token from before this change keeps uploading and posting; nothing asks the user to authorize again until they
run the pull.

## Acceptance Criteria
- [ ] The consent URL of `publish-auth youtube` contains the three scopes (test)
- [ ] A stored token without the analytics scope still passes the readiness check for publishing and the autopilot (test)
- [ ] `docs/publishing.md` names the scope, what it is for, and that an older token needs a new consent only for `short-numbers pull`

## Out of Scope
- TikTok `video.list` and Instagram insights permissions

## Open Questions
- none
