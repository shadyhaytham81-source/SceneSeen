# Integration for streaming platforms

SceneSeen has **no agreement with any platform**. This is what one could use, shown with demo content in `/partner-demo.html`.

**Server to server** (`X-API-Key`, created by an administrator for one production organisation, shown once, revocable, 600 calls a minute; keep it on your server):
| Call | Gives |
|---|---|
| `GET /api/v1/integration/v1/episodes` | that organisation's published episodes |
| `GET /api/v1/integration/v1/episodes/{id}/cues` | one cue per scene: start, end, how many exact/similar, link |
| `GET /api/v1/integration/v1/episodes/{id}/at?t=83` | the scene at a playback time |

**Widget** (no key, public data only):
```html
<div data-sceneseen-episode="EPISODE_ID"></div><script src="https://<site>/widget.js" async></script>
```
Tell it the playback time with `SceneSeen.setTime(seconds)`. It is framed with no session. An unpublished episode shows an empty state within seconds.

**QR:** printed codes open `https://<site>/q/CODE`, the app opens `sceneseen://q/CODE`. A code never implies a playback time. Revoked or unpublished codes say so. Without the app the web page is the fallback.

A partner would still have to agree: rights, where the widget appears, who sells, privacy notices, and a security review.
