---
topic: shorts-retention-analytics
question: "How does YouTube define and expose Shorts retention metrics (viewed vs. swiped away, retention, view counting), what official guidance exists on length, hook and loops, how do Shorts loop, and what do TikTok, Instagram Reels and X expose by API?"
created: 2026-12-06
retrieved: 2026-12-06
expires: 2027-12-06
stack: []
---

# Research: shorts-retention-analytics

## Question
How YouTube defines and exposes Shorts retention metrics ("viewed vs. swiped away", retention, view counting), what
official guidance exists on length, hook and loops, how Shorts loop, and what TikTok, Instagram Reels and X expose
by API.

Stack/versions: TypeScript/Node CLI; YouTube Data API v3 and Analytics API v2 (docs are "latest" only, no version
pinning); publishing uses the `youtube.upload` scope. TikTok Content Posting (inbox) and Instagram Graph are already
used for publishing, per `docs/publishing.md`.

Method note: the fetch tool summarizes pages with a small model. Where a Help Center page was truncated, I say so
and lower confidence. Sources I could not open (TikTok Business API portal timed out) are marked.

## Findings

### F1 – "Stayed to watch" is officially defined; "Viewed (vs. swiped away)" is a separate Shorts metric whose exact Help wording I could not open directly
- **Statement:** The Help Center page "Understand your YouTube content performance" defines "Stayed to watch" for Shorts as "the percentage of times viewers stayed to watch past the initial seconds of a Short". It defines "Engaged views" as "how many times viewers stayed to watch past the initial seconds, not including any loops". "Average percentage viewed" is the average share watched "among those who stayed to watch", and for Shorts it is calculated from engaged views. The search snippets for the same page quote "Viewed (vs. Swiped away): the percentage of times viewers viewed your Shorts versus swiped away". Three direct fetches of the page (one a re-fetch at an offset) did not find "swiped away"; the page is truncated in the tool. The official YouTube blog says Shorts have no thumbnail impressions or CTR and that "view vs swiped away" is "the actual metric in YouTube Analytics", with early views acting like impressions. The initial-seconds cutoff is not published. "Viewed vs. swiped away" and "Stayed to watch" are two different Studio metrics, not synonyms. A third-party source (TechCrunch, 2023) quotes YouTube's Shorts product lead saying a view needs a "meaningful threshold" of intent and that the threshold is not published.
- **Source:** Understand your YouTube content performance – https://support.google.com/youtube/answer/12220281 (Shorts "How viewers engaged", Metrics to know); Rene's top five, 4 Mar 2024 – https://blog.youtube/creator-and-artist-stories/renes-top-five-march-4-2024/; TechCrunch 2023-08-25 (Tier 3) – https://techcrunch.com/2023/08/25/youtube-demystifies-the-shorts-algorithm-views-and-answers-other-creator-questions/
- **Retrieved:** 2026-12-06
- **Tier:** 2 (Help Center and official blog); the "swiped away" wording is only seen in search snippets
- **Confidence:** medium
- **Domain-model impact:** none. "Viewed vs. swiped away" and "stayed to watch" are separate fields if both are recorded.

### F2 – No Analytics API or Reporting API metric exposes "viewed vs. swiped away" or "stayed to watch"
- **Statement:** The Analytics API metrics page and the Reporting API metrics page define no swipe, "stayed to watch", "shown in feed" or Shorts-specific metric. The Reporting API lists `engaged_views`, `views`, `average_view_duration_*` and others, and has no swipe field. The Reporting API's `video_thumbnail_impressions` is the only impression metric, and its definition does not tie it to the Shorts feed. The nearest documented items are these:
  - `views` and `engagedViews`. Their ratio is derivable by the caller, but YouTube does not document it as equal to Studio's metric.
  - `averageViewPercentage` and `averageViewDuration`.
  - The retention report's `startedWatching`, `stoppedWatching` and `totalSegmentImpressions` (added 6 May 2024).
  - The `creatorContentType==SHORTS` dimension.
  - `insightTrafficSourceType=SHORTS`, meaning a swipe from the previous Short.
  - `insightPlaybackLocationType=SHORTS_FEED` (added 6 Nov 2026).
  The absence rests on the metric lists and the revision history, not on an explicit "not available" statement from Google.
