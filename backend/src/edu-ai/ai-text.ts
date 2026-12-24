/** Сравнение названий без учёта регистра, «ё» и окончаний слов. Чистые функции — без базы и модели. */
export const normName = (value: string) => value.toLowerCase().normalize('NFKC').replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();

/** Основа слова: «пепперони» и «пепперон» считаются одним словом, «сыр» остаётся как есть. */
const stem = (word: string) => word.length > 5 ? word.slice(0, word.length - 2) : word.length > 4 ? word.slice(0, word.length - 1) : word;

/** Ключ названия без порядка слов и окончаний: «Пицца Маргарита» и «Маргарита пицца» — одно и то же. */
export const nameKey = (value: string) => [...new Set(normName(value).split(' ').filter(Boolean).map(stem))].sort().join(' ');

/** 0…100: насколько название подходит к запросу. */
export function nameScore(query: string, name: string): number {
  const q = normName(query);
  const n = normName(name);
  if (!q) return 1;
  if (!n) return 0;
  if (n === q) return 100;
  if (n.startsWith(q + ' ')) return 88;
  if ((' ' + n + ' ').includes(' ' + q + ' ')) return 82;
  if (n.includes(q)) return 74;
  const words = q.split(' ').filter((word) => word.length >= 2);
  if (!words.length) return 0;
  const nameWords = n.split(' ');
  const found = words.filter((word) => nameWords.some((candidate) => candidate.startsWith(stem(word)) || stem(candidate) === stem(word)));
  if (found.length === words.length) return 66;
  // Одно совпавшее слово из нескольких — слабая подсказка: «пицца пепперони» → «Пепперони (колбаса)».
  return found.length ? Math.round(18 + 30 * found.length / words.length) : 0;
}
