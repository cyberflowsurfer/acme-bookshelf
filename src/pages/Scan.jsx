import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Loader } from 'lucide-react';
import useBookStore from '../store/useBookStore';
import { useNotification } from '../context/NotificationContext';
import { STATUSES, STATUS_LABELS } from '../lib/books';
import { createScanFile, inBatches, reviewRows } from '../lib/scan';
import { downloadJson } from '../services/storage';
import { getScanStatus, matchSpine, readPhoto } from '../services/scan';

const SAVED = 'shelf-scan';
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('');

// Lets a refresh continue the review. Lookups that were still running can be retried.
const loadSaved = () => {
    try {
        return JSON.parse(sessionStorage.getItem(SAVED) || '[]')
            .map((row) => (row.status === 'pending' ? { ...row, status: 'error', error: 'The lookup was interrupted.' } : row));
    } catch {
        return [];
    }
};

const BADGES = {
    pending: ['Looking up…', 'bg-gray-100 text-gray-600'],
    matched: ['Matched', 'bg-green-100 text-green-800'],
    check: ['Check', 'bg-amber-100 text-amber-800'],
    not_found: ['Not found', 'bg-red-100 text-red-800'],
    error: ['Lookup failed', 'bg-red-100 text-red-800'],
};
const FILTERS = [
    ['all', 'All', () => true],
    ['check', 'To check', (row) => row.status === 'check'],
    ['missing', 'Not found', (row) => row.status === 'not_found' || row.status === 'error'],
];
const button = 'px-3 py-2 text-sm font-medium rounded-md border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50';
const input = 'block w-full border border-gray-300 rounded-md p-2 text-base sm:text-sm';

const EditRow = ({ row, onSearch, onManual, onCancel }) => {
    const [title, setTitle] = useState(row.title || '');
    const [authors, setAuthors] = useState(row.authors.join(', '));
    const values = () => ({ title: title.trim(), authors: authors.split(',').map((a) => a.trim()).filter(Boolean) });
    return (
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); onSearch(values()); }}>
            <input className={input} aria-label="Title" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <input className={input} aria-label="Authors" placeholder="Authors, separated by commas" value={authors} onChange={(e) => setAuthors(e.target.value)} />
            <div className="flex flex-wrap gap-2">
                <button type="submit" className={button} disabled={!title.trim()}>Search</button>
                <button type="button" className={button} disabled={!title.trim()} onClick={() => onManual(values())}>Use as typed</button>
                <button type="button" className={button} onClick={onCancel}>Cancel</button>
            </div>
        </form>
    );
};

const Row = ({ row, onChange, onLookup }) => {
    const [editing, setEditing] = useState(false);
    const [label, color] = BADGES[row.status];
    const info = row.book?.volumeInfo;
    const name = info?.title || row.title || 'unreadable spine';
    return (
        <li className="p-4 flex gap-3">
            <input
                type="checkbox"
                className="mt-1 h-5 w-5 flex-shrink-0"
                aria-label={`Add ${name}`}
                checked={row.selected}
                disabled={!row.book}
                onChange={(e) => onChange({ selected: e.target.checked })}
            />
            {info?.imageLinks?.smallThumbnail
                ? <img src={info.imageLinks.smallThumbnail} alt="" className="h-16 w-11 object-cover rounded bg-gray-100 flex-shrink-0" />
                : <div className="h-16 w-11 rounded bg-gray-100 flex-shrink-0" />}
            <div className="min-w-0 flex-grow">
                {row.crop && <img src={row.crop} alt={`Spine: ${row.rawText}`} className="max-h-10 max-w-full mb-2 rounded" />}
                {info ? (
                    <>
                        <p className="font-medium text-gray-900">{info.title}</p>
                        <p className="text-sm text-gray-500">{[info.authors?.join(', '), info.publishedDate?.slice(0, 4)].filter(Boolean).join(' · ')}</p>
                    </>
                ) : <p className="text-gray-600 break-words">{row.title || row.rawText || 'Unreadable spine'}</p>}
                {row.error && <p className="text-sm text-red-700">{row.error}</p>}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className={`px-2 py-0.5 rounded-full font-medium ${color}`}>{label}</span>
                    {row.owned && <span className="px-2 py-0.5 rounded-full font-medium bg-blue-100 text-blue-800">Already in library</span>}
                    {row.repeat && <span className="px-2 py-0.5 rounded-full font-medium bg-gray-100 text-gray-700">Listed above</span>}
                    {row.status === 'error' && row.title && <button className="text-indigo-600 py-1" onClick={() => onLookup({})}>Try again</button>}
                    {row.status !== 'pending' && !editing && <button className="text-indigo-600 py-1" onClick={() => setEditing(true)}>{row.book ? 'Not this book?' : 'Enter it'}</button>}
                </div>
                {row.candidates?.length > 1 && (editing || row.status === 'check') && (
                    <select
                        className={`${input} mt-2`}
                        aria-label={`Other matches for ${name}`}
                        value={row.chosen || 0}
                        onChange={(e) => onChange({ chosen: Number(e.target.value), selected: true })}
                    >
                        {row.candidates.map(({ id, volumeInfo }, i) => (
                            <option key={id} value={i}>{volumeInfo.title} — {volumeInfo.authors?.[0] || 'unknown author'}</option>
                        ))}
                    </select>
                )}
                {editing && (
                    <EditRow
                        row={row}
                        onCancel={() => setEditing(false)}
                        onSearch={(values) => { setEditing(false); onLookup({ ...values, subtitle: null, legibility: 'clear' }); }}
                        onManual={({ title, authors }) => {
                            setEditing(false);
                            onChange({
                                title, authors, chosen: 0, selected: true, status: 'matched', error: null,
                                candidates: [{ id: `manual-${newId()}`, volumeInfo: { title, authors } }],
                            });
                        }}
                    />
                )}
            </div>
        </li>
    );
};

