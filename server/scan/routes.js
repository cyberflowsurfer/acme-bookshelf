import express from 'express';
import { findBook } from './findBook.js';
import { readSpines, ScanError } from './readSpines.js';

const MAX_PHOTOS_PER_HOUR = 60;
let recent = [];

const isText = (value, max = 500) => typeof value === 'string' && value.length <= max;

const handle = (action) => async (req, res) => {
    try {
        res.json(await action(req.body || {}));
    } catch (error) {
        if (!(error instanceof ScanError)) console.error('Scan failed:', error);
        const known = error instanceof ScanError;
        res.status(known ? error.status : 500).json({ error: known ? error.message : 'Something went wrong. See the server log.' });
    }
};

const router = express.Router();

router.get('/status', (req, res) => {
    res.json({ ready: !!process.env.SHELF_SCAN_MODEL, googleKey: !!process.env.GOOGLE_BOOKS_API_KEY });
});

// The photo is passed on to be read and is never written to disk.
router.post('/extract', handle(async ({ image, width, height }) => {
    if (!process.env.SHELF_SCAN_MODEL) throw new ScanError('Set SHELF_SCAN_MODEL in .env and restart the server.', 503);
    if (!isText(image, 14_000_000) || !image.startsWith('/9j/') || !(width > 0) || !(height > 0)) {
        throw new ScanError('Send a JPEG photo with its size.', 400);
    }
    // Reading photos costs money, so stop a runaway client.
    recent = recent.filter((time) => time > Date.now() - 3600_000);
    if (recent.length >= MAX_PHOTOS_PER_HOUR) throw new ScanError('That is a lot of photos for one hour. Try again later.', 429);
    recent.push(Date.now());
    return { spines: await readSpines({ image, width: Math.round(width), height: Math.round(height) }) };
}));

router.post('/match', handle(async ({ title, subtitle, authors, language, legibility }) => {
    if (!isText(title) || !title.trim()) throw new ScanError('A title is needed.', 400);
    if (!Array.isArray(authors) || authors.length > 20 || !authors.every((a) => isText(a))) throw new ScanError('Invalid authors.', 400);
    return findBook({
        title: title.trim(),
        subtitle: isText(subtitle) ? subtitle : '',
        authors: authors.map((a) => a.trim()).filter(Boolean),
        language: isText(language, 10) ? language : null,
        legibility,
    });
}));

export default router;
