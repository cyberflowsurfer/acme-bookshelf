import test from 'node:test';
import assert from 'node:assert/strict';
import { findBook, fromOpenLibrary, rankBooks } from '../server/scan/findBook.js';
import { readSpines } from '../server/scan/readSpines.js';
import { createScanFile, fitForVision, reviewRows } from '../src/lib/scan.js';
import { mergeImport } from '../src/lib/importer.js';

const spine = (title, authors = [], extra = {}) => ({ title, subtitle: null, authors, language: 'en', legibility: 'clear', ...extra });
const book = (id, title, authors, info = {}) => ({ id, volumeInfo: { title, authors, ...info } });

test('a clear spine matches the right book, and a surname is enough', () => {
    const books = [book('x', 'Factfulness Illustrated', ['Hans Rosling']), book('a', 'Factfulness', ['Hans Rosling'])];
    const result = rankBooks(spine('FACTFULNESS', ['ROSLING']), books);
    assert.equal(result.status, 'matched');
    assert.equal(result.candidates[0].id, 'a');
});

test('misread letters still find the book', () => {
    const { candidates } = rankBooks(spine('Factfulnes', ['Roslng']), [book('a', 'Factfulness', ['Hans Rosling'])]);
    assert.equal(candidates[0].id, 'a');
});

test('a summary of a book is not the book', () => {
    const summary = book('s', "Summary of Neil Theise's Notes on Complexity", ['Irb Media']);
    assert.equal(rankBooks(spine('Notes on Complexity', ['Neil Theise']), [summary]).status, 'not_found');
});

test('doubt means a check: no author, unclear text, another volume, or two close books', () => {
    const dune = [book('a', 'Dune', ['Frank Herbert'])];
    assert.equal(rankBooks(spine('Dune'), dune).status, 'check');
    assert.equal(rankBooks(spine('Dune', ['Herbert'], { legibility: 'partial' }), dune).status, 'check');
    assert.notEqual(rankBooks(spine('Capital 2', ['Karl Marx']), [book('a', 'Capital 1', ['Karl Marx'])]).status, 'matched');
    const two = [book('a', 'Collected Poems', ['John Smith']), book('b', 'Collected Poems', ['Jane Smith'])];
    assert.equal(rankBooks(spine('Collected Poems', ['Smith']), two).status, 'check');
});

test('a misspelled record does not cast doubt on an exact title', () => {
    const result = rankBooks(spine('Thinking, Fast and Slow', ['Kahneman']), [
        book('typo', 'thiking fast and slow', ['Daniel Kahneman']),
        book('a', 'Thinking, Fast and Slow', ['Daniel Kahneman']),
    ]);
    assert.equal(result.status, 'matched');
    assert.equal(result.candidates[0].id, 'a');
});

test('editions are one result, preferring the language on the spine', () => {
    const { candidates } = rankBooks(spine('Hello World', ['Hannah Fry']), [
        book('fi', 'Hello world', ['Hannah Fry'], { language: 'fi', imageLinks: {} }),
        book('en', 'Hello World', ['Hannah Fry'], { language: 'en' }),
    ]);
    assert.deepEqual(candidates.map((c) => c.id), ['en']);
});

test('lookup falls through to Open Library, and an outage is not reported as "not found"', async () => {
    const found = await findBook(spine('Only There', ['Ann Author']), {
        google: async () => { throw new Error('HTTP 429'); },
        openLibrary: async () => [fromOpenLibrary({ key: '/works/OL1W', title: 'Only There', author_name: ['Ann Author'], cover_i: 5, isbn: ['9788380084995', '9781250123817'] })],
    });
    assert.equal(found.status, 'matched');
    assert.equal(found.candidates[0].id, 'ol-OL1W');
    assert.equal(found.candidates[0].volumeInfo.industryIdentifiers[0].identifier, '9781250123817');

    const down = async () => { throw new Error('HTTP 429'); };
    await assert.rejects(findBook(spine('Nowhere'), { google: down, openLibrary: async () => [] }), /did not answer/);
    await assert.rejects(findBook(spine('Nowhere'), { google: down, openLibrary: down }), /could not be reached/);
});

test('only complete, well-formed readings are used', async () => {
    const api = (stop_reason, text) => ({ beta: { messages: { stream: () => ({ finalMessage: async () => ({ stop_reason, content: [{ type: 'text', text }] }) }) } } });
    const good = { spines: [{ rawText: 'DUNE', ...spine('Dune'), box: { x1: 0, y1: 0, x2: 9, y2: 9 } }] };
    const photo = { image: 'x', width: 100, height: 100 };
    const read = (...args) => readSpines(photo, { model: 'm', api: api(...args) });
    assert.equal((await read('end_turn', JSON.stringify(good)))[0].title, 'Dune');
    await assert.rejects(read('max_tokens', JSON.stringify(good)), /too many books/);
    await assert.rejects(read('schema_enforcement_failed', JSON.stringify(good)), /Try again/);
    await assert.rejects(read('refusal', ''), /Try again/);
    await assert.rejects(read('end_turn', '{"spines":[{}]}'), /Try again/);
});

test('photos are shrunk to what the model accepts, and small ones are left alone', () => {
    assert.deepEqual(fitForVision(1200, 900), { width: 1200, height: 900 });
    for (const [w, h] of [[4032, 3024], [3024, 4032], [8000, 1000]]) {
        const size = fitForVision(w, h);
        const [cols, rows] = [Math.ceil(size.width / 28), Math.ceil(size.height / 28)];
        assert.ok(cols * rows <= 4784 && Math.max(cols, rows) * 28 <= 2576);
        assert.ok(cols * rows > 4500 || Math.max(cols, rows) === 92, 'no smaller than it needs to be');
        assert.ok(Math.abs(size.width / size.height - w / h) < 0.02);
    }
});

test('review leaves owned and repeated books out; the rest import as unread', () => {
    const row = (key, b, extra) => ({ key, rawText: key, ...spine(b.volumeInfo.title, b.volumeInfo.authors), status: 'matched', candidates: [b], ...extra });
    // The owned copy is a translation whose subtitle has nothing in common with the English one.
    const library = [book('mine', 'Hello world', ['Hannah Fry'], { subtitle: 'Kuinka selviytyä' })];
    const reviewed = reviewRows([
        row('1', book('en', 'Hello World', ['Hannah Fry'], { subtitle: 'How to Be Human' })),
        row('2', book('d', 'Dune', ['Frank Herbert'], { categories: ['Fiction'] })),
        row('3', book('d2', 'Dune', ['Frank Herbert'])),
        row('4', book('e', 'Emma', ['Jane Austen']), { status: 'check' }),
        row('5', book('f', 'Persuasion', ['Jane Austen']), { status: 'check', selected: true }),
    ], library);
    assert.deepEqual(reviewed.map((r) => r.selected), [false, true, false, false, true]);
    assert.ok(reviewed[0].owned && reviewed[2].repeat);

    const { state } = mergeImport({ library, wishlist: [] }, createScanFile(reviewed, { tag: 'study, ' }));
    assert.deepEqual(state.library.map((b) => b.id), ['d', 'f', 'mine']);
    assert.equal(state.library[0].status, 'unread');
    assert.equal(state.library[0].readDate, '');
    assert.deepEqual(state.library[0].tags, ['Fiction', 'study']);
    assert.deepEqual(state.library[0].source, { type: 'shelf-scan', rawText: '2' });
});
