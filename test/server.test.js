import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { openStore } from '../server/store.js';

// Differs between runs, so that two can go on at once
const PORT = 20000 + (process.pid % 20000);
const url = (name) => `http://127.0.0.1:${PORT}/api/${name}`;
const start = (env) => spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
});
const listening = (server) => new Promise((resolve, reject) => {
    server.stdout.on('data', (text) => { if (String(text).includes('Server running')) resolve(); });
    server.once('exit', (code) => reject(new Error(`exited with ${code}`)));
});

test('the API saves changes, refuses stale and malformed ones, and survives being killed', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshelf-'));
    const env = { DB_FILE: path.join(dir, 'bookshelf.db') };
    let server;
    t.after(() => { server?.kill(); fs.rmSync(dir, { recursive: true }); });

    const refused = start(env);
    assert.equal(await new Promise((resolve) => refused.once('exit', resolve)), 1);
    assert.deepEqual(fs.readdirSync(dir), []);

    server = start({ ...env, CREATE_LIBRARY: '1' });
    await listening(server);
    const put = (id) => ({ put: [{ section: 'library', key: id, value: { id, volumeInfo: {} } }], delete: [], order: {} });
    const save = (version, changes) => fetch(url('changes'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(version && { 'If-Match': version }) },
        body: JSON.stringify(changes),
    });
    const first = (await fetch(url('data'))).headers.get('ETag');
    const saved = await save(first, put('phone'));
    assert.equal(saved.status, 200);
    const version = saved.headers.get('ETag');

    const stale = await save(first, put('desktop'));
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).library[0].id, 'phone');
    assert.equal((await save(null, put('x'))).status, 428);
    assert.equal((await save(version, { library: [], wishlist: [] })).status, 400);
    assert.equal((await fetch(url('data'), { headers: { 'If-None-Match': version } })).status, 304);

    const copy = path.join(dir, 'copy.db');
    fs.writeFileSync(copy, Buffer.from(await (await fetch(url('backup'))).arrayBuffer()));
    const restored = openStore(copy);
    assert.deepEqual(restored.read().library.map((b) => b.id), ['phone']);
    restored.close();
    assert.deepEqual(fs.readdirSync(dir).sort(), ['bookshelf.db', 'copy.db']);

    server.removeAllListeners('exit');
    const gone = new Promise((resolve) => server.once('exit', resolve));
    server.kill('SIGKILL');
    await gone;
    server = start(env);
    await listening(server);
    const data = await fetch(url('data'));
    assert.equal(data.headers.get('ETag'), version);
    assert.deepEqual((await data.json()).library.map((b) => b.id), ['phone']);
});
