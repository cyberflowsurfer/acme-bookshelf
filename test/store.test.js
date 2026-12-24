import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { InvalidChanges, openLibrary, openStore } from '../server/store.js';
import { diffShelf, emptyShelf } from '../src/lib/shelf.js';

const book = (id, extra) => ({ id, volumeInfo: { title: id }, ...extra });
const shelf = (sections) => ({ ...emptyShelf(), ...sections });
const memory = (sections) => openStore(':memory:', { create: true, initial: shelf(sections) });
const save = (store, next) => store.apply(store.version(), diffShelf(store.read(), next, isDeepStrictEqual));
const ids = (list) => list.map(({ id }) => id);
const tempDir = (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-'));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    return dir;
};
const quiet = { log: () => { } };

test('any change can be saved as a difference and read back exactly', () => {
    // A fixed sequence of varied edits: add, remove, move and change in every section
    let seed = 7;
    const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const store = memory();
    for (let round = 0; round < 300; round++) {
        const next = store.read();
        const list = next[['library', 'wishlist'][random(2)]];
        const at = random(list.length + 1);
        const action = random(5);
        if (action <= 1) list.splice(at, 0, book(`b${round}`));
        else if (action === 2) list.splice(at, 1 + random(2));
        else if (action === 3 && list[at]) list[at] = { ...list[at], notes: `n${round}` };
        else if (list.length > 1) list.unshift(list.pop());
        next.tags = random(4) ? next.tags : [`t${round}`, ...next.tags.slice(0, 5)];
        if (!random(4)) next.authorProfiles = { ...next.authorProfiles, [`a${random(5)}`]: { rss: `${round}` } };
        assert.ok(save(store, next));
        assert.deepEqual(store.read(), next);
    }
});

test('adding many books to the front one at a time keeps their order', () => {
    const store = memory({ library: [book('first'), book('last')] });
    for (let i = 0; i < 80; i++) {
        const { library, ...rest } = store.read();
        save(store, { ...rest, library: [library[0], book(`m${i}`), ...library.slice(1)] });
    }
    assert.deepEqual(ids(store.read().library), ['first', ...Array.from({ length: 80 }, (_, i) => `m${79 - i}`), 'last']);
});

test('a save based on an old version changes nothing', () => {
    const store = memory({ library: [book('a')] });
    const old = store.version();
    save(store, shelf({ library: [book('b'), book('a')] }));
    assert.equal(store.apply(old, { put: [], delete: [{ section: 'library', key: 'a' }], order: {} }), null);
    assert.deepEqual(ids(store.read().library), ['b', 'a']);
});

test('a save with anything invalid in it changes nothing', () => {
    const store = memory({ library: [book('a'), book('b')] });
    const before = store.read();
    const remove = { section: 'library', key: 'a' };
    for (const changes of [
        null,
        { library: [], wishlist: [] },
        { put: [{ section: 'nope', key: 'x', value: 'x' }], delete: [remove], order: {} },
        { put: [{ section: 'library', key: 'x', value: book('y') }], delete: [remove], order: {} },
        { put: [{ section: 'tags', key: 'x', value: 5 }], delete: [remove], order: {} },
        { put: [], delete: [remove], order: { library: ['a', 'b'] } },
    ]) {
        assert.throws(() => store.apply(store.version(), changes), InvalidChanges);
        assert.deepEqual(store.read(), before);
    }
});

test('deleted books are kept with their details, together with others from the same save', () => {
    const store = memory({ library: [book('a', { notes: 'mine' }), book('b'), book('c')], wishlist: [book('w')] });
    save(store, shelf({ library: [book('c')], wishlist: [book('w')] }));
    save(store, shelf({ library: [book('w'), book('c')] }));
    const groups = store.deletedBooks();
    // "w" moved to the library, so it is not listed
    assert.deepEqual(groups.map((g) => g.books.map(({ book: b }) => b.id).sort()), [['a', 'b']]);
    assert.equal(groups[0].books.find(({ book: b }) => b.id === 'a').book.notes, 'mine');
    save(store, shelf({ library: [book('a'), book('w'), book('c')] }));
    assert.deepEqual(store.deletedBooks()[0].books.map(({ book: b }) => b.id), ['b']);
});

test('a JSON library is moved into a database once, then set aside', (t) => {
    const dir = tempDir(t);
    const json = path.join(dir, 'db.json');
    const old = shelf({
        library: [book('b'), book('a', { mindmap: { nodes: [{ id: '1' }] } })], tags: ['Z', 'A'],
        authorProfiles: { X: { rss: 'r' } },
    });
    fs.writeFileSync(json, JSON.stringify(old));
    // The server on the VM is still configured with the name of the JSON file
    const store = openLibrary(json, quiet);
    assert.deepEqual(store.read(), old);
    save(store, { ...old, library: [book('new'), ...old.library] });
    store.close();

    const files = fs.readdirSync(dir).sort();
    assert.equal(files[0], 'bookshelf.db');
    assert.match(files[1], /^db\.json\.migrated-/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, files[1]))), old);
    // A JSON file that turns up beside the database is set aside, not used
    fs.writeFileSync(json, JSON.stringify(shelf()));
    const again = openLibrary(json, quiet);
    assert.ok(!fs.existsSync(json));
    assert.deepEqual(ids(again.read().library), ['new', 'b', 'a']);
    again.close();

    // Losing the database afterwards must not bring back the old library or an empty one
    fs.rmSync(path.join(dir, 'bookshelf.db'));
    assert.throws(() => openLibrary(json, quiet), /No library found/);
    assert.ok(!fs.existsSync(path.join(dir, 'bookshelf.db')));
});

test('moving keeps every book even when ids are repeated or missing', (t) => {
    const json = path.join(tempDir(t), 'db.json');
    fs.writeFileSync(json, JSON.stringify({ library: [book('a'), book('a'), book('a', { notes: 'other' }), { volumeInfo: {} }], wishlist: [] }));
    const store = openLibrary(json, quiet);
    assert.deepEqual(ids(store.read().library), ['a', 'a-2', 'migrated']);
    store.close();
});

test('damaged files stop the server and are left as they are', (t) => {
    const dir = tempDir(t);
    const json = path.join(dir, 'db.json');
    fs.writeFileSync(json, '{"library": [');
    assert.throws(() => openLibrary(json, quiet));
    assert.deepEqual(fs.readdirSync(dir), ['db.json']);

    const db = path.join(dir, 'bookshelf.db');
    fs.writeFileSync(db, 'not a database, but long enough to look at');
    assert.throws(() => openLibrary(db, quiet));
    assert.equal(fs.readFileSync(db, 'utf8'), 'not a database, but long enough to look at');
    fs.writeFileSync(db, '');
    assert.throws(() => openLibrary(db, quiet), /not a bookshelf database/);
});
