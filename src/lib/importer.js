import { isSameBook, normalizeBook } from './books.js';

export const FILE_KIND = 'bookshelf';
export const FILE_VERSION = 2;

/** Build an import/export file. Pass only the sections the file should contain. */
export const createBookshelfFile = (sections) => ({
    kind: FILE_KIND,
    version: FILE_VERSION,
    exportDate: new Date().toISOString(),
    ...sections,
});

const LISTS = ['library', 'wishlist', 'tags', 'following', 'topics'];
const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

/** Check a parsed file. Version 1 backups have no `kind`. Every section is optional, but one must be present. */
export const validateFile = (data) => {
    if (!isObject(data)) throw new Error('This is not a bookshelf file.');
    if (data.kind !== undefined && data.kind !== FILE_KIND) throw new Error('This is not a bookshelf file.');
    if (data.version > FILE_VERSION) throw new Error('This file was made by a newer version of the app.');
    if (![...LISTS, 'authorProfiles'].some((key) => data[key] !== undefined)) {
        throw new Error('This file has no bookshelf data in it.');
    }
    for (const key of LISTS) {
        if (data[key] !== undefined && !Array.isArray(data[key])) throw new Error(`"${key}" must be a list.`);
    }
    for (const key of ['tags', 'following', 'topics']) {
        if ((data[key] || []).some((item) => typeof item !== 'string')) throw new Error(`"${key}" must contain only text.`);
    }
    if (data.authorProfiles !== undefined && !isObject(data.authorProfiles)) {
        throw new Error('"authorProfiles" must be an object.');
    }
    for (const key of ['library', 'wishlist']) {
        (data[key] || []).forEach((book, i) => {
            if (!isObject(book) || typeof book.id !== 'string' || !book.id
                || !isObject(book.volumeInfo) || typeof book.volumeInfo.title !== 'string') {
                throw new Error(`Book ${i + 1} in "${key}" needs an id and a title.`);
            }
            const { authors, industryIdentifiers } = book.volumeInfo;
            const badAuthors = authors !== undefined && !(Array.isArray(authors) && authors.every((a) => typeof a === 'string'));
            const badIds = industryIdentifiers !== undefined && !(Array.isArray(industryIdentifiers) && industryIdentifiers.every(isObject));
            const badTags = book.tags !== undefined && !(Array.isArray(book.tags) && book.tags.every((t) => typeof t === 'string'));
            const badText = ['notes', 'readDate'].some((k) => book[k] != null && typeof book[k] !== 'string');
            if (badAuthors || badIds || badTags || badText) {
                throw new Error(`"${book.volumeInfo.title}" in "${key}" has a field in the wrong format.`);
            }
        });
    }
    return data;
};

const isBlank = (value) => value === undefined || value === null || value === ''
    || (Array.isArray(value) && value.length === 0);

/** Copy over only what `existing` lacks. Returns the same object when there is nothing to add. */
const fillBlanks = (existing, incoming) => {
    const extra = {};
    for (const [key, value] of Object.entries(incoming)) {
        if (key === 'id' || key === 'volumeInfo' || isBlank(value)) continue;
        // A read date only makes sense on a book that is marked as read.
        if (key === 'readDate' && existing.status !== 'read') continue;
        if (isBlank(existing[key])) extra[key] = value;
    }
    const info = {};
    for (const [key, value] of Object.entries(incoming.volumeInfo || {})) {
        if (!isBlank(value) && isBlank(existing.volumeInfo[key])) info[key] = value;
    }
    if (Object.keys(info).length) extra.volumeInfo = { ...existing.volumeInfo, ...info };
    return Object.keys(extra).length ? { ...existing, ...extra } : existing;
};

const union = (current = [], incoming = []) => [...new Set([...current, ...incoming])];

/**
 * Merge a file into the current data. Nothing is removed and no value that is already set is changed:
 * new books are added, and books that are already there only have their blanks filled in.
 * Returns the new state and a report of what happened to each book.
 */
export const mergeImport = (state, data, now = new Date().toISOString()) => {
    validateFile(data);
    const report = { added: [], filled: [], unchanged: [], moved: [], wishlistAdded: [], wishlistSkipped: [] };
    const existing = (state.library || []).map(normalizeBook);
    const added = [];
    let wishlist = [...(state.wishlist || [])];

    for (const raw of data.library || []) {
        const book = normalizeBook(raw);
        const title = book.volumeInfo.title;

        const at = existing.findIndex((b) => isSameBook(b, book));
        if (at !== -1) {
            const filled = fillBlanks(existing[at], book);
            report[filled === existing[at] ? 'unchanged' : 'filled'].push(title);
            existing[at] = filled;
            continue;
        }
        if (added.some((b) => isSameBook(b, book))) {
            report.unchanged.push(title);
            continue;
        }
        const wished = wishlist.find((b) => isSameBook(b, book));
        if (wished) {
            // Owning a wished-for book moves it, keeping anything saved on the wishlist entry.
            wishlist = wishlist.filter((b) => b !== wished);
            const { status, readDate, ...rest } = book;
            added.push({ addedAt: now, ...fillBlanks({ ...wished, status, readDate }, rest) });
            report.moved.push(title);
        } else {
            added.push({ addedAt: now, ...book });
            report.added.push(title);
        }
    }

    const wishlistNew = [];
    for (const book of data.wishlist || []) {
        const known = [...existing, ...added, ...wishlist, ...wishlistNew].some((b) => isSameBook(b, book));
        report[known ? 'wishlistSkipped' : 'wishlistAdded'].push(book.volumeInfo.title);
        if (!known) wishlistNew.push(book);
    }

    const authorProfiles = { ...(state.authorProfiles || {}) };
    for (const [author, profile] of Object.entries(data.authorProfiles || {})) {
        if (!isObject(profile)) continue;
        const merged = { ...authorProfiles[author] };
        for (const [key, value] of Object.entries(profile)) {
            if (isBlank(merged[key])) merged[key] = value;
        }
        authorProfiles[author] = merged;
    }

    return {
        report,
        state: {
            library: [...added.map(normalizeBook), ...existing],
            wishlist: [...wishlistNew, ...wishlist],
            tags: union(state.tags, data.tags),
            following: union(state.following, data.following),
            topics: union(state.topics, data.topics),
            authorProfiles,
        },
    };
};
