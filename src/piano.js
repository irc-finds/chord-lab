/* ---------- piano library: voicings, hands, fingering, scales, progression events, MIDI file, piano synth ----------
   Pure functions only (nothing here touches the page), so the Node tests can load this file and build.py can paste it into piano.html. */
const mod12 = n => ((n % 12) + 12) % 12;
const clampN = (x, a, b) => Math.min(b, Math.max(a, x));
const midiFreq = m => 440 * Math.pow(2, (m - 69) / 12);
const BLACK_PCS = [1, 3, 6, 8, 10];
const isBlackKey = m => BLACK_PCS.includes(mod12(m));
const octaveOf = m => Math.floor(m / 12) - 1;
const PC_NAMES = {
  sharp: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
  flat: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'],
  esSharp: ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'],
  esFlat: ['Do', 'Reb', 'Re', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si']
};
// the pitch class nearest to `near` (a MIDI note) that has pitch class pc
function nearestMidi(pc, near) { const d = mod12(pc - near); return d <= 6 ? near + d : near + d - 12; }
// the note with pitch class pc in the octave that starts at `lo` (default C2..B2): where a left hand plays bass
function bassNote(pc, lo = 36) { return lo + mod12(pc - lo); }

/* ---------- chord tones ---------- */
// chord types for the chord builder: [what you type after the root, what it's called]
const CHORD_TYPES = [
  ['', 'major'], ['m', 'minor'], ['7', 'dominant 7'], ['maj7', 'major 7'], ['m7', 'minor 7'], ['6', 'major 6'], ['m6', 'minor 6'],
  ['dim', 'diminished'], ['dim7', 'diminished 7'], ['m7b5', 'half-diminished (m7b5)'], ['aug', 'augmented'], ['sus2', 'sus2'], ['sus4', 'sus4'],
  ['add9', 'add9'], ['madd9', 'minor add9'], ['9', 'dominant 9'], ['maj9', 'major 9'], ['m9', 'minor 9'], ['11', '11'], ['m11', 'minor 11'], ['13', '13'],
  ['7b9', '7b9'], ['7#9', '7#9'], ['7#11', '7#11'], ['7alt', '7alt'], ['m(maj7)', 'minor-major 7'], ['maj7#11', 'major 7 #11'], ['6/9', '6/9'], ['5', 'power chord (5)']
];
// put the tones of a chord in stacked-thirds order (root, 3rd, 5th, 7th, 9th, 11th, 13th). `ds` = semitones above the root.
function stackOrder(ds) {
  const S = new Set(ds), h = x => S.has(x), third = h(3) || h(4), seventh = h(10) || h(11);
  const rank = d => {
    if (d === 0) return 0;
    if (d === 1) return 4;
    if (d === 2) return third ? 4 : 1;
    if (d === 3) return h(4) ? 4 : 1;
    if (d === 4) return 1;
    if (d === 5) return third ? 5 : 1;
    if (d === 6) return h(7) ? 5 : 2;
    if (d === 7) return 2;
    if (d === 8) return h(7) ? 6 : 2;
    if (d === 9) return seventh ? 6 : 3;
    return 3;
  };
  return [...S].sort((a, b) => rank(a) - rank(b) || a - b);
}
// a closed voicing: the inv-th inversion of `order`, with its lowest note exactly `low`
function closedAt(root, order, inv, low) {
  const rot = order.slice(inv).concat(order.slice(0, inv)), notes = [low];
  for (let i = 1; i < rot.length; i++) { let m = notes[i - 1] + 1; while (mod12(m - root) !== rot[i]) m++; notes.push(m); }
  return notes;
}
// the inv-th inversion of a stacked chord: that tone goes lowest, the ones under it move up past it; the whole thing is then
// moved by octaves until its lowest note is as near `near` as it can be
function inversion(order, root, inv, near) {
  const base = closedAt(root, order, 0, nearestMidi(root + order[0], 60)), b = base[inv];
  const v = base.map(m => { while (m < b) m += 12; return m; }).sort((x, y) => x - y);
  const k = Math.round((near - v[0]) / 12);
  return v.map(m => m + 12 * k);
}
// the same, but for any list of intervals in the order given, each above the one before, lowest near `near`
function stackAt(root, order, near) { return closedAt(root, order, 0, nearestMidi(root + order[0], near)); }
const sum = a => a.reduce((x, y) => x + y, 0), avg = a => a.length ? sum(a) / a.length : 0;
const span = a => a.length ? Math.max(...a) - Math.min(...a) : 0;

/* ---------- voicings ---------- */
const INV_NAMES = ['Root position', '1st inversion', '2nd inversion', '3rd inversion', '4th inversion', '5th inversion'];
// All the ways to play a chord (from parseChordName's spec) on a piano, best first.
// Each: { kind, tag: closed|open|jazz, label, how, lh[], rh[], notes[], split, score, fingers: {lh, rh} }
//   split = the lowest right-hand note: everything under it belongs to the left hand.
function buildVoicings(spec) {
  const root = spec.root, req = spec.req.slice(), opt = spec.opt.slice();
  const slash = spec.bass !== null && spec.bass !== undefined && spec.bass !== root, bassPc = slash ? spec.bass : root;
  const has = d => req.includes(d);
  const third = has(4) ? 4 : has(3) ? 3 : null;
  const seventh = has(11) ? 11 : has(10) ? 10 : (has(9) && spec.names && spec.names[9] === 'bb7') ? 9 : null;
  const fifthD = [7, 6, 8].find(d => has(d) || opt.includes(d));
  const full = stackOrder(req.concat(opt.includes(7) && !has(7) ? [7] : []));
  const lean = stackOrder(req);
  // up to five notes go in one hand; a bigger chord (7alt, 13th with colours) leaves the root to the left hand
  const tones = full.length <= 5 ? full : lean.length <= 5 ? lean : lean.filter(d => d !== 0);
  const out = [], seen = new Set();
  const score = (lh, rh) => {
    let s = 0;
    if (rh.length) s += Math.abs(avg(rh) - 66) * 0.07 + Math.max(0, span(rh) - 9) * 0.25;
    if (lh.length) s += Math.abs(avg(lh) - 44) * 0.05 + Math.max(0, span(lh) - 12) * 0.25;
    return s + (lh.length + rh.length) * 0.05;
  };
  const mk = (kind, tag, label, how, lh, rh, bias) => {
    if (lh.length && rh.length && Math.max(...lh) >= Math.min(...rh)) return;
    if (lh.length > 5 || rh.length > 5 || span(lh) > 19 || span(rh) > 19) return;   // nobody has a hand that big
    const notes = lh.concat(rh).sort((a, b) => a - b), key = notes.join(',');
    if (seen.has(key) || notes.some(m => m < 21 || m > 108)) return;
    seen.add(key);
    const split = rh.length ? Math.min(...rh) : Math.max(...lh) + 1;
    out.push({ kind, tag, label, how, lh, rh, notes, split, score: score(lh, rh) + bias, fingers: { lh: fingering(lh, 'L'), rh: fingering(rh, 'R') } });
  };
  const bass1 = [bassNote(bassPc)];
  // closed inversions: with the bass note in the left hand, and (when the lowest note is right) the right hand alone
  for (let inv = 0; inv < tones.length; inv++) {
    const rh = inversion(tones, root, inv, 63), lowPc = mod12(rh[0]);
    mk('bass', 'closed', INV_NAMES[inv], slash ? 'LH bass note, RH chord' : 'LH root, RH chord', bass1, rh, 0.02 * inv);
    if (tones.includes(0) && (!slash || lowPc === bassPc)) mk('inv', 'closed', INV_NAMES[inv] + (slash ? ' (bass note lowest)' : ''), 'Right hand only', [], rh, 0.3 + 0.06 * inv);
  }
  // octave in the left hand
  for (let inv = 0; inv < Math.min(2, tones.length); inv++) {
    const b = bassNote(bassPc), lh = [b, b + 12];
    let rh = inversion(tones, root, inv, 64);
    while (Math.min(...rh) <= lh[1] + 1) rh = rh.map(m => m + 12);
    mk('oct', 'closed', INV_NAMES[inv] + ' + bass octave', 'LH octave, RH chord', lh, rh, 0.35 + 0.05 * inv);
  }
  if (!slash) {
    // drop 2 and drop 3: open up a 4-note chord by dropping one note an octave (right hand only)
    if (tones.length >= 4 && tones.includes(0)) for (let inv = 0; inv < tones.length; inv++) {
      const c = inversion(tones, root, inv, 64), n = c.length;
      [[2, 'Drop 2', 0.55], [3, 'Drop 3', 0.75]].forEach(([k, name, bias]) => {
        if (n < k) return;
        let v = c.map((m, i) => i === n - k ? m - 12 : m).sort((a, b) => a - b);
        if (Math.min(...v) < 52) v = v.map(m => m + 12);
        mk('drop' + k, 'open', `${name}, ${INV_NAMES[inv].toLowerCase()}`, 'Right hand only', [], v, bias + 0.03 * inv);
      });
    }
    // wide: root and fifth in the left hand, the rest spread in the right
    const fiveD = fifthD === undefined ? 7 : fifthD;
    let rest = tones.filter(d => d !== 0 && d !== fiveD);
    if (rest.length === 1) rest = rest.concat([0]);
    if (rest.length) {
      const lh = [bassNote(root), bassNote(root) + fiveD];
      let rh = stackAt(root, rest, 62);
      while (Math.min(...rh) < lh[1] + 4) rh = rh.map(m => m + 12);
      mk('wide', 'open', 'Wide: root + 5th, then the rest', 'LH root and 5th, RH the other notes', lh, rh, 0.5);
    }
    if (third !== null && seventh !== null) {
      const hasExt = req.some(d => [1, 2, 5, 9].includes(d) && d !== seventh);
      const jb = hasExt ? 0.1 : 0.45;
      // shells: root, 7th and 3rd in the left hand (the plain skeleton, so only when nothing altered has to be said)
      const R = bassNote(root, 40), altered = req.some(d => d !== 0 && d !== third && d !== seventh && ![2, 5, 7, 9].includes(d));
      if (!altered) {
        mk('shell', 'jazz', 'Shell: root, 7th, 3rd', 'Left hand only', [R, R + seventh, R + third + 12], [], jb + 0.2);
        mk('shell', 'jazz', 'Shell: root, 3rd, 7th', 'Left hand only', [R, R + third, R + seventh], [], jb + 0.3);
      }
      // root and 7th in the left hand, 3rd, 5th and the colour notes in the right
      let rest2 = tones.filter(d => d !== 0 && d !== seventh);
      if (rest2.length) {
        const lh = [R, R + seventh];
        let rh = stackAt(root, rest2, 62);
        while (Math.min(...rh) <= lh[1] + 2) rh = rh.map(m => m + 12);
        mk('shell2', 'jazz', 'Root + 7th, then the rest', 'LH root and 7th, RH the other notes', lh, rh, jb);
      }
      // rootless voicings (Bill Evans style): the left hand plays the root, the right 3-5-7-9 or 7-9-3-5
      const nineD = has(1) ? 1 : (has(2) || opt.includes(2)) ? 2 : (has(3) && third === 4) ? 3 : 2;
      const thirteen = has(9) && seventh !== 9 ? 9 : (has(8) && has(7)) ? 8 : null;
      const five = thirteen !== null ? thirteen : (fifthD !== undefined ? fifthD : 7);
      const A = [third, five, seventh, nineD], B = [seventh, nineD, third, five];
      const covered = new Set([0, third, seventh, five, nineD]);
      if (new Set(A).size === 4 && req.every(d => covered.has(d))) {
        mk('rootlessA', 'jazz', 'Rootless A (3-5-7-9)', 'LH root, RH 3rd up to 9th', bass1, stackAt(root, A, 57), jb + 0.05);
        mk('rootlessB', 'jazz', 'Rootless B (7-9-3-5)', 'LH root, RH 7th up to 5th', bass1, stackAt(root, B, 56), jb + 0.1);
      }
    }
  }
  out.sort((a, b) => a.score - b.score);
  return out;
}

// Suggested fingering for the notes one hand plays (ascending), e.g. "1 3 5". Not a rule, just where most players would start.
function fingering(notes, hand) {
  const n = notes.length, sp = span(notes);
  if (n < 2) return '';
  let f;
  if (n === 2) f = sp <= 4 ? ['1', '3'] : ['1', '5'];
  else if (n === 3) f = sp <= 4 ? ['1', '2', '3'] : ['1', '3', '5'];
  else if (n === 4) f = ['1', '2', '3', '5'];
  else if (n === 5) f = ['1', '2', '3', '4', '5'];
  else return '';
  if (hand === 'L') f = f.slice().reverse();
  return f.join(' ');
}

// A re-voiced chord: root (and bass) in the left hand, the right hand as the closed inversion nearest to prevRh.
function autoVoice(root, intervals, prevRh, bassPc, octave) {
  const order = stackOrder(intervals);
  let best = null;
  for (let inv = 0; inv < order.length; inv++) for (let k = -2; k <= 2; k++) {
    const rh = inversion(order, root, inv, 60).map(m => m + 12 * k), top = rh[rh.length - 1], mean = avg(rh);
    let s;
    if (prevRh && prevRh.length) s = Math.abs(mean - avg(prevRh)) + 0.4 * Math.abs(rh[0] - prevRh[0]) + 0.4 * Math.abs(top - prevRh[prevRh.length - 1]);
    else s = Math.abs(mean - 64);
    s += Math.max(0, top - 79) * 2 + Math.max(0, 55 - rh[0]) * 2 + Math.max(0, span(rh) - 12) * 3;
    if (!best || s < best.s) best = { s, rh };
  }
  const b = bassNote(bassPc === undefined || bassPc === null ? root : bassPc), lh = octave ? [b, b + 12] : [b];
  return { lh, rh: best.rh, notes: lh.concat(best.rh), split: best.rh[0] };
}

/* ---------- can two hands play it? ---------- */
// reach = the widest span (in semitones) one hand covers: 12 octave, 14 ninth, 16 tenth, 19 twelfth
function handProblem(notes, split, reach) {
  const lh = notes.filter(m => m < split), rh = notes.filter(m => m >= split);
  for (const [hand, arr] of [['left', lh], ['right', rh]]) {
    if (arr.length > 5) return { kind: 'count', hand, n: arr.length };
    if (arr.length > 1 && span(arr) > reach) return { kind: 'span', hand, lo: Math.min(...arr), hi: Math.max(...arr), span: span(arr) };
  }
  if (notes.length > 10) return { kind: 'total', n: notes.length };
  return null;
}
const SPAN_NAMES = { 12: 'an octave', 13: 'a minor ninth', 14: 'a ninth', 15: 'a minor tenth', 16: 'a tenth', 17: 'an eleventh', 18: 'a sharp eleventh', 19: 'a twelfth', 20: 'a minor thirteenth', 21: 'a thirteenth', 22: 'a minor fourteenth', 23: 'a fourteenth', 24: 'two octaves' };
const REACH_NAMES = { 12: 'an octave', 14: 'a ninth', 16: 'a tenth', 19: 'a twelfth' };
const NICKNAMES = ['buddy', 'blud', 'brochacho', 'brochacha', 'broski', 'freund', 'amigo', 'amiga', 'pal', 'mate', 'gaffer', 'chief', 'frère', 'soeur', 'my liege'];
// his copy for an impossible chord; `name` turns a MIDI number into a note name like E4
function handWarning(p, nickname, reach, name) {
  const head = `That chord isn't playable, ${nickname}.`;
  let body;
  if (p.kind === 'span') body = `Your ${p.hand} hand would have to reach from ${name(p.lo)} to ${name(p.hi)}. That's ${SPAN_NAMES[p.span] || p.span + ' semitones'}, and a hand tops out around ${REACH_NAMES[reach] || reach + ' semitones'}, Rachmaninoff.`;
  else if (p.kind === 'count') body = `That's ${p.n} notes for your ${p.hand} hand, and a hand has five fingers. Give some of them to the other hand, or leave one out.`;
  else body = `That's ${p.n} notes at once. You have ten fingers and nobody's counting the nose.`;
  return { head, body };
}

/* ---------- keys and scales ---------- */
const SCALES = [
  ['major', 'Major', [0, 2, 4, 5, 7, 9, 11]], ['minor', 'Natural minor', [0, 2, 3, 5, 7, 8, 10]], ['harmonic', 'Harmonic minor', [0, 2, 3, 5, 7, 8, 11]],
  ['melodic', 'Melodic minor', [0, 2, 3, 5, 7, 9, 11]], ['dorian', 'Dorian', [0, 2, 3, 5, 7, 9, 10]], ['phrygian', 'Phrygian', [0, 1, 3, 5, 7, 8, 10]],
  ['lydian', 'Lydian', [0, 2, 4, 6, 7, 9, 11]], ['mixolydian', 'Mixolydian', [0, 2, 4, 5, 7, 9, 10]], ['locrian', 'Locrian', [0, 1, 3, 5, 6, 8, 10]],
  ['pentmaj', 'Major pentatonic', [0, 2, 4, 7, 9]], ['pentmin', 'Minor pentatonic', [0, 3, 5, 7, 10]], ['blues', 'Blues', [0, 3, 5, 6, 7, 10]],
  ['whole', 'Whole tone', [0, 2, 4, 6, 8, 10]], ['dimwh', 'Diminished (whole-half)', [0, 2, 3, 5, 6, 8, 9, 11]]
];
// the chords you get by stacking thirds on each note of a 7-note scale
function diatonicChords(tonic, intervals, sevenths) {
  if (intervals.length !== 7) return [];
  return intervals.map((iv, i) => {
    const pcs = [0, 2, 4, 6].slice(0, sevenths ? 4 : 3).map(k => mod12(tonic + intervals[(i + k) % 7]));
    return { degree: i + 1, root: pcs[0], pcs, intervals: pcs.map(p => mod12(p - pcs[0])) };
  });
}
const ROMAN = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
// Roman numeral for a chord whose root is `diff` semitones above the key's tonic, and whose name (from the chord engine) is `body`
function romanNumeral(diff, body) {
  const lower = /^(m(?!aj)|dim)/.test(body);
  let r = ROMAN[mod12(diff)];
  if (lower) r = r.toLowerCase();
  if (body === 'm7b5') return r + 'ø7';
  if (body === 'dim') return r + '°';
  if (body === 'dim7') return r + '°7';
  if (body === 'aug') return r + '+';
  return r + body.replace(/^m(?!aj)/, '');
}
// ready-made progressions by scale degree (1-7), for keys whose third is major or minor
const QUICK_PROGS = {
  major: [['I – V – vi – IV', [1, 5, 6, 4]], ['I – vi – IV – V', [1, 6, 4, 5]], ['vi – IV – I – V', [6, 4, 1, 5]], ['I – IV – V – I', [1, 4, 5, 1]],
    ['ii – V – I', [2, 5, 1], true], ['I – vi – ii – V', [1, 6, 2, 5], true], ['I – iii – IV – V', [1, 3, 4, 5]], ['Canon: I V vi iii IV I IV V', [1, 5, 6, 3, 4, 1, 4, 5]]],
  minor: [['i – VI – III – VII', [1, 6, 3, 7]], ['i – iv – v', [1, 4, 5]], ['i – VII – VI – VII', [1, 7, 6, 7]], ['i – iv – VII – III', [1, 4, 7, 3]],
    ['i – VI – iv – v', [1, 6, 4, 5]], ['i – III – VII – IV', [1, 3, 7, 4]]]
};

/* ---------- time signatures, strum-free "comping" patterns ---------- */
const METERS = { '2/4': [1, 1], '3/4': [1, 1, 1], '4/4': [1, 1, 1, 1], '5/4': [1, 1, 1, 1, 1], '6/4': [1, 1, 1, 1, 1, 1], '7/4': [1, 1, 1, 1, 1, 1, 1],
  '5/8': [3, 2], '6/8': [3, 3], '7/8': [2, 2, 3], '9/8': [3, 3, 3], '12/8': [3, 3, 3, 3] };
const countsOf = m => (METERS[m] || METERS['4/4']).reduce((a, b) => a + b, 0);
const lenCounts = (c, meter) => c.bars ? c.bars * countsOf(meter) : (c.beats || 1);
// pattern letters: - rest · B whole chord · L left hand (or a bass note) · R right hand · X short stab · 1-6 one note of the chord, lowest first
// (going past the top continues an octave up) · T top note · S stop (lift the pedal)
const PAT_CHARS = '-BLRX123456TS';
// [name, steps per count, pattern, time signature (default 4/4)]
const PATTERNS = [
  ['Whole-note chords', 1, 'B---'],
  ['Quarter-note chords', 1, 'BBBB'],
  ['Bass, then chord (oom-pah)', 1, 'LRLR'],
  ['Bass, then chords on 2 3 4', 1, 'LRRR'],
  ['Pop ballad: bass and 8th chords', 2, 'L-RRL-RR'],
  ['Pounding 8ths (rock)', 2, 'BBBBBBBB'],
  ['Rolling arpeggio 8ths', 2, '12342432'],
  ['Arpeggio up, 8ths', 2, '12341234'],
  ['Alberti bass (1-3-2-3)', 2, '13231323'],
  ['Alberti bass, 16ths', 4, '1323132313231323'],
  ['Einaudi-style 16th arpeggio', 4, '1234432112344321'],
  ['Charleston (jazz)', 2, 'B--B----'],
  ['Syncopated comping', 2, 'B--B-B--'],
  ['Funk 16th chops', 4, 'B--B--B-B--B-B--'],
  ['Reggae off-beat chops', 2, '-R-R-R-R'],
  ['Stride with a push', 2, 'L-R-L-RR'],
  ['Waltz: bass, chord, chord', 1, 'LRR', '3/4'],
  ['3/4 arpeggio', 1, '123', '3/4'],
  ['3/4 held chords', 1, 'B--', '3/4'],
  ['6/8 rolling arpeggio', 1, '123432', '6/8'],
  ['6/8 bass and chords', 1, 'LRRLRR', '6/8'],
  ['12/8 slow ballad', 1, 'LRRLRRLRRLRR', '12/8'],
  ['5/4 (3+2)', 2, 'L-RRR-L-RR', '5/4'],
  ['7/8 (2+2+3)', 1, 'LRLRLRR', '7/8']
];
const patMeter = x => x[3] || '4/4';

/* ---------- what a pattern letter plays ---------- */
// bass notes for a chord with no left-hand notes of its own
function autoBass(pc, style) {
  const b = bassNote(pc);
  return style === 'octave' ? [b, b + 12] : style === 'fifth' ? [b, b + 7] : [b];
}
// the hands of a chord chip { notes, split, root, bass } under a bass style: written | root | octave | fifth
function chipParts(chip, style) {
  const notes = [...new Set(chip.notes)].sort((a, b) => a - b), split = chip.split === undefined ? 60 : chip.split;
  let lh = notes.filter(m => m < split), rh = notes.filter(m => m >= split);
  if (!rh.length) { rh = lh; lh = []; }
  const bpc = chip.bass !== undefined && chip.bass !== null ? chip.bass : chip.root !== undefined && chip.root !== null ? chip.root : mod12(notes[0] || 0);
  const written = !style || style === 'written';
  const auto = autoBass(bpc, written ? 'root' : style);
  const left = written && lh.length ? lh : auto;
  const all = [...new Set(left.concat(rh))].sort((a, b) => a - b);
  return { left, right: rh, all };
}
// [{ m: midi, v: 0..1, d: seconds early/late }] for one pattern letter on a chip; [] for rests and stops
function hitNotes(chip, ch, prog) {
  const P = chipParts(chip, prog && prog.bass), human = !prog || prog.human !== false;
  const mkN = (arr, v, d) => arr.map(m => ({ m, v, d }));
  if (ch === 'B') return mkN(P.left, 0.95, 0).concat(mkN(P.right, 0.88, human ? 0.012 : 0));
  if (ch === 'L') return mkN(P.left, 0.95, 0);
  if (ch === 'R') return mkN(P.right, 0.85, 0);
  if (ch === 'X') return mkN(P.left, 0.95, 0).concat(mkN(P.right, 0.9, 0));
  if (ch === 'T') return [{ m: P.right.length ? Math.max(...P.right) : Math.max(...P.all), v: 0.9, d: 0 }];
  if (/[1-6]/.test(ch)) {
    const k = Number(ch) - 1, n = P.all.length, m = P.all[k % n] + 12 * Math.floor(k / n);
    return m <= 108 ? [{ m, v: 0.82, d: 0 }] : [];
  }
  return [];
}
// the notes in `chip` are written with a swing of up to a third of a step for odd steps of 8ths
const swingShift = (sub, i, swing, stepSec) => sub === 2 && i % 2 === 1 ? (swing || 0) * stepSec / 3 : 0;
// steps from step i to the next one that does something (a rest holds the last chord)
function nextHitDist(pat, i) { const n = pat.length; for (let k = 1; k <= n; k++) if (pat[(i + k) % n] !== '-') return k; return n; }

// All the notes of one pass through a progression, in MIDI ticks (480 per quarter note).
function progEvents(p, o = {}) {
  const ppq = 480, countTicks = p.meter.endsWith('/8') ? ppq / 2 : ppq, stepTicks = countTicks / p.sub, len = countsOf(p.meter) * p.sub;
  const ev = [], stops = [];
  let tick = 0, bt = 0;
  p.chords.forEach(chip => {
    const steps = lenCounts(chip, p.meter) * p.sub, start = tick, end = start + steps * stepTicks;
    for (let s = 0; s < steps; s++, bt++) {
      const i = bt % len, ch = p.pat[i] || '-';
      let t = start + s * stepTicks;
      if (ch === '-') continue;
      if (ch === 'S') { stops.push(t); continue; }
      t += Math.round(swingShift(p.sub, i, p.swing, stepTicks));
      const hold = nextHitDist(p.pat, i) * stepTicks;
      hitNotes(chip, ch, p).forEach(n => {
        let dur = ch === 'X' ? Math.round(stepTicks * 0.45) : p.pedal === false ? Math.min(Math.round(hold * (/[1-6T]/.test(ch) ? 1.7 : 0.92)), end - t) : end - t;
        ev.push({ tick: t, midi: n.m, vel: n.v, dur: Math.max(20, Math.min(dur, end - t)) });
      });
    }
    tick = end;
  });
  // a note ends when the same key is struck again, and every note ends at a stop
  ev.sort((a, b) => a.tick - b.tick || a.midi - b.midi);
  const lastOf = new Map();
  ev.forEach(e => {
    const prev = lastOf.get(e.midi);
    if (prev && prev.tick + prev.dur > e.tick) prev.dur = Math.max(20, e.tick - prev.tick);
    lastOf.set(e.midi, e);
    stops.forEach(s => { if (e.tick < s && e.tick + e.dur > s) e.dur = Math.max(20, s - e.tick); });
  });
  return { events: ev, ticks: tick, ppq };
}

/* ---------- Standard MIDI File ---------- */
// o = { ppq, name, program, parts: [{ name, tempo (quarter-note bpm), sig: [num, den], ticks, events: [{tick, midi, vel, dur}] }] } (parts follow each other)
function buildMidi(o) {
  const ppq = o.ppq || 480;
  const vlq = n => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
  const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], u16 = n => [(n >> 8) & 255, n & 255];
  const text = (type, s) => { const b = Array.from(new TextEncoder().encode(s)); return [0xff, type, ...vlq(b.length), ...b]; };
  const chunk = (id, evs) => {
    evs.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body = []; let prev = 0;
    evs.forEach(e => { vlq(e.tick - prev).forEach(x => body.push(x)); e.bytes.forEach(x => body.push(x)); prev = e.tick; });
    [0, 0xff, 0x2f, 0].forEach(x => body.push(x));
    return Array.from(new TextEncoder().encode(id)).concat(u32(body.length), body);
  };
  const cond = [{ tick: 0, order: -3, bytes: text(0x03, o.name || 'Chord Lab') }], notes = [{ tick: 0, order: -3, bytes: text(0x03, 'Piano') }, { tick: 0, order: -2, bytes: [0xc0, o.program || 0] }];
  let base = 0;
  o.parts.forEach((pt, k) => {
    const us = Math.round(60000000 / pt.tempo), sig = pt.sig || [4, 4];
    cond.push({ tick: base, order: -2, bytes: [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] });
    cond.push({ tick: base, order: -1, bytes: [0xff, 0x58, 4, sig[0], Math.round(Math.log2(sig[1])), 24, 8] });
    if (pt.name) cond.push({ tick: base, order: 0, bytes: text(0x06, pt.name) });
    pt.events.forEach(e => {
      const v = clampN(Math.round(e.vel * 100), 1, 127);
      notes.push({ tick: base + e.tick, order: 1, bytes: [0x90, e.midi, v] });
      notes.push({ tick: base + e.tick + e.dur, order: 0, bytes: [0x80, e.midi, 0] });
    });
    base += pt.ticks;
  });
  const head = Array.from(new TextEncoder().encode('MThd')).concat(u32(6), u16(1), u16(2), u16(ppq));
  return new Uint8Array(head.concat(chunk('MTrk', cond), chunk('MTrk', notes)));
}
const MIDI_PROGRAM = { grand: 0, bright: 1, upright: 0, felt: 0, rhodes: 4, wurli: 5, organ: 16, pad: 89 };
// one progression (or a list of parts) as a MIDI file; each part = { p, times, name }
function progToMidi(parts, name, program) {
  const out = [];
  parts.forEach(pt => {
    const p = pt.p, pass = progEvents(p), eighths = p.meter.endsWith('/8'), q = eighths ? p.bpm / 2 : p.bpm;
    const [n, d] = p.meter.split('/').map(Number), events = [];
    for (let k = 0; k < (pt.times || 1); k++) pass.events.forEach(e => events.push({ tick: e.tick + k * pass.ticks, midi: e.midi, vel: e.vel, dur: e.dur }));
    out.push({ name: pt.name, tempo: q, sig: [n, d], ticks: pass.ticks * (pt.times || 1), events });
  });
  return buildMidi({ ppq: 480, name, program, parts: out });
}

