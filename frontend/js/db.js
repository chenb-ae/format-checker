/**
 * IndexedDB storage manager for persisting inspection history, original DOCX blobs,
 * diagnostic reports, and auto-fixed DOCX files locally on the client's device.
 */

const DB_NAME = "DocxInspectorDB";
const DB_VERSION = 1;
const STORE_NAME = "inspection_history";

class InspectionDB {
    constructor() {
        this.db = null;
    }

    /**
     * Open or initialize the IndexedDB database.
     * @returns {Promise<IDBDatabase>}
     */
    async openDB() {
        if (this.db) return this.db;

        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
                    store.createIndex("createdAt", "createdAt", { unique: false });
                    store.createIndex("fileName", "fileName", { unique: false });
                }
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                resolve(this.db);
            };

            request.onerror = (event) => {
                console.error("IndexedDB error:", event.target.error);
                reject(event.target.error);
            };
        });
    }

    /**
     * Save a completed document inspection record into IndexedDB.
     * @param {Object} item
     * @returns {Promise<string>} Record ID
     */
    async saveInspection({
        id = `doc_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        fileName,
        fileSize,
        presetId,
        presetName,
        passed,
        totalErrors,
        totalWarnings,
        originalBlob,
        report,
        fixedBlob = null,
        checkFormat = true,
        checkCitation = true
    }) {
        const db = await this.openDB();
        const record = {
            id,
            fileName,
            fileSize,
            createdAt: new Date().toISOString(),
            presetId,
            presetName,
            passed,
            totalErrors,
            totalWarnings,
            originalBlob, // Stored as native Blob
            report,       // Full inspection report JSON
            fixedBlob,    // Fixed DOCX Blob if available
            checkFormat,
            checkCitation
        };

        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            const store = tx.objectStore(STORE_NAME);
            const request = store.put(record);

            request.onsuccess = () => resolve(id);
            request.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Update the auto-fixed DOCX file Blob for an existing inspection record.
     * @param {string} id
     * @param {Blob} fixedBlob
     * @returns {Promise<void>}
     */
    async updateFixedBlob(id, fixedBlob) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            const store = tx.objectStore(STORE_NAME);
            const getReq = store.get(id);

            getReq.onsuccess = () => {
                const record = getReq.result;
                if (!record) {
                    reject(new Error(`Inspection ${id} not found.`));
                    return;
                }
                record.fixedBlob = fixedBlob;
                const putReq = store.put(record);
                putReq.onsuccess = () => resolve();
                putReq.onerror = (e) => reject(e.target.error);
            };
            getReq.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Retrieve lightweight list of all inspection history records (sorted newest first).
     * Omits large binary blobs for UI performance.
     * @returns {Promise<Array<Object>>}
     */
    async getAllSummaries() {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readonly");
            const store = tx.objectStore(STORE_NAME);
            const request = store.getAll();

            request.onsuccess = () => {
                const records = request.result || [];
                const summaries = records.map((r) => ({
                    id: r.id,
                    fileName: r.fileName,
                    fileSize: r.fileSize,
                    createdAt: r.createdAt,
                    presetId: r.presetId,
                    presetName: r.presetName,
                    passed: r.passed,
                    totalErrors: r.totalErrors,
                    totalWarnings: r.totalWarnings,
                    hasFixed: !!r.fixedBlob
                }));
                // Sort descending by creation date
                summaries.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
                resolve(summaries);
            };
            request.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Retrieve full inspection record by ID (including Blobs and report).
     * @param {string} id
     * @returns {Promise<Object|null>}
     */
    async getInspection(id) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readonly");
            const store = tx.objectStore(STORE_NAME);
            const request = store.get(id);

            request.onsuccess = () => resolve(request.result || null);
            request.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Delete an inspection record by ID.
     * @param {string} id
     * @returns {Promise<void>}
     */
    async deleteInspection(id) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            const store = tx.objectStore(STORE_NAME);
            const request = store.delete(id);

            request.onsuccess = () => resolve();
            request.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Clear all inspection history.
     * @returns {Promise<void>}
     */
    async clearAll() {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            const store = tx.objectStore(STORE_NAME);
            const request = store.clear();

            request.onsuccess = () => resolve();
            request.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Calculate total storage size occupied by all inspection history records in IndexedDB.
     * @returns {Promise<{bytes: number, formatted: string, count: number}>}
     */
    async getStorageUsage() {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readonly");
            const store = tx.objectStore(STORE_NAME);
            const request = store.getAll();

            request.onsuccess = () => {
                const records = request.result || [];
                let totalBytes = 0;
                records.forEach((r) => {
                    if (r.fileSize) totalBytes += r.fileSize;
                    if (r.originalBlob && r.originalBlob.size) totalBytes += r.originalBlob.size;
                    if (r.fixedBlob && r.fixedBlob.size) totalBytes += r.fixedBlob.size;
                });

                let formatted = "0 KB";
                if (totalBytes >= 1024 * 1024) {
                    formatted = (totalBytes / (1024 * 1024)).toFixed(2) + " MB";
                } else if (totalBytes >= 1024) {
                    formatted = (totalBytes / 1024).toFixed(1) + " KB";
                } else {
                    formatted = totalBytes + " B";
                }

                resolve({ bytes: totalBytes, formatted, count: records.length });
            };
            request.onerror = (e) => reject(e.target.error);
        });
    }
}

// Export singleton instance
window.inspectionDB = new InspectionDB();
