import { once } from 'node:events';
import { createServer } from 'node:http';
import { drainServer } from './serverLifecycle';

async function startSlowServer() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = createServer(async (_req, res) => {
    await pending;
    res.end('completed');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  const started = once(server, 'request');
  const response = fetch(`http://127.0.0.1:${address.port}`);
  await started;
  return { server, release, response };
}

it('stops accepting connections without interrupting an active response', async () => {
  const { server, release, response } = await startSlowServer();
  const complete = drainServer(server);
  expect(server.listening).toBe(false);
  release();
  expect(await (await response).text()).toBe('completed');
  await complete;
});

it('enforces a deadline when an active response cannot finish', async () => {
  const { server, release, response } = await startSlowServer();
  try {
    await Promise.all([
      expect(response).rejects.toThrow(),
      expect(drainServer(server, 10)).rejects.toThrow(
        'Timed out waiting for active requests',
      ),
    ]);
  } finally {
    release();
  }
});
