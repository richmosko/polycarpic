# POLY-110 red table: row -> planted fault -> result

Filled at the gate. Rows are shown red on the build by planting the named fault, with the fault's firing asserted.

## Correction to the first red run (against 0043, origin d16e2177)
Two harness faults meant that run's reds for some files were not shown for the right reason:
- `tests/db/helpers/web-api.ts` had the export route on a comment line, so it was never registered. Every "no route 404" in export-head, export-route, export-page and export-recheck-route (about 28 tests) failed for that, not because the build lacked the route.
- Two SQL strings in export-write-seq.test.ts concatenated `tgenabled` ("char") without `::text` and errored before asserting.
Fixed in 5d91b08a. Those files are re-proved red against 0043 with the route registered, in my slot, before they run on the build (result recorded below).

| Row | Planted fault | Result |
|---|---|---|
| (to fill) | | |
