export interface QueuedReceipt {
  id: string;
  createdAt: string;
  payload: Record<string, any>;
}

const STORAGE_KEY = 'bar_inventory_offline_queue_v1';

export function getOfflineQueue(): QueuedReceipt[] {
  if (typeof window === 'undefined') return [];
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

export function enqueueReceipt(payload: Record<string, any>) {
  const queue = getOfflineQueue();
  queue.push({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    payload,
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
}

export function removeQueuedReceipt(id: string) {
  const next = getOfflineQueue().filter((item) => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}