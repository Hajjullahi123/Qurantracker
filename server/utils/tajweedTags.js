// The tajweed notes a teacher can attach to a recitation or to a daily record.
// One list for the whole product so the labels never drift apart.
const TAGS = {
  makharij: 'Articulation points', sifat: 'Letter characteristics', madd: 'Madd (lengthening)', ghunnah: 'Ghunnah',
  idgham: 'Idgham', ikhfa: 'Ikhfa', iqlab: 'Iqlab', izhar: 'Izhar', qalqalah: 'Qalqalah',
  tafkhim: 'Heavy and light letters', waqf: 'Stopping and starting', harakat: 'Vowel marks', hifz: 'Memory slip'
};

// Accepts an array or a comma separated string. Returns { error } or { value } where value is the stored text
// (known keys only, no repeats, in the order of the master list so the same tags always save the same way).
function readTags(input) {
  if (input === undefined || input === null || input === '') return { value: '' };
  let list = input;
  if (typeof list === 'string') list = list.split(',').map(s => s.trim()).filter(Boolean);
  if (!Array.isArray(list)) return { error: 'Tajweed notes must be a list' };
  if (list.length > 20) return { error: 'Too many tajweed notes' };
  if (list.some(t => typeof t !== 'string' || !Object.prototype.hasOwnProperty.call(TAGS, t))) return { error: 'Unknown tajweed note' };
  const set = new Set(list);
  return { value: Object.keys(TAGS).filter(k => set.has(k)).join(',') };
}

const tagList = csv => (csv ? String(csv).split(',').filter(k => Object.prototype.hasOwnProperty.call(TAGS, k)) : []);
const tagLabels = csv => tagList(csv).map(k => TAGS[k]);

module.exports = { TAGS, readTags, tagList, tagLabels };
