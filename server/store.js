import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { isDeepStrictEqual } from 'util';
import { DatabaseSync } from 'node:sqlite';
import { SECTIONS, emptyShelf, entriesOf, sectionFrom } from '../src/lib/shelf.js';

const SCHEMA_VERSION = 1;
const KEEP_HISTORY_DAYS = 365;

/** Changes that are malformed. Nothing is saved. */
export class InvalidChanges extends Error { }

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const checkEntry = (section, key, value) => {
    const type = Object.hasOwn(SECTIONS, section) && SECTIONS[section];
    if (!type || typeof key !== 'string' || !key) throw new InvalidChanges('Unknown section or key');
    const valid = {
        books: () => isObject(value) && value.id === key && isObject(value.volumeInfo),
        names: () => value === key,
        profiles: () => isObject(value),
    }[type]();
    if (!valid) throw new InvalidChanges(`Invalid entry in ${section}`);
};

/**
 * Positions for `keys` in this order, changing as few as possible: entries that are already in
 * order keep theirs, and new ones are fitted between their neighbours.
 */
const arrange = (keys, positions) => {
    const known = keys.filter((key) => positions.has(key)).map((key) => positions.get(key));
    const renumbered = () => new Map(keys.map((key, i) => [key, i]));
    if (known.some((position, i) => i > 0 && position <= known[i - 1])) return renumbered();

    const result = new Map();
    for (let i = 0; i < keys.length;) {
        if (positions.has(keys[i])) {
            result.set(keys[i], positions.get(keys[i++]));
            continue;
        }
        let end = i;
        while (end < keys.length && !positions.has(keys[end])) end++;
        const count = end - i;
        const before = i > 0 ? result.get(keys[i - 1]) : null;
        const after = end < keys.length ? positions.get(keys[end]) : null;
        const step = before !== null && after !== null ? (after - before) / (count + 1) : 1;
        // Out of room between two neighbours: start again with whole numbers
        if (step < 1e-6) return renumbered();
        const start = before !== null ? before + step : (after ?? count) - count;
        for (let n = 0; n < count; n++) result.set(keys[i + n], start + n * step);
        i = end;
    }
    return result;
};

