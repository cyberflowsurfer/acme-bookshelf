import React, { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, Calendar, Save, Trash2, Tag, BookHeart, Eye, EyeOff } from 'lucide-react';
import useBookStore from '../store/useBookStore';
import { getBookDetails, getAuthorBooks } from '../services/googleBooks';
import { useNotification } from '../context/NotificationContext';
import TagControl from '../components/TagControl';
import BookMindMap from '../components/BookMindMap';
import StatusSelect from '../components/StatusSelect';
import AddToLibraryModal from '../components/AddToLibraryModal';

const BookDetails = () => {
    const { id } = useParams();
    const navigate = useNavigate();

    // Defensive destructuring
    const store = useBookStore();
    const library = store.library || [];
    const wishlist = store.wishlist || [];
    const updateBook = store.updateBook;
    const addToLibrary = store.addToLibrary;
    const addToWishlist = store.addToWishlist;
    const setStatus = store.setStatus;
    const removeFromWishlist = store.removeFromWishlist;
    const following = store.following || [];
    const followAuthor = store.followAuthor;
    const unfollowAuthor = store.unfollowAuthor;

    const [book, setBook] = useState(null);
    const [loading, setLoading] = useState(true);
    const [authorBooks, setAuthorBooks] = useState([]);
    const [notes, setNotes] = useState('');
    const [readDate, setReadDate] = useState('');
    const [isAdding, setIsAdding] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [activeTab, setActiveTab] = useState('overview');

    const inLibrary = library.find(b => b.id === id);
    const inWishlist = wishlist.find(b => b.id === id);

    const isDirtyRef = useRef(false);
    const loadedIdRef = useRef(null);
    useEffect(() => {
        isDirtyRef.current = isDirty;
    }, [isDirty]);

    useEffect(() => {
        let cancelled = false;
        const loadBook = async () => {
            // The same book can change under us when another computer saves it.
            // Then update in place, without discarding what the user is typing.
            const isUpdate = loadedIdRef.current === id;
            if (!isUpdate) {
                setLoading(true);
                setIsDirty(false);
            }
            let foundBook = inLibrary || inWishlist;

            if (!foundBook) {
                try {
                    // Try to fetch from API if not in local store (e.g. deep link)
                    foundBook = await getBookDetails(id);
                } catch (e) {
                    console.error("Failed to load book", e);
                }
                if (cancelled) return;
            }

            if (foundBook) {
                loadedIdRef.current = id;
                setBook(foundBook);
                if (!isUpdate || !isDirtyRef.current) {
                    setNotes(foundBook.notes || '');
                    setReadDate(foundBook.readDate || '');
                }

                // Fetch author books
                const author = !isUpdate && foundBook.volumeInfo?.authors?.[0];
                if (author) {
                    getAuthorBooks(author).then(data => {
                        // Filter out current book
                        const others = (data.items || []).filter(b => b.id !== id);
                        setAuthorBooks(others);
                    }).catch(console.error);
                }
            }
            setLoading(false);
        };

        loadBook();
        return () => { cancelled = true; };
    }, [id, inLibrary, inWishlist]);

    const { showNotification } = useNotification();

    const handleSave = () => {
        if (inLibrary) {
            updateBook(id, { notes, readDate });
            setIsDirty(false);
            showNotification('Changes saved successfully!', 'success');
        } else {
            // If in wishlist or external, prompt to add to library
            if (window.confirm("Add to library to save notes?")) {
                addToLibrary({ ...book, notes, readDate });
                if (inWishlist) removeFromWishlist(id);
                setIsDirty(false);
                showNotification('Book added to library and notes saved!', 'success');
            }
        }
    };

    const handleSaveMindMap = (mindmapData) => {
        const newBookData = { ...book, mindmap: mindmapData };
        if (inLibrary) {
            updateBook(id, { mindmap: mindmapData });
            setBook(newBookData);
            showNotification('Mind map saved!', 'success');
        } else {
            if (window.confirm("Add to library to save mind map?")) {
                addToLibrary(newBookData);
                if (inWishlist) removeFromWishlist(id);
                setBook(newBookData);
                showNotification('Book added and mind map saved!', 'success');
            }
        }
    };

    if (loading) return <div className="p-8 text-center">Loading...</div>;
    if (!book) return <div className="p-8 text-center">Book not found.</div>;

    const info = book.volumeInfo || {};
    const largeImage = info.imageLinks?.medium || info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail;
    const author = info.authors?.[0];
    const isFollowing = author && following.includes(author);

    const toggleFollow = () => {
        if (!author) return;
        if (isFollowing) {
            unfollowAuthor(author);
            showNotification(`Unfollowed ${author}`, 'info');
        } else {
            followAuthor(author);
            showNotification(`Following ${author}`, 'success');
        }
    };

    return (
        <div className="space-y-8 animate-fade-in">
            <AddToLibraryModal
                isOpen={isAdding}
                onClose={() => setIsAdding(false)}
                book={book}
                onConfirm={(details) => {
                    addToLibrary({ ...book, ...details });
                    if (inWishlist) removeFromWishlist(id);
                }}
            />
            <button
                onClick={() => navigate(-1)}
                className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700"
            >
                <ArrowLeft className="h-4 w-4 mr-1" /> Back
            </button>

            {/* Hero Section */}
            <div className="bg-white shadow rounded-lg overflow-hidden">
                <div className="md:flex">
                    <div className="md:flex-shrink-0 bg-gray-50 p-8 flex justify-center items-start">
                        {largeImage ? (
                            <img
                                className="h-64 w-auto object-cover shadow-lg rounded"
                                src={largeImage}
                                alt={info.title}
                            />
                        ) : (
                            <div className="h-64 w-48 bg-gray-200 rounded shadow-lg flex flex-col items-center justify-center p-4 text-center">
                                <BookOpen className="h-16 w-16 text-gray-400 mb-2" />
                                <span className="text-sm text-gray-500 font-medium">No Image</span>
                            </div>
                        )}
                    </div>
                    <div className="p-8 md:flex-grow">
                        <div className="flex justify-between items-start">
                            <div>
                                <h1 className="text-3xl font-bold text-gray-900 font-serif">{info.title}</h1>
                                {info.subtitle && <p className="text-xl text-gray-500 mt-1">{info.subtitle}</p>}
                                <div className="flex items-center mt-2">
                                    <p className="text-lg text-gray-600 italic mr-3">{info.authors?.join(', ')}</p>
                                    {author && (
                                        <button
                                            onClick={toggleFollow}
                                            className={`inline-flex items-center p-1 rounded-full transition-colors ${isFollowing
                                                ? 'text-indigo-600 bg-indigo-50 hover:bg-indigo-100'
                                                : 'text-gray-400 hover:text-indigo-600 hover:bg-gray-50'
                                                }`}
                                            title={isFollowing ? "Unfollow Author" : "Follow Author"}
                                        >
                                            {isFollowing ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
                                        </button>
                                    )}
                                </div>
                            </div>
                            {inLibrary && (
                                <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-medium bg-blue-100 text-blue-800">
                                    In Library
                                </span>
                            )}
                        </div>

                        <div className="mt-6 grid grid-cols-2 gap-4 text-sm text-gray-500">
                            <div>
                                <span className="block font-medium text-gray-700">Publisher</span>
                                {info.publisher}, {info.publishedDate}
                            </div>
                            <div>
                                <span className="block font-medium text-gray-700">Length</span>
                                {info.pageCount} pages
                            </div>
                            <div>
                                <span className="block font-medium text-gray-700">ISBN</span>
                                {info.industryIdentifiers?.[0]?.identifier || 'N/A'}
                            </div>
                            <div>
                                <span className="block font-medium text-gray-700">Categories</span>
                                {info.categories?.join(', ')}
                            </div>
                            <div>
                                <TagControl
                                    tags={book.tags || []}
                                    canEdit={!!inLibrary}
                                    onTagsChange={(newTags) => {
                                        if (inLibrary) updateBook(id, { tags: newTags });
                                        setBook(prev => ({ ...prev, tags: newTags }));
                                    }}
                                />
                            </div>
                        </div>

                        {inLibrary && (
                            <div className="mt-8 flex items-center space-x-4">
                                <div>
                                    <label htmlFor="status" className="block text-sm font-medium text-gray-700 mb-2">Status</label>
                                    <StatusSelect id="status" value={inLibrary.status} onChange={(status) => {
                                        // Changing the book reloads this form, so save any unsaved edits first.
                                        if (isDirty) handleSave();
                                        setStatus(id, status);
                                    }} />
                                </div>
                                {inLibrary.status === 'read' && <div>
                                    <label htmlFor="readDate" className="block text-sm font-medium text-gray-700">Read Date</label>
                                    <input
                                        type="date"
                                        id="readDate"
                                        value={readDate}
                                        onChange={(e) => { setReadDate(e.target.value); setIsDirty(true); }}
                                        className="mt-1 block rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm border p-2"
                                    />
                                </div>}
                            </div>
                        )}

                        {!inLibrary && (
                            <div className="mt-8 flex items-center space-x-4">
                                <button
                                    onClick={() => setIsAdding(true)}
                                    className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                                >
                                    <BookOpen className="h-5 w-5 mr-2" />
                                    Add to Library
                                </button>
                                {!inWishlist && (
                                    <button
                                        onClick={() => {
                                            addToWishlist({ ...book, volumeInfo: info });
                                            showNotification('Added to wishlist!', 'success');
                                        }}
                                        className="inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md shadow-sm text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                                    >
                                        <BookHeart className="h-5 w-5 mr-2" />
                                        Add to Wishlist
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Tabs & Content */}
            <div className="bg-white shadow rounded-lg overflow-hidden min-h-[600px] flex flex-col">
                <div className="border-b border-gray-200">
                    <nav className="-mb-px flex" aria-label="Tabs">
                        <button
                            onClick={() => setActiveTab('overview')}
                            className={`${activeTab === 'overview'
                                ? 'border-indigo-500 text-indigo-600'
                                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                                } w-1/2 py-4 px-1 text-center border-b-2 font-medium text-sm transition-colors`}
                        >
                            Overview & Notes
                        </button>
                        <button
                            onClick={() => setActiveTab('mindmap')}
                            className={`${activeTab === 'mindmap'
                                ? 'border-indigo-500 text-indigo-600'
                                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                                } w-1/2 py-4 px-1 text-center border-b-2 font-medium text-sm transition-colors`}
                        >
                            Mind Map
                        </button>
                    </nav>
                </div>

                <div className="p-6 flex-grow flex flex-col">
                    {activeTab === 'overview' ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 h-full">
                            <div>
                                <h2 className="text-xl font-bold text-gray-900 mb-4">Description</h2>
                                <div
                                    className="prose prose-blue text-gray-600"
                                    dangerouslySetInnerHTML={{ __html: info.description || 'No description available.' }}
                                />
                            </div>

                            <div className="flex flex-col h-full">
                                <div className="flex justify-between items-center mb-4">
                                    <h2 className="text-xl font-bold text-gray-900">Notes</h2>
                                    {isDirty && (
                                        <button
                                            onClick={handleSave}
                                            className="inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-medium rounded text-white bg-indigo-600 hover:bg-indigo-700"
                                        >
                                            <Save className="h-4 w-4 mr-1" />
                                            Save Changes
                                        </button>
                                    )}
                                </div>
                                <textarea
                                    className="flex-grow w-full border border-gray-300 rounded-md shadow-sm p-4 focus:ring-indigo-500 focus:border-indigo-500 font-mono text-sm min-h-[300px]"
                                    placeholder="Write your notes here..."
                                    value={notes}
                                    onChange={(e) => { setNotes(e.target.value); setIsDirty(true); }}
                                />
                                <p className="mt-2 text-xs text-gray-400">
                                    Supports basic text. Changes are saved when you click Save.
                                </p>
                            </div>
                        </div>
                    ) : (
                        <div className="h-[600px] w-full">
                            <BookMindMap
                                initialNodes={book.mindmap?.nodes || []}
                                initialEdges={book.mindmap?.edges || []}
                                onSave={handleSaveMindMap}
                            />
                        </div>
                    )}
                </div>
            </div>

            {/* Author's Other Books */}
            {authorBooks.length > 0 && (
                <div className="space-y-4">
                    <h2 className="text-xl font-bold text-gray-900">More by {info.authors?.[0]}</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                        {authorBooks.slice(0, 6).map(b => {
                            const isBookInLibrary = library.some(libBook => libBook.id === b.id);
                            const isBookInWishlist = wishlist.some(wishBook => wishBook.id === b.id);

                            return (
                                <div key={b.id} className="group relative bg-white rounded-lg shadow-sm hover:shadow-md transition-shadow duration-200 overflow-hidden">
                                    <div className="aspect-w-2 aspect-h-3 bg-gray-200 relative">
                                        <img
                                            src={b.volumeInfo.imageLinks?.thumbnail || 'https://via.placeholder.com/128x192'}
                                            alt={b.volumeInfo.title}
                                            className="object-cover w-full h-full"
                                        />
                                        {/* Overlay Actions */}
                                        <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex justify-center">
                                            {!isBookInLibrary && !isBookInWishlist && (
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        addToWishlist({
                                                            id: b.id,
                                                            volumeInfo: b.volumeInfo
                                                        });
                                                        showNotification('Added to wishlist!', 'success');
                                                    }}
                                                    className="inline-flex items-center px-2 py-1 text-xs font-medium rounded-md text-indigo-700 bg-white hover:bg-indigo-50 shadow-sm"
                                                    title="Add to Wishlist"
                                                >
                                                    + Wishlist
                                                </button>
                                            )}
                                            {isBookInWishlist && (
                                                <span className="text-xs text-white font-medium bg-green-600 px-2 py-0.5 rounded-full">In Wishlist</span>
                                            )}
                                            {isBookInLibrary && (
                                                <span className="text-xs text-white font-medium bg-blue-600 px-2 py-0.5 rounded-full">In Library</span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Navigation Link Overlay */}
                                    <button
                                        onClick={() => { navigate(`/book/${b.id}`); window.scrollTo(0, 0); }}
                                        className="absolute inset-0 focus:outline-none z-0"
                                    >
                                        <span className="sr-only">View details for {b.volumeInfo.title}</span>
                                    </button>

                                    <div className="p-2">
                                        <p className="block text-sm font-medium text-gray-900 truncate">{b.volumeInfo.title}</p>
                                        <p className="text-xs text-gray-500 truncate">{b.volumeInfo.publishedDate?.substring(0, 4)}</p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

export default BookDetails;
