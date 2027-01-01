# California map refresh

The map opens from its stored edition. On Windows, open **Open California Map.pyw** with Python 3.11 or later. The launcher prepares the local key and loopback port, starts the authenticated checker and opens the map. A normal open or reload requests an incremental pass in the background. Existing map data is available during that pass. Simultaneous checks are serialized. An unconfigured file URL is offline and shows the dated receipt.

The **Data freshness** panel distinguishes a verified partition, a changed set of records, a stale reference and an unverifiable source. Receipts expire after 24 hours. A signed-in service, a document or a catalog listing is never treated as a verified database export.

## Operator commands

Run these from the map folder with Python 3.11 or later.

- `python -B mapfresh/helper.py --full` performs one full reconciliation. It has no schedule.
- `python -B mapfresh/helper.py --pull-history` prints private source events as JSON lines. The event path locates the request, HTTP attempts, receipt and comparison or outcome. Keep this output private.
- `python -B mapfresh/helper.py --configure` prepares a private Windows copy. Keep local.js and its configured index private.
- `python -B mapfresh/helper.py --publish-manifest` prepares an incremental hosted edition in a clean checkout. It does not deploy a site. The hosting operator must serve the whole verified checkout atomically. Retain immutable versions for open pages. A static web page reads the matching same-origin status and cannot run the native job itself. The hosted job uses the same commit boundary as the local helper.

## What each mode checks

A normal pass compares a two-read ArcGIS projection for the five state point feeds. The census includes each business key and geometry. Wells include the agency status, type label, direction, spud date and GIS source. Issued notices include the API, status and determination date. Facility projections include the facility keys, IDs, status and lease. The runner queries full records only for new or changed groups, then verifies those keys against the projection. Changes to old records are eligible regardless of their dates. This is a statewide **field projection**, not a server-side edit cursor. Attributes outside the projection need full reconciliation. Counts alone cannot certify a source.

The 21 WellSTAR annual partitions have strong response ETags and byte lengths pinned to verified bodies. The checker requests their headers and transfers a changed partition in full. A weak or absent validator cannot establish a match. The current registry covers 2020 through 2026. New publication years need a verified registry entry. The screening month remains August 2026. Later filings stay available without extending the reviewed screening period.

Full mode reads all registered agency data sources, including the common stack. It takes an ordered ID census and a separate count, validates each ArcGIS page, repeats the census and complete read, and verifies the staged bytes. It checks table contents by SHA-256. It does not fetch meeting documents, web pages, streamed basemaps or archival mirrors. Federal, boundary and third-party reference layers remain at their reviewed editions. Changed reference checks show STALE. A failed requested input aborts the candidate.

## Identity and dependencies

- The facility key is **Kind + FacilityKey + FacilityID**. Repeated associations are a multiset. Exact non-locator matches are paired first. An ambiguous repeated correction cannot overwrite another lease. Stable map IDs remain independent of ArcGIS row numbers. Agency links query the business fields. Changes to row order and transient locators alone never advance the database.
- Surfaces use the eight digits after the California prefix. Issued notices use the full NoticePermitNumber including any suffix. The latest approved determination is derived from the merged notices. Missing upstream keys are retained. Missing fields cannot erase a known value. The database WellTypeLabel is kept verbatim. Only explicit non-directional records qualify for a survey assignment. No missing endpoint establishes a direction.
- Monthly series retain the twelve-digit reporting API, field, area, pool, month and stream. Exact duplicate filings cancel with multiplicity. A conflicting ambiguous group aborts the update. Only changed annual partitions and affected API summaries are rebuilt. The public roster projections contain the reporting identifiers, pool label and annual operator required for that join. The 1977–2019 archive is kept separately with its original labels, rows and unresolved keys.
- The runner rebuilds affected monthly shards, approved dates, well parts, member indexes, county counts, dual-role eligibility, area series and both unfiltered and filtered grid totals. Updated fit inputs are evaluated by the same DCA function before rankings consume them. The 439 reviewed case joins are reconstructed by API. No administrative point, status or nearby polygon confers a new lease credit. The federal adjudication files are frozen.
- **Record history** on state point cards shows field-level versions, the source and request evidence. The pinned revisions object retains prior and current values. The separate private ledger also records unchanged, rejected and incomplete pulls.

## Atomicity and private storage

Downloads are confined to the checked physical C: volume under `%LOCALAPPDATA%\CaliforniaPublic\<checkout hash>\pulls`. Each source request has its own event folder. It retains the source URL, scope, UTC times, status, counts, available vintage, response hashes, body byte counts and retry details. Exact original response bodies, including compressed ArcGIS responses, are stored by SHA-256 under `objects\<first two hex digits>\<digest>`. Identical bytes can share an object. New requests never replace receipts. A failed or interrupted event is evidence only. A successful transfer alone does not signify an accepted update. Check the enclosing outcome for the transaction decision.

The installed file manifest and any active routes are checked before conversion and again before the atomic index switch. New objects are read back first. The index selects eager scripts and all lazy routes together. A failed switch removes only the unpublished objects from that attempt. An unchanged pass leaves the edition, timestamps and public receipt untouched. Only the private log advances. The helper reloads a verified changed edition when the page has no open dialog or session overlay. Otherwise it leaves that session available until reload. The browser never executes a script supplied by a status response.

Never distribute private pull folders, a configured index or local.js with the public release.