/** Open a database that already exists, or make a new one with `create`. */
export const openStore = (file, { create = false, initial = emptyShelf() } = {}) => {
    const db = new DatabaseSync(file);
    const transaction = (action) => {
        db.exec('BEGIN IMMEDIATE');
        try {
            const result = action();
            db.exec('COMMIT');
            return result;
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    };

    try {
        // Do not report a save as done until it is on the disk
        db.exec('PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;');
        const { quick_check: check } = db.prepare('PRAGMA quick_check').get();
        if (check !== 'ok') throw new Error(`The database is damaged: ${check}`);
        const { user_version: version } = db.prepare('PRAGMA user_version').get();
        if (version > SCHEMA_VERSION) throw new Error('The database was made by a newer version of the app');
        if (version === 0 && !create) throw new Error('This is not a bookshelf database');
        if (version === 0) {
            transaction(() => {
                db.exec(`
                    CREATE TABLE entries (
                        section TEXT NOT NULL,
                        key TEXT NOT NULL,
                        position REAL NOT NULL,
                        data TEXT NOT NULL,
                        PRIMARY KEY (section, key)
                    );
                    -- What each changed or deleted entry was before
                    CREATE TABLE history (
                        id INTEGER PRIMARY KEY,
                        save TEXT NOT NULL,
                        at TEXT NOT NULL,
                        section TEXT NOT NULL,
                        key TEXT NOT NULL,
                        action TEXT NOT NULL CHECK (action IN ('update', 'delete')),
                        data TEXT NOT NULL
                    );
                    CREATE INDEX history_by_entry ON history (section, key);
                    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                    PRAGMA user_version = ${SCHEMA_VERSION};
                `);
                db.prepare("INSERT INTO meta VALUES ('version', ?)").run(randomUUID());
                const insert = db.prepare('INSERT INTO entries VALUES (?, ?, ?, ?)');
                for (const section of Object.keys(SECTIONS)) {
                    entriesOf(section, initial[section]).forEach(([key, value], i) => {
                        checkEntry(section, key, value);
                        insert.run(section, key, i, JSON.stringify(value));
                    });
                }
            });
        }
        db.prepare('DELETE FROM history WHERE at < ?')
            .run(new Date(Date.now() - KEEP_HISTORY_DAYS * 86400_000).toISOString());
    } catch (error) {
        db.close();
        throw error;
    }

    const getVersion = db.prepare("SELECT value FROM meta WHERE key = 'version'");
    const setVersion = db.prepare("UPDATE meta SET value = ? WHERE key = 'version'");
    const getAll = db.prepare('SELECT section, key, data FROM entries ORDER BY section, position, key');
    const getOne = db.prepare('SELECT data FROM entries WHERE section = ? AND key = ?');
    const getPositions = db.prepare('SELECT key, position FROM entries WHERE section = ?');
    const getLast = db.prepare('SELECT MAX(position) AS last FROM entries WHERE section = ?');
    const insert = db.prepare('INSERT INTO entries VALUES (?, ?, ?, ?)');
    const update = db.prepare('UPDATE entries SET data = ? WHERE section = ? AND key = ?');
    const move = db.prepare('UPDATE entries SET position = ? WHERE section = ? AND key = ?');
    const remove = db.prepare('DELETE FROM entries WHERE section = ? AND key = ?');
    const remember = db.prepare('INSERT INTO history (save, at, section, key, action, data) VALUES (?, ?, ?, ?, ?, ?)');
    const getDeleted = db.prepare(`
        SELECT id, save, at, section, key, data FROM history
        WHERE action = 'delete' AND section IN ('library', 'wishlist')
          AND NOT EXISTS (
              SELECT 1 FROM entries WHERE entries.key = history.key AND entries.section IN ('library', 'wishlist'))
        ORDER BY id DESC`);

    const version = () => getVersion.get().value;

    const read = () => {
        const sections = Object.fromEntries(Object.keys(SECTIONS).map((section) => [section, []]));
        for (const { section, key, data } of getAll.all()) sections[section].push([key, JSON.parse(data)]);
        return Object.fromEntries(Object.entries(sections).map(([section, entries]) => [section, sectionFrom(section, entries)]));
    };

    /**
     * Save changes made by a client that last saw `baseVersion`. All of them are saved or none.
     * Returns the new version, or null if someone else has saved since.
     */
    const apply = (baseVersion, changes) => transaction(() => {
        if (baseVersion !== version()) return null;
        if (!isObject(changes) || !Array.isArray(changes.put) || !Array.isArray(changes.delete) || !isObject(changes.order)) {
            throw new InvalidChanges('Changes need put, delete and order');
        }
        const save = randomUUID();
        const at = new Date().toISOString();
        const added = new Map();

        for (const { section, key } of changes.delete) {
            const old = getOne.get(section ?? null, key ?? null);
            if (!old) continue;
            remember.run(save, at, section, key, 'delete', old.data);
            remove.run(section, key);
        }
        for (const { section, key, value } of changes.put) {
            checkEntry(section, key, value);
            const data = JSON.stringify(value);
            const old = getOne.get(section, key);
            if (!old) {
                insert.run(section, key, (getLast.get(section).last ?? -1) + 1, data);
                added.set(section, (added.get(section) || new Set()).add(key));
            } else if (old.data !== data) {
                remember.run(save, at, section, key, 'update', old.data);
                update.run(data, section, key);
            }
        }
        for (const [section, keys] of Object.entries(changes.order)) {
            const current = new Map(getPositions.all(section).map(({ key, position }) => [key, position]));
            if (!Array.isArray(keys) || keys.length !== current.size || new Set(keys).size !== keys.length
                || !keys.every((key) => current.has(key))) {
                throw new InvalidChanges(`The order of ${section} does not match its entries`);
            }
            const settled = new Map([...current].filter(([key]) => !added.get(section)?.has(key)));
            for (const [key, position] of arrange(keys, settled)) {
                if (position !== current.get(key)) move.run(position, section, key);
            }
        }
        setVersion.run(save);
        return save;
    });

    /** Deleted books that are not back in either list, newest first, grouped by the save that removed them. */
    const deletedBooks = () => {
        const seen = new Set();
        const groups = new Map();
        for (const { save, at, section, key, data } of getDeleted.all()) {
            if (seen.has(key)) continue;
            seen.add(key);
            if (!groups.has(save)) groups.set(save, { save, at, books: [] });
            groups.get(save).books.push({ section, book: JSON.parse(data) });
        }
        return [...groups.values()];
    };

    /** A complete copy of the database, as the contents of a file. */
    const backup = () => {
        // Beside the database, because the service may write nowhere else
        const copy = path.join(path.dirname(file), 'backup.tmp');
        try {
            fs.rmSync(copy, { force: true });
            db.prepare('VACUUM INTO ?').run(copy);
            return fs.readFileSync(copy);
        } finally {
            fs.rmSync(copy, { force: true });
        }
    };

    return { version, read, apply, deletedBooks, backup, close: () => db.close() };
};

/** Give every book in an old JSON library its own id, without dropping any. */
const withUniqueIds = (books) => {
    const seen = new Map();
    const result = [];
    for (const book of books) {
        const id = typeof book.id === 'string' && book.id ? book.id : 'migrated';
        const twin = seen.get(id);
        if (twin && isDeepStrictEqual(twin, book)) continue;
        let unique = id;
        for (let n = 2; seen.has(unique); n++) unique = `${id}-${n}`;
        const fixed = { ...book, id: unique, volumeInfo: book.volumeInfo || {} };
        seen.set(unique, fixed);
        result.push(fixed);
    }
    return result;
};

/** Build the database from a JSON library, and check it against the original before putting it in place. */
const migrate = (jsonFile, dbFile) => {
    const old = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
    if (!Array.isArray(old?.library) || !Array.isArray(old?.wishlist)) throw new Error(`${jsonFile} is not a bookshelf library`);
    const initial = emptyShelf();
    for (const [section, type] of Object.entries(SECTIONS)) {
        const value = old[section] ?? initial[section];
        initial[section] = type === 'books' ? withUniqueIds(value) : type === 'names' ? [...new Set(value)] : value;
    }

    const building = `${dbFile}.new`;
    for (const leftover of [building, `${building}-journal`]) fs.rmSync(leftover, { force: true });
    const store = openStore(building, { create: true, initial });
    try {
        if (!isDeepStrictEqual(store.read(), initial)) throw new Error('The new database does not match the old library');
    } finally {
        store.close();
    }
    fs.renameSync(building, dbFile);
    return initial;
};

/**
 * Open the library named by DB_FILE, moving an older JSON library into a database if there is one.
 * If there is no library at all this fails, because starting an empty one would hide a lost disk or
 * a wrong path, and open tabs would then empty themselves to match.
 */
export const openLibrary = (configured, { defaultDir, create = false, log = console.log } = {}) => {
    const isJson = configured?.endsWith('.json');
    const dir = configured ? path.dirname(configured) : defaultDir;
    const dbFile = configured && !isJson ? configured : path.join(dir, 'bookshelf.db');
    const jsonFile = isJson ? configured : path.join(dir, 'db.json');

    // Once there is a database, set the JSON file aside, so that it can never be mistaken for the
    // current library later. The one in the source folder is a starter library that belongs to git.
    const setAside = () => {
        if (!configured || !fs.existsSync(jsonFile)) return;
        const name = `${jsonFile}.migrated-${new Date().toISOString().replace(/[:.]/g, '-')}`;
        fs.renameSync(jsonFile, name);
        log(`Set the old library file aside as ${name}`);
    };

    if (fs.existsSync(dbFile)) {
        const store = openStore(dbFile);
        setAside();
        return store;
    }
    if (fs.existsSync(jsonFile)) {
        const { library, wishlist } = migrate(jsonFile, dbFile);
        log(`Moved ${library.length} library and ${wishlist.length} wishlist books from ${jsonFile} to ${dbFile}`);
        const store = openStore(dbFile);
        setAside();
        return store;
    }
    if (create) {
        log(`Starting a new, empty library in ${dbFile}`);
        return openStore(dbFile, {
            create: true,
            initial: { ...emptyShelf(), tags: ['Fiction', 'Non-fiction', 'Sci-Fi', 'Technology', 'Biography'] },
        });
    }
    throw new Error(`No library found at ${dbFile}. Restore it from a backup, or set CREATE_LIBRARY=1 once to start an empty one.`);
};
