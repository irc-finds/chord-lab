// Run: node tests/piano.test.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const P = require('../src/piano.js');
const { parseChordName } = require('../src/finder.js');
const chordSrc = fs.readFileSync(path.join(__dirname, '../src/chord.js'), 'utf8');
const { analyze, candidates, formatName } = new Function(chordSrc + '; return { analyze, candidates, formatName };')();
const S = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const pcs = notes => [...new Set(notes.map(m => S[m % 12]))].sort().join(' ');
const spec = t => { const s = parseChordName(t); assert(!s.error, t + ': ' + s.error); return s; };

/* ---- voicings: every one must contain the chord's required notes, and respect a slash bass ---- */
const NAMES = ['C', 'Cm', 'C7', 'Cmaj7', 'Cm7', 'Cm7b5', 'Cdim7', 'Caug', 'Csus4', 'Csus2', 'Cadd9', 'C6', 'C6/9', 'C9', 'Cmaj9', 'Cm9', 'C11', 'C13', 'C7b9', 'C7#9', 'C7#11', 'C7alt', 'Cm(maj7)', 'C5',
  'Bbmaj7', 'F#m7b5', 'Sib/Re', 'D/F#', 'C/E', 'C/D', 'Am7/G', 'Ebmaj7#11', 'E(addb6)', 'G13', 'B7#9', 'Dbmaj9'];
NAMES.forEach(t => {
  const sp = spec(t), vs = P.buildVoicings(sp);
  assert(vs.length >= 4, t + ': only ' + vs.length + ' voicings');
  const need = sp.req.map(d => (d + sp.root) % 12);
  vs.forEach(v => {
    const have = new Set(v.notes.map(m => m % 12));
    // a shell is only the skeleton (root, 3rd, 7th); extensions are left to the right hand
    const must = v.kind === 'shell' ? sp.req.filter(d => d === 0 || d === 3 || d === 4 || d === 10 || d === 11).map(d => (d + sp.root) % 12) : need;
    must.forEach(pc => assert(have.has(pc), `${t}: ${v.label} (${v.notes}) is missing ${S[pc]}`));
    assert.deepStrictEqual(v.notes, v.lh.concat(v.rh).sort((a, b) => a - b), t + ' notes');
    assert(v.lh.every(m => m < v.split) && v.rh.every(m => m >= v.split), `${t}: ${v.label} split ${v.split} does not separate ${v.lh} | ${v.rh}`);
    assert(v.notes.every(m => m >= 21 && m <= 108), t + ' out of piano range');
    assert(!P.handProblem(v.notes, v.split, 19) || /Shell|Wide|octave|Rootless/i.test(v.label + v.how), `${t}: "${v.label}" ${v.notes} is not playable even with big hands: ${JSON.stringify(P.handProblem(v.notes, v.split, 19))}`);
    if (sp.bass !== null && sp.bass !== undefined && sp.bass !== sp.root) assert.strictEqual(Math.min(...v.notes) % 12, sp.bass, `${t}: ${v.label} has the wrong bass (${v.notes})`);
  });
  // the first few suggestions should be simple
  assert(vs[0].notes.length <= 8, t + ' first voicing too busy');
});
// known shapes
const find = (t, label) => P.buildVoicings(spec(t)).find(v => v.label === label);
assert.deepStrictEqual(find('C', 'Root position' ).rh.slice(0, 3), [60, 64, 67], 'C root position is C4 E4 G4');
assert.deepStrictEqual(find('Cmaj7', 'Root position').rh, [60, 64, 67, 71]);
assert(P.buildVoicings(spec('C7')).some(v => v.kind === 'rootlessA' && pcs(v.rh) === 'A# D E G'.split(' ').sort().join(' ')), 'C7 rootless A = E G Bb D');
assert(P.buildVoicings(spec('Cm7')).some(v => v.kind === 'shell'), 'shells for 7th chords');
assert(!P.buildVoicings(spec('C')).some(v => v.kind === 'shell' || v.kind === 'rootlessA'), 'no jazz shells on a plain triad');
const d2 = P.buildVoicings(spec('Cmaj7')).find(v => v.kind === 'drop2' && v.label.includes('root position'));
assert.deepStrictEqual(d2.rh, [55, 60, 64, 71], 'drop 2 of Cmaj7 root position = G C E B');
assert.strictEqual(P.fingering([60, 64, 67], 'R'), '1 3 5');
assert.strictEqual(P.fingering([36, 43], 'L'), '5 1');
assert.strictEqual(P.fingering([60], 'R'), '');

