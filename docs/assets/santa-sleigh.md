# Santa Claus sleigh

Asset: `core/assets/photo/santa-sleigh.webp`.

From sunset on December 24 until sunrise on December 25 (when the gifts appear
beneath the Christmas tree), when it is not snowing and time runs at normal
speed, Santa Claus's sleigh pulled by four reindeer crosses the sky above the
Odle peaks every couple of minutes: a 55-second crossing starting 20 seconds
into each 120-second cycle of the scene's animation clock, like the other
flights. That clock runs 1.25 times faster than real time and slows down when
frames drop, so a cycle lasts about 96 real seconds at a smooth frame rate. The
window is `isSantaSeason` (`santaEve` and `santaLastMorning` in
`core/assets/photo-seasons.js`, with the local sunset and sunrise hours); the
sound button follows it too.

Each crossing enters from beyond the left edge and is decided once, as it
starts (`santaPass`): if Santa is free then (his hours, no snow, the sprite
loaded) he flies it to the end, otherwise he waits for the next one. So he
never pops up in the middle of the sky when the sunset arrives, a snowfall
ends or time returns to normal speed during a crossing; sped-up time also
drops the crossing in progress. A crossing already begun is finished even if
sunrise comes meanwhile, and snow that starts during it fades him out with
the falling flakes instead of making him vanish. Only the `flightPreview=santa`
route starts mid-sky on purpose.

The course is almost level and low, partly across the peaks: a shallow bow (`arcY`,
about 40 units from edge to middle) lifts it a little in the middle, with only a
slight bob from the gallop. Santa is never clipped to the sky: where the course
crosses the mountains he flies in front of them, and since sun, moon, stars,
planets and clouds are all drawn before him, he always stays in the foreground.
His exploration card works over the mountains too.

The sleigh takes the scene's dusk and moonlit tint, carries a warm flickering
oil lantern at the rear of the sleigh and, at dusk and night, trails
stardust behind the runners and under the hooves (`SANTA_HOOVES`), so the
reindeer run on it rather than hang in the empty sky. Its exploration card
(`Babbo Natale` / `Santa Claus`) invites a click, and adds a hint to turn the
sounds on while they are off. Flights are disabled during static macOS wallpaper
captures.

## Click

Clicking or tapping Santa (or pressing his exploration button) calls
`greetSanta`: he always raises and rings his bell for 2.2 seconds in a shower of
golden sparks, even with the sounds off. With the sounds on, the bell and his
"Ho! Ho! Ho!" start at once: the clips are downloaded while he flies and decoded
as soon as an audio context exists, and the click schedules them even while the
context is still resuming. Reduced motion holds the bell up, still, without
sparks.

The asset is requested only while it can appear (or when previewed with
`?flightPreview=santa`), so the rest of the year it costs no download.

Code: `loadSanta` and `drawSanta` in `core/assets/photo-visitors.js`.
Tests: `core/tests/photo-visitors.test.cjs`.

## Sprite sheet layout

`core/assets/photo/santa-sleigh.webp` is a 768 × 1540 RGBA WebP (5 rows of
768 × 308, lossless alpha):

- **Rows 0–3**: Four aligned phases of the four reindeer galloping across the
  sky (tucked suspension, rear-pair leap, mid-stride, lead-pair leap), with the
  sleigh and Santa holding the reins and lowered bell locked to identical pixel
  positions.
- **Row 4**: Two side-by-side sleigh halves (`width = 308 px`, matching the
  clean rein gap at `x = 308 / 768`): Santa's right arm raised swinging his
  brass handbell back-left (`x: 0..308`) and forward-right (`x: 308..616`).

At run time the reindeer gallop continuously (~6.2 frames/s) while Santa
occasionally raises and shakes his brass bell (for 2.2 s every 7 s) with a
subtle golden chime shimmer. Reduced motion holds the mid-stride pose with the
bell lowered and hides the stardust trail.

## Sound effects

On the interactive site (never in the screen saver or wallpapers), `SantaAudio`
in `core/assets/photo-visitors.js` starts muted by default and creates its
`AudioContext` lazily only when enabled via the seasonal toolbar toggle
(`#control-sound`, visible on Christmas Eve night or with `?flightPreview=santa`,
persisted in `localStorage`). When muted or when the tab is hidden, the
`AudioContext` is suspended; stereo panning transitions smoothly via
`setTargetAtTime`:

- **Sleigh bells** (`core/assets/audio/santa-bells.m4a`, 38 KB AAC): real
  sleigh-bell shakes adapted from `File:Sleigh_bells.wav` by The Midnite Wolf
  (Wikimedia Commons, CC0 1.0 Public Domain), synchronized with each bell-ringing
  burst and panned live across the stereo field as the sleigh crosses the sky.
- **"Ho! Ho! Ho!"** (`core/assets/audio/santa-hohoho.m4a`, 23 KB AAC): real
  Santa Claus laugh adapted from `SantaClaus_HoHoHo.wav` by Bollenator
  (Freesound #325180, CC0 1.0 Public Domain) with subtle alpine-sky reverb,
  played twice during each crossing and when clicking or tapping Santa.

Reduced motion and hidden tabs silence all sound effects.

## Preview routes

- `/?previewTime=2026-12-24T21:00:00Z&flightPreview=santa`: winter night with
  the lit Christmas tree, glowing hut windows, and Santa crossing above the
  Odle peaks.
- `/?previewTime=2026-12-24T15:40:00Z&flightPreview=santa`: clear winter twilight.
- `/?previewTime=2026-12-24T21:00:00Z`: the real Christmas Eve timetable (first
  crossing 20 seconds after the page opens).