- **Source:** YouTube Analytics API Metrics – https://developers.google.com/youtube/analytics/metrics; Dimensions – https://developers.google.com/youtube/analytics/dimensions; Reporting API metrics – https://developers.google.com/youtube/reporting/v1/reports/metrics; Revision history – https://developers.google.com/youtube/analytics/revision_history
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** medium (the researcher rated it medium-high: absence is inferred from complete metric lists, and a page summarizer read them)
- **Domain-model impact:** a record field "stayed to watch vs. swiped away" can only be entered by hand or approximated. The API cannot fill it.

### F3 – Metrics returned per video, and the looping footnote
- **Statement:**
  - `views`: its meaning varies by report type, and it includes co-views.
  - `engagedViews`: documented as "viewed past the first frame, or the user clicks/taps to play" (see F8 for the conflict with the Help wording).
  - `averageViewDuration` and `averageViewPercentage`: since 13 Dec 2021 they "exclude looping clips traffic". "Looping clips traffic" is not defined, and the page does not say it means Shorts replays.
  - `estimatedMinutesWatched`: includes TV co-views.
  - Whether `averageViewPercentage` can exceed 100 % is not stated in the Analytics API docs. Only `audienceWatchRatio` is documented as able to exceed 1 on rewatch.
  - The docs say nothing explicit about Shorts support per metric. `creatorContentType==SHORTS` exists as a dimension and filter, and the `video==ID` filter works for any video.
- **Source:** Analytics API Metrics – https://developers.google.com/youtube/analytics/metrics; Revision history (8 Feb 2022 entry) – https://developers.google.com/youtube/analytics/revision_history
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** medium (no per-metric Shorts statement)
- **Domain-model impact:** none

### F4 – Audience retention report: 100 points per video, one video per call, ratios above 1 possible; Shorts support is not documented
- **Statement:** The report requires `elapsedVideoTimeRatio`, and "the API returns 100 data points for each video with ratio values ranging from 0.01 to 1.0". Metrics are `audienceWatchRatio`, `relativeRetentionPerformance`, `startedWatching`, `stoppedWatching` and `totalSegmentImpressions`. The `video` filter is required and takes a single ID. Optional filters are `audienceType`, `subscribedStatus` and `youtubeProduct`. `audienceWatchRatio` is "the absolute ratio of viewers watching a given point… values above 1 are possible when viewers rewatch a segment". `relativeRetentionPerformance` runs from 0 to 1 against similar-length videos, with 0.5 as the median. The report pages do not say whether the report supports Shorts, and I found no primary statement either way. In Studio, the Help Center says Shorts retention-type metrics are calculated from engaged views, and that spikes mark parts "rewatched or shared". It also says segment view counts can exceed total views. Whether Studio's retention graph for Shorts can start above 100 % is not stated in the pages I could read (Help retention article, truncated).
- **Source:** Channel reports – https://developers.google.com/youtube/analytics/channel_reports; Dimensions – https://developers.google.com/youtube/analytics/dimensions; Sample requests – https://developers.google.com/youtube/analytics/sample-requests; Measure key moments for audience retention – https://support.google.com/youtube/answer/9314415
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** high for the 100 points, the single-video filter and the >1 note; low for Shorts support
- **Domain-model impact:** none. The measured ~100 %→60 % curve can in principle be reproduced from 100 buckets. A Short of 10–20 s gives 0.1–0.2 s per bucket.

