import { CommerceError } from "./commerce-models.mjs";

// Run work for one key at a time, without delaying other keys. Nested locks must
// always be taken in the order session, profile, reviews to avoid deadlocks.
export function createLocks({ maxWaiting = 50 } = {}) {
  const queues = new Map();
  return {
    get size() { return queues.size; },
    async run(key, work) {
      const queue = queues.get(key) || { tail: Promise.resolve(), waiting: 0 };
      if (queue.waiting >= maxWaiting)
        throw new CommerceError("Too many changes are waiting. Try again shortly.", 503, "busy");
      queues.set(key, queue);
      queue.waiting++;
      const result = queue.tail.then(work);
      queue.tail = result.catch(() => {});
      try {
        return await result;
      } finally {
        if (--queue.waiting === 0) queues.delete(key);
      }
    },
  };
}
