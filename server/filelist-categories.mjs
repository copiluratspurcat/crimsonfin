// FileList may return an ID, a Romanian label, or an English label.
const media = new Map([
  ['1', 'Filme SD'], ['2', 'Filme DVD'], ['3', 'Filme DVD-RO'],
  ['4', 'Filme HD'], ['6', 'Filme 4K'], ['19', 'Filme HD-RO'],
  ['20', 'Filme Blu-Ray'], ['25', 'Filme 3D'], ['26', 'Filme 4K Blu-Ray'],
  ['21', 'Seriale HD'], ['23', 'Seriale SD'], ['27', 'Seriale 4K'],
  ['15', 'Desene'], ['24', 'Anime']
]);
const reading = new Map([['29', 'Books'], ['16', 'Docs']]);
const normalize = value => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const categoryIds = new Map();
for (const [id, label] of [...media, ...reading]) {
  categoryIds.set(id, id);
  categoryIds.set(normalize(label), id);
  const english = label.replace(/^Filme /, 'Movies ').replace(/^Seriale /, 'TV-Series ');
  categoryIds.set(normalize(english), id);
}
categoryIds.set('animation', '15');
categoryIds.set('cartoons', '15');

/** True when a category value is absent or blank (treated as "not declared"). */
export function isBlankCategory(value) {
  return String(value ?? '').trim() === '';
}

/**
 * Media category ids to search. With no request, every media category.
 * Requested ids are trimmed; malformed ids are rejected with a 400, while
 * well-formed ids outside the media list are dropped (possibly leaving none).
 */
export function allowedFilelistCategories(requested, scope = 'video') {
  const allowed = ['reading', 'book', 'comic', 'manga'].includes(scope) ? reading
    : scope === 'movie' ? new Map([...media].filter(([id]) => !['21','23','27'].includes(id)))
    : scope === 'series' ? new Map([...media].filter(([id]) => ['21','23','27','15','24'].includes(id))) : media;
  if (!requested || !String(requested).trim()) return [...allowed.keys()].join(',');
  const ids = String(requested).split(',').map(id => id.trim()).filter(Boolean);
  if (ids.some(id => !/^\d{1,3}$/.test(id))) {
    throw Object.assign(new Error('Invalid categories'), { status: 400 });
  }
  return [...new Set(ids)].filter(id => allowed.has(id)).join(',');
}

export function isFilelistMediaCategory(value, categories = allowedFilelistCategories('')) {
  const id = categoryIds.get(normalize(value));
  return id !== undefined && categories.split(',').includes(id);
}
