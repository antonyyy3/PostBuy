import { databasePath } from './database-path.js';
import { printDemoAccounts, seedDemo } from './demo-data.js';
import { openStore } from './store.js';

const dbPath = databasePath({ demo: true });
if (dbPath === ':memory:') throw new Error('Для демо потрібен файл бази, який збережеться після запуску.');

const store = openStore(dbPath);
try {
  await seedDemo(store);
  console.log(`Демодані готові. База: ${dbPath}`);
  printDemoAccounts();
} finally {
  store.close();
}
