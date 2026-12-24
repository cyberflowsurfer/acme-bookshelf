import React, { useMemo, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { exportData, readImportFile } from '../services/storage';
import { mergeImport } from '../lib/importer';
import DeletedBooks from '../components/DeletedBooks';
import ImportSummary from '../components/ImportSummary';
import useBookStore from '../store/useBookStore';
import { useNotification } from '../context/NotificationContext';

const Admin = () => {
    const fileInputRef = useRef(null);
    const { showNotification } = useNotification();
    const store = useBookStore();
    const [incoming, setIncoming] = useState(null);
    const preview = useMemo(() => incoming && mergeImport(store, incoming).report, [store, incoming]);

    const handleExport = () => {
        try {
            exportData();
            showNotification('Data exported successfully!', 'success');
        } catch (e) {
            showNotification('Failed to export data: ' + e.message, 'error');
        }
    };

    const handleFile = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
            setIncoming(await readImportFile(file));
        } catch (err) {
            setIncoming(null);
            showNotification(err.message, 'error', 6000);
        }
    };

    const handleConfirm = () => {
        const report = store.importData(incoming);
        setIncoming(null);
        showNotification(`Import finished: ${report.added.length + report.moved.length} books added to your library.`, 'success');
    };

    return (
        <div className="space-y-6">
            <div className="bg-white shadow rounded-lg p-6">
                <h1 className="text-2xl font-bold text-gray-900 mb-4">Admin settings</h1>
                <p className="text-gray-600 mb-6">
                    Manage your application data.
                </p>

                <div className="border-t border-gray-200 pt-6">
                    <h2 className="text-lg font-medium text-gray-900 mb-4">Data Management</h2>
                    <p className="text-sm text-gray-600 mb-4">
                        Importing adds to what you have. It never removes a book or changes details you have already set.
                    </p>
                    <div className="flex flex-wrap gap-4">
                        <button
                            onClick={handleExport}
                            className="inline-flex items-center px-4 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                        >
                            <Download className="h-5 w-5 mr-2" />
                            Export Data
                        </button>
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center px-4 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                        >
                            <Upload className="h-5 w-5 mr-2" />
                            Import Data
                        </button>
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFile}
                            className="hidden"
                            accept=".json"
                        />
                    </div>
                    {preview && (
                        <div className="mt-6 border border-indigo-200 bg-indigo-50 rounded-md p-4 space-y-4">
                            <h3 className="font-medium text-gray-900">Check before importing</h3>
                            <ImportSummary report={preview} />
                            <div className="flex gap-3">
                                <button
                                    onClick={handleConfirm}
                                    className="px-4 py-2 text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700"
                                >
                                    Import
                                </button>
                                <button
                                    onClick={() => setIncoming(null)}
                                    className="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 text-gray-700 bg-white hover:bg-gray-50"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )}
                </div>
                <DeletedBooks />
            </div>
        </div>
    );
};

export default Admin;
