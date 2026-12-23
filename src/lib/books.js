// Rules about book records shared by the app, the importer and the scan server.
// Keep this file free of browser and Node APIs.

export const STATUSES = ['unread', 'reading', 'read'];
export const STATUS_LABELS = { unread: 'Unread', reading: 'Reading', read: 'Read' };

/** Fill in fields that older records lack. Records from before `status` existed were read if they have a read date. */
export const normalizeBook = (book) => ({
    ...book,
    volumeInfo: book.volumeInfo || {},
    status: STATUSES.includes(book.status) ? book.status : (book.readDate ? 'read' : 'unread'),
    readDate: book.readDate || '',
    tags: Array.isArray(book.tags) ? book.tags : [],
    notes: book.notes || '',
});

export const normalizeText = (text) => (text || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Split "Title: Subtitle" (or separate fields) into comparable parts. */
export const titleParts = (info) => {
    const [head, ...rest] = (info?.title || '').split(/:\s/);
    const main = normalizeText(head).replace(/^(the|a|an) (?=.)/, '');
    const subtitle = normalizeText([...rest, info?.subtitle || ''].join(' '));
    return { main, subtitle };
};

const authorParts = (name) => {
    const [last, first] = (name || '').includes(',') ? name.split(',') : [null, null];
    const words = normalizeText(last !== null ? `${first} ${last}` : name).split(' ').filter(Boolean);
    return { initial: words[0]?.[0], surname: words[words.length - 1], words };
};

/** "Rosling, Hans", "Hans Rosling" and "H. Rosling" are the same person; "Ola Rosling" is not. */
export const sameAuthor = (a, b) => {
    const x = authorParts(a);
    const y = authorParts(b);
    if (!x.surname || x.surname !== y.surname) return false;
    const [fx, fy] = [x.words[0], y.words[0]];
    if (x.words.length === 1 || y.words.length === 1) return true;
    return fx === fy || ((fx.length === 1 || fy.length === 1) && x.initial === y.initial);
};

/** ISBN-10s are converted so that both forms of one ISBN compare equal. */
export const isbnsOf = (book) => (book.volumeInfo?.industryIdentifiers || [])
    .filter(({ type }) => type === 'ISBN_10' || type === 'ISBN_13')
    .map(({ identifier }) => String(identifier).replace(/[^0-9Xx]/g, ''))
    .map((isbn) => {
        if (isbn.length !== 10) return isbn;
        const digits = `978${isbn.slice(0, 9)}`;
        const sum = [...digits].reduce((total, d, i) => total + Number(d) * (i % 2 ? 3 : 1), 0);
        return digits + ((10 - (sum % 10)) % 10);
    });

const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'for', 'on', 'how', 'why']);
const VOLUME = /^(\d+|i|ii|iii|iv|v|vi|vii|viii|ix|x|one|two|three|four|five|six|seven|eight|nine|ten)$/;

/** Editions often reword a subtitle, so half the words in common is enough, unless they name different volumes. */
const similarSubtitles = (a, b) => {
    if (a === b) return true;
    const [x, y] = [a, b].map((text) => new Set(text.split(' ').filter((word) => !STOP_WORDS.has(word))));
    const isVolume = (text) => /\b(volume|vol|book|part)\b/.test(text);
    const numbers = (words) => [...words].filter((word) => VOLUME.test(word)).join();
    if ((isVolume(a) || isVolume(b)) && numbers(x) !== numbers(y)) return false;
    const shared = [...x].filter((word) => y.has(word)).length;
    return shared > 0 && shared >= Math.min(x.size, y.size) / 2;
};

/**
 * Whether two records are the same book, whatever the edition.
 * Unrelated subtitles count as different books ("The Lord of the Rings: The Two Towers"),
 * because a visible duplicate is easier to put right than a book that was silently left out.
 */
export const isSameBook = (a, b) => {
    if (a.id && a.id === b.id) return true;
    const isbns = new Set(isbnsOf(a));
    if (isbnsOf(b).some((isbn) => isbns.has(isbn))) return true;

    const x = titleParts(a.volumeInfo);
    const y = titleParts(b.volumeInfo);
    if (!x.main || x.main !== y.main) return false;
    if (x.subtitle && y.subtitle && !similarSubtitles(x.subtitle, y.subtitle)) return false;
    const authorsB = b.volumeInfo?.authors || [];
    return (a.volumeInfo?.authors || []).some((name) => authorsB.some((other) => sameAuthor(name, other)));
};
