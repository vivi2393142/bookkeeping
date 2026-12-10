"use client";

export interface OfflineMutation {
  id: string;
  endpoint: string;
  method: "POST";
  payload: unknown;
  createdAt: string;
}

const DB_NAME = "moneylog_offline";
const STORE_NAME = "mutations";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineMutation(
  endpoint: string,
  payload: unknown
): Promise<OfflineMutation> {
  const db = await openDb();
  const item: OfflineMutation = {
    id: crypto.randomUUID(),
    endpoint,
    method: "POST",
    payload,
    createdAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return item;
}

export async function listOfflineMutations(): Promise<OfflineMutation[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = (req.result as OfflineMutation[]).sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function flushOfflineMutations(): Promise<{
  synced: number;
  remaining: number;
}> {
  const items = await listOfflineMutations();
  if (items.length === 0) return { synced: 0, remaining: 0 };

  const db = await openDb();
  let synced = 0;

  for (const item of items) {
    try {
      const res = await fetch(item.endpoint, {
        method: item.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item.payload),
      });
      if (!res.ok) break;

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(item.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      synced++;
    } catch {
      break;
    }
  }

  const remaining = (await listOfflineMutations()).length;
  return { synced, remaining };
}
