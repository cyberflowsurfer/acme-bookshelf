import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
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
const DB_FILE = process.env.BOOKSHELF_DB || path.join(__dirname, 'db.json');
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

// Identifies the exact contents of the database, so that a save based on older contents can be refused.
const revisionOf = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

app.get('/api/data', (req, res) => {
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        res.set('X-Revision', revisionOf(data));
        res.set('Cache-Control', 'no-store');
        res.json(JSON.parse(data));
    } catch (err) {
        console.error('Error reading database:', err);
        res.status(500).json({ error: 'Failed to read database' });
    }
});

app.post('/api/data', (req, res) => {
    try {
        const data = req.body;
        if (!Array.isArray(data?.library) || !Array.isArray(data?.wishlist)) {
            return res.status(400).json({ error: 'Invalid data' });
        }
        const current = revisionOf(fs.readFileSync(DB_FILE, 'utf8'));
        if (req.get('X-Revision') !== current) {
            return res.status(409).json({ error: 'The data was changed somewhere else' });
        }
        const text = JSON.stringify(data, null, 2);
        // Write to one side first, so that a crash cannot leave a half-written database.
        fs.writeFileSync(`${DB_FILE}.tmp`, text);
        fs.renameSync(`${DB_FILE}.tmp`, DB_FILE);
        res.json({ success: true, revision: revisionOf(text) });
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

// Only this machine can connect directly. Phones reach the API through the Vite server.
app.listen(PORT, '127.0.0.1', () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