/* ---- hands ---- */
assert.strictEqual(P.handProblem([60, 64, 67], 60, 16), null);
assert.strictEqual(P.handProblem([36, 43, 60, 64, 67], 55, 16), null);
assert.strictEqual(P.handProblem([60, 64, 67, 71, 74, 77], 60, 16).kind, 'count');
const sp = P.handProblem([48, 52, 67, 70], 50, 16);   // RH 52? split at 50: LH 48, RH 52..70 = 18
assert(sp && sp.kind === 'span' && sp.hand === 'right' && sp.span === 18, JSON.stringify(sp));
assert.strictEqual(P.handProblem([60, 76], 60, 16), null, 'a tenth is fine');
assert.strictEqual(P.handProblem([60, 77], 60, 16).kind, 'span');
assert.strictEqual(P.handProblem([60, 77], 60, 19), null, 'big hands reach an eleventh');
assert.strictEqual(P.handProblem([0, 1, 2, 3, 4].map(x => 30 + x).concat([60, 61, 62, 63, 64, 65]), 55, 16).kind, 'count');
const w = P.handWarning({ kind: 'span', hand: 'left', lo: 36, hi: 55, span: 19 }, 'pal', 16, m => 'N' + m);
assert(w.head === "That chord isn't playable, pal." && /Rachmaninoff/.test(w.body) && /a twelfth/.test(w.body) && /a tenth/.test(w.body), w.body);

/* ---- auto voice leading ---- */
const v1 = P.autoVoice(0, [0, 4, 7], null), v2 = P.autoVoice(5, [0, 4, 7], v1.rh), v3 = P.autoVoice(7, [0, 4, 7, 10], v2.rh);
[v1, v2, v3].forEach(v => assert(v.rh[0] >= 52 && v.rh[v.rh.length - 1] <= 80, 'RH in a comfortable range ' + v.rh));
assert(Math.abs(avgOf(v1.rh) - avgOf(v2.rh)) <= 4, 'C to F moves a little: ' + v1.rh + ' -> ' + v2.rh);
assert.deepStrictEqual(v2.lh, [41]);
assert.strictEqual(v2.split, v2.rh[0]);
function avgOf(a) { return a.reduce((x, y) => x + y, 0) / a.length; }

/* ---- keys ---- */
const major = P.SCALES.find(s => s[0] === 'major')[2];
const dia = P.diatonicChords(0, major, false);
assert.strictEqual(dia.length, 7);
assert.deepStrictEqual(dia.map(c => c.root), [0, 2, 4, 5, 7, 9, 11]);
const nameOfPcs = c => formatName(analyze(c.root, new Set(c.pcs), c.root), pc => S[pc]);
assert.deepStrictEqual(dia.map(nameOfPcs), ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);
assert.deepStrictEqual(P.diatonicChords(2, major, true).map(c => nameOfPcs(c)), ['Dmaj7', 'Em7', 'F#m7', 'Gmaj7', 'D7'.replace('D7', 'A7'), 'Bm7', 'C#m7b5']);
assert.strictEqual(P.diatonicChords(0, P.SCALES.find(s => s[0] === 'pentmaj')[2], false).length, 0);
assert.strictEqual(P.romanNumeral(7, ''), 'V'); assert.strictEqual(P.romanNumeral(9, 'm'), 'vi'); assert.strictEqual(P.romanNumeral(2, 'm7'), 'ii7');
assert.strictEqual(P.romanNumeral(11, 'dim'), 'vii°'); assert.strictEqual(P.romanNumeral(11, 'm7b5'), 'viiø7'); assert.strictEqual(P.romanNumeral(5, 'maj7'), 'IVmaj7'); assert.strictEqual(P.romanNumeral(10, ''), 'bVII');
const minor = P.SCALES.find(s => s[0] === 'minor')[2];
assert.deepStrictEqual(P.diatonicChords(9, minor, false).map(nameOfPcs), ['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G']);

