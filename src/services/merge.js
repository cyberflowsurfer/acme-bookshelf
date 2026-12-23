const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const isEqual = (a, b) => {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((v, i) => isEqual(v, b[i]));
    }
    if (isObject(a) && isObject(b)) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length
            && keys.every((k) => Object.hasOwn(b, k) && isEqual(a[k], b[k]));
    }
    return false;
};

// Index a list by item id (books) or by value (tags, authors).
// Returns null if the items can't be told apart that way.
const indexList = (list) => {
    const index = new Map();
    for (const item of list) {
        const key = isObject(item) ? item.id : item;
        if (key === undefined || key === null || typeof key === 'object' || index.has(key)) return null;
        index.set(key, item);
    }
    return index;
};

const mergeLists = (base, local, remote) => {
    const [b, l, r] = [base, local, remote].map(indexList);
    if (!b || !l || !r) return local;

    // Keep the local order, slotting remote additions in after their remote neighbour
    const order = [...l.keys()];
    let previous = -1;
    for (const key of r.keys()) {
        const position = order.indexOf(key);
        if (position >= 0) {
            previous = position;
        } else {
            previous += 1;
            order.splice(previous, 0, key);
        }
    }
    return order
        .map((key) => merge(b.get(key), l.get(key), r.get(key)))
        .filter((item) => item !== undefined);
};

/**
 * Three-way merge of plain JSON values. `base` is the version both sides started from;
 * undefined means absent. Changes from both sides are kept. If both changed the same
 * value, local wins, except that an edit always beats a deletion.
 */
export const merge = (base, local, remote) => {
    if (isEqual(local, base)) return remote;
    if (isEqual(remote, base) || isEqual(local, remote)) return local;
    if (local === undefined) return remote;
    if (remote === undefined) return local;

    if (Array.isArray(local) && Array.isArray(remote)) {
        return mergeLists(Array.isArray(base) ? base : [], local, remote);
    }
    if (isObject(local) && isObject(remote)) {
        const from = isObject(base) ? base : {};
        const result = {};
        for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
            const value = merge(from[key], local[key], remote[key]);
            if (value !== undefined) result[key] = value;
        }
        return result;
    }
    return local;
};

/** Merge two copies of the whole bookshelf. */
export const mergeShelf = (base, local, remote) => {
    const merged = merge(base, local, remote);
    // A book moved to the library on one side must not linger in the wishlist
    // because the other side edited it there.
    const has = (list, id) => list.some((book) => book.id === id);
    return {
        ...merged,
        wishlist: merged.wishlist.filter(({ id }) => !(
            has(merged.library, id) && has(base.wishlist, id)
            && !(has(local.wishlist, id) && has(remote.wishlist, id))
        )),
    };
};
