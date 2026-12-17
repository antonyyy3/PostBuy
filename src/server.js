import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { hashPassword, validPassword } from './passwords.js';
import { HttpError, openStore } from './store.js';

const sessionAge = 8 * 60 * 60;
const maxImageBytes = 2 * 1024 * 1024;
const assets = new Map([
  ['/catalog', ['catalog.html', 'text/html; charset=utf-8']],
  ['/catalog.js', ['catalog.js', 'text/javascript; charset=utf-8']],
  ['/catalog.css', ['catalog.css', 'text/css; charset=utf-8']],
  ['/catalog-logo.png', ['catalog-logo.png', 'image/png']],
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/logo.png', ['logo.png', 'image/png']],
]);

function send(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function readBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      req.resume();
      throw new HttpError(413, 'Дані завеликі.');
    }
    chunks.push(chunk);
  }

  return Buffer.concat(chunks, size);
}

async function listingForm(req) {
  const contentType = req.headers['content-type'];
  if (contentType?.split(';')[0].trim().toLowerCase() !== 'multipart/form-data') {
    return { data: await body(req), image: null };
  }

  const raw = await readBody(req, maxImageBytes + 32 * 1024);
  let form;
  try {
    form = await new Response(raw, {
      headers: { 'Content-Type': contentType },
    }).formData();
  } catch {
    throw new HttpError(400, 'Некоректні дані форми.');
  }

  const data = Object.fromEntries(form);
  const images = form.getAll('image');
  if (images.length > 1) throw new HttpError(400, 'Можна завантажити лише одне фото.');
  const [file] = images;
  if (file === undefined || file === '' || (file instanceof File && !file.name && file.size === 0)) {
    return { data, image: null };
  }
  if (!(file instanceof File) || file.size === 0) {
    throw new HttpError(400, 'Виберіть непорожній файл фото.');
  }
  if (file.size > maxImageBytes) {
    throw new HttpError(413, 'Розмір фото має бути до 2 МіБ.');
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const mimeType = imageMimeType(bytes);
  if (!mimeType) throw new HttpError(415, 'Виберіть фото у форматі JPEG, PNG або WebP.');

  return { data, image: { mimeType, bytes } };
}

function imageMimeType(bytes) {
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'Очікується application/json.');
  }
  const raw = await readBody(req, 16 * 1024);
  let data;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Некоректний JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Очікується об’єкт JSON.');
  }
  return data;
}

function required(value, max, label) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > max || text.includes('\0')) {
    throw new HttpError(400, `Заповніть поле «${label}» (до ${max} символів).`);
  }
  return text;
}

function emailAddress(value) {
  const email = required(value, 254, 'Електронна пошта').toLowerCase();
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) {
    throw new HttpError(400, 'Вкажіть дійсну адресу електронної пошти.');
  }
  return email;
}

function password(value, minimum) {
  if (typeof value !== 'string' || value.length < minimum || value.length > 128) {
    throw new HttpError(400, `Довжина пароля має бути від ${minimum} до 128 символів.`);
  }
  return value;
}

function priceInKopiykas(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) throw new HttpError(400, 'Вкажіть ціну в гривнях, до двох знаків після коми.');
  const minor = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (minor === 0) throw new HttpError(400, 'Ціна має бути більшою за нуль.');
  return minor;
}

function listingDetails(data) {
  return {
    title: required(data.title, 120, 'Назва'),
    description: required(data.description, 2000, 'Опис'),
    priceMinor: priceInKopiykas(data.price),
  };
}

function entityId(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new HttpError(400, 'Некоректний ID.');
  return value;
}

function oneOf(value, allowed, label) {
  if (!allowed.includes(value)) throw new HttpError(400, `Некоректне поле «${label}».`);
  return value;
}

function guardOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    throw new HttpError(403, 'Запит з іншого сайту відхилено.');
  }
  const { origin, host } = req.headers;
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    throw new HttpError(403, 'Запит з іншого сайту відхилено.');
  }
}

