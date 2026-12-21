import { openDB, type DBSchema } from 'idb';
import type { CatalogItem } from '../types/app.ts';

export interface OfflinePosSale {
  localId: string;
  orgId: number;
  partyId?: number;
  paymentMode: string;
  splitBreakdown: Array<{ mode: string; amount: number }>;
  items: Array<{
    itemId?: number | null;
    name: string;
    hsnSac: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    gstRate: number;
  }>;
  grandTotal: number;
  createdAt: string;
}

interface VyaparPosDB extends DBSchema {
  catalog: {
    key: number;
    value: CatalogItem;
  };
  pendingSales: {
    key: string;
    value: OfflinePosSale;
  };
}

const dbPromise = openDB<VyaparPosDB>('vyaparflow-pos-offline', 1, {
  upgrade(db) {
    if (!db.objectStoreNames.contains('catalog')) {
      db.createObjectStore('catalog', { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains('pendingSales')) {
      db.createObjectStore('pendingSales', { keyPath: 'localId' });
    }
  },
});

export async function cachePosCatalog(items: CatalogItem[]) {
  const db = await dbPromise;
  const tx = db.transaction('catalog', 'readwrite');
  await tx.store.clear();
  for (const item of items) {
    await tx.store.put(item);
  }
  await tx.done;
}

export async function getCachedPosCatalog(): Promise<CatalogItem[]> {
  const db = await dbPromise;
  return db.getAll('catalog');
}

export async function queueOfflinePosSale(sale: OfflinePosSale) {
  const db = await dbPromise;
  await db.put('pendingSales', sale);
}

export async function getPendingPosSales(): Promise<OfflinePosSale[]> {
  const db = await dbPromise;
  return db.getAll('pendingSales');
}

export async function removeSyncedPosSales(localIds: string[]) {
  const db = await dbPromise;
  const tx = db.transaction('pendingSales', 'readwrite');
  for (const id of localIds) {
    await tx.store.delete(id);
  }
  await tx.done;
}
