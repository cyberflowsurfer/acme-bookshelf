import { isSameBook } from './books.js';
import { createBookshelfFile } from './importer.js';

/**
 * The size at which the vision model takes in an image without shrinking it.
 * Sending exactly this size keeps the positions it reports lined up with our copy.
 */
export const fitForVision = (width, height, maxEdge = 2576, maxTokens = 4784) => {
    const cells = (n) => Math.ceil(n / 28);
    const fits = (scale) => {
        const [w, h] = [cells(Math.round(width * scale)), cells(Math.round(height * scale))];
        return Math.max(w, h) * 28 <= maxEdge && w * h <= maxTokens;
    };
    if (fits(1)) return { width, height };
    let [low, high] = [0, 1];
    for (let i = 0; i < 30; i++) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
    }
    return { width: Math.max(1, Math.round(width * low)), height: Math.max(1, Math.round(height * low)) };
};

/** The book as read from the spine, before any lookup. */
const asRead = (row) => ({ volumeInfo: { title: row.title, subtitle: row.subtitle, authors: row.authors } });

/**
 * Work out what to show for each row: whether the book is already owned, whether an earlier
 * row is the same book (overlapping photos), and whether it is selected.
 */
export const reviewRows = (rows, library) => {
    const seen = [];
    return rows.map((row) => {
        const book = row.candidates?.[row.chosen || 0] || null;
        const owned = !!book && library.some((b) => isSameBook(b, book) || isSameBook(b, asRead(row)));
        const repeat = !!book && seen.some((b) => isSameBook(b, book));
        if (book) seen.push(book);
        const selected = !!book && (row.selected ?? (row.status === 'matched' && !owned && !repeat));
        return { ...row, book, owned, repeat, selected };
    });
};

/** Turn the selected rows into a file that Admin → Import, or the store, can merge. */
export const createScanFile = (reviewed, { status = 'unread', tag = '' } = {}) => createBookshelfFile({
    library: reviewed.filter((row) => row.selected).map(({ book, rawText }) => ({
        id: book.id,
        volumeInfo: book.volumeInfo,
        status,
        readDate: '',
        tags: [...new Set([...(book.volumeInfo.categories || []), ...tag.split(',').map((t) => t.trim()).filter(Boolean)])],
        notes: '',
        source: { type: 'shelf-scan', rawText },
    })),
});

/** Run a task over items, a few at a time. */
export const inBatches = async (items, limit, task) => {
    const queue = [...items];
    await Promise.all(Array.from({ length: limit }, async () => {
        while (queue.length) await task(queue.shift());
    }));
};
