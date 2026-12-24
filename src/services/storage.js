import useBookStore from '../store/useBookStore';
import { createBookshelfFile, validateFile } from '../lib/importer';

export const downloadJson = (data, filename) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};

export const exportData = () => {
    const { library, wishlist, tags, following, topics, authorProfiles } = useBookStore.getState();
    downloadJson(
        createBookshelfFile({ library, wishlist, tags, following, topics, authorProfiles }),
        `bookshelf-backup-${new Date().toISOString().slice(0, 10)}.json`,
    );
};

/** Read and check an import file without changing anything. */
export const readImportFile = async (file) => {
    let data;
    try {
        data = JSON.parse(await file.text());
    } catch {
        throw new Error('This file is not valid JSON.');
    }
    return validateFile(data);
};
