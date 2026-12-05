// IndexedDB manager with separate metadata and binary blob stores

const DB_NAME = "DocxInspectorDB";
const DB_VERSION = 2;
const STORE_NAME = "inspection_history";
const BLOB_STORE_NAME = "inspection_blobs";

class InspectionDB {
    constructor() {
        this.db = null;
    }

    async openDB() {
        if (this.db) return this.db;

        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                const tx = event.target.transaction;

                let historyStore;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    historyStore = db.createObjectStore(STORE_NAME, { keyPath: "id" });
                    historyStore.createIndex("createdAt", "createdAt", { unique: false });
                    historyStore.createIndex("fileName", "fileName", { unique: false });
                } else {
                    historyStore = tx.objectStore(STORE_NAME);
                }

                let blobStore;
                if (!db.objectStoreNames.contains(BLOB_STORE_NAME)) {
                    blobStore = db.createObjectStore(BLOB_STORE_NAME, { keyPath: "id" });
                } else {
                    blobStore = tx.objectStore(BLOB_STORE_NAME);
                }

                // migrate v1 inline blobs out of metadata store so summaries avoid loading binary data
                if (event.oldVersion > 0 && event.oldVersion < 2) {
                    const cursorReq = historyStore.openCursor();
                    cursorReq.onsuccess = (e) => {
                        const cursor = e.target.result;
                        if (!cursor) return;
                        const rec = cursor.value;
                        const origBlob = rec.originalBlob || null;
                        const fixBlob = rec.fixedBlob || null;
                        if (origBlob || fixBlob) {
                            blobStore.put({
                                id: rec.id,
                                originalBlob: origBlob,
                                fixedBlob: fixBlob,
                            });
                        }
                        rec.originalSize = (origBlob && origBlob.size) || rec.fileSize || 0;
                        rec.fixedSize = (fixBlob && fixBlob.size) || 0;
                        rec.hasFixed = Boolean(fixBlob);
                        delete rec.originalBlob;
                        delete rec.fixedBlob;
                        cursor.update(rec);
                        cursor.continue();
                    };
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
        checkCitation = true,
    }) {
        const db = await this.openDB();
        const originalSize = (originalBlob && originalBlob.size) || fileSize || 0;
        const fixedSize = (fixedBlob && fixedBlob.size) || 0;

        const record = {
            id,
            fileName,
            fileSize: originalSize,
            originalSize,
            fixedSize,
            hasFixed: Boolean(fixedBlob),
            createdAt: new Date().toISOString(),
            presetId,
            presetName,
            passed,
            totalErrors,
            totalWarnings,
            report,
            checkFormat,
            checkCitation,
        };

        const blobRecord = {
            id,
            originalBlob: originalBlob || null,
            fixedBlob: fixedBlob || null,
        };

        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_NAME, BLOB_STORE_NAME], "readwrite");
            tx.objectStore(STORE_NAME).put(record);
            tx.objectStore(BLOB_STORE_NAME).put(blobRecord);

            tx.oncomplete = () => resolve(id);
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    async updateFixedBlob(id, fixedBlob) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_NAME, BLOB_STORE_NAME], "readwrite");
            const historyStore = tx.objectStore(STORE_NAME);
            const blobStore = tx.objectStore(BLOB_STORE_NAME);

            const getReq = historyStore.get(id);
            getReq.onsuccess = () => {
                const record = getReq.result;
                if (!record) {
                    reject(new Error(`Inspection ${id} not found.`));
                    return;
                }
                record.hasFixed = Boolean(fixedBlob);
                record.fixedSize = (fixedBlob && fixedBlob.size) || 0;
                historyStore.put(record);

                const blobReq = blobStore.get(id);
                blobReq.onsuccess = () => {
                    const blobRec = blobReq.result || { id, originalBlob: null, fixedBlob: null };
                    blobRec.fixedBlob = fixedBlob;
                    blobStore.put(blobRec);
                };
            };

            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    // read only metadata store so binary blobs are not loaded into RAM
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
                    fileSize: r.originalSize || r.fileSize || 0,
                    createdAt: r.createdAt,
                    presetId: r.presetId,
                    presetName: r.presetName,
                    passed: r.passed,
                    totalErrors: r.totalErrors,
                    totalWarnings: r.totalWarnings,
                    hasFixed: Boolean(r.hasFixed || r.fixedBlob),
                }));
                summaries.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
                resolve(summaries);
            };
            request.onerror = (e) => reject(e.target.error);
        });
    }

    async getInspection(id) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_NAME, BLOB_STORE_NAME], "readonly");
            const historyReq = tx.objectStore(STORE_NAME).get(id);
            const blobReq = tx.objectStore(BLOB_STORE_NAME).get(id);

            let meta = null;
            let blobs = null;

            historyReq.onsuccess = () => { meta = historyReq.result || null; };
            blobReq.onsuccess = () => { blobs = blobReq.result || null; };

            tx.oncomplete = () => {
                if (!meta) {
                    resolve(null);
                    return;
                }
                resolve({
                    ...meta,
                    originalBlob: (blobs && blobs.originalBlob) || meta.originalBlob || null,
                    fixedBlob: (blobs && blobs.fixedBlob) || meta.fixedBlob || null,
                });
            };
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    async deleteInspection(id) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_NAME, BLOB_STORE_NAME], "readwrite");
            tx.objectStore(STORE_NAME).delete(id);
            tx.objectStore(BLOB_STORE_NAME).delete(id);

            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    async clearAll() {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_NAME, BLOB_STORE_NAME], "readwrite");
            tx.objectStore(STORE_NAME).clear();
            tx.objectStore(BLOB_STORE_NAME).clear();

            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    // sum stored sizes from metadata only (no double-counting, no blob reads)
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
                    const origBytes = r.originalSize || (r.originalBlob && r.originalBlob.size) || r.fileSize || 0;
                    const fixedBytes = r.fixedSize || (r.fixedBlob && r.fixedBlob.size) || 0;
                    totalBytes += origBytes + fixedBytes;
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

window.inspectionDB = new InspectionDB();
