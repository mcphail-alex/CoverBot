import app from './app.js';
import { drainServer } from './serverLifecycle.js';

const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, () =>
  console.log(`Server is listening on port ${port}`),
);

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;

  // Node's watcher waits for this process to exit before reloading. Let
  // active requests (including their LibreOffice children) finish first.
  void drainServer(server).catch((error: Error) => {
    console.error('Could not shut down the server cleanly:', error.message);
    process.exit(1);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