export function createPostBuyServer({ dbPath = ':memory:', store = openStore(dbPath) } = {}) {
  const sessions = new Map();

  function sessionToken(req) {
    return /(?:^|;\s*)postbuy_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
  }

  function signedInUser(req) {
    const token = sessionToken(req);
    const session = sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(token);
      return null;
    }
    return store.userById(session.userId) ?? null;
  }

  function setSessionCookie(req, res, token, age) {
    const secure = req.socket.encrypted ? '; Secure' : '';
    res.setHeader('Set-Cookie', `postbuy_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`);
  }

  function startSession(req, res, user) {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(token);
    }
    sessions.delete(sessionToken(req));
    const token = randomBytes(32).toString('hex');
    sessions.set(token, { userId: user.id, expiresAt: now + sessionAge * 1000 });
    setSessionCookie(req, res, token, sessionAge);
  }

  function requireAdmin(req) {
    const user = signedInUser(req);
    if (!user) throw new HttpError(401, 'Спочатку увійдіть в акаунт.');
    if (user.role !== 'admin') throw new HttpError(403, 'Доступ лише для адміністратора.');
    return user;
  }

  async function handleAdmin(req, res, resource, idText, includeDeleted) {
    requireAdmin(req);
    if (req.method === 'GET') {
      if (resource === 'listings') return send(res, 200, { listings: store.allListings(includeDeleted) });
      if (resource === 'users') return send(res, 200, { users: store.allUsers() });
      return send(res, 200, { orders: store.allOrders() });
    }

    const id = entityId(Number(idText));
    if (req.method === 'DELETE') {
      store.deleteListing(id);
      return send(res, 200, { id });
    }
    if (resource === 'listings') {
      const { data, image } = await listingForm(req);
      requireAdmin(req);
      const { title, description, priceMinor } = listingDetails(data);
      store.editListing(id, title, description, priceMinor, image, includeDeleted);
      return send(res, 200, { id });
    }

    const data = await body(req);
    const admin = requireAdmin(req);
    if (resource === 'users') {
      const user = store.editUser(id, {
        name: required(data.name, 80, 'Ім’я'),
        email: emailAddress(data.email),
        role: oneOf(data.role, ['user', 'admin'], 'Роль'),
      }, admin.id);
      return send(res, 200, { user });
    }
    store.editOrder(id, {
      priceMinor: priceInKopiykas(data.price),
      status: oneOf(data.status, ['pending', 'confirmed'], 'Статус'),
      expectedStatus: oneOf(data.expected_status, ['pending', 'confirmed'], 'Попередній статус'),
    });
    return send(res, 200, { id });
  }

  async function handleApi(req, res, { pathname: path, searchParams }) {
    const route = `${req.method} ${path}`;
    if (req.method !== 'GET') guardOrigin(req);

    const imagePath = /^\/api\/(admin\/)?listings\/(\d+)\/image$/.exec(path);
    if (req.method === 'GET' && imagePath) {
      const adminImage = Boolean(imagePath[1]);
      if (adminImage) requireAdmin(req);
      const image = store.listingImage(entityId(Number(imagePath[2])), adminImage);
      if (!image) throw new HttpError(404, 'Фото не знайдено.');

      res.writeHead(200, {
        'Content-Type': image.mime_type,
        'Content-Length': image.bytes.length,
        'Cache-Control': adminImage ? 'no-store' : 'no-cache',
      });
      return res.end(image.bytes);
    }

    switch (route) {
      case 'GET /api/session':
        return send(res, 200, { user: signedInUser(req) });
      case 'GET /api/listings':
        return send(res, 200, { listings: store.catalog() });
      case 'POST /api/register': {
        const data = await body(req);
        const name = required(data.name, 80, 'Ім’я');
        const email = emailAddress(data.email);
        const hash = await hashPassword(password(data.password, 8));
        const user = store.createUser(name, email, hash);
        if (!user) throw new HttpError(409, 'Цей email уже зареєстровано.');
        startSession(req, res, user);
        return send(res, 201, { user });
      }
      case 'POST /api/login': {
        const data = await body(req);
        const { password_hash: hash, ...user } = store.userByEmail(emailAddress(data.email)) ?? {};
        if (!await validPassword(password(data.password, 1), hash)) {
          throw new HttpError(401, 'Неправильний email або пароль.');
        }
        startSession(req, res, user);
        return send(res, 200, { user });
      }
      case 'POST /api/logout':
        sessions.delete(sessionToken(req));
        setSessionCookie(req, res, '', 0);
        return send(res, 200, { user: null });
      default:
        break;
    }

    const permanentDeletion = /^\/api\/admin\/listings\/(\d+)\/permanent$/.exec(path);
    if (req.method === 'DELETE' && permanentDeletion) {
      requireAdmin(req);
      const id = entityId(Number(permanentDeletion[1]));
      store.deleteListingPermanently(id);
      return send(res, 200, { id });
    }

    const adminResource = /^\/api\/admin\/(listings|users|orders)(?:\/(\d+))?$/.exec(path);
    if (adminResource) {
      const [, resource, id] = adminResource;
      if ((!id && req.method === 'GET') || (id && req.method === 'PATCH')
        || (id && resource === 'listings' && req.method === 'DELETE')) {
        return handleAdmin(req, res, resource, id, searchParams.get('include_deleted') === '1');
      }
    }
    const confirmation = /^\/api\/orders\/(\d+)\/confirm$/.exec(path);
    const protectedRoutes = [
      'PATCH /api/profile', 'GET /api/my/listings', 'POST /api/listings',
      'GET /api/my/purchases', 'GET /api/my/incoming', 'POST /api/orders',
    ];
    if (!protectedRoutes.includes(route) && !(confirmation && req.method === 'POST')) {
      throw new HttpError(404, 'Сторінку не знайдено.');
    }

    const user = signedInUser(req);
    if (!user) throw new HttpError(401, 'Спочатку увійдіть в акаунт.');

    switch (route) {
      case 'PATCH /api/profile': {
        const data = await body(req);
        return send(res, 200, { user: store.rename(required(data.name, 80, 'Ім’я'), user.id) });
      }
      case 'GET /api/my/listings':
        return send(res, 200, { listings: store.ownListings(user.id) });
      case 'POST /api/listings': {
        const { data, image } = await listingForm(req);
        const { title, description, priceMinor } = listingDetails(data);
        const listing = store.publish(user.id, title, description, priceMinor, image);
        return send(res, 201, { listing });
      }
      case 'GET /api/my/purchases':
        return send(res, 200, { orders: store.purchases(user.id) });
      case 'GET /api/my/incoming':
        return send(res, 200, { orders: store.incoming(user.id) });
      case 'POST /api/orders': {
        const data = await body(req);
        return send(res, 201, { order: store.reserve(entityId(data.listing_id), user.id) });
      }
      default:
        return send(res, 200, { order: store.confirm(entityId(Number(confirmation[1])), user.id) });
    }
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        await handleApi(req, res, url);
        return;
      }
      const asset = assets.get(path);
      if (!asset || !['GET', 'HEAD'].includes(req.method)) {
        throw new HttpError(404, 'Сторінку не знайдено.');
      }
      const contents = await readFile(new URL(`../public/${asset[0]}`, import.meta.url));
      res.writeHead(200, { 'Content-Type': asset[1], 'Content-Length': contents.length, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : contents);
    } catch (error) {
      if (error instanceof HttpError) {
        send(res, error.status, { error: error.message });
        return;
      }
      console.error(error);
      send(res, 500, { error: 'Сталася помилка. Спробуйте ще раз.' });
    }
  });
  server.once('close', () => store.close());
  return server;
}
