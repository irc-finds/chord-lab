// Piano import: MIDI files and Guitar Pro scores -> piano progressions.
// 1. midiParse / gpToSong turn a file into a plain "song": { title, ppq, bars: [{start, num, den, tempo, section, repeatStart, repeatCount}],
//    tracks: [{ name, kind: bass|guitar|keys|other|drums, program, notes: [{t, d, m, v}] }] } (times in ticks).
// 2. autoSelect picks the chord tracks and the bass track; transcribe turns them into piano progressions (one per part of the song):
//    chords per count (named with the chord engine), a piano voicing of each with smooth voice leading, the bass note in the left hand,
//    and the rhythm the band plays as a pattern (B both, L bass, R chords, - nothing).
// Works without a page; `lib` carries what the piano page already has: { candidates, autoVoice, bassNote, nearestMidi, mod12, METERS, countsOf }.

const GM_FAMILIES = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'Ethnic', 'Percussive', 'Sound effects'];

function midiParse(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const str = (p, n) => String.fromCharCode(...u8.subarray(p, p + n));
  if (u8.length < 14 || str(0, 4) !== 'MThd') return { error: 'This is not a MIDI file.' };
  const hl = dv.getUint32(4), ntrk = dv.getUint16(10), div = dv.getUint16(12);
  if (div & 0x8000) return { error: 'This MIDI file counts time in frames, which Chord Lab does not read. Export it with beats instead.' };
  const ppq = div || 480;
  let p = 8 + hl;
  const tempos = [], sigs = [], markers = [], tracks = [];
  let title = '', maxT = 0;
  for (let ti = 0; ti < ntrk && p + 8 <= u8.length; ti++) {
    if (str(p, 4) !== 'MTrk') { p += 8 + dv.getUint32(p + 4); continue; }
    const len = dv.getUint32(p + 4), end = Math.min(u8.length, p + 8 + len); p += 8;
    let t = 0, run = 0, tname = '';
    const prog = new Array(16).fill(null), open = new Map(), chNotes = Array.from({ length: 16 }, () => []);
    const vlq = () => { let v = 0, b; do { b = u8[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80 && p < end); return v; };
    while (p < end) {
      t += vlq(); let st = u8[p];
      if (st === undefined) break;
      if (st === 0xff) {
        const type = u8[p + 1]; p += 2; const l = vlq(), d = u8.subarray(p, p + l); p += l;
        if (type === 0x51 && l === 3) tempos.push({ t, bpm: 60e6 / ((d[0] << 16) | (d[1] << 8) | d[2]) });
        else if (type === 0x58 && l >= 2) sigs.push({ t, num: d[0], den: Math.pow(2, d[1]) });
        else if (type === 0x03) { tname = new TextDecoder('utf-8').decode(d).trim(); if (ti === 0 && !title) title = tname; }
        else if (type === 0x06 || type === 0x07) markers.push({ t, text: new TextDecoder('utf-8').decode(d).trim() });
        else if (type === 0x2f) break;
        continue;
      }
      if (st === 0xf0 || st === 0xf7) { p++; const l = vlq(); p += l; continue; }
      if (st & 0x80) { run = st; p++; } else st = run;
      const cmd = st & 0xf0, ch = st & 0x0f;
      if (cmd === 0xc0) { if (prog[ch] === null) prog[ch] = u8[p]; p += 1; }
      else if (cmd === 0xd0) p += 1;
      else {
        const a = u8[p], b = u8[p + 1]; p += 2;
        if (cmd === 0x90 && b > 0) { const k = ch * 128 + a; if (!open.has(k)) open.set(k, []); open.get(k).push({ t, v: b }); }
        else if (cmd === 0x80 || (cmd === 0x90 && b === 0)) {
          const k = ch * 128 + a, q = open.get(k);
          if (q && q.length) { const o = q.shift(); chNotes[ch].push({ t: o.t, d: Math.max(1, t - o.t), m: a, v: o.v / 127 }); }
        }
      }
    }
    open.forEach((q, k) => q.forEach(o => chNotes[k >> 7].push({ t: o.t, d: Math.max(1, t - o.t), m: k & 127, v: o.v / 127 })));
    maxT = Math.max(maxT, t);
    const used = chNotes.map((n, i) => [i, n]).filter(x => x[1].length);
    used.forEach(([ch, notes]) => {
      notes.sort((a, b) => a.t - b.t || a.m - b.m);
      const pr = prog[ch] === null ? 0 : prog[ch], drums = ch === 9;
      const nm = tname && used.length === 1 ? tname : (tname ? tname + ' · ' : '') + (drums ? 'Drums' : GM_FAMILIES[pr >> 3] + ' (ch ' + (ch + 1) + ')');
      let kind = drums ? 'drums' : (pr >= 32 && pr <= 39) || /bass/i.test(tname) ? 'bass' : (pr >= 24 && pr <= 31) || /guit|gtr/i.test(tname) ? 'guitar' : pr < 8 || (pr >= 16 && pr <= 23) ? 'keys' : 'other';
      tracks.push({ name: nm, kind, program: pr, notes });
    });
  }
  if (!tracks.length) return { error: 'No notes found in this MIDI file.' };
  tempos.sort((a, b) => a.t - b.t); sigs.sort((a, b) => a.t - b.t);
  const lastNote = Math.max(...tracks.map(tr => tr.notes.reduce((m, n) => Math.max(m, n.t + n.d), 0)));
  return { title, ppq, bars: buildBars(ppq, sigs, tempos, markers, lastNote), tracks };
}
function buildBars(ppq, sigs, tempos, markers, endT) {
  const bars = []; let start = 0, si = -1;
  const tempoAt = t => { let b = 120; tempos.forEach(x => { if (x.t <= t) b = x.bpm; }); if (!tempos.length || tempos[0].t > 0) { if (t < (tempos[0] ? tempos[0].t : 0) && tempos.length) b = tempos[0].bpm; } return b; };
  while (start < endT && bars.length < 3000) {
    while (si + 1 < sigs.length && sigs[si + 1].t <= start) si++;
    const num = si >= 0 ? sigs[si].num : 4, den = si >= 0 ? sigs[si].den : 4, len = ppq * 4 * num / den;
    const mk = markers.filter(x => x.t >= start && x.t < start + len);
    bars.push({ start, num, den, tempo: tempoAt(start), section: mk.length ? mk[0].text : null, repeatStart: false, repeatCount: 0 });
    start += len;
  }
  return bars;
}

// alphaTab score -> song
function gpToSong(score) {
  const TPQ = 960, bars = [];
  let tempo = score.tempo || 120;
  score.masterBars.forEach(mb => {
    if (mb.tempoAutomations && mb.tempoAutomations.length) tempo = mb.tempoAutomations[0].value;
    bars.push({ start: mb.start || 0, num: mb.timeSignatureNumerator, den: mb.timeSignatureDenominator, tempo,
      section: mb.section ? (mb.section.text || mb.section.marker || '').trim() : null, repeatStart: !!mb.isRepeatStart, repeatCount: mb.repeatCount > 1 ? mb.repeatCount : 0 });
  });
  const tracks = [];
  score.tracks.forEach(tr => {
    const sf = tr.staves[0]; if (!sf) return;
    const tun = sf.stringTuning && sf.stringTuning.tunings ? sf.stringTuning.tunings.slice().reverse() : [], capo = sf.capo || 0, n = tun.length;
    const program = tr.playbackInfo ? tr.playbackInfo.program : 0;
    const notes = [];
    sf.bars.forEach((bar, bi) => {
      const mb = score.masterBars[bi]; if (!mb) return;
      const bs = bars[bi].start;
      bar.voices.forEach(v => v.beats.forEach(bt => {
        if (bt.isRest || !bt.notes.length) return;
        let rel = bt.playbackStart; if (bs > 0 && rel >= bs) rel -= bs;
        const t = bs + rel, d = bt.playbackDuration || TPQ;
        bt.notes.forEach(x => {
          if (x.isDead) return;
          let m = Number.isFinite(x.realValue) && x.realValue > 0 ? x.realValue : (n && x.string >= 1 && x.string <= n ? tun[x.string - 1] + x.fret + capo : null);
          if (m === null || m === undefined) return;
          if (x.isTieDestination) {
            for (let k = notes.length - 1; k >= 0 && k > notes.length - 40; k--) if (notes[k].m === m && notes[k].t + notes[k].d >= t - 8) { notes[k].d = t + d - notes[k].t; break; }
            return;
          }
          notes.push({ t, d, m, v: 0.8 });
        });
      }));
    });
    if (!notes.length) return;
    notes.sort((a, b) => a.t - b.t || a.m - b.m);
    const perc = !!sf.isPercussion, name = tr.name || 'Track ' + (tracks.length + 1);
    const kind = perc ? 'drums' : (/bass/i.test(name) || (program >= 32 && program <= 39) || n === 4 || (n === 5 && tun[0] < 30)) ? 'bass' : n >= 4 || (program >= 24 && program <= 31) ? 'guitar' : program < 8 ? 'keys' : 'other';
    tracks.push({ name, kind, program, notes });
  });
  if (!tracks.length) return { error: 'No notes found in this file.' };
  return { title: score.title || '', artist: score.artist || '', ppq: TPQ, bars, tracks };
}

// ---- Hookpad (.hookpad = zip with project.json; melody in scale degrees, chords as degree + type) -> song ----
function zipEntries(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) return [];
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = [];
  for (let i = 0; i < n && p + 46 <= u8.length && dv.getUint32(p, true) === 0x02014b50; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    let name = ''; for (let k = 0; k < nl; k++) name += String.fromCharCode(u8[p + 46 + k]);
    out.push({ name, method, csize, off }); p += 46 + nl + xl + cl;
  }
  return out;
}
async function zipRead(u8, ent) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), o = ent.off;
  const start = o + 30 + dv.getUint16(o + 26, true) + dv.getUint16(o + 28, true), raw = u8.subarray(start, start + ent.csize);
  if (ent.method === 0) return raw;
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(raw); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  return new Uint8Array(require('zlib').inflateRawSync(Buffer.from(raw)));
}
const HP_SCALES = { major: [0, 2, 4, 5, 7, 9, 11], ionian: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], locrian: [0, 1, 3, 5, 6, 8, 10], harmonicminor: [0, 2, 3, 5, 7, 8, 11], melodicminor: [0, 2, 3, 5, 7, 9, 11], harmonicmajor: [0, 2, 4, 5, 7, 8, 11] };
function hpScale(name) { return HP_SCALES[String(name || 'major').toLowerCase().replace(/[^a-z]/g, '')] || HP_SCALES.major; }
function hpPc(name) { const m = /^([A-Ga-g])([#b♯♭]*)/.exec(String(name || 'C')); if (!m) return 0; let pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()]; for (const c of m[2]) pc += (c === '#' || c === '♯') ? 1 : -1; return ((pc % 12) + 12) % 12; }
// pitch of scale degree d (1-based, may exceed 7) in a scale with tonic pc, as semitones above the tonic
function hpDeg(sc, d) { const i = d - 1, o = Math.floor(i / 7); return sc[((i % 7) + 7) % 7] + 12 * o; }
function hookpadToSong(proj) {
  const PPQ = 480, tk = b => Math.round((b - 1) * PPQ);
  const keys = (proj.keys && proj.keys.length ? proj.keys : [{ beat: 1, scale: 'major', tonic: 'C' }]).slice().sort((a, b) => a.beat - b.beat);
  const keyAt = b => { let k = keys[0]; keys.forEach(x => { if (x.beat <= b + 1e-6) k = x; }); return k; };
  const melody = [], chordNotes = [], bassNotes = [];
  (proj.notes || []).forEach(n => {
    if (n.isRest) return;
    const k = keyAt(n.beat), sc = hpScale(k.scale), m = /^([b#]*)(\d)$/.exec(String(n.sd)); if (!m) return;
    let acc = 0; for (const c of m[1]) acc += c === '#' ? 1 : -1;
    const midi = 60 + hpPc(k.tonic) + hpDeg(sc, Number(m[2])) + acc + 12 * (n.octave || 0);
    melody.push({ t: tk(n.beat), d: Math.max(30, Math.round(n.duration * PPQ)), m: midi, v: 0.8 });
  });
  (proj.chords || []).forEach(c => {
    if (c.isRest) return;
    const k = keyAt(c.beat), tonic = hpPc(k.tonic);
    let sc = hpScale(c.borrowed || k.scale), root = Number(c.root) || 1, base = hpDeg(sc, root), deg = null;
    let third = null;
    if (c.applied) { // secondary chord: built on the 5th (or 7th) above the chosen degree of the key
      const target = hpDeg(hpScale(k.scale), Number(c.applied)); base = target + (root === 7 ? 11 : 7); sc = root === 7 ? HP_SCALES.locrian : HP_SCALES.mixolydian; root = 1;
    }
    const size = Math.max(5, Number(c.type) || 5), count = size >= 13 ? 7 : size >= 11 ? 6 : size >= 9 ? 5 : size >= 7 ? 4 : 3;
    const steps = []; for (let i = 0; i < count; i++) steps.push(hpDeg(sc, root + 2 * i) - hpDeg(sc, root));
    const sus = (c.suspensions || [])[0]; if (sus) steps[1] = sus == 4 || sus === 'sus4' || sus === 4 ? hpDeg(sc, root + 3) - hpDeg(sc, root) : hpDeg(sc, root + 1) - hpDeg(sc, root);
    let pcs = steps.map(x => x);
    (c.adds || []).forEach(a => { const nn = Math.abs(parseInt(a && a.degree !== undefined ? a.degree : a, 10)); if (nn) pcs.push(hpDeg(sc, root + nn - 1) - hpDeg(sc, root) + (nn > 7 ? 0 : 0)); });
    (c.omits || []).forEach(a => { const nn = parseInt(a && a.degree !== undefined ? a.degree : a, 10); if (nn === 3) pcs = pcs.filter((_, i) => i !== 1); if (nn === 5) pcs = pcs.filter((_, i) => i !== 2); });
    let notes = pcs.map(x => 48 + tonic + base + x).sort((a, b) => a - b);
    while (notes[0] >= 54) notes = notes.map(x => x - 12);
    for (let i = 0; i < (c.inversion || 0) && i < notes.length - 1; i++) notes.push(notes.shift() + 12);
    // chords are read one per count, so an off-beat start (an anticipation) moves to the count it leads into
    const b0 = Math.round(c.beat), b1 = Math.max(b0 + 1, Math.round(c.beat + c.duration));
    const t = tk(b0), d = (b1 - b0) * PPQ;
    notes.forEach(m => chordNotes.push({ t, d, m, v: 0.7 }));
    let bm = Math.min(...notes); while (bm >= 48) bm -= 12; while (bm < 36) bm += 12;
    bassNotes.push({ t, d, m: bm, v: 0.8 });
  });
  if (!chordNotes.length) return { error: "That Hookpad file has no chords in it." };
  const metersIn = (proj.meters && proj.meters.length ? proj.meters : [{ beat: 1, numBeats: 4, beatUnit: 1 }]).slice().sort((a, b) => a.beat - b.beat);
  const sigs = metersIn.map(m => { const u = Number(m.beatUnit) || 1; return { t: tk(m.beat), num: m.numBeats, den: u === 1 ? 4 : u === 0.5 ? 8 : u === 2 ? 2 : 4 }; });
  const tempos = (proj.tempos && proj.tempos.length ? proj.tempos : [{ beat: 1, bpm: 120 }]).map(x => ({ t: tk(x.beat), bpm: x.bpm }));
  const markers = (proj.sections || []).map(x => ({ t: tk(x.beat || 1), text: String(x.name || x.text || x.title || '') })).filter(x => x.text);
  const last = Math.max(...chordNotes.map(n => n.t + n.d), ...melody.map(n => n.t + n.d));
  const endT = Math.max(tk(proj.endBeat || 0), last);
  const bars = buildBars(PPQ, sigs, tempos, markers, endT);
  const srt = a => a.sort((x, y) => x.t - y.t || x.m - y.m);
  const tracks = [{ name: 'Chords', kind: 'keys', program: 0, notes: srt(chordNotes) }, { name: 'Bass (chord roots)', kind: 'bass', program: 33, notes: srt(bassNotes) }];
  if (melody.length) tracks.push({ name: 'Melody', kind: 'other', program: 0, notes: srt(melody) });
  return { title: '', artist: '', ppq: PPQ, bars, tracks };
}

// how chordal a track is (share of its attacks that sound 3 or more notes together) and how many attacks it has
function trackStats(song, tr) {
  const win = song.ppq / 16; let on = 0, chordal = 0, i = 0; const n = tr.notes;
  while (i < n.length) { let j = i; while (j + 1 < n.length && n[j + 1].t - n[i].t <= win) j++; on++; if (j - i + 1 >= 3) chordal++; i = j + 1; }
  const pitches = n.map(x => x.m).sort((a, b) => a - b);
  return { notes: n.length, attacks: on, chordal: on ? chordal / on : 0, median: pitches.length ? pitches[pitches.length >> 1] : 0 };
}
function autoSelect(song) {
  const info = song.tracks.map((tr, i) => Object.assign({ i }, trackStats(song, tr)));
  const cand = info.filter(x => song.tracks[x.i].kind !== 'drums' && x.notes >= 3);
  let bass = cand.filter(x => song.tracks[x.i].kind === 'bass').sort((a, b) => b.notes - a.notes)[0];
  if (!bass) bass = cand.filter(x => x.median < 50 && x.chordal < 0.2 && song.tracks[x.i].kind !== 'keys').sort((a, b) => a.median - b.median)[0];
  let chords = cand.filter(x => (!bass || x.i !== bass.i) && song.tracks[x.i].kind !== 'bass' && x.chordal >= 0.25).sort((a, b) => b.chordal * b.attacks - a.chordal * a.attacks).slice(0, 3);
  if (!chords.length) chords = cand.filter(x => (!bass || x.i !== bass.i) && song.tracks[x.i].kind !== 'bass').sort((a, b) => b.notes - a.notes).slice(0, 1);
  return { chords: chords.map(x => x.i), bass: bass ? bass.i : -1, info };
}

const PI_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function transcribe(song, opt, lib) {
  const { candidates, autoVoice, bassNote, nearestMidi, mod12, METERS, countsOf } = lib;
  const follow = opt.follow !== false, perPart = opt.perPart || 8;
  const chordTr = opt.chords.map(i => song.tracks[i]).filter(Boolean), bassTr = opt.bass >= 0 ? song.tracks[opt.bass] : null;
  if (!chordTr.length && !bassTr) return { error: 'Pick at least one track to read.' };
  const cN = chordTr.flatMap(t => t.notes).sort((a, b) => a.t - b.t), bN = bassTr ? bassTr.notes.slice() : [];
  const bars = song.bars, ppq = song.ppq;
  const meterOf = b => { const k = b.num + '/' + b.den; return METERS[k] ? k : '4/4'; };
  const ctOf = b => meterOf(b).endsWith('/8') ? ppq / 2 : ppq;
  const barLen = b => ppq * 4 * b.num / b.den;
  // does the bar sound anything?
  const within = (arr, a, z) => arr.filter(n => n.t < z && n.t + n.d > a);
  const hasNotes = b => within(cN, b.start, b.start + barLen(b)).length || within(bN, b.start, b.start + barLen(b)).length;
  // ---- blocks ----
  const anyMark = bars.some(b => b.section);
  const blocks = []; let open = null, label = '';
  bars.forEach((b, bi) => {
    if (b.section) { const t = b.section.replace(/\s+/g, ' ').trim(); label = t && t.length <= 28 && !/^\*/.test(t) ? t : (!blocks.length ? 'Intro' : ''); open = null; }
    const moved = open && open.bars.length && (Math.abs(b.tempo - open.bars[0].tempo) >= 3 || meterOf(b) !== meterOf(open.bars[0]));
    const full = !anyMark && open && open.bars.length >= perPart;
    if (b.repeatStart || !open || b.section || moved || full) { open = { label: open && !b.section && !b.repeatStart && !moved ? '' : label, bars: [], times: 1 }; blocks.push(open); if (!b.section) label = ''; }
    open.bars.push(b);
    if (b.repeatCount > 1) { open.times = b.repeatCount; open = null; }
  });
  blocks.forEach(bl => { while (bl.bars.length && !hasNotes(bl.bars[bl.bars.length - 1])) bl.bars.pop(); while (bl.bars.length && !hasNotes(bl.bars[0])) bl.bars.shift(); });
  const live = blocks.filter(bl => bl.bars.length);
  if (!live.length) return { error: 'Nothing playable in those tracks.' };
  // ---- read each block ----
  const reads = [];
  live.forEach(bl => {
    const b0 = bl.bars[0], meter = meterOf(b0), ct = ctOf(b0), bc = countsOf(meter);
    // grid: the smallest of 1, 2, 3, 4 steps per count that fits nearly every attack
    const fr = [];
    bl.bars.forEach(b => { const z = b.start + barLen(b); [cN, bN].forEach(arr => arr.forEach(n => { if (n.t >= b.start && n.t < z) fr.push((n.t - b.start) / ct); })); });
    let sub = 4;
    for (const s of [1, 2, 3, 4]) { const ok = fr.filter(f => Math.abs(f * s - Math.round(f * s)) <= 0.2).length; if (!fr.length || ok / fr.length >= 0.9) { sub = s; break; } }
    const steps = bc * sub, stepT = ct / sub;
    // per count: what the band plays
    const counts = [], pats = [];
    bl.bars.forEach(b => {
      const z = b.start + barLen(b), pat = new Array(steps).fill('-');
      const cOn = new Array(steps).fill(false), bOn = new Array(steps).fill(false);
      cN.forEach(n => { if (n.t >= b.start && n.t < z) { const s = Math.min(steps - 1, Math.round((n.t - b.start) / stepT)); cOn[s] = true; } });
      bN.forEach(n => { if (n.t >= b.start && n.t < z) { const s = Math.min(steps - 1, Math.round((n.t - b.start) / stepT)); bOn[s] = true; } });
      for (let s = 0; s < steps; s++) pat[s] = cOn[s] && (bOn[s] || (!bassTr)) ? 'B' : cOn[s] ? 'R' : bOn[s] ? 'L' : '-';
      pats.push(pat.join(''));
      for (let c = 0; c < bc; c++) {
        const a = b.start + c * ct, e = a + ct, w = new Map(), rep = new Map();
        let tot = 0;
        within(cN, a, e).forEach(n => { const ov = Math.min(n.t + n.d, e) - Math.max(n.t, a), pc = mod12(n.m); w.set(pc, (w.get(pc) || 0) + ov); tot += ov; if (!rep.has(pc) || rep.get(pc).w < ov) rep.set(pc, { m: n.m, w: ov }); });
        let bm = null, bw = 0;
        within(bN, a, e).forEach(n => { const ov = Math.min(n.t + n.d, e) - Math.max(n.t, a); if (ov > bw * 1.05 || (ov >= bw * 0.95 && bm !== null && n.m < bm)) { bm = n.m; bw = Math.max(bw, ov); } });
        const mx = Math.max(0, ...w.values());
        const keep = [...w.entries()].filter(([, v]) => v >= mx * 0.18).map(([pc]) => pc);
        counts.push({ pcs: keep, rep, bm, tot: tot + bw });
      }
    });
    // chord of each count
    const meanTot = counts.reduce((a, c) => a + c.tot, 0) / (counts.length || 1);
    let prev = null, lastBass = null;
    const read = counts.map(c => {
      if (c.bm !== null) lastBass = c.bm; else if (lastBass !== null && c.pcs.includes(mod12(lastBass))) c = Object.assign({}, c, { bm: lastBass });
      if ((!c.pcs.length && c.bm === null) || c.tot < meanTot * 0.12) return prev ? Object.assign({}, prev, { hold: true }) : null;
      let midis = c.pcs.map(pc => c.rep.get(pc).m);
      let r;
      if (!midis.length && c.bm !== null) midis = [c.bm, c.bm + 7];
      const useBass = follow && c.bm !== null;
      const list = useBass ? [c.bm].concat(midis.filter(m => m !== c.bm)) : midis;
      const cs = candidates(list);
      const cc = cs[0];
      const pcs = [...new Set(midis.map(mod12))];
      if (useBass && !pcs.includes(mod12(c.bm))) pcs.push(mod12(c.bm));
      const root = cc ? cc.root : mod12(list[0]);
      const bass = useBass ? mod12(c.bm) : (cc && cc.slash ? cc.bass : root);
      r = { root, bass, pcs: pcs.sort((a, b) => mod12(a - root) - mod12(b - root)), key: root + ':' + pcs.slice().sort((a, b) => a - b).join(',') + ':' + bass };
      prev = r; return r;
    });
    // fill leading holes with the first chord
    const firstReal = read.find(x => x);
    if (!firstReal) return;
    for (let i = 0; i < read.length; i++) if (!read[i]) read[i] = Object.assign({}, firstReal, { hold: true });
    // runs of equal chords -> chips
    const chips = []; let vPrev = null, i = 0;
    const mk = (r, len, bars) => {
      const iv = r.pcs.map(pc => mod12(pc - r.root));
      let ivs = [...new Set(iv)].sort((a, b) => a - b);
      for (const drop of [7, 5, 9, 2, 3]) { if (ivs.length > 5 && ivs.includes(drop) ) ivs = ivs.filter(x => x !== drop); }
      let notes, split;
      if (ivs.length >= 3) { const v = autoVoice(r.root, ivs, vPrev, r.bass, false); notes = v.notes; split = v.split; vPrev = v.rh; }
      else {
        const lh = bassNote(r.bass); let m = nearestMidi(r.root, 62); while (m < 55) m += 12;
        const rh = [m]; ivs.filter(x => x).forEach(x => { let q = rh[rh.length - 1]; q += ((r.root + x - q) % 12 + 12) % 12 || 12; rh.push(q); });
        notes = [lh].concat(rh); split = rh[0]; vPrev = rh;
      }
      const chip = { notes, split, root: r.root }; if (r.bass !== r.root) chip.bass = r.bass;
      if (bars) chip.bars = bars; else chip.beats = len; chips.push(chip);
    };
    while (i < read.length) {
      let j = i; while (j + 1 < read.length && read[j + 1].key === read[i].key) j++;
      let len = j - i + 1, at = i;
      while (len > 0) {
        if (at % bc === 0 && len >= bc) { const nb = len >= bc * 4 ? 4 : len >= bc * 2 ? 2 : 1; mk(read[i], 0, nb); at += nb * bc; len -= nb * bc; }
        else { const take = Math.min(len, at % bc ? bc - (at % bc) : Math.min(len, bc - 1 || 1), 8); mk(read[i], take, 0); at += take; len -= take; }
      }
      i = j + 1;
    }
    // the bar pattern most bars use
    const freq = new Map(); pats.forEach(p => { if (/[^-]/.test(p)) freq.set(p, (freq.get(p) || 0) + 1); });
    let pat = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]; pat = pat ? pat[0] : 'B' + '-'.repeat(steps - 1);
    const q = b0.tempo, bpm = Math.max(40, Math.min(240, Math.round(meter.endsWith('/8') ? q * 2 : q)));
    reads.push({ label: bl.label, times: bl.times, bars: bl.bars.length, p: { name: '', chords: chips, sub, pat, bpm, loop: false, meter, pedal: true, bass: 'written', swing: 0, human: true } });
  });
  if (!reads.length) return { error: 'Could not find chords in those tracks.' };
  // name the parts, share identical ones
  const sig = r => JSON.stringify([r.p.chords.map(c => [c.notes.join(','), c.bars || 0, c.beats || 0]), r.p.pat, r.p.sub, r.p.bpm, r.p.meter]);
  const uniq = new Map(), parts = []; let letter = 0;
  reads.forEach(r => {
    const k = sig(r); let u = uniq.get(k);
    if (!u) { u = { p: r.p, labels: [] }; uniq.set(k, u); u.fallback = 'Part ' + (letter < 26 ? PI_LETTERS[letter] : PI_LETTERS[Math.floor(letter / 26) - 1] + PI_LETTERS[letter % 26]); letter++; }
    if (r.label && !u.labels.includes(r.label)) u.labels.push(r.label);
    const last = parts[parts.length - 1];
    if (last && last.u === u) last.times += r.times; else parts.push({ u, times: r.times });
  });
  uniq.forEach(u => { u.p.name = u.labels.length ? u.labels.join(' / ') : u.fallback; });
  const names = new Map(); uniq.forEach(u => { names.set(u.p.name, (names.get(u.p.name) || 0) + 1); });
  const seen = new Map(); uniq.forEach(u => { if (names.get(u.p.name) > 1) { const k = (seen.get(u.p.name) || 0) + 1; seen.set(u.p.name, k); if (k > 1) u.p.name += ' ' + k; } });
  return { parts: parts.map(x => ({ name: x.u.p.name, times: x.times, p: x.u.p })), progs: [...uniq.values()].map(u => u.p) };
}
if (typeof module !== 'undefined') module.exports = { zipEntries, zipRead, hookpadToSong, midiParse, gpToSong, trackStats, autoSelect, transcribe, buildBars };
