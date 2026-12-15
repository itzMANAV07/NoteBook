import { z } from 'zod';
import type { BufferedPadWrite, WriteBufferStore } from '@notebook/shared';

export interface RedisWriteBufferClient {
  hget(key: string, field: string): Promise<string | null>;
  hset(key: string, field: string, value: string): Promise<number>;
  hgetall(key: string): Promise<Record<string, string>>;
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
}

const HASH_KEY = 'nb:coalesce:pads';

const DELETE_IF_VERSION_LUA = `
local raw = redis.call('HGET', KEYS[1], ARGV[1])
if not raw then
  return 0
end
local parsed = cjson.decode(raw)
if tonumber(parsed['version']) == tonumber(ARGV[2]) and tonumber(parsed['lastUpdate']) == tonumber(ARGV[3]) then
  redis.call('HDEL', KEYS[1], ARGV[1])
  return 1
end
return 0
`;

const BufferedPadWriteSchema = z.strictObject({
  path: z.string(),
  parentPath: z.string(),
  body: z.string(),
  flushBaseVersion: z.number().int().nonnegative(),
  version: z.number().int().nonnegative(),
  lastUpdate: z.number().int().nonnegative(),
  deleted: z.boolean(),
});

function parseBufferedEntry(raw: string): BufferedPadWrite {
  const json: unknown = JSON.parse(raw);
  return BufferedPadWriteSchema.parse(json);
}

export class RedisWriteBufferStore implements WriteBufferStore {
  private readonly redis: RedisWriteBufferClient;

  constructor(redis: RedisWriteBufferClient) {
    this.redis = redis;
  }

  async get(path: string): Promise<BufferedPadWrite | undefined> {
    const raw = await this.redis.hget(HASH_KEY, path);
    if (raw === null) {
      return undefined;
    }
    return parseBufferedEntry(raw);
  }

  async set(entry: BufferedPadWrite): Promise<void> {
    await this.redis.hset(HASH_KEY, entry.path, JSON.stringify(entry));
  }

  async getAll(): Promise<readonly BufferedPadWrite[]> {
    const all = await this.redis.hgetall(HASH_KEY);
    return Object.values(all).map((raw) => parseBufferedEntry(raw));
  }

  async deleteIfVersion(
    path: string,
    expectedVersion: number,
    expectedLastUpdate: number,
  ): Promise<boolean> {
    const result = await this.redis.eval(
      DELETE_IF_VERSION_LUA,
      1,
      HASH_KEY,
      path,
      expectedVersion,
      expectedLastUpdate,
    );
    return Number(result) === 1;
  }
}
