import { databasePath } from './database-path.js';
import { printDemoAccounts, seedDemo } from './demo-data.js';
import { createPostBuyServer } from './server.js';
import { openStore } from './store.js';

const port = Number(process.env.POSTBUY_PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('POSTBUY_PORT має бути цілим числом від 1 до 65535.');
}
const demo = process.argv.includes('--demo');
const store = openStore(databasePath({ demo }));
try {
  if (demo) await seedDemo(store);
} catch (error) {
  store.close();
  throw error;
}
const server = createPostBuyServer({ store });
server.listen(port, '127.0.0.1', () => {
  console.log(`PostBuy${demo ? ' Демо' : ''} працює на http://127.0.0.1:${port}`);
  if (demo) printDemoAccounts();
});
