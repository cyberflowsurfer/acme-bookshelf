import express from 'express';
import fs from 'fs';
import path from 'path';
import process from 'process';
import { fileURLToPath } from 'url';
import Parser from 'rss-parser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;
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

app.get('/api/data', (req, res) => {
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        res.json(JSON.parse(data));
    } catch (err) {
        console.error('Error reading database:', err);
        res.status(500).json({ error: 'Failed to read database' });
    }
});

app.post('/api/data', (req, res) => {
    try {
        const data = req.body;
        // Basic validation could happen here
        // Write then rename, so a power cut mid-save can't leave a truncated database
        const tmpFile = `${DB_FILE}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2));
        fs.renameSync(tmpFile, DB_FILE);
        res.json({ success: true });
    } catch (err) {
        console.error('Error writing database:', err);
        res.status(500).json({ error: 'Failed to save database' });
    }
});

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

app.listen(PORT, (err) => {
    if (err) throw err;
    console.log(`Server running on http://localhost:${PORT}`);
});
