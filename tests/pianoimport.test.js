// Run: node tests/pianoimport.test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const P = require('../sandbox/src/piano.js'), I = require('../sandbox/src/pianoimport.js');
const chordSrc = fs.readFileSync(path.join(__dirname, '../sandbox/src/chord.js'), 'utf8');
const { analyze, candidates, formatName } = new Function(chordSrc + '; return { analyze, candidates, formatName };')();
const lib = { candidates, autoVoice: P.autoVoice, bassNote: P.bassNote, nearestMidi: P.nearestMidi, mod12: P.mod12, METERS: P.METERS, countsOf: P.countsOf };
const NM = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// a tiny multi-track MIDI writer for the test
function vlq(n) { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; }
function track(events) { // events: [{t, bytes}]
  events.sort((a, b) => a.t - b.t); let last = 0; const out = [];
  events.forEach(e => { out.push(...vlq(e.t - last), ...e.bytes); last = e.t; });
  out.push(0, 0xff, 0x2f, 0);
  return [0x4d, 0x54, 0x72, 0x6b, (out.length >>> 24) & 255, (out.length >>> 16) & 255, (out.length >>> 8) & 255, out.length & 255, ...out];
}
function midiFile(tracks, ppq) { const hdr = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, ppq >> 8, ppq & 255]; return new Uint8Array([...hdr, ...tracks.flat()]); }
const note = (ch, t, d, m, v = 90) => [{ t, bytes: [0x90 | ch, m, v] }, { t: t + d, bytes: [0x80 | ch, m, 0] }];
const PPQ = 480, BAR = PPQ * 4;
const prog = [[0, [48, 52, 55, 60]], [7, [47, 50, 55, 59]], [9, [45, 48, 52, 57]], [5, [53, 57, 60, 65]]];   // C G Am F, as guitar voicings
const bassRoot = { 0: 36, 7: 43, 9: 33, 5: 41 };
let g = [], b = [];
for (let rep = 0; rep < 2; rep++) prog.forEach(([r, ch], bi) => {
  const t0 = (rep * 4 + bi) * BAR;
  [0, 2].forEach(beat => ch.forEach(m => g.push(...note(0, t0 + beat * PPQ, PPQ * 1.8, m))));
  b.push(...note(1, t0, PPQ * 1.8, bassRoot[r]));
});
const meta = [{ t: 0, bytes: [0xff, 0x51, 3, 0x09, 0x27, 0xc0] }, { t: 0, bytes: [0xff, 0x58, 4, 4, 2, 24, 8] }, { t: 0, bytes: [0xff, 0x03, 4, 0x54, 0x65, 0x73, 0x74] }];
const gt = [{ t: 0, bytes: [0xff, 0x03, 3, 0x47, 0x74, 0x72] }, { t: 0, bytes: [0xc0, 25] }, ...g];
const bt = [{ t: 0, bytes: [0xff, 0x03, 4, 0x42, 0x61, 0x73, 0x73] }, { t: 0, bytes: [0xc1, 33] }, ...b];
const file = midiFile([track(meta), track(gt), track(bt)], PPQ);
const song = I.midiParse(file);
assert(!song.error, song.error);
assert.strictEqual(song.ppq, PPQ); assert.strictEqual(song.bars.length, 8); assert.strictEqual(Math.round(song.bars[0].tempo), 100);
assert.strictEqual(song.tracks.length, 2);
assert.strictEqual(song.tracks[0].kind, 'guitar'); assert.strictEqual(song.tracks[1].kind, 'bass');
assert.strictEqual(song.tracks[0].notes.length, 4 * 2 * 8);
const sel = I.autoSelect(song);
assert.deepStrictEqual(sel.chords, [0]); assert.strictEqual(sel.bass, 1);
const res = I.transcribe(song, { chords: sel.chords, bass: sel.bass, follow: true }, lib);
assert(!res.error, res.error);
assert.strictEqual(res.parts.length, 1, 'eight bars of the same four chords is one part');
const p = res.parts[0].p;
const names = p.chords.map(c => { const cs = candidates(c.notes); const a = cs.find(x => x.root === c.root) || cs[0]; return formatName(a, pc => NM[pc]); });
assert.deepStrictEqual(names.slice(0, 4), ['C', 'G', 'Am', 'F'], names.join(' '));
assert(p.chords.every(c => c.bars === 1), JSON.stringify(p.chords.map(c => [c.bars, c.beats])));
assert.strictEqual(p.chords.length, 8);
assert.strictEqual(p.sub, 1); assert.strictEqual(p.meter, '4/4'); assert.strictEqual(p.bpm, 100);
assert.strictEqual(p.pat, 'B-R-', p.pat);
// left hand = the bass note, and nothing is unplayable
p.chords.forEach((c, i) => { assert.strictEqual(Math.min(...c.notes) % 12, [0, 7, 9, 5][i % 4], 'bass of chip ' + i); assert(!P.handProblem(c.notes, c.split, 16), 'playable ' + c.notes); });
// the piano page can play it and write it as MIDI again
const ev = P.progEvents(p); assert(ev.events.length > 8);
const back = I.midiParse(P.progToMidi([{ p, times: 1, name: 'x' }], 'x', 0));
assert(!back.error && back.tracks[0].notes.length > 8);

