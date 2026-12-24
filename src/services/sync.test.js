import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'zustand/vanilla';
import { merge, mergeShelf } from './merge.js';
import { createSync } from './sync.js';
import { openStore } from '../../server/store.js';

const shelf = (data) => ({
    library: [], wishlist: [], tags: [], following: [], topics: [], authorProfiles: {}, ...data,
});
const book = (id, extra) => ({ id, volumeInfo: {}, ...extra });
const ids = (list) => list.map((book) => book.id);

// The /api endpoints without HTTP, on a real in-memory database
const fakeServer = (initial) => {
    const db = openStore(':memory:', { create: true, initial });
    const server = { down: false, sent: [], get data() { return db.read(); } };
    server.fetch = async (url, { method, headers, body } = {}) => {
        if (server.down) throw new Error('offline');
        const reply = (status, payload) => new Response(payload && JSON.stringify(payload), {
            status, headers: { ETag: `"${db.version()}"` },
        });
        if (method !== 'POST') return headers['If-None-Match'] === `"${db.version()}"` ? reply(304, null) : reply(200, db.read());
        server.sent.push(JSON.parse(body));
        const saved = db.apply(headers['If-Match'].replaceAll('"', ''), JSON.parse(body));
        return saved === null ? reply(409, db.read()) : reply(200, { success: true });
    };
    return server;
};
const computer = async (server) => {
    const store = createStore(() => shelf());
    const sync = createSync(store, { fetchFn: server.fetch });
    await sync.refresh();
    return { store, sync, settle: () => sync.refresh() };
};

test('additions on both sides are kept, in order', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id }));
    assert.deepEqual(ids(merge([a], [b, a], [c, a])).sort(), ['a', 'b', 'c']);
    assert.deepEqual(merge(['x'], ['x', 'l'], ['x', 'r']), ['x', 'r', 'l']);
});

test('deletions are kept, but an edit beats a deletion', () => {
    const base = [{ id: 'a', n: 1 }, { id: 'b', n: 1 }];
    assert.deepEqual(merge(base, [base[0]], [{ id: 'z' }, ...base]), [{ id: 'z' }, base[0]]);
    assert.deepEqual(merge(base, [base[0]], [base[0], { id: 'b', n: 2 }]), [base[0], { id: 'b', n: 2 }]);
});

test('different fields of one book combine; the same field goes to local', () => {
    assert.deepEqual(
        merge([{ id: 'a' }], [{ id: 'a', tags: ['x'], n: 1 }], [{ id: 'a', read: '2026', n: 2 }]),
        [{ id: 'a', tags: ['x'], n: 1, read: '2026' }],
    );
});

test('a book moved to the library leaves the wishlist even if edited there', () => {
    const base = shelf({ wishlist: [{ id: 'a' }] });
    const merged = mergeShelf(
        base, shelf({ library: [{ id: 'a' }] }), shelf({ wishlist: [{ id: 'a', note: 'n' }] }),
    );
    assert.deepEqual(ids(merged.library), ['a']);
    assert.deepEqual(merged.wishlist, []);
});

test('a stale computer does not erase changes made on another', async () => {
    const server = fakeServer(shelf({ library: [book('old')] }));
    const one = await computer(server);
    const two = await computer(server);

    one.store.setState((s) => ({ library: [book('from-one'), ...s.library] }));
    await one.settle();
    two.store.setState((s) => ({ library: [book('from-two'), ...s.library] }));
    await two.settle();
    await one.settle();

    for (const data of [server.data, one.store.getState(), two.store.getState()]) {
        assert.deepEqual(ids(data.library).sort(), ['from-one', 'from-two', 'old']);
    }
});

test('an edit made while the server is unreachable never wipes the library', async (t) => {
    t.mock.method(console, 'error', () => {});
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const server = fakeServer(shelf({ library: [book('old')] }));
    server.down = true;
    const one = await computer(server);
    one.store.setState({ tags: ['new'] });
    await one.settle();
    server.down = false;
    await one.settle();
    assert.deepEqual(server.data, shelf({ library: [book('old')], tags: ['new'] }));
});

test('editing one book sends only that book', async () => {
    const server = fakeServer(shelf({ library: ['a', 'b', 'c'].map((id) => book(id)) }));
    const one = await computer(server);
    one.store.setState((s) => ({ library: s.library.map((b) => (b.id === 'b' ? { ...b, notes: 'hi' } : b)) }));
    await one.settle();
    assert.deepEqual(server.sent, [{ put: [{ section: 'library', key: 'b', value: book('b', { notes: 'hi' }) }], delete: [], order: {} }]);
    assert.equal(server.data.library[1].notes, 'hi');
});
