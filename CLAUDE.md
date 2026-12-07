# Chord Lab — notes for Claude

Diego owns this project. He's a guitarist and bassist, not a programmer, and doesn't use Git or GitHub himself.
Explain changes in plain words, never ask him to run commands, and push the changes yourself.

## What it is
- `index.html` — Alt-Tuning Chord Lab. Tap frets to name chords in any tuning; "How do I play…" turns a chord name into
  shapes; strum or arpeggio playback with a Karplus-Strong plucked-string synth; 6-, 7- and 12-string guitar and 4- and 5-string bass;
  named saved tunings and voicings (stored in the browser's localStorage under the key `chord-lab`);
  progressions (`st.prog` working copy, `st.progs` saved): chords with lengths in beats, a one-bar strum pattern
  (`sub` steps per count, `pat` of D/U/P/X/- where P = palm mute), `meter` (2/4…7/4, 5/8…12/8; groups in `METERS`, tempo counts
  the denominator note), tempo and loop, played by a look-ahead scheduler on the audio clock. Chord length is `beats` (counts)
  or `bars` (follows the meter).
  Guitar Pro export (`progressionToGp`): lazily loads alphaTab 1.8.4 from jsDelivr and writes a GP8 `.gp` with the first chord's
  tuning; each strum step is a beat (D brush down, U top-4 strings brush up, P palm mute, X dead notes, `-` ties the last D/U or
  rests), chord diagrams (alphaTab `Chord.strings` is highest string first), tempo in quarter notes (x/8 halves bpm), loop = repeat ×2.
  Chords from another tuning are revoiced by `fitShape` (keeps bass + every pitch class; octave moves / dropping doubled notes allowed).
  Sound: `st.fx` = { mode: acoustic|electric, rig, p: per-pedal settings 0..1 }. Voices feed `fx.input`; `wireFx()` chains the
  pedals that are on in `st.fx.order` (user-reorderable; rigs reset it to the default comp, gate, fuzz, drive, dist, chorus, amp+cab,
  delay, reverb; the noise gate is an AudioWorklet loaded from a Blob, so it only works over http(s), not file://), `applyFx()` maps knobs to node params,
  and a limiter sits before the speakers. Electric mode = longer sustain + pickup-position comb in `pluck()`. Keep rig levels
  close to the acoustic default (measured RMS ≈ 0.15–0.25) so switching rigs doesn't jump in volume.
  Background playback (`st.bgPlay`): while a progression plays, the limiter output goes to a MediaStreamDestination played
  by an <audio> element (`routeOut`) so iOS/Chrome keep it alive when hidden; the scheduler looks 4 s ahead while hidden;
  Media Session gives lock-screen controls; the direct output is restored after stop. Don't rebuild the AudioContext on
  return while a background progression is still running.
  Impossible-shape check: `unplayable(frets)` returns `{kind:'stretch', minF, maxF, span}` or `{kind:'fingers', fingers, barre}`
  or null. A shape is impossible if the fretted notes span more than 4 frets (5 wide) when the lowest is below fret 5, more than 5 from fret 5, 6 from fret 12 up (he flagged 0-0-5-2-6-1 in D# drone as wrongly passing) or need more than 4 fingers
  (a barre at the lowest fret counts as one, and so does a bar at the highest fret, e.g. Cerati's 4-6-6-8-8-8 pinky bar; a thumb
  over the low string adds one). `playabilityWarning(p, nickname)` writes his copy: head "That shape isn't playable, ${nickname}.",
  body for stretch "It needs a stretch from fret X to fret Y, and that's N frets wide, Allan Holdsworth." or for fingers
  "It needs N fingers on the frets, even with a barre. A hand has four (and a thumb for the low string)." `NICKNAMES` is his list;
  a new one is picked (never the same twice in a row) each time a different impossible shape appears. Easter egg: the exact shape
  4-6-6-7-8-8 prefixes the body with "You're not Cerati, lil bro." `#octo` is a fixed-height strip inside the chord readout
  (meme thumbnail left, text right, terracotta edge, slow fade-in); tapping the thumbnail expands it. It stays while the shape is
  impossible (`handCheck()` runs from `refresh()`). Switch in Display (`st.octopus`). He didn't want a popup (it felt like a jumpscare).
- Look (his brief: "a tactile piece of music engineering software built by a human guitarist, Oolimo meets a hardware rack",
  nothing like the generic dark-mode SaaS look). Fonts: Fira Sans (body), Fira Sans Condensed (headings, chord names), IBM Plex Mono
  only for notes, frets, intervals, tunings and tempo. Dark palette: matte charcoal `#16171a`, panels `#1c1d21` with 1px matte borders
  `#2c2f36`, no glows; root/active notes amber `#e5a93c`, other notes cream (`--ink` `#ece4d0`), parchment `--accent` `#cdbb94` for
  selection, terracotta `--warn` `#d9534f` for warnings and dead notes. Light mode is the same idea on parchment. Same tokens in
  songs.html and dsharp-chart.html. He still found that "AI-looking", so it went further toward real gear (shared materials live in
  `src/appbar.html`): panels are rack faceplates (4px corners, sheen at the top edge, two screws via ::before/::after, silkscreened
  uppercase module names), buttons are keys (gradient, 2px darker bottom edge, press travel; primary = cream cap), fields and
  segmented switches are inset. The chord readout is a dark amber screen (`.lcd`, same in both themes) with the other readings
  ("also") inside it, and a big transport key. The neck: rosewood in dark mode, maple with black dots in light, nickel fret wire
  (inset box-shadows), bone nut, wound low strings (`.cell.w`, all but the top three on guitar, all on bass), pearl inlays.
  Help text is short and plain.
- Progression folders and the song arranger: saved progressions have `id` and `folder`; `st.progFolders`, `st.progFolder` ('all',
  '' or a name). "My progressions" is its own panel (`.area-lib`): folder chips, rename/delete folder, a capped scrolling list
  (songs first, tagged "Song"), per-item folder menu, .gp, delete with confirm (warns if a song uses it). Saving goes into the open
  folder. "Song arranger" (`.area-arr`, `st.arr` working copy, `st.arrs` saved: {id, name, folder, parts: [{id, times}], loop}) chains
  saved progressions; each part keeps its own tempo, meter, strum and tuning. Playback reuses the scheduler: `startProg(song)`
  with `pl.song = {parts, idx, rep, loop}`; marks carry the chord, part and repeat. `sectionsToGp` writes a whole song (per-part time
  signature and tempo changes, repeat signs when a part fills whole bars, section names); `progressionToGp` calls it for one.
- Analyzer layout: `.lab` is two columns, the board on the left and `.desk` on the right. On wide screens the board is sticky
  (scrolls inside itself if the screen is short) and the chord readout is sticky at the top of `.desk`, so fretting never moves the
  readout. At ≤ 860px `.desk` is `display: contents` and the grid areas order the panels (readout sticky on top, then the board).
- `piano.html` — Piano Chord Lab, a separate app from the guitar pages (third tab in the app bar). Sources: `src/piano.html`
  (CSS reused from shell.html + piano CSS, markup, UI script) and `src/piano.js` (pure library, also a Node module; build.py inlines
  it at `/*PIANO_LIB*/` after cutting its `module.exports` line, along with `/*CHORD_ENGINE*/` and `/*FINDER*/`). Tests: `node tests/piano.test.js`.
  State in localStorage `chord-lab-piano` (`st`: `sel` MIDI notes, `split` 'auto' or lowest right-hand note, `spell` key of `PC_NAMES`,
  `reach` hand span in semitones 12/14/16/19, `inst`, `fx`, `soundPresets`, `key`, `saved` voicings, `prog`/`progs`/`progFolders`/`arr`/`arrs`).
  Library: `buildVoicings(spec)` (spec from `parseChordName`) gives voicings {kind, tag closed|open|jazz, lh, rh, notes, split}; `handProblem` +
  `handWarning` drive the octopus strip (`#octo`, same copy style, "That chord isn't playable"); `autoVoice` does voice leading;
  `diatonicChords` + `romanNumeral` the Key panel. A chip is {notes, split, root, bass?, beats|bars}; a progression {chords, sub, pat, bpm,
  loop, meter, pedal, bass: written|root|octave|fifth, swing, human}. Pattern letters `-BLRX1-6TS` (S = stop/lift pedal). `progEvents` turns one
  pass into ticks (480 per quarter; x/8 meters count the eighth) and is used by both the live scheduler (`startPlay`, `progTick`, look-ahead on
  the audio clock, 4 s when hidden) and `progToMidi` (Standard MIDI File, format 1). Sound: `synthNote` renders each note once into a buffer
  (32 kHz, cached, `prepare()` renders in slices before play); organ and pad are loops with a gain envelope. Pedals: drive, tone, chorus,
  tremolo, echo, reverb in a reorderable chain; `TRIM` evens out loudness per instrument (5-note chord RMS about 0.25 before the master).
  Same iPhone/background-play audio handling as the Analyzer (`withAudio`, `routeOut`).
- `songs.html` — Songs (the former Guitar Pro trial, approved and ported). Reads GP3–8/GPX/MusicXML with alphaTab 1.8.4 from
  jsDelivr and plays every track through the Analyzer's synth and rigs (build.py copies those code blocks out of shell.html,
  so keep the marker lines it slices on: `const DEFAULT_ORDER`, `function freshProg()`, `const pct = v =>`, `function soundChanged()`,
  `let fx = null;`, `// tone: 0 = bright thin string`, `function voice(`, `function palmAt(v, t) {`, `// 12-string course`).
  Per-track retune (keep sound / keep shapes), transpose, per-track rig + rig changes partway, mixer, loop, speed, pinned chord map
  that keeps the file's chord names when the notes match, MP3 (lamejs 1.2.1)/WAV render in suspended pieces, PDF (jsPDF 2.5.1).
  Downloads are ordinary browser downloads. "My songs": every opened file is kept in IndexedDB `chordlab-library` (store `songs`:
  id = FNV hash + length of the bytes, title, artist, file, folder, bytes, settings = per-track tuning/mode/transpose/vol/mute/solo/
  rig/rigChanges, saved 0.6 s after any change). Folders live in localStorage `chordlab-songs` (`prefs.folders`) plus any folder a
  song uses. On phones `.side` is `display: contents` so My songs sits above the tab.
- App bar (`src/appbar.html`, injected by build.py into both pages): brand, Songs / Analyzer switch (`<body data-page>`), Size menu.
  Size is CSS `zoom` on body from `--z` (localStorage `chordlab-zoom`; default 0.8 at ≥ 900px wide, else 1); widths that should fill
  the screen divide by `var(--z)`. `manifest.webmanifest` + icons make it installable.
- `dsharp-chart.html` — chord chart for his D# A# D# F# G# D# tuning (MIDI 39 46 51 54 56 63).
- Live at https://irc-finds.github.io/chord-lab/ (GitHub Pages, served from the `main` branch root).
  Pushing to `main` updates the site within a minute or two.

## Sandbox (try-outs before they reach the main app)
- `sandbox/` is a separate copy of the app, live at https://irc-finds.github.io/chord-lab/sandbox/ (GitHub doesn't let this
  session create a new repo, so it's a folder; it never touches the main pages). New ideas go here first; when Diego approves,
  port them into `src/`. Build with `python3 sandbox/build.py`; edit only `sandbox/src/`. Pages: `index.html` = home screen
  (power-on screen, three keys: Songs, Chord Finder and Piano), `finder.html` = the Analyzer, `songs.html`.
- Its saved data is separate: localStorage `chord-lab-sbx`, `chordlab-songs-sbx`, `chordlab-zoom-sbx`, IndexedDB `chordlab-library-sbx`.
  On first open each one starts from a copy of the main app's (main data is only read, never written).
- Sandbox Chord Finder fits the screen (body height = 100dvh / zoom, nothing scrolls but the neck and the page area): neck left,
  amber screen on top right, a row of page buttons (`PAGES`, `goPage(id)`, `#hash` remembers the page), and one page at a time in
  `#pages` (sections carry `data-page`). Phones: screen on top, neck or page in the middle, buttons along the bottom (with Neck).
- Saved sounds: `st.soundPresets` [{id, name, mode, p, order}] from Sound → "Save this sound"; they're in the Rig menu under
  My sounds (`st.fx.rig = 'u:' + id`). Sandbox Songs reads them from `chord-lab-sbx` and adds them to RIGS as "My sound: …"
  (rigState honours their pedal order), so any track can use them.
- Guitar Pro → progressions (sandbox, My progressions page, "Load a Guitar Pro file…"): `sandbox/src/gpimport.js` (pure, also a Node
  module; build.py inlines it at `/*GPIMPORT*/`). `gpBestTrack` picks the most chordal track (prefers "Rhythm"); `gpToParts` splits by
  Guitar Pro section markers, drops silent bars at section ends, picks the section's meter, the grid (1/2/3/4 steps per count) and the
  bar strum pattern most bars use (brush/pick-stroke marks if present, otherwise on-grid = down, in-between = up; all-dead = X,
  mostly palm-muted = P; partly dead strings are muted strings in the shape). Each count's chord = the shape that rings longest in it;
  lengths become Chord Lab's 4/2/1 bars and 2/1 counts. A section that repeats one phrase becomes one progression × times; sections
  with identical music share one progression ("Intro / Verse / Solo"). Adding creates a folder "title – artist", the progressions, and
  a song in the arranger in section order. Tested with his My Bloody Valentine "who sees you" tab (C F C F G C, 76 bpm, 16th strum).
  Riff reading (tested with his Deftones "Crenshaw Punch / I'll Throw Rocks at You" tab, no markers, 126 bpm 8th-note downpicking):
  blocks come from markers AND repeat signs (×N); a block is cut at its repeating phrase (period ≤ 8 bars) or, if its strum keeps
  changing, into 4-bar phrases; unlabelled songs name progressions Riff A, B…; a junk first marker (a note) still names the Intro.
  The chord is read per grid step (so 8th/16th chord changes survive), the strum as a 1-, 2- or 4-bar cycle that fits most bars,
  rests after notes become S (stop). Strokes: Auto (8ths or slower at ≥ 100 bpm with no stroke marks = all down; else down on the
  grid, up in between), or forced via the import's Strokes menu (`opt.direction` 'alt' | 'down'). If a marker/notice says e.g.
  "452Hz", the import offers "Set A = 452 Hz".
  Tempo: each bar's tempo comes from `masterBar.tempoAutomations`; a change of ≥ 3 bpm from the start of the current block opens a
  new block (smaller drifts are ignored so a rit doesn't splinter). Riff names go A…Z, then AA, AB…
- Piano in the sandbox (`sandbox/piano.html`, sources `sandbox/src/piano.html`, `piano.js` (copy of the main one), `pianoimport.js`; storage
  `chord-lab-piano-sbx`, copied once from the main `chord-lab-piano`). Same engine as the main piano page but in the sandbox Chord Finder
  format: keyboard across the top, amber screen left, page buttons + one page at a time on the right (`PAGES`, `goPage`, `#hash`); phones
  get screen on top, Keys or a page in the middle, buttons along the bottom. Extra Import page: MIDI (`midiParse`, own reader: tempo,
  time signatures, markers, tracks split per channel) and Guitar Pro (`gpToSong` on an alphaTab score, loaded lazily like the other GP
  features; the file type is detected from the bytes, no `accept`). `autoSelect` picks the chord tracks (chordal ones, up to 3) and the bass
  track; `transcribe(song, {chords, bass, follow, perPart}, lib)` makes piano progressions: blocks from markers / repeat signs / tempo or
  meter changes (else every 4, 8 or 16 bars), a grid of 1-4 steps per count, a chord read per count with the chord engine (the last bass
  note keeps ringing), runs of equal chords become chips (bars or counts), `autoVoice` voices them with voice leading and the bass note in
  the left hand, and the band's rhythm becomes the bar pattern (B chord+bass, R chords, L bass, - rest). Identical sections share one
  progression and are chained as a song. "Add" makes a folder named after the file, the progressions and a song. Test: `node tests/pianoimport.test.js`.
  Hookpad (`.hookpad` = zip with `project.json`; found by its zip entry, so .gp files, also zips, still go to alphaTab): `zipEntries`/`zipRead` (browser
  `DecompressionStream`, Node zlib) and `hookpadToSong(project)` turn scale-degree melody + chords (root degree, type 5/7/9/11/13, inversion,
  borrowed mode, applied, adds/omits/sus) into a song with Chords, Bass (chord roots) and Melody tracks. Chord starts/ends snap to whole counts
  (off-beat anticipations move to the next count). Tested with his "Everything in its Right Place" (C phrygian, 123 bpm, pickup bar 2/4).
  Not copied back to `src/` yet: Diego has to approve it first.
- Tremolo bar (sandbox): a progression may carry `wb` (same length as `pat`; '-' none, 'v' scoop = starts down and comes back
  within ~⅓ count, 'd' dip and back, 'w' dive and hold) and `wbDepth` in half steps (1-6). Editor: "Tremolo bar" depth menu
  (Off removes `wb`) and a row of small `.wstep` boxes under the strums; `setPatBars`/`setMeter`/`setSub` resize `wb` with `pat`.
  Playback: `whammy()` bends every ringing voice's playbackRate (voices keep their base `rate`). GP export writes whammy points
  (quarter tones). Import: `whammyOf` classifies each beat's `whammyBarPoints`; the pattern pick compares strum + bar together;
  the preview says "Tremolo bar: scoops, 1 per bar, 1 step down". Songs plays beat whammy too (`note.wb`, timed by the beat's
  own length `ev.wd`, added to string bends by `bendCurve`) and marks it "w/bar −1" in the tab. Tested with his newer
  "who sees you" tab: rhythm guitar scoops up a whole step on the & of 2 in every bar.
- Two-note chords (sandbox): `analyze` marks a 2-pitch-class set with a 3rd and no 5th as `no5` and prefers the power-chord reading
  for a 4th (A5/E over Esus4). `dyadName` (Chord Finder readout and saved chords) and Songs' `chordOf` name a dyad only when it's a
  5th (E5, A5/E) or a 3rd/6th (E(no5), Em(no5), F#m(no5)/A); 2nds, tritones and 7ths stay "E + F#" / unnamed.
  Songs with a bass track (`labelByWindows`, used unless the tab has its own chord names): one chord per bar, read on the bar's
  bass root (the bass note on the downbeat, `rootAt`); the bar splits in half (even meters) only when the bass's note at the half
  is a new root the first half's notes don't contain. Each stretch sums the chord guitar's (viewed track, else the most chordal
  guitar) and every bass track's notes weighted by ring time; < 1/8 of the stretch = dropped; bass notes that step 1-2 half steps
  to a neighbour, off the downbeat, not the root and not in the guitar part are passing. The reading is picked by engine score
  + 1 if its root is the bass root + 2 if it holds a whole triad (A5 over a bass E-D-C# = A/E, not E6sus4). Repeats of the last
  label aren't drawn. Tested with his D.S.O tab (Worn Out Shoes, 10/8, bass riff D A A C# A A A C# D C#): the verse reads
  Dmaj7(#11, add13) / D6/9(#11) / D(add9), not a new name per strum (before: Dmaj7 then "Amaj9" in each bar's 2nd half).
  Without a bass the old per-strum naming runs (`withBass` still adds a bass note when a file has chord names).
- Bass tones (main and sandbox): `BASS_RIGS` in `src/shell.html` / `sandbox/src/shell.html` (ids start `bass-`: finger, pick, vintage, bright,
  drive, fuzz, dream), listed under "Bass tones" in the Rig menu (first when the instrument is a bass). They use the same pedals;
  `isBass()` (a bass rig, `st.fx.bass`, or the bass instrument) switches a bass voicing in `applyFx` (guitar low cuts opened,
  bass cab, mid lean) and in `pluck` (bass string: `bt` 0 finger .. 1 pick, in the sandbox `bt = 1 - pick`; upper harmonics die
  away fast; soft clipping adds harmonics so small speakers can play it). Songs: bass tracks now get their own rig/tone and
  chain like guitar tracks (`hasRig`, `rigsFor`, `BASS_PROGRAM_RIG`, a "Set every bass track to" menu); gain 0.26. Measured
  with the demo bass solo through the limiter: old bass RMS 0.037 with 15% of energy above 150 Hz; new tones RMS 0.14-0.17 and
  ~14-55% above 150 Hz (guitar demo track RMS 0.09). Saved sounds in the sandbox also store `bass` and `bt`.
- Lyrics (Songs, main and sandbox): `song.lyrics` = [{bi, start, t, c}] read from the file's beat lyrics (the track with the most) or typed in
  the "Lyrics…" dialog (`#lyr-dlg`; `applyLyricsText` splits on spaces and dashes, `_` = note with no word, `[…]` ignored, one syllable per
  non-rest, non-tied note of the chosen track, `lyrSlots`). What was typed is kept as `song.lyricsSrc` {text, track} in the song's saved
  settings (`snapshot().lyrics`) and lined up again on load. `barLayout` gives each word its own column and `tabRows` draws them in a row
  under the rhythm marks (class `lyr`, also in the PDF).
- Saving a progression (both apps, `saveProg`): Save updates the saved progression open in the editor (`st.prog.id`) when the
  name is unchanged; a new name or an unsaved progression makes a new one in the open folder. Names are never matched across
  folders (so a new "Riff A" can't overwrite an imported song's Riff A); a clash in the same folder becomes "Name (2)". New clears the id.
- Sandbox My progressions: a saved song's parts fold inside the song row ("▸ Show its N parts", `openSongs`); folder chip counts
  count songs + loose progressions. Deleting a song offers "Just the song" or "Song + its N parts" (parts no other song uses).
  A folder has "Delete everything inside" (confirm; the folder stays). Phones: name full width, folder menu/.gp/× on a line below.
- Sandbox progression model (needed for riffs): `pat` may be 1, 2 or 4 bars (`patBarsOf(p)`; the editor shows a row per bar and a
  Pattern length menu; playback wraps `pl.bt` at the whole pattern; accents on each bar's 1); step `S` = stop (fade everything,
  GP export writes a rest); chord `beats` may be ¼ ⅓ ½ ⅔ ¾ 1 1½ 2 3 (`BEAT_LENS`) and `bars` 1–4. Tempo slider 40–300 plus a typed box.
- Sandbox sound: `st.fx.pick` 0..1 (hard pick → felt: pick point, noise, extra smoothing, a few ms of attack; part of rigs and saved
  sounds), `st.a4` 420–460 Hz reference (on both the Tuning and Sound pages, ids a4 and a4s kept in sync by renderA4: slider + typed + 440 reset; Songs reads it from `chord-lab-sbx`), and three
  pedals: Swell (`swellEnv` per note, in both players; `stopGain` cancels the ramp before damping), Glide (wet LFO-modulated delay =
  trem-arm wobble), Reverse reverb (convolver with a rising, cut-off IR). DEFAULT_ORDER now has 12 pedals. Rig "Loveless" =
  pick 0.8 + swell, light fuzz, glide, amp, reverse reverb, reverb; level matches acoustic (rms ≈ 0.17).

## Editing
Never edit `index.html`, `songs.html` or `dsharp-chart.html` directly: they're generated. Edit the files in `src/`, then run `python3 build.py`.
- `src/shell.html` — layout, styles, interface and audio code. Contains the `/*CHORD_ENGINE*/` and `/*FINDER*/` placeholders.
- `src/chord.js` — chord naming: `analyze(root, pcs, bass)`, `candidates(midis)`, `formatName(a, nm)`.
- `src/finder.js` — `parseChordName(text)` and `findVoicings(tuning, maxFret, spec)`. It also works as a Node module.
- `src/songs.html` — the Songs page (`/*CL_SYNTH*/`, `/*CL_CHORD*/`, `/*CL_FINDER*/` placeholders).
- `src/piano.html`, `src/piano.js` — the Piano page and its library.
- `src/appbar.html` — app bar pieces (`APPBAR_HEAD`, `APPBAR_CSS`, `APPBAR_NAV`).
- `src/dsharp-chart.html` — the D# chart.

Test before pushing:
- `node tests/finder.test.js` checks chord-name reading and the voicing search; `node tests/piano.test.js` checks the piano voicings, patterns, MIDI file and sounds.
- For interface changes, load `index.html` with Playwright, using phone and desktop sizes, and check for page errors.

## Rules he asked for
- Chord names: after the root, lowercase `b` always means flat, and capital `B` is the note B (Si). `m` means minor, `M` means major 7th.
  Spanish roots work: Do Re Mi Fa Sol La Si, plus # or b (Sib = B flat). "Fadd9" is F add9, not Fa + "dd9".
- The look is Oolimo-like: a vertical neck with the nut at the top and the low string on the left, with note letters inside the dots.
- 12-string: each pair's octave string must be clearly audible (bright, slightly detuned, hit first on a downstroke).
- iPhone: audio must play with the ringer switch off (`navigator.audioSession.type = 'playback'`, or a silent `<audio>` loop on older iOS),
  and must recover after he leaves the app and comes back (rebuild the AudioContext on the first tap after `visibilitychange`).
- Must work on phone widths: 16px side padding and no sideways scrolling.
- File pickers have no `accept` list: iPhone greys out .gp files it doesn't recognize. Check the file after it's picked instead.

## Committing
Commit as `irc-finds` and push to `main`. If a push is refused, the Claude GitHub App needs access to this repo:
send Diego to https://github.com/apps/claude/installations/select_target.
