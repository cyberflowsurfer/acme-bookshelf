import React from 'react';

const GROUPS = [
    ['added', 'new books will be added'],
    ['moved', 'will move from your wishlist to your library'],
    ['filled', 'already in your library: only missing details will be filled in'],
    ['unchanged', 'already in your library: no change'],
    ['wishlistAdded', 'will be added to your wishlist'],
    ['wishlistSkipped', 'wishlist entries skipped: already owned or listed'],
];

/** What an import would do, from the report returned by mergeImport. */
const ImportSummary = ({ report }) => (
    <ul className="space-y-2 text-sm text-gray-700">
        {GROUPS.filter(([key]) => report[key].length > 0).map(([key, label]) => (
            <li key={key}>
                <details>
                    <summary className="cursor-pointer"><strong>{report[key].length}</strong> {label}</summary>
                    <ul className="mt-1 ml-6 list-disc text-gray-500 max-h-48 overflow-y-auto">
                        {report[key].map((title, i) => <li key={i}>{title}</li>)}
                    </ul>
                </details>
            </li>
        ))}
        {GROUPS.every(([key]) => report[key].length === 0) && <li>No books in this file. Tags, follows and topics will be merged.</li>}
    </ul>
);

export default ImportSummary;
