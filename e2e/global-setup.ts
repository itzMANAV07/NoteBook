import { startE2EServer } from './server.js';

export default async function globalSetup(): Promise<() => Promise<void>> {
  return await startE2EServer();
}
