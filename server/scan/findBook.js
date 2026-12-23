import { isSameBook, normalizeText, sameAuthor, titleParts } from '../../src/lib/books.js';
import { ScanError } from './readSpines.js';

const MATCHED = 0.85;
const POSSIBLE = 0.55;
const TOO_CLOSE = 0.05;
// Books about a book. Their titles contain the real title, so they score well.
const COMPANION = /^(summary|analysis|study guide|workbook|sparknotes|cliffsnotes|conversation starters|key takeaways|a guide to)\b/;

/** How alike two strings are, from 0 to 1, by the letter pairs they share. Tolerates misread letters. */
export const similarity = (a, b) => {
    if (a === b) return a ? 1 : 0;
    const pairs = (text) => {
        const counts = new Map();
        for (let i = 0; i < text.length - 1; i++) {
            const pair = text.slice(i, i + 2);
            counts.set(pair, (counts.get(pair) || 0) + 1);
        }
        return counts;
    };
    const [x, y] = [pairs(a), pairs(b)];
    let shared = 0;
    for (const [pair, count] of x) shared += Math.min(count, y.get(pair) || 0);
    const total = Math.max(a.length - 1, 0) + Math.max(b.length - 1, 0);
    return total ? (2 * shared) / total : 0;
};

const numbersIn = (text) => (text.match(/\d+/g) || []).join();

export const scoreBook = (spine, info) => {
    const wanted = titleParts(spine);
    const found = titleParts(info);
    const wantedFull = `${wanted.main} ${wanted.subtitle}`.trim();
    const foundFull = `${found.main} ${found.subtitle}`.trim();
    if (COMPANION.test(normalizeText(info.title)) && !COMPANION.test(normalizeText(spine.title))) return 0;

    let title = Math.max(
        similarity(wanted.main, found.main),
        similarity(wantedFull, foundFull),
        similarity(wantedFull, found.main),
        similarity(wanted.main, foundFull),
    );
    // "Volume 1" and "Volume 2" differ by one letter but are different books.
    if (numbersIn(wantedFull) !== numbersIn(foundFull) && numbersIn(wanted.main) !== numbersIn(found.main)) title *= 0.8;
    if (!spine.authors?.length) return title;

    const author = Math.max(0, ...spine.authors.flatMap((a) => (info.authors || []).map((b) =>
        (sameAuthor(a, b) ? 1 : similarity(normalizeText(a), normalizeText(b)) * 0.9))));
    return 0.65 * title + 0.35 * author;
};

