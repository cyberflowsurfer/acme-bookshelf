import React, { useEffect, useState } from 'react';
import useBookStore from '../store/useBookStore';
import { useNotification } from '../context/NotificationContext';

/** Books deleted in the past year, with a way to put them back. */
const DeletedBooks = () => {
    const { library, wishlist, restoreBooks } = useBookStore();
    const { showNotification } = useNotification();
    const [groups, setGroups] = useState(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        fetch('/api/deleted')
            .then((response) => (response.ok ? response.json() : Promise.reject(new Error(response.status))))
            .then(setGroups)
            .catch(() => setError(true));
    }, []);

    const present = new Set([...library, ...wishlist].map((book) => book.id));
    const shown = (groups || [])
        .map((group) => ({ ...group, books: group.books.filter(({ book }) => !present.has(book.id)) }))
        .filter((group) => group.books.length > 0);

    const restore = (books) => {
        restoreBooks(books);
        showNotification(`${books.length} ${books.length === 1 ? 'book' : 'books'} restored.`, 'success');
    };

    return (
        <div className="border-t border-gray-200 pt-6 mt-6">
            <h2 className="text-lg font-medium text-gray-900 mb-2">Deleted books</h2>
            <p className="text-sm text-gray-600 mb-4">Books you delete can be put back for a year, with their notes and tags.</p>
            {error && <p className="text-sm text-red-700">Could not load the deleted books.</p>}
            {groups && shown.length === 0 && <p className="text-sm text-gray-500">Nothing has been deleted.</p>}
            <ul className="divide-y divide-gray-200">
                {shown.map(({ save, at, books }) => (
                    <li key={save} className="py-3 flex justify-between items-start gap-4">
                        <div className="min-w-0 text-sm">
                            <p className="text-gray-900">
                                {books.slice(0, 3).map(({ book }) => book.volumeInfo.title || 'Untitled').join(', ')}
                                {books.length > 3 && ` and ${books.length - 3} more`}
                            </p>
                            <p className="text-gray-500">{new Date(at).toLocaleString()}</p>
                        </div>
                        <button
                            onClick={() => restore(books)}
                            className="flex-shrink-0 px-3 py-1.5 text-sm font-medium rounded-md border border-gray-300 text-gray-700 bg-white hover:bg-gray-50"
                        >
                            Restore{books.length > 1 && ` all ${books.length}`}
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
};

export default DeletedBooks;
