import { diffShelf, emptyShelf } from '../lib/shelf.js';
import { isEqual, mergeShelf } from './merge.js';

const EMPTY = emptyShelf();
const RETRY_MS = 5000;

const pickData = (state) => JSON.parse(JSON.stringify(
    Object.fromEntries(Object.keys(EMPTY).map((key) => [key, state[key] ?? EMPTY[key]]))
));

// Reuse the current items that didn't change, so only what changed re-renders
const reuseItems = (next, current) => Object.fromEntries(Object.entries(next).map(([key, value]) => [
    key,
    Array.isArray(value)
        ? value.map((item) => current[key].find((old) => isEqual(old, item)) ?? item)
        : value,
]));

/**
 * Keep a zustand store in step with the server.
 *
 * A save sends only the books and other entries that changed, and names the version it was based on. If another computer saved in between,
 * the server refuses with 409 and we merge its data with ours and try again.
 * Nothing is saved until the server's data has been loaded.
 * `prepare` can bring loaded data up to date with the current format.
 */
export const createSync = (store, { fetchFn = (...args) => fetch(...args), prepare = (data) => data } = {}) => {
    let base = pickData(store.getState()); // what the server had when we last heard from it
    let version = null;
    let running = null;
    let retryTimer = null;

    const receive = async (response) => {
        const remoteVersion = response.headers.get('ETag');
        const remote = prepare(pickData(await response.json()));
        // No awaits from here on, so an edit can't slip in between reading and writing the store
        const local = pickData(store.getState());
        const merged = mergeShelf(base, local, remote);
        base = remote;
        version = remoteVersion;
        if (!isEqual(merged, local)) {
            store.setState(reuseItems(merged, { ...local, ...store.getState() }));
        }
    };

    const load = async () => {
        const response = await fetchFn('/api/data', {
            cache: 'no-store',
            headers: version === null ? {} : { 'If-None-Match': version },
        });
        if (response.status === 304) return;
        if (!response.ok) throw new Error(`Loading failed: ${response.status}`);
        await receive(response);
    };

    const saveChanges = async () => {
        for (;;) {
            const local = pickData(store.getState());
            if (isEqual(local, base)) return;

            const response = await fetchFn('/api/changes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'If-Match': version },
                body: JSON.stringify(diffShelf(base, local, isEqual)),
            });
            if (response.status === 409) {
                await receive(response);
            } else if (response.ok) {
                base = local;
                version = response.headers.get('ETag');
            } else {
                throw new Error(`Saving failed: ${response.status}`);
            }
        }
    };

    // One run at a time, so saves can't overtake each other
    const run = (reload) => {
        if (running) return running;
        clearTimeout(retryTimer);
        running = (async () => {
            try {
                if (reload || version === null) await load();
                await saveChanges();
            } catch (e) {
                console.error('Failed to sync with server, will retry:', e);
                retryTimer = setTimeout(() => run(true), RETRY_MS);
            } finally {
                running = null;
            }
        })();
        return running;
    };

    store.subscribe(() => run(false));
    return { refresh: () => run(true) };
};
