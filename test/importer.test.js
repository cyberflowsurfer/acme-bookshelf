import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameBook, normalizeBook, sameAuthor } from '../src/lib/books.js';
import { createBookshelfFile, mergeImport, validateFile } from '../src/lib/importer.js';

const book = (id, title, authors = ['Hans Rosling'], extra = {}, info = {}) =>
    ({ id, volumeInfo: { title, authors, ...info }, ...extra });
const empty = { library: [], wishlist: [], tags: [], following: [], topics: [], authorProfiles: {} };
const file = (sections) => createBookshelfFile(sections);

test('records without a status get one from the read date', () => {
    assert.equal(normalizeBook(book('a', 'X', [], { readDate: '2025-01-01' })).status, 'read');
    assert.equal(normalizeBook(book('a', 'X')).status, 'unread');
    assert.equal(normalizeBook(book('a', 'X', [], { status: 'reading' })).status, 'reading');
});

test('author names match across formats but not across people', () => {
    assert.ok(sameAuthor('Hans Rosling', 'Rosling, Hans'));
    assert.ok(sameAuthor('J.R.R. Tolkien', 'John Ronald Reuel Tolkien'));
    assert.ok(sameAuthor('GLADWELL', 'Malcolm Gladwell'));
    assert.ok(!sameAuthor('Hans Rosling', 'Ola Rosling'));
});

test('editions of one book match; different books do not', () => {
    assert.ok(isSameBook(book('a', 'Factfulness'), book('b', 'Factfulness: Ten Reasons')));
    assert.ok(isSameBook(book('a', 'The Coming Wave'), book('b', 'Coming Wave')));
    assert.ok(isSameBook(
        book('a', 'Factfulness: Ten Reasons'),
        book('b', 'Factfulness', undefined, {}, { subtitle: "The Reasons We're Wrong About the World" }),
    ));
    assert.ok(!isSameBook(book('a', 'Capital: Volume 1'), book('b', 'Capital: Volume 2')));
    assert.ok(!isSameBook(book('a', 'Star Wars: Heir', ['T Zahn']), book('b', 'Star Wars: Dark Force', ['T Zahn'])));
    assert.ok(!isSameBook(book('a', 'Big Ideas 1'), book('b', 'Big Ideas 2')));
    assert.ok(!isSameBook(book('a', 'Hello World', ['Hannah Fry']), book('b', 'Hello World', ['Someone Else'])));
    const isbn = (type, identifier) => ({ industryIdentifiers: [{ type, identifier }] });
    assert.ok(isSameBook(
        book('a', 'X', [], {}, isbn('ISBN_10', '125012381X')),
        book('b', 'Y', [], {}, isbn('ISBN_13', '9781250123817')),
    ));
});

test('import adds new books and keeps everything already there', () => {
    const state = {
        ...empty,
        library: [book('a', 'Factfulness', undefined, { notes: 'mine', tags: ['Science'], readDate: '2025-10-15', mindmap: { nodes: [1] } })],
        following: ['Tae Kim'], topics: ['AI'], authorProfiles: { 'Tae Kim': { rss: 'r', blog: '' } },
    };
    const { state: next, report } = mergeImport(state, file({
        library: [
            book('b', 'Factfulness', undefined, { notes: 'theirs', tags: ['Other'], status: 'unread' }, { publisher: 'Flatiron' }),
            book('c', 'Empire of AI', ['Karen Hao'], { status: 'unread' }),
        ],
        authorProfiles: { 'Tae Kim': { rss: 'other', blog: 'b' } },
    }));
    assert.deepEqual(next.library.map((b) => b.id), ['c', 'a']);
    const kept = next.library[1];
    assert.equal(kept.notes, 'mine');
    assert.deepEqual(kept.tags, ['Science']);
    assert.equal(kept.status, 'read');
    assert.equal(kept.readDate, '2025-10-15');
    assert.deepEqual(kept.mindmap, { nodes: [1] });
    assert.equal(kept.volumeInfo.publisher, 'Flatiron');
    assert.equal(next.library[0].status, 'unread');
    assert.ok(next.library[0].addedAt);
    assert.deepEqual(next.following, ['Tae Kim']);
    assert.deepEqual(next.topics, ['AI']);
    assert.deepEqual(next.authorProfiles, { 'Tae Kim': { rss: 'r', blog: 'b' } });
    assert.deepEqual(report.added, ['Empire of AI']);
    assert.deepEqual(report.filled, ['Factfulness']);
});

test('importing the same file twice changes nothing the second time', () => {
    const data = file({ library: [book('a', 'One'), book('b', 'Two')], wishlist: [book('w', 'Three')], tags: ['T'] });
    const once = mergeImport(empty, data).state;
    const twice = mergeImport(once, data);
    assert.deepEqual(twice.state, once);
    assert.equal(twice.report.unchanged.length, 2);
});

test('a repeated book within one file is added once', () => {
    const { state } = mergeImport(empty, file({ library: [book('a', 'One'), book('b', 'One')] }));
    assert.equal(state.library.length, 1);
});

test('an unread book does not pick up a read date', () => {
    const state = { ...empty, library: [book('a', 'One', undefined, { status: 'unread' })] };
    const { state: next } = mergeImport(state, file({ library: [book('a', 'One', undefined, { readDate: '2025-01-01' })] }));
    assert.equal(next.library[0].status, 'unread');
    assert.equal(next.library[0].readDate, '');
});

test('owning a wished-for book moves it and keeps its notes', () => {
    const state = { ...empty, wishlist: [book('w', 'One', undefined, { notes: 'gift idea' }), book('x', 'Two')] };
    const { state: next, report } = mergeImport(state, file({ library: [book('a', 'One', undefined, { status: 'unread' })] }));
    assert.deepEqual(next.wishlist.map((b) => b.id), ['x']);
    assert.equal(next.library[0].notes, 'gift idea');
    assert.equal(next.library[0].status, 'unread');
    assert.deepEqual(report.moved, ['One']);
});

test('a wishlist entry for an owned book is skipped', () => {
    const state = { ...empty, library: [book('a', 'One')] };
    const { state: next } = mergeImport(state, file({ wishlist: [book('b', 'One')] }));
    assert.equal(next.wishlist.length, 0);
});

test('version 1 backups import; other files are refused', () => {
    assert.ok(validateFile({ version: 1, library: [], wishlist: [], tags: [] }));
    for (const bad of [null, [], {}, { kind: 'x', library: [] }, { version: 3, library: [] }, { library: {} },
        { library: [{ id: 'a' }] }, { library: [book('a', 'T', 'not a list')] }, { tags: [1] }]) {
        assert.throws(() => validateFile(bad));
    }
});
