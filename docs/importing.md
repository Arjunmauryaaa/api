# Importing APIs

Bring what your team already has, and Pulseboard turns it into monitors. You don't need any technical knowledge.
Open **Monitors → Import APIs**. You can also reach it from the empty states, onboarding or Ctrl+K.

## What you can bring

| You have… | How to get it |
|---|---|
| A Postman collection (v2.0 / v2.1) | In Postman: ••• on the collection → Export. You can add the environment file too, for the values. |
| API docs (OpenAPI 3.0/3.1, Swagger 2.0) | Upload the `.json` / `.yaml` file, or paste its link (it often ends in `openapi.json`). |
| An Insomnia export (v4) | Application → Preferences → Data → Export. |
| A browser recording (HAR) | Open DevTools → Network, then right-click → "Save all as HAR". Pictures, scripts and cookies are ignored. |
| cURL commands | Paste one or many. Links pasted next to them are picked up too. |
| A spreadsheet (CSV) | Give it columns such as Name, URL, Method and Expected status. The header row is optional. |
| A list of links | Paste text from any document. Lines like `POST https://…` keep their method. |

The limits are 5 MB per file and 500 endpoints per import. Import a large API one folder or tag at a time.

## The five steps

1. **Bring your APIs**: upload, paste or link. The format is detected automatically.
2. **Choose endpoints**: tick the ones to monitor. Your plan's remaining capacity is shown here.
3. **Connect**: pick the client and project, and the website address (for example, production or staging). Fill in any values. Then, for each sign-in method, either enter it or choose **Ask a developer**.
4. **Checks**: pick **Basic**, **Recommended** or **Strict**. You can also press **Test with real requests**, which calls each endpoint once and suggests checks in plain English (for example, "Responds within 900 ms").
5. **Review & create**.

If an import is bigger than your plan allows, you can upgrade, or create the first N monitors now.

## Values that are set while running (request chaining)

Real collections often set values at runtime. For example, **Login** saves `token`, and **Create Group** saves `group_id` from its response. Pulseboard reads these test scripts: `pm.environment.set`, `pm.collectionVariables.set`, `postman.setEnvironmentVariable`, and the Insomnia response tags. It never asks you for these values.

- **Run collection** (on the "Test & checks" step) sends each request once, in the right order, and passes the values along, just like Postman's runner. Reads run straight away. Anything that creates, changes or deletes data asks first, and deleting is off by default.
- **Sign-in tokens never expire.** Monitors that need a token run the sign-in request before every check and use the fresh token for that check only. The token is never stored.
- **IDs** captured during the run, such as a new group's ID, are kept as fixed values.
- **Unknown values never block the import.** Those endpoints are created paused under **Needs details**. Anyone can finish them later from **Monitors → Complete setup**, or ask a developer.

## When you don't have the password or key

Choose **Ask a developer**. The monitors are created **paused**, show a **Needs credentials** badge, and are never run. Pulseboard then emails an admin teammate a link to **Monitors → Add credentials**. They paste the token or key once, and every waiting monitor starts.

## Security

- Passwords, tokens and keys found in files are encrypted as soon as they are read. They are never shown again, never sent back to the browser, and never included in emails.
- Import sessions expire after 2 hours and are then deleted.
- YAML is read in safe mode. Only references inside the file are followed; links to other files are never fetched.
- Links and endpoints go through the same private-network protection as normal monitors. Blocked addresses are skipped, with a reason.
- Only admins and owners can import or add credentials.
