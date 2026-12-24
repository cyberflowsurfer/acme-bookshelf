import React from 'react';
import { STATUSES, STATUS_LABELS } from '../lib/books';

const COLORS = {
    unread: 'bg-amber-50 text-amber-800 border-amber-200',
    reading: 'bg-blue-50 text-blue-800 border-blue-200',
    read: 'bg-green-50 text-green-800 border-green-200',
};

const StatusSelect = ({ value, onChange, id, label = 'Reading status' }) => (
    <select
        id={id}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`rounded-md border py-1 pl-2 pr-7 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 ${COLORS[value] || ''}`}
    >
        {STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
    </select>
);

export default StatusSelect;
