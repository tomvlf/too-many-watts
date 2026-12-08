# Activity detail redesign — ASCII wireframes

Supporting artifact for `README.md`. Desktop (wide) and mobile stack notes per
option. `--` marks a region that is omitted entirely when its data is unavailable.

## 1. Strava-style hero and map-first layout

```
+------------------------------------------------------------------+
| <- Back to calendar                                               |
| (icon) Morning Threshold Ride                                     |
| Tuesday, December 8, 2026 · Ride · Intervals.icu                  |
|                                                                   |
| +---------------------------+  +--------------------------------+ |
| |                           |  | 1:24:10   42.3 km   780 m      | |
| |        ROUTE / MAP         |  | avg power   avg HR    load    | |
| |   (start) o     o (finish) |  |  214 W      148 bpm   96      | |
| |                           |  |                                | |
| +---------------------------+  +--------------------------------+ |
+------------------------------------------------------------------+
```
Mobile: hero, then stat grid, then map.

## 2. Strava-style splits and laps

```
+------------------------------------------------------------------+
| Splits                                                     8 km   |
| km 1   14:32 /km   196 W   141 bpm   +12 m                . . .   |
| km 2   16:02 /km   188 W   145 bpm   -4 m                        |
| km 3   13:58 /km   231 W   156 bpm   +38 m   <-- best split       |
| ...   [show all 42 splits]                                       |
+------------------------------------------------------------------+
```
Trainer rides without GPS: 5-minute time splits, no pace/elevation columns.

## 3. Local segment matches on the activity

```
+------------------------------------------------------------------+
| Segments on this ride                                             |
| o Hill Road Climb      4:12   287 W   best effort on this device  |
| o River Sprint         1:48   331 W   2nd of 5 recorded efforts  |
| ...                                                               |
| No segments matched this ride yet — save this route as one.      |
+------------------------------------------------------------------+
```

## 4. Interactive multi-series analysis chart

```
+------------------------------------------------------------------+
| Analysis          cursor: 31:05                                   |
| power W  |        |   FTP 245 ----.------      412 W              |
|          |   /\   |              /\             152 bpm          |
| HR bpm   |__/  \__/____  __ __ __/  \                                |
| cadence  |  88   91   92   90    87  rpm                         |
|          0:00    0:20    0:40    1:04    1:24                    |
| full-resolution streams held in this session        [CSV]         |
+------------------------------------------------------------------+
```
Pointer/touch moves the shared vertical crosshair across all lanes.

## 5. SYSTM/Sufferfest-style rider report

```
+------------------------------------------------------------------+
| Ride report                                                      |
| best 5 s    812 W   |/////////////////////////////                |
| best 1 min  421 W   |/////////////////                             |
| best 5 min  296 W   |///////////                                  |
| best 20 min 251 W   |/////////     FTP 245 W -----                |
|                                                                   |
| intensity 84%   variability 1.08   W' used 9.8 kJ   >FTP 4.2 kJ    |
+------------------------------------------------------------------+
```
Activities with summary only: best-effort bars fall back to history; chips without
Intervals details are omitted.

## 6. Zwift-style Ride Report tabs

```
+------------------------------------------------------------------+
| Morning Threshold Ride            Tuesday, December 8, 2026      |
| [ Summary ] [ Analysis ] [ Route & segments ] [ Files ]           |
+------------------------------------------------------------------+
| (active tab content)                                              |
| Summary:    hero stats, ride report card, verdict, zones          |
| Analysis:   multi-series chart, splits, similar efforts           |
| Route:      map, segment matches, segment creator                 |
| Files:      FIT / CSV / Intervals upload / delete                  |
+------------------------------------------------------------------+
```
No-JS or print: one long article with all sections in order.

## 7. Zwift-style local achievements

```
+------------------------------------------------------------------|
| Longest ride so far this year · 42.3 km (was 38.1 km)             |
| New best 5-minute power · 296 W (was 288 W)                       |
+------------------------------------------------------------------+
```
At most three chips, each naming its comparison basis.

## 8. Intervals.icu-style load impact card

```
+------------------------------------------------------------------+
| Training impact                                                  |
| power load 96   fitness 62 -> 63   fatigue 118 -> 129             |
| form today -12 -> -8 tomorrow (modelled, power based)             |
| Fatigue rises after this ride; an easy session fits tomorrow.     |
| Modelled from coaching history; device-only rides are excluded.    |
+------------------------------------------------------------------+
```

## 9. Zone distribution histograms

```
+------------------------------------------------------------------+
| Power zones                        Heart-rate zones               |
| Z1 22% |####                                                       |
| Z2 41% |###########                                                |
| Z3 18% |#####          Z1 8% |##                                   |
| Z4 13% |####           Z2 31% |########                            |
| Z5  6% |##             Z3 44% |############                        |
| Z6  0%                 Z4 17% |#####                               |
| (zones with no time are omitted, not zeroed)                      |
+------------------------------------------------------------------+
```

## 10. Plain-language ride verdict

```
+------------------------------------------------------------------+
| (icon) Morning Threshold Ride                                     |
| Tuesday, December 8, 2026 · Ride · Intervals.icu                  |
| Threshold session: 18 min above 95% of FTP, HR drift 3.1%.        |
| Expect elevated fatigue; keep tomorrow easy.                      |
+------------------------------------------------------------------+
```
The verdict line is generated by one pure, tested helper; raw metrics stay on the
page below it.