const Scan = () => {
    const navigate = useNavigate();
    const { showNotification } = useNotification();
    const { library, importData } = useBookStore();
    const [setup, setSetup] = useState(null);
    const [rows, setRows] = useState(loadSaved);
    const [photos, setPhotos] = useState([]);
    const [filter, setFilter] = useState('all');
    const [status, setStatus] = useState('unread');
    const [tag, setTag] = useState('');
    const fileInput = useRef(null);

    useEffect(() => {
        getScanStatus().then(setSetup, () => setSetup({ ready: false, unreachable: true }));
    }, []);

    useEffect(() => {
        try {
            // Without the pictures, which can be too big to store.
            sessionStorage.setItem(SAVED, JSON.stringify(rows.map((row) => ({ ...row, crop: null }))));
        } catch { /* only costs the ability to refresh */ }
    }, [rows]);

    const reviewed = useMemo(() => reviewRows(rows, library), [rows, library]);
    const selected = reviewed.filter((row) => row.selected);
    const reading = photos.some((photo) => photo.state === 'reading');
    const pending = rows.some((row) => row.status === 'pending');

    const updateRow = (key, changes) => setRows((all) => all.map((row) => (row.key === key ? { ...row, ...changes } : row)));

    const lookup = async (row) => {
        updateRow(row.key, { ...row, status: 'pending', error: null, candidates: [], chosen: 0, selected: undefined });
        try {
            updateRow(row.key, await matchSpine(row));
        } catch (error) {
            updateRow(row.key, { status: 'error', error: error.message });
        }
    };

    const scanPhoto = async (photo) => {
        const setPhoto = (changes) => setPhotos((all) => all.map((p) => (p.key === photo.key ? { ...p, ...changes } : p)));
        setPhoto({ state: 'reading', message: '' });
        try {
            const spines = await readPhoto(photo.file);
            const found = spines.map((spine) => ({ ...spine, key: newId(), status: spine.title ? 'pending' : 'not_found' }));
            setPhoto({ state: 'done', message: `${found.length} ${found.length === 1 ? 'spine' : 'spines'} found` });
            setRows((all) => [...all, ...found]);
            await inBatches(found.filter((row) => row.title), 4, lookup);
        } catch (error) {
            setPhoto({ state: 'failed', message: error.message });
        }
    };

    const handleFiles = (e) => {
        const added = [...e.target.files].map((file) => ({ key: newId(), file, name: file.name, state: 'reading', message: '' }));
        e.target.value = '';
        setPhotos((all) => [...all, ...added]);
        inBatches(added, 2, scanPhoto);
    };

    const clear = () => { setRows([]); setPhotos([]); };
    const makeFile = () => createScanFile(reviewed, { status, tag });

    const handleAdd = () => {
        const report = importData(makeFile());
        const count = report.added.length + report.moved.length;
        clear();
        sessionStorage.removeItem(SAVED);
        showNotification(`${count} ${count === 1 ? 'book' : 'books'} added to your library.`, 'success', 5000);
        navigate('/library');
    };

    const failed = rows.filter((row) => row.status === 'error' && row.title);
    const visible = reviewed.filter(FILTERS.find(([key]) => key === filter)[2]);

    return (
        <div className="space-y-6">
            <div className="bg-white shadow rounded-lg p-6 space-y-4">
                <h1 className="text-2xl font-bold text-gray-900">Scan a shelf</h1>
                <p className="text-gray-600">
                    Photograph 20 to 30 books at a time, close enough to read the spines yourself. Photos can overlap.
                    They are sent to Anthropic to be read and are not saved by this app.
                </p>
                {setup && !setup.ready && (
                    <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-md p-3">
                        {setup.unreachable
                            ? 'The server is not answering. Start it and reload this page.'
                            : 'Scanning is not set up yet. Copy .env.example to .env, fill it in, and restart the server.'}
                    </p>
                )}
                {setup?.ready && !setup.googleKey && (
                    <p className="text-sm text-gray-500">No Google Books key is set, so some lookups may fail. See .env.example.</p>
                )}
                <button
                    onClick={() => fileInput.current?.click()}
                    disabled={!setup?.ready}
                    className="w-full sm:w-auto inline-flex justify-center items-center px-5 py-3 font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50"
                >
                    <Camera className="h-5 w-5 mr-2" /> {rows.length ? 'Add another photo' : 'Take or choose photos'}
                </button>
                <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={handleFiles} />
                {photos.length > 0 && (
                    <ul className="text-sm space-y-1" aria-live="polite">
                        {photos.map((photo) => (
                            <li key={photo.key} className="flex items-center gap-2">
                                {photo.state === 'reading' && <Loader className="h-4 w-4 animate-spin text-indigo-600 flex-shrink-0" />}
                                <span className="truncate max-w-[10rem] text-gray-700">{photo.name}</span>
                                <span className={photo.state === 'failed' ? 'text-red-700' : 'text-gray-500'}>
                                    {photo.state === 'reading' ? 'Reading the spines. This can take a minute.' : photo.message}
                                </span>
                                {photo.state === 'failed' && <button className="text-indigo-600 py-1" onClick={() => scanPhoto(photo)}>Try again</button>}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {rows.length > 0 && (
                <div className="bg-white shadow rounded-lg">
                    <div className="p-4 border-b border-gray-200 space-y-3">
                        <div className="flex flex-wrap gap-2">
                            {FILTERS.map(([key, label, test]) => (
                                <button
                                    key={key}
                                    aria-pressed={filter === key}
                                    onClick={() => setFilter(key)}
                                    className={`px-3 py-1.5 rounded-md text-sm font-medium border ${filter === key ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-300'}`}
                                >
                                    {label} ({reviewed.filter(test).length})
                                </button>
                            ))}
                        </div>
                        {failed.length > 0 && !pending && (
                            <button className={button} onClick={() => inBatches(failed, 4, lookup)}>
                                Retry {failed.length} failed {failed.length === 1 ? 'lookup' : 'lookups'}
                            </button>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            <label className="text-sm text-gray-700">Add them as
                                <select className={`${input} mt-1`} value={status} onChange={(e) => setStatus(e.target.value)}>
                                    {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                                </select>
                            </label>
                            <label className="text-sm text-gray-700">Tag them all
                                <input className={`${input} mt-1`} placeholder="living room" value={tag} onChange={(e) => setTag(e.target.value)} />
                            </label>
                        </div>
                    </div>
                    <ul className="divide-y divide-gray-200">
                        {visible.map((row) => (
                            <Row
                                key={row.key}
                                row={row}
                                onChange={(changes) => updateRow(row.key, changes)}
                                onLookup={(changes) => lookup({ ...rows.find((r) => r.key === row.key), ...changes })}
                            />
                        ))}
                        {visible.length === 0 && <li className="p-6 text-center text-sm text-gray-500">Nothing here.</li>}
                    </ul>
                    <div className="sticky bottom-0 bg-white border-t border-gray-200 rounded-b-lg p-4 flex flex-wrap gap-2">
                        <button
                            onClick={handleAdd}
                            disabled={!selected.length || reading || pending}
                            className="flex-grow sm:flex-grow-0 px-4 py-2 font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50"
                        >
                            {reading || pending ? 'Still looking…' : `Add ${selected.length} to library`}
                        </button>
                        <button className={button} disabled={!selected.length} onClick={() => downloadJson(makeFile(), `shelf-scan-${new Date().toISOString().slice(0, 10)}.json`)}>
                            Download file
                        </button>
                        <button className={button} disabled={reading || pending} onClick={() => { if (window.confirm('Discard this scan?')) clear(); }}>Discard</button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Scan;
