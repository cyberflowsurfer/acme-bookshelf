// Loads and saves the store through /api/data.
//
// Each save names the revision it was based on. If another tab or device has saved since,
// the server refuses, and this tab must reload rather than overwrite the newer data.

let revision = null;
let pending = null;
let saving = null;
let onProblem = () => { };

/** Called with 'conflict' (newer data exists) or 'failed' (the server could not be reached or refused). */
export const setSaveProblemHandler = (handler) => { onProblem = handler; };

const drain = async () => {
    while (pending !== null) {
        const body = pending;
        pending = null;
        try {
            if (revision === null) throw new Error('Data was never loaded, so saving could erase it');
            const response = await fetch('/api/data', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Revision': revision },
                body,
            });
            if (response.status === 409) {
                pending = null;
                onProblem('conflict');
                return;
            }
            if (!response.ok) throw new Error(`Server replied ${response.status}`);
            revision = (await response.json()).revision;
        } catch (e) {
            console.error('Failed to save to server:', e);
            onProblem('failed');
        }
    }
};

export const serverStorage = {
    getItem: async () => {
        try {
            const response = await fetch('/api/data');
            if (!response.ok) throw new Error(`Server replied ${response.status}`);
            const state = await response.json();
            revision = response.headers.get('X-Revision');
            return { state, version: 0 };
        } catch (e) {
            console.error('Failed to fetch from server:', e);
            return null;
        }
    },
    // One save at a time; changes made meanwhile are sent together in the next one.
    setItem: (_name, value) => {
        pending = JSON.stringify(value.state);
        saving ??= drain().finally(() => { saving = null; });
        return saving;
    },
    removeItem: () => { },
};
