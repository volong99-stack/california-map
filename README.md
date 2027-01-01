# California Map

The map opens at the California extent. Open Layers in the sidebar and turn on Wells to search for a well or display saved picks. Expand the status, type and direction groups to narrow the list. Turn on the individual BLM case layers to search their records. A record without geometry can still be inspected and exported from its list.

WellSTAR locations are surface points. Directional flags do not provide bearings or bottom holes. Annotations, manual paths, filters and picks belong to this browser. Export your local work before clearing browser storage. CHECK labels identify missing source coverage or unresolved evidence. Reporting pools have no modeled formation surfaces in this release.

Download and extract the repository, then open **index.html** in current Chrome or Edge. Keep all files together. Esri street and satellite tiles need an internet connection. The packaged map and analysis work offline. External records and background source checks use the network.

Open **Data freshness** for the source vintage, check time and evidence. On each web open, the map reads the latest published check and activates verified replacements together. A downloaded copy shows the check saved with the release. For live checks on Windows, start **mapfresh/Start checks.pyw** once per session. Missing or expired evidence leaves a warning and the installed data in place. See [freshness setup and update limits](mapfresh/README.md).

**Idle wells** ranks 17,430 wells. Another 6,612 meet the same four-month zero threshold but belong to injection or disposal classes. Use **View excluded wells** to inspect and export them separately. The [class breakdown](sources.html#idle) explains the treatment of cyclic steam and other dual-reporting wells.

The December 31, 2026 oil and gas snapshot contains 242,689 WellSTAR APIs, 516 field polygons and 439 authorized federal cases. The WellSTAR screening extracts start in January 2020. The common screening month is August 2026. Reporting after that date is incomplete. CHECK means evidence or review is still needed. No state or private mineral lease layer is supplied.

The [January 1 MLRS inventory](sources.html#mlrs) includes all 38,127 records from eight California feeds. Turn on a layer, select dispositions and use the layer list or case search. The map displays 37,155 polygons. The [972 unlocated records](coverage/mlrs-without-polygons.csv) remain searchable and exportable with a CHECK for location. Use both layer and exact serial to identify a record. The gas storage serial CACA105470039 occurs in two feeds.

Only the original 439 Authorized cases have a holding screen. **No producing** uses those records. **Open BLM SRP** opens Report 122 for the 439 screened serials and 67 indexed geothermal leases. Other records retain public MLRS links. Register labels, ONRR associations and spatial overlaps alone cannot establish production.

The eight GeoJSON collections in `data/` pair with `coverage/mlrs-unlocated.json`. The [serial index](coverage/mlrs-serial-index.json) points to their zero-based feature positions. The file-compatible unlocated script and compressed California display attributes are views of those same records. The earlier agreement register in `data/screen/` preserves the 59 screened agreements’ enrichment. The five previous generalized display files in `data/previous/` are retained for provenance and never loaded or added to the counts.

**State agreements (CSLC)** is a separate, partial register of 24 instruments, including historical records. Four have published footprints. Search **Lease & agreement search** for a record such as PRC 190 to inspect one without a polygon. No California spacing units were identified in this pull.

Open **Monthly records** or select a well and use its reporting prefix. Search the 12-digit API as text to retain every suffix. Filter by series, source, reporting month or field/area/pool, inspect the original rows and export a CSV. The 2023 UCSB mirror supplies raw DOC production and injection from January 1977 through December 2019. Pre-1977 is request-only and was not downloaded. The WellSTAR files cover January 2020 through October 2026 for production and September 2026 for injection. Check times, source vintages and reporting months are separate in the [source ledger](archive/sources.csv).

The independent API change table never transfers rows or coordinates. Prefix candidates need verification. Unlocated keys have their own search filters. The historical records do not alter recent well summaries, grid shading, decline fits or case credit. The state SQL backups for 2018 and 2019 were compared separately and contribute zero additional rows. Keep the **archive** folder beside index.html.

See [sources and methods](sources.html), the [Lea/Eddy data pull references](Lea-Eddy-Public-Data-Pull-References.pdf), [county reconciliation](counts-by-county.csv) and [federal screening](federal-cases.csv). The map is derived from the [public Lea-Eddy code](https://github.com/volong99-stack/lea-eddy-map/tree/104d65da278ca6dd815c8e2a0606bc718bb0d8a6). Vendor licenses are included in vendor/.
