# What the station chord misses

In the first leg of [fold.json](examples/fold.json), both endpoints have zero vertical displacement. At MD 50 m the curved hole reaches 5.216876 m down. A horizontal layer spanning 4.4–5.0 m therefore cuts the leg twice. The second face touches the turning point after a +0.216876 m translation. A polyline can miss a contact between vertices even if every vertex lies on the correct path.

[Seequent's drilling guide](https://help.seequent.com/Geo/2025.3/en-GB/Content/drilling/import-drilling.htm) describes desurveying options including spherical arcs and balanced tangents. [wellpathpy](https://wellpathpy.readthedocs.io/en/latest/api.html) documents the survey convention. The practical question here is how changing the layer position changes the logged MD intervals of a given model. The experiments isolate geometry and make no product ranking or claim about user performance.

## Model

Use metres in local East, North, Down coordinates with the first station at the origin. For inclination i and heading a the tangent is (sin i sin a, sin i cos a, cos i). For dip d and dip direction b use n = (−sin d sin b, −sin d cos b, cos d). The signed projection y is n dotted with position. With midplane offset o, half-thickness h and translation s, a point is inside exactly when |y − o − s| ≤ h.

**Trajectory.** Each leg follows the shorter constant-rate rotation between unit tangents A and B over its measured length. The half-angle is atan2(‖B−A‖, ‖A+B‖). The normalized sum and difference give the tangent and its rotation direction at mid-leg. For rotation rate ω and local distance x, integrate to get displacement x sinc(ωx/2) T(x/2), where T is the local tangent and sinc(z) = sin(z)/z with limit 1. This includes straight legs. Reject bends above 150° to stay clear of the ambiguous opposite-direction limit.

**Intervals.** The derivative of y is a sinusoid over less than half a turn. Unless identically zero it can reverse sign at most once inside a leg. Split on a sign change and invert each face on each monotone piece by bisection (at most 60 iterations). Merge adjacent closed intervals in MD order, retaining point touches and coincident sections. Candidate shifts are face coincidences at stations or turning points plus the two shift limits. Some leave the component count unchanged. Clipping is linear in survey size at this iteration cap. Sorting events costs O(n log n) and storage is linear. Display sampling never determines the intersections.

**Shared uncertainty.** For |s| ≤ u, the possible and certain half-widths are h+u and h−u. Negative width gives the empty set. For a uniform shift, let D=y−o. Inclusion probability is the overlap length of [D−h,D+h] and [−u,u] divided by 2u. Integrating this probability along MD gives expected total length by linearity, even though every depth shares the same shift. With u=0 use nominal length.

Split again at D = ±h ±u. On each piece the probability is affine in D, so it suffices to evaluate it at the mean D. Over a symmetric subarc of half-length L about m, integrate the tangent about m. Its odd displacement term cancels, leaving mean projection y(m) + L C (1−sinc z)/z, where C is the normal component of the tangent's rotation direction at m and z=ωL. A series through fifth order avoids cancellation near zero.

**Interface.** In core.mjs, solve(job) returns the job, stations [MD,E,N,Down,y], nominal, possible, certain, mean and critical. Each band holds intervals as endpoint pairs and total length. For interactive work, retain build(job) and call sample(path,md) or clip(path,shift). formats.mjs and cli.mjs handle file conventions. app.mjs renders the section, event choices and point readout. The editor accepts station rows, with separate fields for the layer.

## Survey example

Twining, B.V., Hodges, M.K.V., Schusler, Kyle, and Mudge, Christopher (2017). *Drilling, construction, geophysical log data, and lithologic log for boreholes USGS 142 and 142A, Idaho National Laboratory, Idaho.* USGS Data Series 1058, [Table 3, p. 16](https://pubs.usgs.gov/ds/1058/ds1058.pdf#page=24), [DOI](https://doi.org/10.3133/ds1058).

The [local example](examples/usgs142a.json) uses numerical observations transcribed from indexed table text. Direct PDF retrieval returned HTTP 403, so there was no second visual transcription check. Treat CD as measured depth, subtract 100 ft and multiply by 0.3048. Use SANG and SANGB for station inclination and heading, distinct from the bearing of cumulative displacement.

| CD (ft) | SANG (°) | SANGB (°) |
|---:|---:|---:|
|100|0.9|85.6|
|200|0.6|116.5|
|300|0.7|93.8|
|400|0.9|110.9|
|500|0.9|110.8|

Subtracting published rounded endpoint positions gives (5.4, −1.3, 399.96) ft in local E, N, Down. The reconstructed path gives (5.140799, −1.327194, 399.963431) ft. The east difference is about −7.9 cm. Rounded angles, station spacing and interpolation choices limit the comparison. It cannot establish which trajectory is closer to the physical hole.

For a hypothetical 89° east-dipping layer with o=0.35 m, thickness 0.12 m and u=0.04 m, the [computed result](evidence/usgs142a.json) has 22.795 m nominal, 39.178 m possible, 7.510 m certain and 22.974 m mean length. No measured geological contact is implied.

## Checks and counterexamples

- 30 Node tests include closed forms, validation, CLI replay and damaged output. Run `node cli.mjs verify examples/fold.json evidence/damaged.json` to see a deliberate failure. Matching bytes alone would miss a shared solver error.
- [Independent Python check](reference.py) uses a ratio factor for station displacements, a tangent half-angle substitution with quadratic roots, then split 12-point Gauss–Legendre integration. Require equal component counts and errors within 0.00001 m on regular inputs. Seed 129295 gave [608 cases](evidence/reference.txt), including 151 nominal misses and 230 with multiple components. Maximum endpoint discrepancy was 3.16e−11 m and mean length discrepancy 1.01e−11 m. All 13 injected corruptions were caught. This checks the same physical assumptions with different arithmetic.
- Review found a 1e−9 m snap could include a full 10 km instead of a collar touch. A shallow crest on a 9,461 m leg also collapsed to a point. Both regressions are in test.mjs. The implementation now reduces angles in integer microdegrees before conversion, treats endpoint derivatives within 1e−15 as zero and uses 2e−11 m for face snapping and interval merging. These are numerical conventions. Near-parallel paths, grazing contacts and gaps near tolerance can still change topology or amplify tiny errors into large MD shifts. No uniform accuracy bound is claimed.
- [Chromium checks](evidence/browser.txt) exercise the project subpath, downloads, independent geometry, shift and depth controls, English and Chinese, invalid edits, reload, failed and delayed examples, 501 stations, keyboard and console at 320, 390, 768 and 1366 px widths. [Twelve axe scans](evidence/axe.txt) found zero violations under the selected WCAG 2/2.1 A and AA tags. Computed contrast checks on unresolved nodes gave a minimum 6.29. Physical devices, screen readers and other browser engines remain untested.

## Paired benchmark

[Measured results and seven examples](evidence/benchmark.json) come from benchmark.mjs on Linux x86-64, AMD EPYC 9V74, Node 24.22.3. Xorshift32 seed 1129464398. One JS thread, no timeout, 25 warmups, 120 jobs in each of five groups, each method order repeated five times per group. All rebuild the same path. Chords interpolate in MD using one or ten chords per leg. Balanced tangent uses the arithmetic mean of endpoint tangents for each station increment and joins the resulting positions linearly. Timings exclude checking. The arc solver also computes bands, events and the mean, while baselines return only nominal intervals.

| Method | Complete misses | Wrong component count | Mean symmetric difference (m) | p50 / p95 (ms) |
|---|---:|---:|---:|---:|
|Station chords|240|240|5.413|0.0165 / 0.0783|
|10 chords per leg|120|120|0.716|0.0312 / 0.1996|
|Balanced tangent|240|241|5.495|0.0160 / 0.0789|
|Continuous reference|—|—|—|0.0461 / 0.2874|

The difference counts MD included by only one of the two methods, averaged over all 600 jobs. Point contacts have zero length, hence the separate component check. The arc model intersects in 444 jobs. The 120 return and 120 near-crest cases deliberately hide both crossings from station chords. The latter also hide them from the denser baseline. Closed-form roots check these constructed cases. **No method completely missed a hit on the other 360 jobs.** All tie within tolerance on straight legs. On gentle legs, ten chords lower mean difference from 0.139 m to 0.00128 m. The arc solver takes longer. These counts describe a synthetic stress mix, with no inference about field frequency.

A 10 km alternating 501-station survey produced 500 nominal intervals in 16.716 ms. Peak RSS for the entire benchmark process was 51,188 KiB. The script fails at 3 s for that solve or 384 MiB peak. Timings vary on rerun.

## Rights and scope

MIT covers the original code and synthetic examples. The USGS numerical excerpt is public-domain factual data. No report graphics or third-party application code are bundled. No endorsement is implied. Runtime uses standard browser or Node facilities. Optional checks use Playwright (Apache-2.0), greenlet (MIT and PSF terms), pyee (MIT), typing_extensions (PSF) and axe-core (MPL-2.0). See runtime.lock, requirements.txt and qa/package-lock.json. No survey error distribution, field calibration or drilling guidance is provided.