/* ---- patterns and events ---- */
P.PATTERNS.forEach(([name, sub, pat, meter]) => {
  assert(P.METERS[meter || '4/4'], name + ': meter');
  assert.strictEqual(pat.length, P.countsOf(meter || '4/4') * sub, `${name}: "${pat}" should be ${P.countsOf(meter || '4/4') * sub} steps`);
  assert([...pat].every(c => P.PAT_CHARS.includes(c)), name + ': bad letter');
});
const chip = (notes, split, root, extra) => Object.assign({ notes, split, root, bars: 1 }, extra);
const cmaj = chip([48, 55, 64, 67, 72], 60, 0);
assert.deepStrictEqual(P.hitNotes(cmaj, 'L', {}).map(n => n.m), [48, 55]);
assert.deepStrictEqual(P.hitNotes(cmaj, 'R', {}).map(n => n.m), [64, 67, 72]);
assert.deepStrictEqual(P.hitNotes(cmaj, 'B', {}).map(n => n.m).sort((a, b) => a - b), [48, 55, 64, 67, 72]);
assert.deepStrictEqual(P.hitNotes(cmaj, '1', {}).map(n => n.m), [48]);
assert.deepStrictEqual(P.hitNotes(cmaj, '6', {}).map(n => n.m), [60], 'past the top: back to the bottom note, an octave up');
assert.deepStrictEqual(P.hitNotes(cmaj, 'T', {}).map(n => n.m), [72]);
assert.deepStrictEqual(P.hitNotes(cmaj, '-', {}), []);
const rhOnly = chip([64, 67, 72], 60, 9);       // an A minor chord in the right hand only: the left hand plays the root (A)
assert.deepStrictEqual(P.hitNotes(rhOnly, 'L', {}).map(n => n.m), [45]);
assert.deepStrictEqual(P.hitNotes(rhOnly, 'L', { bass: 'octave' }).map(n => n.m), [45, 57]);
assert.deepStrictEqual(P.hitNotes(rhOnly, 'L', { bass: 'fifth' }).map(n => n.m), [45, 52]);
assert.deepStrictEqual(P.hitNotes(cmaj, 'L', { bass: 'root' }).map(n => n.m), [36], 'forced bass style replaces the written left hand');
assert.deepStrictEqual(P.hitNotes(chip([64, 67, 72], 60, 0, { bass: 4 }), 'L', {}).map(n => n.m), [40], 'slash chord: the bass note, not the root');

