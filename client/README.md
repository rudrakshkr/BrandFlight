# BrandFlight client

Use the [root setup guide](../README.md#getting-started) for the API, database and environment variables. The client needs Node 24 and npm. The Vite dev server starts with `npm run dev`. The production build uses the environment available at build time.

## Code map

| Module | Responsibility |
| --- | --- |
| main.tsx | Browser router and the public passport screen |
| App.tsx | Restore the signed-in session, check API availability, choose role-specific navigation, load screens on demand and open the mobile drawer |
| ui | Login, native dialogs, focus management and the plane illustration |
| studio/Studio.tsx | Own one draft across the Copy and Artwork tabs, execute audits, guard navigation and submit saves |
| studio/draft.ts | Convert a stored record to editable fields and serialize a save |
| studio/ArtworkEditor.tsx | Validate local selections, dispose of preview URLs and collect permission |
| studio/Report.tsx | Explain results, locate text in the editor, apply a unique suggestion and request an exception |
| lib/api.ts | Attach the bearer token, handle JSON and multipart bodies, limit request time and handle expired sessions |
| types/campaign.ts | Shared tags and campaign types |
| SavedSubmissionsPanel.tsx | Search, edit metadata, discuss drafts and send work to review |
| ReviewQueuePanel.tsx | Review outcomes, comments, revision comparison, exceptions and decisions |
| ApprovedCampaignsPanel.tsx | Shared read-only campaign copy, approval records and discussion |
| ManagerDashboard.tsx and RulebookPanel.tsx | Review workload, override patterns and editable brand configuration |
| index.css and styles | Global layout and tokens, sign-in, editor, campaign panels, manager tools and public verification |

## Trace one save

1. A creator runs the copy audit. Express checks the rules and sends masked text to the semantic provider. It returns findings and a receipt ID.
2. Editing the copy clears the copy result. Changing alt text clears the artwork result and keeps the uploaded image. Opening a saved draft resets image consent.
3. Saving sends the title, copy, tags, asset references and current receipt IDs. The first tag records the channel. The server checks the receipts and stores trusted results.
4. Existing drafts include the last observed update timestamp. A conflicting edit returns HTTP 409. Copy any unsaved text, reopen the latest version and reconcile the edits.
5. A reviewer can return the draft or approve it. The API checks receipts and approval criteria again. Approval and the release record are committed together.

## Local checks

- `npm run lint` runs ESLint.
- `npm test` covers contrast utilities and draft serialization.
- `npm run build` type-checks the client and generates a deployable bundle.
- Set `VITE_BRAND_ID` to override the seeded profile ID. Examples belong to the PahariKnits demo profile.
- Animation timing respects the operating system’s reduced motion setting. Inter and Manrope are bundled locally.
