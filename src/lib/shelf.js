// How the bookshelf breaks down into separately stored entries. Shared by the app and the server.

/** Each section, and whether it is a list of books, a list of names, or an object of profiles by name. */
export const SECTIONS = {
    library: 'books',
    wishlist: 'books',
    tags: 'names',
    following: 'names',
    topics: 'names',
    authorProfiles: 'profiles',
};

export const emptyShelf = () => Object.fromEntries(
    Object.entries(SECTIONS).map(([section, type]) => [section, type === 'profiles' ? {} : []])
);

/** The [key, value] entries of a section, in order. */
export const entriesOf = (section, value) => {
    if (SECTIONS[section] === 'profiles') return Object.entries(value || {});
    return (value || []).map((item) => [SECTIONS[section] === 'books' ? item.id : item, item]);
};

export const sectionFrom = (section, entries) =>
    (SECTIONS[section] === 'profiles' ? Object.fromEntries(entries) : entries.map(([, value]) => value));

/**
 * What to change to turn `base` into `next`: entries to write, entries to delete, and the
 * order of any section where entries were added or moved.
 */
export const diffShelf = (base, next, isEqual) => {
    const changes = { put: [], delete: [], order: {} };
    for (const section of Object.keys(SECTIONS)) {
        const before = new Map(entriesOf(section, base[section]));
        const after = new Map(entriesOf(section, next[section]));
        for (const [key, value] of after) {
            if (!before.has(key) || !isEqual(before.get(key), value)) changes.put.push({ section, key, value });
        }
        for (const key of before.keys()) {
            if (!after.has(key)) changes.delete.push({ section, key });
        }
        const kept = [...before.keys()].filter((key) => after.has(key));
        const keys = [...after.keys()];
        if (keys.some((key, i) => key !== kept[i])) changes.order[section] = keys;
    }
    return changes;
};
