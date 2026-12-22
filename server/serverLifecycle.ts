import type { Server } from 'node:http';

export function drainServer(server: Server, timeoutMs = 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      reject(new Error('Timed out waiting for active requests'));
      server.closeAllConnections();
    }, timeoutMs).unref();
    server.close((error) => {
      clearTimeout(deadline);
      if (error) reject(error);
      else resolve();
    });
  });
}