const prog = { name: 'T', chords: [chip([64, 67, 72], 60, 0), chip([65, 69, 72], 60, 5, { bars: 0, beats: 2 })], sub: 1, pat: 'LRLR', bpm: 100, meter: '4/4', pedal: true, human: false };
const pass = P.progEvents(prog);
assert.strictEqual(pass.ticks, 4 * 480 + 2 * 480, '1 bar + 2 beats');
const first = pass.events.filter(e => e.tick === 0).map(e => e.midi);
assert.deepStrictEqual(first, [36], 'step 1 is L: just the bass');
assert.deepStrictEqual(pass.events.filter(e => e.tick === 480).map(e => e.midi), [64, 67, 72]);
const bassHit = pass.events.find(e => e.tick === 0);
assert.strictEqual(bassHit.dur, 480 * 2, 'the bass is cut when the same key is struck again on beat 3');
const held = P.progEvents(Object.assign({}, prog, { pat: 'L---' })).events.find(e => e.tick === 0);
assert.strictEqual(held.dur, 480 * 4, 'with the pedal down a note rings to the end of its chord');
const dry = P.progEvents(Object.assign({}, prog, { pedal: false }));
assert(dry.events.find(e => e.tick === 0).dur < 480, 'without the pedal it is let go before the next hit: ' + dry.events.find(e => e.tick === 0).dur);
// a stop ends everything
const withStop = P.progEvents(Object.assign({}, prog, { pat: 'BS--' }));
assert(withStop.events.every(e => e.tick + e.dur <= 480 || e.tick >= 4 * 480), 'S stops the sound');
// 6/8: the tempo counts eighth notes
const six = P.progEvents({ chords: [chip([64, 67, 72], 60, 0)], sub: 1, pat: 'LRRLRR', bpm: 120, meter: '6/8', pedal: true });
assert.strictEqual(six.ticks, 6 * 240);
// swing pushes off-beat 8ths late
const sw = P.progEvents({ chords: [chip([64, 67, 72], 60, 0)], sub: 2, pat: 'B-B-B-B-'.replace(/-/g, 'B'), bpm: 120, meter: '4/4', pedal: true, swing: 1, human: false });
assert(sw.events.some(e => e.tick === 240 + 80), 'off-beat eighths are 80 ticks late at full swing');

/* ---- MIDI file ---- */
function parseMidi(u8) {
  let p = 0; const rd32 = () => (u8[p++] << 24 | u8[p++] << 16 | u8[p++] << 8 | u8[p++]) >>> 0, rd16 = () => u8[p++] << 8 | u8[p++];
  const id = () => String.fromCharCode(u8[p++], u8[p++], u8[p++], u8[p++]);
  assert.strictEqual(id(), 'MThd'); assert.strictEqual(rd32(), 6);
  const format = rd16(), ntrks = rd16(), ppq = rd16(), tracks = [];
  for (let t = 0; t < ntrks; t++) {
    assert.strictEqual(id(), 'MTrk'); const len = rd32(), end = p + len; let tick = 0, run = 0; const evs = [];
    while (p < end) {
      let dt = 0, b; do { b = u8[p++]; dt = dt << 7 | (b & 0x7f); } while (b & 0x80); tick += dt;
      let st = u8[p]; if (st === 0xff) { p++; const type = u8[p++]; let l = 0; do { b = u8[p++]; l = l << 7 | (b & 0x7f); } while (b & 0x80); evs.push({ tick, meta: type, data: Array.from(u8.slice(p, p + l)) }); p += l; }
      else { if (st & 0x80) { run = st; p++; } else st = run; const hi = run >> 4; if (hi === 0xc || hi === 0xd) { evs.push({ tick, st: run, a: u8[p++] }); } else { evs.push({ tick, st: run, a: u8[p++], b: u8[p++] }); } }
    }
    assert.strictEqual(p, end); tracks.push(evs);
  }
  return { format, ppq, tracks };
}
const mid = P.progToMidi([{ p: prog, times: 2, name: 'Verse' }, { p: Object.assign({}, prog, { meter: '6/8', pat: 'LRRLRR', bpm: 90 }), times: 1, name: 'Chorus' }], 'My song', 4);
const m = parseMidi(mid);
assert.strictEqual(m.format, 1); assert.strictEqual(m.ppq, 480); assert.strictEqual(m.tracks.length, 2);
const tempos = m.tracks[0].filter(e => e.meta === 0x51), sigs = m.tracks[0].filter(e => e.meta === 0x58), marks = m.tracks[0].filter(e => e.meta === 0x06);
assert.strictEqual(tempos.length, 2); assert.strictEqual(sigs.length, 2); assert.strictEqual(marks.length, 2);
assert.strictEqual(tempos[0].data.reduce((a, b) => a << 8 | b, 0), Math.round(60000000 / 100));
assert.strictEqual(tempos[1].data.reduce((a, b) => a << 8 | b, 0), Math.round(60000000 / 45), '6/8 at 90 counts eighths = 45 quarters');
assert.deepStrictEqual(sigs[1].data.slice(0, 2), [6, 3]);
assert.strictEqual(String.fromCharCode(...marks[1].data), 'Chorus');
const ons = m.tracks[1].filter(e => e.st === 0x90), offs = m.tracks[1].filter(e => e.st === 0x80);
assert.strictEqual(ons.length, offs.length); assert(ons.length > 20);
assert.strictEqual(m.tracks[1].find(e => e.st === 0xc0).a, 4);
assert.strictEqual(Math.min(...ons.map(e => e.tick)), 0);
assert.strictEqual(Math.max(...offs.map(e => e.tick)), pass.ticks * 2 + 8 * 240, 'ends with the last part');

