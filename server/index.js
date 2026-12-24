import express from 'express';
import path from 'path';
import process from 'process';
import { fileURLToPath } from 'url';
import Parser from 'rss-parser';
import scanRoutes from './scan/routes.js';
import { InvalidChanges, openLibrary } from './store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Settings and API keys; see .env.example
try {
    process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch (err) {
    if (err.code !== 'ENOENT') console.error('Could not read .env:', err.message);
}

const app = express();
const PORT = process.env.PORT || 3001;
// In development only this machine can connect; phones and other computers go through Vite.
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? undefined : '127.0.0.1');
const DIST_DIR = path.join(__dirname, '..', 'dist');
const parser = new Parser();

app.use(express.json({ limit: '50mb' }));

let store;
try {
    store = openLibrary(process.env.DB_FILE, { defaultDir: __dirname, create: process.env.CREATE_LIBRARY === '1' });
} catch (err) {
    console.error('Could not open the library:', err.message);
    process.exit(1);
}

const etag = (version) => `"${version}"`;

app.get('/api/data', (req, res) => {
    try {
        const version = etag(store.version());
        res.set({ ETag: version, 'Cache-Control': 'no-store' });
        if (req.get('If-None-Match') === version) return res.status(304).end();
        res.json(store.read());
    } catch (err) {
        console.error('Error reading database:', err);
        res.status(500).json({ error: 'Failed to read database' });
    }
});

app.post('/api/changes', (req, res) => {
    const base = req.get('If-Match');
    if (!base) return res.status(428).json({ error: 'Missing If-Match header. Reload the page.' });
    try {
        const version = store.apply(base.replaceAll('"', ''), req.body);
        if (version === null) {
            // Someone else saved first: send the current data back so the client can merge
            return res.status(409).set('ETag', etag(store.version())).json(store.read());
        }
        res.set('ETag', etag(version)).json({ success: true });
    } catch (err) {
        if (err instanceof InvalidChanges) return res.status(400).json({ error: err.message });
        console.error('Error writing database:', err);
        res.status(500).json({ error: 'Failed to save changes' });
    }
});

app.get('/api/deleted', (req, res) => {
    try {
        res.set('Cache-Control', 'no-store').json(store.deletedBooks());
    } catch (err) {
        console.error('Error reading deleted books:', err);
        res.status(500).json({ error: 'Failed to read deleted books' });
    }
});

// Everything, including deleted books. Fetched daily by scripts/mac-backup-job.sh.
app.get('/api/backup', (req, res) => {
    try {
        const copy = store.backup();
        res.set('Cache-Control', 'no-store').attachment('bookshelf.db').type('application/vnd.sqlite3').send(copy);
    } catch (err) {
        console.error('Error making a backup:', err);
        res.status(500).json({ error: 'Failed to make a backup' });
    }
});

app.use('/api/scan', scanRoutes);

app.get('/api/rss', async (req, res) => {
    const { url } = req.query;
    if (!url) {
        return res.status(400).json({ error: 'Missing URL parameter' });
    }

    try {
        const feed = await parser.parseURL(url);
        res.json(feed);
    } catch (error) {
        console.error('Error parsing RSS:', error);
        res.status(500).json({ error: 'Failed to parse RSS feed' });
    }
});

app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
});

// Serve the built frontend (npm run build). In development Vite serves it instead.
app.use(express.static(DIST_DIR));
app.get('/{*path}', (req, res) => {
    res.sendFile('index.html', { root: DIST_DIR });
});

app.listen(PORT, HOST, (err) => {
    if (err) throw err;
    console.log(`Server running on http://localhost:${PORT}`);
});
