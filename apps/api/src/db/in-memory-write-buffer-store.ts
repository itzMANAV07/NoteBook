import type { BufferedPadWrite, WriteBufferStore } from '@notebook/shared';

export class InMemoryWriteBufferStore implements WriteBufferStore {
  private readonly entries = new Map<string, BufferedPadWrite>();

  get(path: string): Promise<BufferedPadWrite | undefined> {
    return Promise.resolve(this.entries.get(path));
  }

  set(entry: BufferedPadWrite): Promise<void> {
    this.entries.set(entry.path, entry);
    return Promise.resolve();
  }

  getAll(): Promise<readonly BufferedPadWrite[]> {
    return Promise.resolve(Array.from(this.entries.values()));
  }

  deleteIfVersion(
    path: string,
    expectedVersion: number,
    expectedLastUpdate: number,
  ): Promise<boolean> {
    const existing = this.entries.get(path);
    if (
      existing === undefined ||
      existing.version !== expectedVersion ||
      existing.lastUpdate !== expectedLastUpdate
    ) {
      return Promise.resolve(false);
    }
    this.entries.delete(path);
    return Promise.resolve(true);
  }
}
