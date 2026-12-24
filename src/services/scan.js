import { fitForVision } from '../lib/scan';

const request = async (path, body) => {
    let response;
    try {
        response = await fetch(`/api/scan/${path}`, body && {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error('Could not reach the server.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The server did not answer properly.');
    return data;
};

export const getScanStatus = () => request('status');

export const matchSpine = ({ title, subtitle, authors, language, legibility }) =>
    request('match', { title, subtitle, authors, language, legibility });

/** Decode and shrink a photo in the browser. Re-encoding also drops its location data. */
const loadPhoto = async (file) => {
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        img.src = url;
        await img.decode().catch(() => { throw new Error('This photo cannot be opened here. Save it as a JPEG and try again.'); });
        const size = fitForVision(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        Object.assign(canvas, size);
        canvas.getContext('2d').drawImage(img, 0, 0, size.width, size.height);
        return canvas;
    } finally {
        URL.revokeObjectURL(url);
    }
};

/** Cut out one spine. Tall ones are turned on their side so the title reads across. */
const cropSpine = (photo, { x1, y1, x2, y2 }) => {
    const [left, right] = [Math.max(0, Math.min(x1, x2)), Math.min(photo.width, Math.max(x1, x2))];
    const [top, bottom] = [Math.max(0, Math.min(y1, y2)), Math.min(photo.height, Math.max(y1, y2))];
    const [w, h] = [right - left, bottom - top];
    if (!(w >= 4 && h >= 4)) return null;
    const turn = h > w;
    const scale = Math.min(1, 480 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((turn ? h : w) * scale));
    canvas.height = Math.max(1, Math.round((turn ? w : h) * scale));
    const context = canvas.getContext('2d');
    context.scale(scale, scale);
    if (turn) {
        context.translate(0, w);
        context.rotate(-Math.PI / 2);
    }
    context.drawImage(photo, left, top, w, h, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.7);
};

/** Read one photo. Returns the spines found, each with a small picture of it. */
export const readPhoto = async (file) => {
    const photo = await loadPhoto(file);
    const image = photo.toDataURL('image/jpeg', 0.9).split(',')[1];
    const { spines } = await request('extract', { image, width: photo.width, height: photo.height });
    return spines.map(({ box, ...spine }) => ({ ...spine, crop: cropSpine(photo, box) }));
};
