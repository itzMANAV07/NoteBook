import type { WorkerEnv } from './d1-types.js';
import { handleWorkerRequest } from './worker.js';

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
};
