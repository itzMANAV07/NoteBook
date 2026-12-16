export interface D1Meta {
  readonly changes: number;
  readonly last_row_id?: number;
}

export interface D1Result<T> {
  readonly results: readonly T[];
  readonly success: boolean;
  readonly meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: readonly (string | number | null)[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<Record<string, unknown>>>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatement;
}

export interface AssetsFetcher {
  fetch(request: Request | string): Promise<Response>;
}

export interface WorkerEnv {
  readonly DB: D1DatabaseLike;
  readonly ASSETS: AssetsFetcher;
  readonly ABUSE_IP_SALT?: string | undefined;
  readonly PAD_TTL_DAYS?: string | undefined;
  readonly GATE_MODE?: string | undefined;
  readonly GATE_DEEPLINK?: string | undefined;
  readonly GATE_RELOCK_MINUTES?: string | undefined;
}
