import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import process from 'process';
import { fileURLToPath } from 'url';
import Parser from 'rss-parser';
import scanRoutes from './scan/routes.js';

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
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'db.json');
const DIST_DIR = path.join(__dirname, '..', 'dist');
const parser = new Parser();

app.use(express.json({ limit: '50mb' }));

// Ensure DB file exists
if (!fs.existsSync(DB_FILE)) {
    const initialData = {
        library: [],
        wishlist: [],
        tags: ['Fiction', 'Non-fiction', 'Sci-Fi', 'Technology', 'Biography']
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2));
}

// Identifies the exact contents of the database, so saves based on old data can be refused
const versionOf = (text) => `"${crypto.createHash('sha256').update(text).digest('hex')}"`;

app.get('/api/data', (req, res) => {
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        res.set('ETag', versionOf(data)).json(JSON.parse(data));
    } catch (err) {
        console.error('Error reading database:', err);
        res.status(500).json({ error: 'Failed to read database' });
    }
});

app.post('/api/data', (req, res) => {
    try {
        const baseVersion = req.get('If-Match');
        if (!baseVersion) {
            return res.status(428).json({ error: 'Missing If-Match header. Reload the page.' });
        }
        // Everything below is synchronous, so no other save can happen in between
        const current = fs.readFileSync(DB_FILE, 'utf8');
        if (baseVersion !== versionOf(current)) {
            // Someone else saved first: send their data back so the client can merge
            return res.status(409).set('ETag', versionOf(current)).json(JSON.parse(current));
        }

        if (!Array.isArray(req.body?.library) || !Array.isArray(req.body?.wishlist)) {
            return res.status(400).json({ error: 'Invalid data' });
        }

        const text = JSON.stringify(req.body, null, 2);
        // Write then rename, so a power cut mid-save can't leave a truncated database
        const tmpFile = `${DB_FILE}.tmp`;
        fs.writeFileSync(tmpFile, text);
        fs.renameSync(tmpFile, DB_FILE);
        res.set('ETag', versionOf(text)).json({ success: true });
    } catch (err) {
        console.error('Error writing database:', err);
        res.status(500).json({ error: 'Failed to save database' });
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
