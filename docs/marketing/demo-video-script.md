# Pulseboard demo video script (75 seconds)

**Goal:** show an agency owner or project manager, in under 90 seconds, that Pulseboard sets up from files they already have and explains failures in words anyone understands.
**Format:** screen recording at 1440 x 900 with a calm voiceover, captions burned in (most people watch muted). Light background music, low volume.
**Cut-downs:** a 20-second social version uses scenes 1, 4 and 7 only.

> Record only real product screens. Use a demo workspace with made-up clients ("Northwind Retail", "Bloom Clinic"). Do not show real customer names, fake logos, customer counts or SLA promises. If a feature is not live yet, label it "Coming soon" on screen or leave it out.

| Time | Shot (what is on screen) | Voiceover | On-screen caption |
|---|---|---|---|
| 0:00 to 0:07 | Phone buzzes with a client message: "Is the app down?? Customers can't pay." Cut to an agency PM looking worried (illustration or simple 2D animation). | "Your client found the broken API before you did. Again." | Clients shouldn't be your monitoring. |
| 0:07 to 0:12 | Pulseboard logo on the dark homepage hero. | "Pulseboard tells you the moment any client API breaks, and exactly why, in plain English." | Know the moment any client API breaks. |
| 0:12 to 0:25 | In the app: click **Import APIs**, drag in a Postman collection. Endpoints appear in a list with suggested checks; click **Start monitoring**. | "No manual setup. Drop in your Postman collection, OpenAPI file, cURL or HAR, and every endpoint becomes a monitor in seconds." | Import Postman · OpenAPI · cURL · HAR |
| 0:25 to 0:35 | Clients page in Simple view: cards like "Northwind Retail: 7 of 8 APIs working · worked 99.1% this week". | "Everything is organised the way agencies work: by client, app and API. Green means working. You can see who needs attention at a glance." | Client → App → API |
| 0:35 to 0:50 | A card turns red. Click it. The plain-English explanation appears: "The payment provider's server is having problems (502). Whose side: the API provider's. What you can do: check their status page; retry in a few minutes." Expand "Show the exact response" briefly. | "When something fails, you don't get a cryptic code. You get what happened, whose side it's on, and what to do next. Your developers still get the full response underneath." | Every failure explained. Whose side. How to fix. |
| 0:50 to 0:57 | Toggle from **Simple** to **Detailed**: charts, response times, status codes. Toggle back. | "Project managers use the Simple view. Developers switch to Detailed for every metric." | Built for PMs and developers |
| 0:57 to 1:08 | Reports: click **Make a report for a client**, pick "Northwind Retail, last month", the branded report opens; click **Share link**. | "At the end of the month, send each client a branded reliability report in one click. Proof of the work you do." | Branded client reports |
| 1:08 to 1:15 | Pricing / signup screen: "Start free, no card needed." Logo and URL. | "Start free with your first APIs. Pulseboard: know when it breaks, and why." | Start free at pulseboard.dev* |

\* Replace with the real production domain before recording.

## Optional extra scene (only once launched)
Insert after 0:50 if live by recording day, otherwise skip (keep the total under 90 s):
- **Slack / Teams alert** (5 s): a confirmed alert arrives in a Slack channel with the same plain-English sentence. VO: "Alerts are re-checked before they're sent, so your team trusts them."
- **Status page** (5 s): a white-label status page in the client's colours. VO: "Give each client their own branded status page."

## Recording tips
- Hide the browser bookmarks bar and notifications; use a clean browser profile.
- Zoom the browser to 110% so text is readable on phones.
- Slow the cursor; pause 1 second after each click so viewers can follow.
- Prepare the failing API in advance (the dev sample API can return a 502 on demand) so the red card appears on cue instead of faking it.
- Export at 1080p, plus a 1:1 square cut for LinkedIn and a 9:16 vertical cut for Shorts/Reels.
