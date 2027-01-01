# California map freshness

The map opens from the installed edition. The **Data freshness** button shows each source, the data vintage or reporting period, when the check ran, and the evidence behind its result. Unavailable checks and unverifiable sources never certify installed data.

## File copies on Windows

Use Python 3.11 or newer. Run **Start checks.pyw** inside the installed map's `mapfresh` folder once per Windows session. Then open or reload `index.html`. Each load requests a background pass. A reload during a pass queues a successor. Simultaneous requests can share a queued check. Checks may take several minutes and download substantial data.

The helper creates a random loopback port and key in the ignored file `mapfresh/local.js` and adds a local loader to that copy of `index.html`. Keep these settings private. Use a separate clean checkout for publication. The helper accepts only authenticated check and status requests from a local file page. It cannot accept source URLs, file paths or uploaded content. With no local configuration or a stopped helper, the map remains usable and reports that checks are unavailable.

## Static hosting

Run `python -B mapfresh/helper.py --publish-manifest` on a Windows refresh host in a separate, clean checkout. Publish the checked map and its generated `mapfresh/status.json` together. Retain existing immutable version objects for tabs opened before the update. Serve HTML and manifests with revalidation. Each web open requests the same-origin manifest without using the browser cache. Static hosting does not invoke the Windows process. The shipped manifest is unverified until a runner completes a check. Missing, mismatched, incomplete, future-dated or over-24-hour-old checks cannot give a fresh result.

## Verification and limits

- `sources.js` lists spatial queries, ordered ID and content digests, source file hashes, collection dates, WellSTAR catalog entries and individual historical members. `installed.json` pins the installed data files. The helper verifies installed hashes before reconciling sources. An ArcGIS check confirms the ordered ID census, reads the selected attributes and geometry twice and compares both digests. Neither a record count nor a timestamp is sufficient.
- **FRESH** means the source projection or source-file digest matched. **UPDATED** means a verified replacement was committed. **STALE** marks a changed or failed validation. **UNAVAILABLE** indicates a missing check or unreachable service. **UNVERIFIABLE** warns that the source has no comparable edition. An archive's headers cannot verify a member digest. Catalog-only files, live lookups, streamed tiles, the dashboard crosswalk and native jurisdiction geometry require separate review.
- Raw downloads and candidate layers use a checked physical C: directory under `%LOCALAPPDATA%\CaliforniaPublic`. The helper rejects redirected staging paths. It reopens complete candidate output and verifies the final immutable objects before atomically replacing the version manifest in `index.html`. Open tabs keep their original routes. Reload to use the new edition.
- Facility changes must preserve the identity join and counts across tanks, pits and settings. The independent MLRS layers for mining claims, rights of way, mineral materials, non-energy leasables, acquisitions, land authorizations, plans and notices permit attribute updates with the same membership, serial order and geometry. Geometry or membership changes require a rebuild. Other dependent layers, including wells, monthly histories, case evidence and agreements, stay on the installed edition when their sources change. Rebuild and verify the complete dependent set before publishing a replacement.

The eight MLRS inventory checks use all fields and full geometry for every California disposition. The four independently refreshable inventory layers (rights of way, mineral materials, non-energy leasables and land authorizations) join their display attributes to the pinned shapes by serial. A verified update can change display fields such as the MLRS party. A change in disposition, product, serial, membership or geometry requires the inventory, serial index and coverage tables to be rebuilt together. The files linked from Sources describe the dated release. They remain available when the helper updates display attributes.

The section display index is a lossless cache of `data/section.js`. A PLSS rebuild must regenerate `data/section-index.js` and verify all section labels, coordinates and survey duplicates before updating the manifest. Neither file participates in independent attribute swaps.
