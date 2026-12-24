// Tajweed notes a teacher can attach to a daily entry. Same keys and order as server/utils/tajweedTags.js.
export const TAGS = [
  ['makharij', 'Articulation points'], ['sifat', 'Letter characteristics'], ['madd', 'Madd (lengthening)'], ['ghunnah', 'Ghunnah'],
  ['idgham', 'Idgham'], ['ikhfa', 'Ikhfa'], ['iqlab', 'Iqlab'], ['izhar', 'Izhar'], ['qalqalah', 'Qalqalah'],
  ['tafkhim', 'Heavy and light letters'], ['waqf', 'Stopping and starting'], ['harakat', 'Vowel marks'], ['hifz', 'Memory slip']
].map(([key, label]) => ({ key, label }));

const LABEL = Object.fromEntries(TAGS.map(t => [t.key, t.label]));
export const tagKeys = csv => (csv ? String(csv).split(',').filter(k => LABEL[k]) : []);
export const tagLabel = key => LABEL[key] || key;