/* ---------- piano sound (rendered once per note into a buffer) ---------- */
// kind string = struck-string piano (additive partials with a little inharmonicity, hammer noise and two-stage decay)
//      ep = FM electric piano (tine)  ·  reed = Wurlitzer-ish  ·  organ / pad = steady loops that the page shapes with an envelope
const INSTRUMENTS = [
  { id: 'grand', name: 'Grand piano', kind: 'string', strike: 0.12, tilt: 0.9, inh: 1, decay: 1, noise: 0.45, att: 0.0015, beat: 0.0005, level: 0.9, rel: 0.22 },
  { id: 'bright', name: 'Bright piano', kind: 'string', strike: 0.09, tilt: 0.55, inh: 1.3, decay: 0.8, noise: 0.7, att: 0.001, beat: 0.0007, level: 1.49, rel: 0.16 },
  { id: 'upright', name: 'Upright', kind: 'string', strike: 0.14, tilt: 1.1, inh: 2.2, decay: 0.6, noise: 0.9, att: 0.002, beat: 0.0012, lowCut: 0.55, level: 1.17, rel: 0.12 },
  { id: 'felt', name: 'Felt piano', kind: 'string', strike: 0.16, tilt: 1.7, inh: 0.8, decay: 1.25, noise: 0.12, att: 0.006, beat: 0.0004, level: 0.58, rel: 0.3 },
  { id: 'rhodes', name: 'Electric piano', kind: 'ep', fm: 1.5, tine: 0.5, decay: 1, level: 0.54, rel: 0.18 },
  { id: 'wurli', name: 'Reed piano', kind: 'reed', decay: 1, level: 0.32, rel: 0.12 },
  { id: 'organ', name: 'Organ', kind: 'organ', harm: [[1, 1], [2, 0.8], [3, 0.6], [4, 0.42], [6, 0.28], [8, 0.2]], att: 0.006, level: 0.4, rel: 0.07, holds: true },
  { id: 'pad', name: 'Soft pad', kind: 'pad', att: 0.3, level: 0.3, rel: 0.8, holds: true }
];
// returns { data: Float32Array, loop: boolean, rate: playbackRate that puts it exactly in tune }
function synthNote(P, midi, vel, sr) {
  const f0 = midiFreq(midi);
  if (P.kind === 'organ' || P.kind === 'pad') return synthLoop(P, midi, vel, sr);
  const secs = clampN(5.6 - (midi - 21) * 0.05, 2.0, 5.0), N = Math.floor(sr * secs), d = new Float32Array(N);
  if (P.kind === 'string') {
    const B = Math.min(0.02, (P.inh || 1) * 0.00012 * Math.exp(0.055 * (midi - 40)));
    const T0 = Math.min(clampN(9 * Math.pow(2, -(midi - 36) / 16), 0.8, 20) * (P.decay || 1), secs / 2);   // the note is mostly gone by the time its buffer ends
    const tilt = (P.tilt || 0.9) + 1.3 * (1 - vel);
    for (let k = 1; k <= 40; k++) {
      const fk = k * f0 * Math.sqrt(1 + B * k * k);
      if (fk > Math.min(15000, 0.45 * sr)) break;
      let a = (Math.abs(Math.sin(Math.PI * k * (P.strike || 0.12))) + 0.04) / Math.pow(k, tilt);
      if (P.lowCut && midi < 48 && k <= 2) a *= P.lowCut;
      if (midi < 36 && k === 1) a *= 0.5 + 0.5 * clampN((midi - 21) / 15, 0, 1);
      if (a < 0.003) continue;
      const tau = T0 / (1 + 0.32 * (k - 1)), ef = Math.exp(-1 / (tau * 0.18 * sr)), es = Math.exp(-1 / (tau * sr));
      const dets = k <= 6 ? [0, (P.beat || 0.0005) * (1 + 0.3 * k)] : [0];
      for (const dt of dets) {
        const w = 2 * Math.PI * fk * (1 + dt) / sr, c2 = 2 * Math.cos(w), amp = a / dets.length * 1.4, ph = k * 0.7 + dt * 900;
        let y2 = Math.sin(ph - 2 * w), y1 = Math.sin(ph - w), sf = 0.55 * amp, ss = 0.45 * amp;
        for (let n = 0; n < N; n++) {
          const y0 = c2 * y1 - y2; y2 = y1; y1 = y0;
          d[n] += (sf + ss) * y0;
          sf *= ef; ss *= es;
          if (sf + ss < 0.00004) break;
        }
      }
    }
    // the hammer: a short burst of dull noise
    let lp = 0, r = 12345 + midi * 7919;
    const nz = (P.noise === undefined ? 0.4 : P.noise) * (0.3 + 0.7 * vel), nl = Math.min(N, Math.floor(sr * 0.04));
    for (let n = 0; n < nl; n++) { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; lp += 0.3 * ((r / 2147483648 - 1) - lp); d[n] += lp * nz * 0.9 * Math.exp(-n / (sr * 0.006)); }
  } else if (P.kind === 'ep') {
    const tau = clampN(5 * Math.pow(2, -(midi - 40) / 20), 0.6, 8) * (P.decay || 1), I0 = (P.fm || 1.5) * (0.4 + vel), tauI = 0.35 + 0.6 * Math.pow(2, -(midi - 48) / 24);
    const tineF = f0 * 5.6, tine = tineF < 0.4 * sr ? P.tine * vel : 0;
    const wc = 2 * Math.PI * f0 / sr, wt = 2 * Math.PI * tineF / sr;
    let lp = 0;
    for (let n = 0; n < N; n++) {
      const t = n / sr, ph = wc * n, idx = I0 * Math.exp(-t / tauI);
      let y = Math.sin(ph + idx * Math.sin(ph)) * Math.exp(-t / tau) + tine * Math.exp(-t / 0.1) * Math.sin(wt * n);
      lp += 0.6 * (y - lp); d[n] = lp;
    }
  } else {   // reed
    const tau = clampN(3.2 * Math.pow(2, -(midi - 48) / 18), 0.5, 4.5) * (P.decay || 1), H = [1, 0.75, 0.38, 0.24, 0.13, 0.08, 0.05];
    for (let k = 1; k <= H.length; k++) {
      const fk = k * f0; if (fk > 0.45 * sr) break;
      const w = 2 * Math.PI * fk / sr, c2 = 2 * Math.cos(w), ek = Math.exp(-1 / (tau / (1 + 0.5 * (k - 1)) * sr));
      let y2 = Math.sin(-2 * w), y1 = Math.sin(-w), e = H[k - 1];
      for (let n = 0; n < N; n++) { const y0 = c2 * y1 - y2; y2 = y1; y1 = y0; d[n] += e * y0; e *= ek; if (e < 0.00005) break; }
    }
    for (let n = 0; n < N; n++) { const g = 1.1 + 2.2 * vel * Math.exp(-n / (sr * 0.14)); d[n] = Math.tanh(g * d[n]) / Math.tanh(g); }
  }
  const att = Math.floor(sr * (P.att || 0.0015));
  for (let n = 0; n < att && n < N; n++) d[n] *= n / att;
  let pk = 0; for (let n = 0; n < N; n++) { const v = Math.abs(d[n]); if (v > pk) pk = v; }
  const g = 0.9 / (pk || 1), fade = Math.floor(sr * 0.25);
  for (let n = 0; n < N; n++) { d[n] *= g; if (n > N - fade) d[n] *= (N - n) / fade; }
  return { data: d, loop: false, rate: 1 };
}
function synthLoop(P, midi, vel, sr) {
  const f0 = midiFreq(midi), per = Math.max(1, Math.round(f0 * 0.5)), L = Math.round(per * sr / f0), fr = per * sr / L, d = new Float32Array(L);
  const harm = P.kind === 'organ' ? P.harm : Array.from({ length: 16 }, (_, i) => [i + 1, Math.exp(-(i + 1) / 9) / Math.pow(i + 1, 1.1)]);
  harm.forEach(([k, a]) => {
    if (k * fr > 0.45 * sr) return;
    for (let n = 0; n < L; n++) d[n] += a * Math.sin(2 * Math.PI * k * per * n / L + k * 0.4);
  });
  let pk = 0; for (let n = 0; n < L; n++) { const v = Math.abs(d[n]); if (v > pk) pk = v; }
  for (let n = 0; n < L; n++) d[n] *= 0.9 / (pk || 1);
  return { data: d, loop: true, rate: f0 / fr };
}

if (typeof module !== 'undefined') module.exports = { mod12, clampN, midiFreq, isBlackKey, octaveOf, PC_NAMES, nearestMidi, bassNote, CHORD_TYPES, stackOrder, closedAt, stackAt, inversion, INV_NAMES, buildVoicings, fingering, autoVoice,
  handProblem, handWarning, SPAN_NAMES, REACH_NAMES, NICKNAMES, SCALES, diatonicChords, romanNumeral, QUICK_PROGS, METERS, countsOf, lenCounts, PAT_CHARS, PATTERNS, patMeter, autoBass, chipParts,
  hitNotes, swingShift, nextHitDist, progEvents, buildMidi, progToMidi, MIDI_PROGRAM, INSTRUMENTS, synthNote };
