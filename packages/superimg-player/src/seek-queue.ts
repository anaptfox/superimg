//! Latest-wins serialized seek queue so rapid scrubbing/take switches never race.

interface PendingWaiter {
  resolve: () => void;
  reject: (error: unknown) => void;
}

export class LatestSeekQueue<TTarget> {
  private running = false;
  private pending: { target: TTarget; waiters: PendingWaiter[] } | null = null;

  /**
   * Enqueue a seek to `target`. If a seek is already in flight, any prior queued
   * target is coalesced to `target` (latest-wins) and every caller settles when
   * its target (or the superseding latest target) finishes.
   */
  enqueue(target: TTarget, execute: (target: TTarget) => Promise<void>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.pending) {
        this.pending.target = target;
        this.pending.waiters.push({ resolve, reject });
      } else {
        this.pending = { target, waiters: [{ resolve, reject }] };
      }
      if (!this.running) {
        void this.drain(execute);
      }
    });
  }

  /** Drop any queued (not yet started) seeks, resolving waiting callers. */
  clear(): void {
    const dropped = this.pending;
    this.pending = null;
    if (dropped) {
      for (const waiter of dropped.waiters) waiter.resolve();
    }
  }

  private async drain(execute: (target: TTarget) => Promise<void>): Promise<void> {
    this.running = true;
    try {
      while (this.pending) {
        const batch = this.pending;
        this.pending = null;
        try {
          await execute(batch.target);
          for (const waiter of batch.waiters) waiter.resolve();
        } catch (error) {
          for (const waiter of batch.waiters) waiter.reject(error);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
