export type PadReadResult =
  | { readonly changed: false; readonly version: number; readonly lastUpdate: number }
  | {
      readonly changed: true;
      readonly body: string;
      readonly version: number;
      readonly lastUpdate: number;
    };

export type PadSaveResult =
  | {
      readonly status: 'saved';
      readonly deleted: boolean;
      readonly version: number;
      readonly lastUpdate: number;
    }
  | {
      readonly status: 'conflict';
      readonly currentBody: string;
      readonly currentVersion: number;
      readonly lastUpdate: number;
    };

export interface PadSubtreeEntry {
  readonly path: string;
  readonly body: string;
}

export interface PadReader {
  getPad(path: string, lastUpdate?: number): Promise<PadReadResult>;
  listSubpages(parentPath: string): Promise<readonly string[]>;
  listSubtree(pathPrefix: string): Promise<readonly PadSubtreeEntry[]>;
}

export interface PadWriter {
  savePad(
    path: string,
    parentPath: string,
    body: string,
    baseVersion: number,
    targetVersion?: number,
  ): Promise<PadSaveResult>;
}

export interface BufferedPadWrite {
  readonly path: string;
  readonly parentPath: string;
  readonly body: string;
  readonly flushBaseVersion: number;
  readonly version: number;
  readonly lastUpdate: number;
  readonly deleted: boolean;
}

export interface WriteBufferStore {
  get(path: string): Promise<BufferedPadWrite | undefined>;
  set(entry: BufferedPadWrite): Promise<void>;
  getAll(): Promise<readonly BufferedPadWrite[]>;
  deleteIfVersion(
    path: string,
    expectedVersion: number,
    expectedLastUpdate: number,
  ): Promise<boolean>;
}

export type PadRepository = PadReader & PadWriter;

export interface Clock {
  nowMs(): number;
  nowDate(): Date;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly resetAtMs: number;
}

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision>;
}

export interface CreateAbuseReportRecord {
  readonly padPath: string;
  readonly reason:
    'illegal_content' | 'malware_phishing' | 'harassment_doxxing' | 'copyright' | 'spam' | 'other';
  readonly details: string;
  readonly reporterHash: string;
}

export interface AbuseReportReceipt {
  readonly id: string;
  readonly createdAt: string;
}

export interface AbuseReportRepository {
  createReport(record: CreateAbuseReportRecord): Promise<AbuseReportReceipt>;
}

export interface PadRetentionStore {
  pruneExpiredPads(cutoffEpochMs: number, batchSize: number): Promise<number>;
}

export type SyncStatus = 'empty' | 'ready' | 'saving' | 'saved' | 'conflict' | 'error' | 'offline';

export interface SyncConflictInfo {
  readonly serverBody: string;
  readonly serverVersion: number;
  readonly lastUpdate: number;
}

export type SyncEvent =
  | {
      readonly type: 'status';
      readonly status: SyncStatus;
      readonly message?: string | undefined;
    }
  | {
      readonly type: 'remote_update';
      readonly body: string;
      readonly version: number;
      readonly lastUpdate: number;
    }
  | { readonly type: 'conflict'; readonly conflict: SyncConflictInfo };

export type ConflictResolution = 'keep_local' | 'accept_server';

export interface SyncStrategy {
  start(path: string, onEvent: (event: SyncEvent) => void): void;
  notifyLocalChange(body: string): void;
  flush(): Promise<void>;
  stop(): void;
  resolveConflict?: (resolution: ConflictResolution) => Promise<void>;
  retryNow?: () => Promise<void>;
}