/** Score books, treat editions of one book as one, and decide how far to trust the best. */
export const rankBooks = (spine, books) => {
    const richness = ({ volumeInfo: info }) =>
        (spine.language && info.language === spine.language ? 4 : 0)
        + (info.imageLinks ? 2 : 0) + (info.industryIdentifiers?.length ? 1 : 0);
    const scored = books
        .filter((book) => book.id && book.volumeInfo?.title)
        .map((book) => ({ book, score: scoreBook(spine, book.volumeInfo) }))
        .filter(({ score }) => score >= POSSIBLE)
        .sort((a, b) => b.score - a.score);

    const groups = [];
    for (const item of scored) {
        const group = groups.find((g) => isSameBook(g.book, item.book));
        if (!group) groups.push({ ...item });
        // The edition does not matter, so among near-equal ones take the most complete record.
        else if (group.score - item.score < TOO_CLOSE && richness(item.book) > richness(group.book)) group.book = item.book;
    }
    const [best, second] = groups;
    if (!best) return { status: 'not_found', candidates: [] };
    // An exact title is not put in doubt by a near miss, such as a misspelled record of the same book.
    const isExact = ({ book }) => titleParts(book.volumeInfo).main === titleParts(spine).main;
    const rival = second && best.score - second.score < TOO_CLOSE && (isExact(second) || !isExact(best));
    const sure = best.score >= MATCHED
        && spine.legibility === 'clear'
        && spine.authors?.length > 0
        && !rival;
    return { status: sure ? 'matched' : 'check', candidates: groups.slice(0, 5).map(({ book }) => book) };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** GET some JSON, trying up to three times if the connection fails or the service has a passing problem. */
const getJson = async (url, options) => {
    for (let attempt = 1; ; attempt++) {
        let problem;
        try {
            const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
            if (response.ok) return await response.json();
            problem = new Error(`HTTP ${response.status}`);
            if (response.status < 500) throw Object.assign(problem, { final: true });
        } catch (error) {
            if (error.final) throw error;
            problem = error;
        }
        if (attempt === 3) throw problem;
        await sleep(attempt * 700);
    }
};

const searchGoogle = async (query) => {
    const params = new URLSearchParams({ q: query, maxResults: '10', printType: 'books' });
    if (process.env.GOOGLE_BOOKS_API_KEY) params.set('key', process.env.GOOGLE_BOOKS_API_KEY);
    const data = await getJson(`https://www.googleapis.com/books/v1/volumes?${params}`);
    return (data.items || []).map(({ id, volumeInfo }) => ({ id, volumeInfo }));
};

/** Convert an Open Library search result to the shape Google Books uses. */
export const fromOpenLibrary = (doc) => {
    const isbn13 = (doc.isbn || []).filter((isbn) => isbn.length === 13);
    const isbn = isbn13.find((i) => /^978[01]/.test(i)) || isbn13[0];
    const cover = doc.cover_i && `https://covers.openlibrary.org/b/id/${doc.cover_i}`;
    return {
        id: `ol-${doc.key.split('/').pop()}`,
        volumeInfo: {
            title: doc.title,
            ...(doc.subtitle && { subtitle: doc.subtitle }),
            authors: doc.author_name || [],
            ...(doc.first_publish_year && { publishedDate: String(doc.first_publish_year) }),
            ...(doc.number_of_pages_median && { pageCount: doc.number_of_pages_median }),
            ...(isbn && { industryIdentifiers: [{ type: 'ISBN_13', identifier: isbn }] }),
            ...(doc.subject && { categories: doc.subject.slice(0, 2) }),
            ...(cover && { imageLinks: { smallThumbnail: `${cover}-S.jpg`, thumbnail: `${cover}-M.jpg` } }),
        },
    };
};

// Open Library allows clients like this one a single request per second.
let openLibraryTurn = Promise.resolve();
const searchOpenLibrary = async (query) => {
    const turn = openLibraryTurn;
    openLibraryTurn = turn.then(() => sleep(1000));
    await turn;
    const params = new URLSearchParams({
        q: query, limit: '10',
        fields: 'key,title,subtitle,author_name,first_publish_year,number_of_pages_median,isbn,cover_i,subject',
    });
    const data = await getJson(`https://openlibrary.org/search.json?${params}`, { headers: { 'User-Agent': 'bookshelf-app/1.0' } });
    return (data.docs || []).map(fromOpenLibrary);
};

const cache = new Map();

/** Find the book a spine belongs to. */
export const findBook = async (spine, { google = searchGoogle, openLibrary = searchOpenLibrary } = {}) => {
    const { title, authors = [] } = spine;
    const key = JSON.stringify([normalizeText(title), normalizeText(spine.subtitle), authors.map(normalizeText), spine.legibility, spine.language]);
    if (cache.has(key)) return cache.get(key);

    const quoted = (text) => `"${text.replace(/"/g, '')}"`;
    const plain = [title, ...authors].join(' ');
    const searches = [
        () => google([`intitle:${quoted(title)}`, ...authors.slice(0, 1).map((a) => `inauthor:${quoted(a)}`)].join(' ')),
        () => google(plain),
        () => openLibrary(plain),
    ];

    const books = [];
    const failures = [];
    let result;
    for (const search of searches) {
        try {
            books.push(...await search());
        } catch (error) {
            console.error('A book lookup failed:', error.message);
            failures.push(error);
            continue;
        }
        result = rankBooks(spine, books);
        if (result.status === 'matched') break;
    }
    if (!result) throw new ScanError('The book lookup services could not be reached. Try again in a minute.');
    if (result.status === 'not_found' && failures.length) {
        throw new ScanError('Not found, but one lookup service did not answer. Try again.');
    }
    // An answer reached while a service was down may improve later, so do not keep it.
    if (!failures.length) {
        if (cache.size >= 1000) cache.delete(cache.keys().next().value);
        cache.set(key, result);
    }
    return result;
};