### F5 – OAuth scope: `yt-analytics.readonly` is listed, but the `reports.query` page contradicts itself
- **Statement:** The scope table for Analytics API requests lists `yt-analytics.readonly` ("View YouTube Analytics reports for your YouTube content"), `yt-analytics-monetary.readonly`, `youtube` and `youtubepartner`. The examples use `yt-analytics.readonly`. The same `reports.query` reference page also says "API requests to this method now require access to the `https://www.googleapis.com/auth/youtube.readonly` scope", and `youtube.readonly` is absent from its scope table. No revision-history entry explains that sentence. The retention report has no monetary metrics, so the monetary scope is not needed. `youtube.upload` is not in the Analytics scope list.
- **Source:** Reports: Query – https://developers.google.com/youtube/analytics/reference/reports/query (Authorization); Channel reports – https://developers.google.com/youtube/analytics/channel_reports
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** medium (the contradiction is within Google's own page)
- **Domain-model impact:** the existing publish OAuth grant (`youtube.upload`) does not cover analytics. A new scope means a new consent and a re-authorized token.

### F6 – Data delay and date windows: day granularity only, 48–72 h latency
- **Statement:** The Data Model page says processing "typically introduces a latency of 48 to 72 hours". Responses omit the most recent days, and `endDate` is truncated to the last fully processed day. `startDate` and `endDate` are `YYYY-MM-DD`, and the `day` dimension is the finest time breakdown documented. The reference does not state the time zone. Other Google pages say Pacific-time day boundaries for the Reporting API and the `month` dimension, so a day-level time zone for `reports.query` is not confirmed. The Help Center says audience retention data typically takes 1–2 days to process, and other metrics may take a few hours to appear. Filtering by creation date is not a feature: dates filter viewing activity, and the `video==ID` filter selects the video. A "first 48 h" window can only be approximated with calendar-day boundaries (publish day plus one or two days), and that data is available only after the 48–72 h latency. For current counts, Google recommends the Data API `videos.list`.
- **Source:** Data Model – https://developers.google.com/youtube/analytics/data_model; Reports: Query – https://developers.google.com/youtube/analytics/reference/reports/query; Help: audience retention – https://support.google.com/youtube/answer/9314415
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** high for the latency and day granularity; low for the time zone
- **Domain-model impact:** a record "at 48 h" cannot be pulled by API at exactly 48 h. The 7-day record can be.

### F7 – Shorts view-counting timeline, including changes after 31 March 2025
- **Statement:** Announced 26 Mar 2025: from 31 Mar 2025 a Shorts `views` count is "the number of times a Short starts to play or replay", with no minimum watch time. A new metric `engagedViews` keeps the previous methodology.
  - Analytics API: effective 30 Apr 2025.
  - Reporting API: effective 30 Jun 2025, with a new `engaged_views` column; older report versions were retired by 31 Oct 2025.
  - 27 Aug 2026 (the Help blog says 24 Aug): public views count from the first frame for all formats. `engagedViews` is "unchanged" and still drives monetization and core metrics. The blog says CTR, average view duration and retention remain based on engaged views.
  - 16 Nov 2026: co-views are added to `views` and `estimatedMinutesWatched` for long-form, Live and Shorts.

  The Help Center page says views are counted "the moment a video starts to play across all formats, including Shorts". A replay counts as a new `views` event and not as an `engagedViews` event (engaged views exclude loops, F1). The count is a start or replay event, not a unique-viewer count. Whether the Analytics API serves historical `views` re-based or as-it-was is not stated.
- **Source:** Revision history – https://developers.google.com/youtube/analytics/revision_history (26 Mar 2025, 24 Apr 2025, 24 Jun 2025, 27 Aug 2026, 16 Nov 2026); Engaged views explained – https://blog.youtube/inside-youtube/engaged-views-youtube-explained/; How engagement metrics are counted – https://support.google.com/youtubecreatorstudio/answer/2991785
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** high for the dates; medium for the Aug 2026 date (24 vs 27 Aug between the blog and the API log)
- **Domain-model impact:** a looped Short inflates `views` but not `engagedViews`. A record that stores plain `views` is not comparable across the 31 Mar 2025, 24–27 Aug 2026 and 16 Nov 2026 boundaries. Storing `engagedViews` next to `views` keeps the old basis.

### F8 – `engagedViews` is described differently in the API docs and the Help Center
- **Statement:** The Analytics API metrics page (current text) says `engagedViews` counts views "past the first frame, or the user clicks/taps to play". The Help Center says an engaged view is staying "past the initial seconds, not including any loops". The YouTube blog says an engaged view is a click or tap, or watching "past the first few seconds". The revision history (27 Aug 2026) says the API definition was updated. The two wordings are not reconciled in any source I found.
- **Source:** Analytics API Metrics – https://developers.google.com/youtube/analytics/metrics; Help 12220281 (see F1); Blog – https://blog.youtube/inside-youtube/engaged-views-youtube-explained/
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** medium (conflicting wording; side by side)
- **Domain-model impact:** none; a definition for the performance record's view fields needs one authoritative source (see open questions).

### F9 – Official statements on Shorts length, first seconds and loops: very little in primary sources
- **Statement:**
  - **Length:** YouTube's Help page "Get started creating YouTube Shorts" says Shorts can be up to 3 minutes. It gives no recommended length. In 2023 the Shorts product lead was quoted (TechCrunch, Tier 3 reporting) saying no particular length helps creators.
  - **Hook:** I found no official YouTube guidance on the first seconds or hook. The Help page only mentions an in-app "Get feedback" button that analyses "hook, pacing, and more".
  - **Loops:** the only official statements are that engaged views exclude loops (F1, F7) and that Studio spikes mark rewatched or shared moments. I found no official statement that loops or rewatches are rewarded or ranked.
  - **Ranking signal:** no official statement says viewed-vs-swiped or average percentage viewed drives distribution. The blog (F1) only says early views act as a test and weaker Shorts stop getting views. TechCrunch (Tier 3) quotes YouTube that Shorts ranking differs from long-form.
  - **Third-party hints only:** blogs (vidIQ, Programming Insider, Hootsuite) put the opening window at about the first 2–3 seconds and a good length at 15–30 s. They are marketing sources with no stated method. I did not verify any 10–20 s versus 30–50 s study. Claims attributed to "Creator Insider" about loop weighting could not be verified.
- **Source:** Get started creating YouTube Shorts – https://support.google.com/youtube/answer/10059070; TechCrunch (Tier 3) – https://techcrunch.com/2023/08/25/youtube-demystifies-the-shorts-algorithm-views-and-answers-other-creator-questions/; vidIQ (Tier 3) – https://vidiq.com/blog/post/viral-video-hooks-youtube-shorts/
- **Retrieved:** 2026-12-06
- **Tier:** 2 and 3
- **Confidence:** medium for "no official figure found"; low for anything on ideal length
- **Domain-model impact:** conflicts with `AGG-Short` in `docs/domain/events.yaml`. It says a Short is at most 60 s and should be 30–50 s, with a 0.4 s fade-out and a 0.15 s fade-in (`short.ts`). Plan (a) (10–20 s) and (b) (no fade-out) differ from that, and the code warns outside 30–50 s. YouTube's own limit is 180 s (`platform-video-formats.md` F12).

### F10 – Looping: only indirect evidence for YouTube, Instagram and TikTok
- **Statement:**
  - **YouTube:** I found no official statement that the Shorts player restarts at once, or about gaps or end screens. The indirect evidence is the "starts to play or replay" wording (F7) and the "excluding loops" wording (F1), which imply automatic replays exist. Third-party guides (vidIQ) say it replays unless the viewer swipes; this is not confirmed by YouTube. The Help page on looping (answer 10788593) covers regular videos and playlists, not Shorts.
  - **Instagram:** the Graph API documents `ig_reels_video_view_total_time` as total play time "including time spent replaying", and `reels_skip_rate` uses "initial views" (the first play in a reel session) as its denominator. Together these imply replays within a session.
  - **TikTok:** I found no official loop or replay statement. A third-party source (EchoTik) says average watch time includes replays.
- **Source:** Instagram media insights reference – https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights/; Loop videos or playlists on YouTube – https://support.google.com/youtube/answer/10788593; vidIQ (Tier 3) – https://vidiq.com/blog/post/double-youtube-watch-time-looping-shorts
- **Retrieved:** 2026-12-06
- **Tier:** 2 (Instagram), 3 (YouTube and TikTok behavior)
- **Confidence:** low for YouTube and TikTok; medium for Instagram
- **Domain-model impact:** none. "A loop cut plays seamlessly" cannot be confirmed from a primary source.

### F11 – TikTok: Display API exposes counts only; Business API reportedly adds watch metrics (not directly confirmed)
- **Statement:**
  - **Display API:** `POST /v2/video/list/` needs scope `video.list` and returns the authorized user's public posts, newest first, at most 20 per page. The Video Object fields are `id`, `create_time`, `duration`, `title`, `video_description`, `like_count`, `comment_count`, `share_count` and `view_count`, among others. There are no watch-time, completion or retention fields.
  - **Research API:** `video/query` returns the same counts and filters on them, and I found no retention data.
  - **Business API:** a search result summarizing the TikTok Business API (the portal timed out when I tried to open it) reports a `/business/video/list/` endpoint with `video_views`, `full_video_watched_rate`, `total_time_watched` and `average_time_watched`. It says these are lifetime aggregates, take 24–48 h to update, and may be empty if the video has been inactive for more than 7 days. It also names `average_video_play` as a report metric. I could not verify these names or that endpoint on the primary page.
  - **App only:** the TikTok Studio retention curve is not in any API list I saw. TikTok Creator Academy (page content not readable) and third-party sources describe "watched full video", average watch time and retention as app-side analytics.
- **Source:** TikTok Video Object – https://developers.tiktok.com/doc/tiktok-api-v2-video-object/; Video List – https://developers.tiktok.com/doc/tiktok-api-v2-video-list/; Research API – https://developers.tiktok.com/docs/en/research-api-specs-query-videos; Business API portal (search result only) – https://business-api.tiktok.com/portal/docs/accounts-insights-data-latency/v1.3
- **Retrieved:** 2026-12-06
- **Tier:** 2 (Display, Research); 3 (Business claims via search summary)
- **Confidence:** high for the Display API; low for the Business API
- **Domain-model impact:** `publishing.md` posts TikTok as inbox drafts the user posts in the app. The code has no TikTok post ID until the user posts, so mapping a draft to a `video/list` item is an open point. A `video.list` read also needs its own scope and consent (current scope is `video.upload`).

### F12 – Instagram Graph API exposes Reels `views`, `reach`, average watch time and `reels_skip_rate`
- **Statement:** The Media Insights reference lists these for REELS:
  - `views`
  - `reach`
  - `ig_reels_avg_watch_time` (average time spent playing the reel)
  - `ig_reels_video_view_total_time` (including replays)
  - `reels_skip_rate`: "the percentage of views from people who skipped during the first 3 seconds", computed as skipped views divided by initial views (the first play in a reel session). It is marked estimated and in development.
  - `total_interactions`, `likes`, `comments`, `saved`, `shares`, `reposts`
  - `crossposted_views` and `facebook_views`

  There is no per-second retention curve in the API. Data can be delayed up to 48 h. Missing data returns an empty set, not 0. Metrics are kept for 2 years. Permissions are `instagram_manage_insights` or `instagram_business_manage_insights`, depending on the login type. The December 2025 Meta developer post announces Reels skip rate and the crossposted-views fields. The January 2025 TechCrunch report (Tier 3) describes the in-app "View rate" (share watching past 3 s). The Insights UI now shows skip rate (third-party reports; availability in the app UI is disputed between sources).
- **Source:** Instagram Media Insights – https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights/; Instagram API updates – https://developers.facebook.com/blog/post/2025/12/03/instragram-api-updates/; TechCrunch (Tier 3) – https://techcrunch.com/2025/01/29/instagram-gives-creators-more-insight-into-their-reels-performance
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** Instagram has an API skip rate; YouTube has no API equivalent (F2). The cross-platform record is not symmetric.

### F13 – X: `GET /2/media/analytics` and quartile counts exist for the account's own media
- **Statement:** `GET /2/media/analytics` returns, per media key (1–100 keys), `video_views`, `watch_time_ms`, `playback_start`, `playback25`, `playback50`, `playback75`, `playback_complete` and others. It takes `start_time`/`end_time` (ISO 8601) and `granularity` of hourly, daily or total, and needs an OAuth 2.0 user token with `tweet.read`. It documents no plan or tier restriction. The fundamentals page lists `public_metrics.view_count` and `non_public_metrics.playback_*_count` (unique users who played through each quartile) for the account's own posts from the last 30 days, via the media expansion with user-context auth. The two pages name the milestones differently. The English metrics table lists only the 75 % and 100 % non-public fields, while the media object reference lists the full set (conflict, see below).
- **Source:** Get media analytics – https://docs.x.com/x-api/media/get-media-analytics; Metrics – https://docs.x.com/x-api/fundamentals/metrics; Media object – https://developer.x.com/en/docs/x-api/data-dictionary/object-model/media
- **Retrieved:** 2026-12-06
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** `publishing.md` prices X posts; analytics reads may carry their own cost and tier, and the docs I read do not say.

### F14 – Shorts safe zone: no official figure for organic Shorts found
- **Statement:** Google Ads Help ("About video ad specs") gives 1080x1920 (9:16) and a red "safe zone" rectangle in an image, and says overlays, calls to action and buttons "may appear in different places depending on the format, campaign type, and screen". It names no UI element and does not mention Shorts. The numeric margins are only in that image, which I could not read, and in the Google PDF "Universal Safe Zones for Video on YouTube" (ads-oriented; the text was not extractable). I found no official figure for the organic Shorts player overlay (caption/title area, right-hand buttons). Third-party tools disagree: about 672 px clear at the bottom and 192 px on the right (Revid); a 900x1160 px central area (Poster.ly); 900x1400 px (Adaptlypost); 15 % top, 6 % left, 12 % right, 22 % bottom (AdManage.ai, claims a Google basis, not verified). One third-party guide (Tella) says no platform publishes a safe zone for regular posts.
- **Source:** About video ad specs – https://support.google.com/google-ads/answer/13547298; Universal Safe Zones PDF – https://services.google.com/fh/files/misc/universalsafezones-youtube.pdf
- **Retrieved:** 2026-12-06
- **Tier:** 2 (ads); 3 (all numbers)
- **Confidence:** low
- **Domain-model impact:** none

## Conflicts, caveats and gaps
- **Not confirmed from a primary source:**
  - The exact Help Center wording of "Viewed (vs. swiped away)" (F1).
  - Whether the audience retention report works for Shorts, and what it returns there (F4).
  - Whether `averageViewPercentage` can exceed 100 % (F3).
  - How the Shorts player loops, and any gap or end-screen behavior, on all three platforms (F10).
  - Any official hook, length or loop-reward statement (F9).
  - The TikTok Business API fields (F11).
  - Official Shorts safe-zone numbers (F14).
- **Conflicts, reported side by side:**
  - `engagedViews` wording (F8).
  - The `reports.query` scope statement (`youtube.readonly` in the text, `yt-analytics.readonly` in the table and examples) (F5).
  - Aug 2026 change date, 24 Aug in the YouTube blog and 27 Aug in the API revision history (F7).
  - X playback fields, 75/100 only in the English table against the full set in the media object reference (F13).
  - Instagram skip rate in the app UI, shown by some third-party sources and not by others (F12).
- **Premise check:** the question names 31 Mar 2025 as the current rule. Later changes (24–27 Aug 2026, 16 Nov 2026) apply by the retrieval date (F7). The metric "looping clips traffic" exclusion since Dec 2021 predates the Shorts change and is not defined in terms of Shorts.
- **Tool limits:** several Help Center pages were truncated by the fetch tool. Absence statements about them are therefore weaker.
- **Existing domain docs:** `docs/research/platform-video-formats.md` was not re-read (excluded by the brief). `CONTEXT.md` has no entry for Shorts performance records or retention.

## Open questions for the grilling
- Which view number goes into the per-Short record: `views` or `engagedViews` (F7, F8), given that the definitions changed on three dates?
- Is "stayed to watch vs. swiped away" entered by hand only, with the API pulling only the metrics it can (F2)?
- What counts as "48 h" when the API is 48–72 h late and day-granular (F6)? Does the product owner accept a calendar-day approximation or a later back-fill?
- Does the pull add a second OAuth consent beyond `youtube.upload` (F5), and does the same question apply to TikTok `video.list` and Instagram insights permissions?
- For TikTok drafts that the user posts in the app (F11), how should a posted video be linked back to its Short?
- Is the 30–50 s guidance and the 0.4 s fade in `AGG-Short` replaced by the 10–20 s and no-fade plan (F9)? Is that a rule or a per-Short choice?
- Is a seamless-loop cut judged by retention data of the record, since no primary source confirms the loop behavior (F10)?
- Is the cross-platform record one common shape with optional fields, or per-platform fields (F2, F11, F12, F13)?
- Does the safe zone stay a project-defined margin, given that no official figure exists (F14)?
