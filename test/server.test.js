import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = 3917;
const url = `http://127.0.0.1:${PORT}/api/data`;

test('a save based on old data is refused and leaves the newer data alone', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-'));
    const db = path.join(dir, 'db.json');
    const server = spawn(process.execPath, ['server/index.js'], {
        env: { ...process.env, PORT, BOOKSHELF_DB: db }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(() => { server.kill(); fs.rmSync(dir, { recursive: true }); });
    await new Promise((resolve) => server.stdout.once('data', resolve));

    const save = (revision, library) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(revision && { 'X-Revision': revision }) },
        body: JSON.stringify({ library, wishlist: [] }),
    });
    const first = (await fetch(url)).headers.get('X-Revision');
    const saved = await save(first, [{ id: 'phone' }]);
    assert.equal(saved.status, 200);
    const { revision } = await saved.json();

    assert.equal((await save(first, [{ id: 'desktop' }])).status, 409);
    assert.equal((await save(null, [])).status, 409);
    assert.equal(JSON.parse(fs.readFileSync(db)).library[0].id, 'phone');
    assert.equal((await save(revision, [{ id: 'phone' }, { id: 'desktop' }])).status, 200);
});
