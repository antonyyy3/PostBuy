import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
const listingFields = `
  listings.id, listings.seller_id, listings.title, listings.description,
  listings.price_minor, listings.status, listings.created_at,
  CASE WHEN EXISTS (
    SELECT 1 FROM listing_images WHERE listing_id = listings.id
  ) THEN (CASE WHEN listings.deleted_at IS NULL THEN '/api/listings/' ELSE '/api/admin/listings/' END)
    || listings.id || '/image' END AS image_url
`;
const orderFields = `
  orders.id, orders.listing_id, orders.buyer_id, listings.seller_id, listings.title,
  orders.price_minor, orders.status, orders.created_at, orders.confirmed_at
`;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function openStore(path) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(schema);
    db.exec('BEGIN IMMEDIATE');
    if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'role'").get()) {
      db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))");
    }
    if (!db.prepare("SELECT 1 FROM pragma_table_info('listings') WHERE name = 'deleted_at'").get()) {
      db.exec('ALTER TABLE listings ADD COLUMN deleted_at TEXT');
    }
    db.exec('COMMIT');
    return prepareStore(db);
  } catch (error) {
    db.close();
    throw error;
  }
}

function prepareStore(db) {
  const createUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)
    ON CONFLICT(email) DO NOTHING RETURNING id, name, email, role
  `);
  const userByEmail = db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?');
  const userById = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?');
  const rename = db.prepare('UPDATE users SET name = ? WHERE id = ? RETURNING id, name, email, role');
  const allUsers = db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY id DESC');
  const emailTaken = db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?');
  const updateUser = db.prepare(`
    UPDATE users SET name = ?, email = ?, role = ? WHERE id = ? RETURNING id, name, email, role
  `);
  const catalog = db.prepare(`
    SELECT l.id, l.seller_id, l.title, l.description, l.price_minor, l.status, l.created_at,
           u.name AS seller_name,
           CASE WHEN i.listing_id IS NOT NULL THEN '/api/listings/' || l.id || '/image' END AS image_url
    FROM listings AS l
    JOIN users AS u ON u.id = l.seller_id
    LEFT JOIN listing_images AS i ON i.listing_id = l.id
    WHERE l.status = 'available' AND l.deleted_at IS NULL
    ORDER BY l.id DESC
  `);
  const ownListings = db.prepare(`
    SELECT ${listingFields} FROM listings WHERE seller_id = ? AND deleted_at IS NULL ORDER BY id DESC
  `);
  const allListings = db.prepare(`
    SELECT ${listingFields}, users.name AS seller_name, listings.deleted_at
    FROM listings JOIN users ON users.id = listings.seller_id
    WHERE deleted_at IS NULL OR ? ORDER BY listings.id DESC
  `);
  const editListing = db.prepare(`
    UPDATE listings SET title = ?, description = ?, price_minor = ?
    WHERE id = ? AND (deleted_at IS NULL OR ?)
  `);
  const deleteListing = db.prepare(`
    UPDATE listings SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL
  `);
  const deleteListingOrder = db.prepare('DELETE FROM orders WHERE listing_id = ?');
  const deleteListingPermanently = db.prepare('DELETE FROM listings WHERE id = ?');
  const nextId = db.prepare('UPDATE record_id_sequences SET last_id = last_id + 1 WHERE name = ? RETURNING last_id');
  const publish = db.prepare(`
    INSERT INTO listings (id, seller_id, title, description, price_minor) VALUES (?, ?, ?, ?, ?)
    RETURNING id, seller_id, title, description, price_minor, status, created_at
  `);
  const availableListing = db.prepare(`
    SELECT 1 FROM listings WHERE seller_id = ? AND title = ? AND status = 'available' AND deleted_at IS NULL
  `);
  const insertImage = db.prepare(`
    INSERT INTO listing_images (listing_id, mime_type, bytes)
    VALUES (?, ?, ?)
    ON CONFLICT(listing_id) DO UPDATE SET mime_type = excluded.mime_type, bytes = excluded.bytes
  `);
  const getImage = db.prepare(`
    SELECT mime_type, bytes FROM listing_images JOIN listings ON listings.id = listing_images.listing_id
    WHERE listing_id = ? AND (deleted_at IS NULL OR ?)
  `);
  const listingById = db.prepare('SELECT seller_id FROM listings WHERE id = ? AND deleted_at IS NULL');
  const reserve = db.prepare(`
    UPDATE listings SET status = 'reserved'
    WHERE id = ? AND status = 'available' AND seller_id != ? AND deleted_at IS NULL
    RETURNING id, price_minor
  `);
  const makeOrder = db.prepare(`
    INSERT INTO orders (id, listing_id, buyer_id, price_minor) VALUES (?, ?, ?, ?)
    RETURNING id, listing_id, buyer_id, price_minor, status, created_at, confirmed_at
  `);
  const orderById = db.prepare(`
    SELECT ${orderFields}, listings.status AS listing_status
    FROM orders JOIN listings ON listings.id = orders.listing_id WHERE orders.id = ?
  `);
  const confirm = db.prepare(`
    UPDATE orders SET status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'pending'
    RETURNING id, listing_id, buyer_id, price_minor, status, created_at, confirmed_at
  `);
  const sell = db.prepare("UPDATE listings SET status = 'sold' WHERE id = ? AND status = 'reserved'");
  const allOrders = db.prepare(`
    SELECT ${orderFields}, seller.name AS seller_name, buyer.name AS buyer_name
    FROM orders JOIN listings ON listings.id = orders.listing_id
    JOIN users AS seller ON seller.id = listings.seller_id
    JOIN users AS buyer ON buyer.id = orders.buyer_id
    ORDER BY orders.id DESC
  `);
  const updateOrder = db.prepare(`
    UPDATE orders SET price_minor = ?, status = ?, confirmed_at =
      CASE WHEN ? = 'confirmed' THEN COALESCE(confirmed_at, CURRENT_TIMESTAMP) END
    WHERE id = ?
  `);
  const updateListingStatus = db.prepare('UPDATE listings SET status = ? WHERE id = ? AND status = ?');
  const purchases = db.prepare(`
    SELECT ${orderFields}, users.name AS seller_name
    FROM orders JOIN listings ON listings.id = orders.listing_id
    JOIN users ON users.id = listings.seller_id WHERE orders.buyer_id = ?
    ORDER BY orders.id DESC
  `);
  const incoming = db.prepare(`
    SELECT ${orderFields}, users.name AS buyer_name
    FROM orders JOIN listings ON listings.id = orders.listing_id
    JOIN users ON users.id = orders.buyer_id WHERE listings.seller_id = ?
    ORDER BY orders.id DESC
  `);

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function insertListing(sellerId, title, description, priceMinor) {
    return publish.get(nextId.get('listings').last_id, sellerId, title, description, priceMinor);
  }

  return {
    createUser: (name, email, hash, role = 'user') => createUser.get(name, email, hash, role),
    userByEmail: (email) => userByEmail.get(email),
    userById: (id) => userById.get(id),
    rename: (name, id) => rename.get(name, id),
    allUsers: () => allUsers.all(),
    editUser(id, { name, email, role }, adminId) {
      return transaction(() => {
        if (userById.get(adminId)?.role !== 'admin') throw new HttpError(403, 'Доступ лише для адміністратора.');
        if (id === adminId && role !== 'admin') throw new HttpError(409, 'Власну роль адміністратора змінити не можна.');
        if (!userById.get(id)) throw new HttpError(404, 'Користувача не знайдено.');
        if (emailTaken.get(email, id)) throw new HttpError(409, 'Цей email уже зареєстровано.');
        return updateUser.get(name, email, role, id);
      });
    },
    catalog: () => catalog.all(),
    ownListings: (id) => ownListings.all(id),
    allListings: (includeDeleted = false) => allListings.all(Number(includeDeleted)),
    editListing(id, title, description, priceMinor, image, includeDeleted = false) {
      transaction(() => {
        if (!editListing.run(title, description, priceMinor, id, Number(includeDeleted)).changes) {
          throw new HttpError(404, 'Оголошення не знайдено.');
        }
        if (image) insertImage.run(id, image.mimeType, image.bytes);
      });
    },
    deleteListing(id) {
      if (!deleteListing.run(id).changes) throw new HttpError(404, 'Оголошення не знайдено.');
    },
    deleteListingPermanently(id) {
      transaction(() => {
        deleteListingOrder.run(id);
        if (!deleteListingPermanently.run(id).changes) throw new HttpError(404, 'Оголошення не знайдено.');
      });
    },
    ensureAvailableListing(sellerId, title, description, priceMinor) {
      transaction(() => {
        if (!availableListing.get(sellerId, title)) insertListing(sellerId, title, description, priceMinor);
      });
    },
    publish(userId, title, description, priceMinor, image = null) {
      return transaction(() => {
        const listing = insertListing(userId, title, description, priceMinor);
        if (image) insertImage.run(listing.id, image.mimeType, image.bytes);
        return {
          ...listing,
          image_url: image ? `/api/listings/${listing.id}/image` : null,
        };
      });
    },
    listingImage: (id, includeDeleted = false) => getImage.get(id, Number(includeDeleted)),
    purchases: (id) => purchases.all(id),
    incoming: (id) => incoming.all(id),
    allOrders: () => allOrders.all(),
    editOrder(id, { priceMinor, status, expectedStatus }) {
      transaction(() => {
        const order = orderById.get(id);
        if (!order) throw new HttpError(404, 'Замовлення не знайдено.');
        if (order.status !== expectedStatus) {
          throw new HttpError(409, 'Статус замовлення змінився. Закрийте форму й оновіть сторінку.');
        }
        updateOrder.run(priceMinor, status, status, id);
        const next = status === 'confirmed' ? 'sold' : 'reserved';
        const previous = expectedStatus === 'confirmed' ? 'sold' : 'reserved';
        if (updateListingStatus.run(next, order.listing_id, previous).changes !== 1) {
          throw new HttpError(409, 'Стан товару не відповідає замовленню. Перевірте дані.');
        }
      });
    },
    reserve(listingId, buyerId) {
      return transaction(() => {
        const reserved = reserve.get(listingId, buyerId);
        if (reserved) return makeOrder.get(nextId.get('orders').last_id, reserved.id, buyerId, reserved.price_minor);

        const listing = listingById.get(listingId);
        if (!listing) throw new HttpError(404, 'Оголошення не знайдено.');
        if (listing.seller_id === buyerId) {
          throw new HttpError(403, 'Власне оголошення зарезервувати не можна.');
        }
        throw new HttpError(409, 'Цей товар уже зарезервовано або продано.');
      });
    },
    confirm(orderId, sellerId) {
      return transaction(() => {
        const order = orderById.get(orderId);
        if (!order || order.seller_id !== sellerId) {
          throw new HttpError(404, 'Замовлення не знайдено.');
        }
        if (order.status !== 'pending' || order.listing_status !== 'reserved') {
          throw new HttpError(409, 'Це замовлення вже оброблено або товар недоступний.');
        }
        const confirmed = confirm.get(orderId);
        if (!confirmed || sell.run(order.listing_id).changes !== 1) {
          throw new HttpError(409, 'Стан товару змінився. Оновіть сторінку.');
        }
        return confirmed;
      });
    },
    close: () => db.close(),
  };
}