// sections from markers make separate parts; roots-only mode ignores the bass line
const mk = (t, s) => ({ t, bytes: [0xff, 0x06, s.length, ...Buffer.from(s)] });
const meta2 = meta.concat([mk(0, 'Verse'), mk(4 * BAR, 'Chorus')]);
const song2 = I.midiParse(midiFile([track(meta2), track(gt), track(bt)], PPQ));
const r2 = I.transcribe(song2, { chords: [0], bass: 1, follow: false }, lib);
assert.deepStrictEqual(r2.parts.map(x => x.name), ['Verse / Chorus'], 'identical sections share one progression');
assert.strictEqual(r2.parts[0].times, 2);

// a Guitar Pro score (shape of an alphaTab score) reads the same way
const gpBars = [], beats = [];
prog.forEach(([r, ch], bi) => gpBars.push({ start: bi * 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4, tempoAutomations: bi ? [] : [{ value: 100 }], section: bi === 0 ? { text: 'Intro' } : null }));
const mkBeat = (start, notes) => ({ playbackStart: start, playbackDuration: 960, isRest: false, notes });
const gtrBars = prog.map(([r, ch], bi) => ({ voices: [{ beats: [0, 2].map(k => mkBeat(bi * 3840 + k * 960, ch.map(m => ({ realValue: m, isDead: false, isTieDestination: false })))) }] }));
const bassBars = prog.map(([r], bi) => ({ voices: [{ beats: [mkBeat(bi * 3840, [{ realValue: bassRoot[r], isDead: false, isTieDestination: false }])] }] }));
const score = { title: 'T', artist: 'A', tempo: 100, masterBars: gpBars, tracks: [
  { name: 'Guitar', playbackInfo: { program: 25 }, staves: [{ stringTuning: { tunings: [64, 59, 55, 50, 45, 40] }, bars: gtrBars }] },
  { name: 'Bass', playbackInfo: { program: 33 }, staves: [{ stringTuning: { tunings: [43, 38, 33, 28] }, bars: bassBars }] }] };
const gs = I.gpToSong(score); assert(!gs.error); assert.strictEqual(gs.tracks[1].kind, 'bass');
const gsel = I.autoSelect(gs); const gr = I.transcribe(gs, { chords: gsel.chords, bass: gsel.bass, follow: true }, lib);
assert(!gr.error, gr.error); assert.strictEqual(gr.parts[0].name, 'Intro'); assert.strictEqual(gr.parts[0].p.chords.length, 4);
assert.strictEqual(I.midiParse(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])).error, 'This is not a MIDI file.');
console.log('all piano import tests passed');

// ---- Hookpad ----
(async () => {
  const fs = require('fs'), P = require('../sandbox/src/pianoimport.js'), assert = require('assert');
  const fx = 'tests/fixtures/right-place.hookpad';
  const u8 = new Uint8Array(fs.readFileSync(fx)), ents = P.zipEntries(u8), pj = ents.find(e => e.name === 'project.json');
  assert(pj, 'zip has project.json');
  const proj = JSON.parse(Buffer.from(await P.zipRead(u8, pj)).toString('utf8')), song = P.hookpadToSong(proj);
  assert(!song.error); assert.strictEqual(Math.round(song.bars[0].tempo), 123);
  assert.deepStrictEqual(song.bars.slice(0, 3).map(b => b.num + '/' + b.den), ['2/4', '4/4', '4/4']);
  const pcs = t => [...new Set(song.tracks[0].notes.filter(n => n.t === t).map(n => n.m % 12))].sort((a, b) => a - b).join(',');
  assert.strictEqual(pcs(960), '0,4,7'); assert.strictEqual(pcs(2880), '0,1,5,8'); // 6.5 anticipation lands on count 7      // C major (borrowed from mixolydian)
  assert.strictEqual(song.tracks[1].notes[1].m % 12, 1);
  assert.strictEqual(pcs(3840), '0,3,7,10');  // C minor 7, first inversion
  assert.strictEqual(song.tracks[1].notes[2].m % 12, 3); // bass note of the inversion is Eb
  console.log('hookpad ok');
})().catch(e => { console.error(e); process.exit(1); });
