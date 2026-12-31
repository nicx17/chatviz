/**
 * Local resumable draft storage for large compiled JSON exports.
 *
 * Uses a dedicated IndexedDB database (`rishikesh_export_draft`) so it never
 * alters the encrypted chat vault schema. Each completed chat/feed item chunk
 * is saved incrementally so a paused or interrupted 500MB+ export can resume
 * right where it left off.
 */

import { openDB } from 'idb';

const DRAFT_DB_NAME = 'rishikesh_export_draft';
const DRAFT_DB_VERSION = 1;
const META_STORE = 'meta';
const CHUNK_STORE = 'chunks';
const ACTIVE_KEY = 'active';

let draftDbPromise = null;

function getDraftDB() {
  if (!draftDbPromise) {
    draftDbPromise = openDB(DRAFT_DB_NAME, DRAFT_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
        if (!db.objectStoreNames.contains(CHUNK_STORE)) db.createObjectStore(CHUNK_STORE);
      },
    }).catch((err) => {
      draftDbPromise = null;
      throw err;
    });
  }
  return draftDbPromise;
}

export async function getExportDraft() {
  try {
    const db = await getDraftDB();
    return (await db.get(META_STORE, ACTIVE_KEY)) || null;
  } catch {
    return null;
  }
}

export async function saveExportDraftMeta(meta) {
  try {
    const db = await getDraftDB();
    await db.put(META_STORE, { ...meta, updatedAt: Date.now() }, ACTIVE_KEY);
  } catch {
    // Non-fatal: export still continues in memory if quota is tight
  }
}

export async function saveExportChunk(kind, index, text) {
  try {
    const db = await getDraftDB();
    await db.put(CHUNK_STORE, text, `${kind}:${index}`);
    return true;
  } catch {
    return false;
  }
}

export async function getExportChunk(kind, index) {
  try {
    const db = await getDraftDB();
    return (await db.get(CHUNK_STORE, `${kind}:${index}`)) ?? null;
  } catch {
    return null;
  }
}

export async function clearExportDraft() {
  try {
    const db = await getDraftDB();
    const tx = db.transaction([META_STORE, CHUNK_STORE], 'readwrite');
    await Promise.all([
      tx.objectStore(META_STORE).clear(),
      tx.objectStore(CHUNK_STORE).clear(),
    ]);
    await tx.done;
  } catch {
    // Ignore cleanup errors
  }
}