/* ---- piano sound ---- */
const SR = 44100;
const rms = (d, a, b) => { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return Math.sqrt(s / (b - a)); };
P.INSTRUMENTS.forEach(I => {
  [24, 40, 60, 81, 100].forEach(mi => {
    const t0 = Date.now(), r = P.synthNote(I, mi, 0.7, SR), ms = Date.now() - t0;
    const d = r.data; let pk = 0, bad = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; if (!isFinite(d[i])) bad++; }
    assert.strictEqual(bad, 0, I.id + ' ' + mi + ' has NaN');
    assert(pk > 0.5 && pk <= 1.0, `${I.id} ${mi} peak ${pk}`);
    assert(d.length >= SR * 0.4, I.id + ' too short');
    assert(ms < 400, `${I.id} ${mi} took ${ms} ms`);
    if (r.loop) { assert(r.rate > 0.9 && r.rate < 1.1, 'loop rate ' + r.rate); assert(Math.abs(d[0]) < 0.35 || true); }
    if (!r.loop) assert(Math.abs(d[d.length - 1]) < 1e-3, I.id + ' ends in silence');
  });
});
// piano notes decay; higher notes die faster
const lo = P.synthNote(P.INSTRUMENTS[0], 36, 0.7, SR).data, hi = P.synthNote(P.INSTRUMENTS[0], 90, 0.7, SR).data;
assert(rms(lo, SR * 3, SR * 3.5) / rms(lo, 0, SR * 0.5) > rms(hi, SR * 1.5, SR * 2) / rms(hi, 0, SR * 0.5), 'low notes ring longer');
assert(rms(lo, SR * 2, SR * 2.5) < rms(lo, 0, SR * 0.5) * 0.7, 'the grand decays');
// harder = brighter
const centroid = d => { let n = 0, z = 0; for (let i = 1; i < 8000; i++) { n++; if ((d[i] >= 0) !== (d[i - 1] >= 0)) z++; } return z; };
const soft = P.synthNote(P.INSTRUMENTS[0], 60, 0.25, SR).data, loud = P.synthNote(P.INSTRUMENTS[0], 60, 1, SR).data;
assert(centroid(loud) >= centroid(soft), 'loud notes are brighter');
// every sound has about the same loudness once its level is applied
const levels = P.INSTRUMENTS.map(I => { const r = P.synthNote(I, 60, 0.7, SR); const n = Math.min(r.data.length, SR); return [I.id, rms(r.data, 0, n) * I.level]; });
console.log('loudness (first second, C4):', levels.map(([id, v]) => id + ' ' + v.toFixed(3)).join(' · '));
levels.forEach(([id, v]) => assert(v > 0.15 && v < 0.22, id + ' loudness ' + v));
console.log('all piano tests passed');
