import { create } from 'zustand';
import { normalizeBook } from '../lib/books';
import { today } from '../lib/dates';
import { mergeImport } from '../lib/importer';
import { createSync } from '../services/sync';

const useBookStore = create(
    (set) => ({
        library: [],
        wishlist: [],
        tags: ['Fiction', 'Non-fiction', 'Sci-Fi', 'Technology', 'Biography'],
        following: [],
        topics: [],
        authorProfiles: {},

        addToLibrary: (book) =>
            set((state) => {
                if (state.library.find((b) => b.id === book.id)) return state;
                return { library: [normalizeBook({ addedAt: new Date().toISOString(), ...book }), ...state.library] };
            }),

        removeFromLibrary: (id) =>
            set((state) => ({
                library: state.library.filter((b) => b.id !== id),
            })),

        updateBook: (id, updates) =>
            set((state) => ({
                library: state.library.map((b) =>
                    b.id === id ? { ...b, ...updates } : b
                ),
            })),

        // Marking a book as read dates it today unless it already has a date.
        setStatus: (id, status) =>
            set((state) => ({
                library: state.library.map((b) =>
                    b.id === id ? { ...b, status, readDate: b.readDate || (status === 'read' ? today() : '') } : b
                ),
            })),

        addToWishlist: (book) =>
            set((state) => {
                if (state.wishlist.find((b) => b.id === book.id)) return state;
                if (state.library.find((b) => b.id === book.id)) return state; // Already in library
                return { wishlist: [book, ...state.wishlist] };
            }),

        removeFromWishlist: (id) =>
            set((state) => ({
                wishlist: state.wishlist.filter((b) => b.id !== id),
            })),

        moveToLibrary: (id, libraryData) =>
            set((state) => {
                const bookToMove = state.wishlist.find((b) => b.id === id);
                if (!bookToMove) return state;

                const newBook = normalizeBook({ addedAt: new Date().toISOString(), ...bookToMove, ...libraryData });
                return {
                    library: [newBook, ...state.library],
                    wishlist: state.wishlist.filter((b) => b.id !== id),
                };
            }),

        addTag: (tag) =>
            set((state) => {
                if (state.tags.includes(tag)) return state;
                return { tags: [...state.tags, tag] };
            }),

        removeTag: (tag) =>
            set((state) => ({
                tags: state.tags.filter(t => t !== tag)
            })),

        followAuthor: (author) =>
            set((state) => {
                if (state.following.includes(author)) return state;
                return { following: [...state.following, author] };
            }),

        unfollowAuthor: (author) =>
            set((state) => ({
                following: state.following.filter(a => a !== author)
            })),

        addTopic: (topic) =>
            set((state) => {
                if (state.topics.includes(topic)) return state;
                return { topics: [...state.topics, topic] };
            }),

        removeTopic: (topic) =>
            set((state) => ({
                topics: state.topics.filter(t => t !== topic)
            })),

        updateAuthorProfile: (author, profile) =>
            set((state) => ({
                authorProfiles: {
                    ...state.authorProfiles,
                    [author]: { ...state.authorProfiles[author], ...profile }
                }
            })),

        // Adds to what is here; see mergeImport. Returns a report of what changed.
        importData: (data) => {
            let report;
            set((state) => {
                const result = mergeImport(state, data);
                report = result.report;
                return result.state;
            });
            return report;
        },

        // Put deleted books back where they were, keeping anything that has been added since.
        restoreBooks: (items) =>
            set((state) => {
                const has = (id) => [...state.library, ...state.wishlist].some((b) => b.id === id);
                const from = (section) => items.filter((item) => item.section === section && !has(item.book.id)).map((item) => item.book);
                return {
                    library: [...from('library').map(normalizeBook), ...state.library],
                    wishlist: [...from('wishlist'), ...state.wishlist],
                };
            }),

        reset: () => set({ library: [], wishlist: [], tags: ['Fiction', 'Non-fiction', 'Sci-Fi', 'Technology', 'Biography'], following: [], topics: [], authorProfiles: {} })
    })
);

// Records saved before books had a status get one as they are loaded
const sync = createSync(useBookStore, {
    prepare: (data) => ({ ...data, library: data.library.map(normalizeBook) }),
});
sync.refresh();

// Pick up changes made on other computers when the user comes back to this tab
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync.refresh();
});
window.addEventListener('focus', () => sync.refresh());

export default useBookStore;
