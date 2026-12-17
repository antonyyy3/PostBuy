import { hashPassword, validPassword } from './passwords.js';

const password = process.env.POSTBUY_DEMO_PASSWORD;
const sellerEmail = 'seller@example.test';
const buyerEmail = 'buyer@example.test';
const adminEmail = 'admin@example.test';

export async function seedDemo(store) {
  if (!password || password.length < 8) throw new Error('Задайте POSTBUY_DEMO_PASSWORD (від 8 символів).');
  const seller = await ensureUser(store, 'Демо продавець', sellerEmail, 'user');
  await ensureUser(store, 'Демо покупець', buyerEmail, 'user');
  await ensureUser(store, 'Демо адміністратор', adminEmail, 'admin');
  store.ensureAvailableListing(
    seller.id, 'Підручник з математики', 'Підручник для 10 класу. Сторінки цілі, без позначок.', 25050,
  );
}

export function printDemoAccounts() {
  console.log(`Продавець: ${sellerEmail} | Покупець: ${buyerEmail} | Адміністратор: ${adminEmail}`);
}

async function ensureUser(store, name, email, role) {
  let existing = store.userByEmail(email);
  if (!existing) {
    const created = store.createUser(name, email, await hashPassword(password), role);
    if (created) return created;
    existing = store.userByEmail(email);
  }
  if (!await validPassword(password, existing.password_hash)) {
    throw new Error(`Акаунт ${email} уже існує з іншим паролем. Виберіть окремий файл для демо.`);
  }
  return existing;
}
