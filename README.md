# PostBuy

PostBuy — командний MVP маркетплейсу. Користувач може продавати товари, купувати товари інших користувачів і переглядати свої оголошення та покупки.

## Швидкий запуск

Потрібен Node.js 24 або новіший. Відкрий термінал у папці з `package.json`. Зовнішніх залежностей немає.

```bash
node --version
npm test
npm start
```

Відкрий [http://127.0.0.1:3000](http://127.0.0.1:3000). Під час першого запуску створиться `data/postbuy.sqlite`. Щоб зупинити сервер, натисни Ctrl+C. Якщо PowerShell блокує `npm.ps1`, скористайся Git Bash або командами `npm.cmd test` і `npm.cmd start`.

### Демо для двох браузерів

Зупини звичайний сервер, якщо він працює на порту 3000. Потім виконай:

```bash
read -rs -p "Демопароль (від 8 символів): " POSTBUY_DEMO_PASSWORD
export POSTBUY_DEMO_PASSWORD
npm run start:demo
```

Під час запуску демо в окремій базі `data/demo.sqlite` створюються акаунти продавця (`seller@example.test`), покупця (`buyer@example.test`) й адміністратора (`admin@example.test`), якщо їх ще немає. У Git Bash введіть один локальний пароль для трьох акаунтів. Для повторного запуску цієї бази або npm run demo задайте той самий POSTBUY_DEMO_PASSWORD. Для сценарію купівлі відкрий однаковий URL у двох браузерах і увійди під продавцем та покупцем.

`npm run demo` готує ті самі демодані без запуску сервера. Обидві команди додають доступний демонстраційний підручник, якщо такого ще немає, і зберігають попередні угоди.

| Налаштування | Значення за замовчуванням |
| --- | --- |
| `POSTBUY_PORT` | `3000` |
| `POSTBUY_DB` для `npm start` | `data/postbuy.sqlite` |
| `POSTBUY_DEMO_DB` для демокоманд | `data/demo.sqlite` |

Застосунок слухає локальну адресу `127.0.0.1`. Після перезапуску SQLite зберігає профілі, оголошення й замовлення. Сесію потрібно відкрити повторним входом.

## Матеріали для команди

- [Макети чотирьох екранів](docs/mockups.html) відкриваються в браузері з диска. [Знімок макетів](docs/mockups-screenshot.jpg) містить також приклади статусів угоди.
- [Контракт HTTP API](docs/API.md) містить запити, відповіді й коди помилок.
- [Перевірки QA](docs/QA.md) містять результати й інструкцію для повторного проходу.
- [Демонстрація, захист і підготовка релізу](docs/DEFENSE.md) містять сценарій для чотирьох учасників.
- [Відповідність задачам Jira й перенесення у GitHub](docs/JIRA.md) містить мапу всіх карток і Git-команди.

## Схема даних MVP

Схема для перевірки використовує SQLite. Актуальна версія міститься у [db/schema.sql](db/schema.sql).

```mermaid
erDiagram
    USERS ||--o{ LISTINGS : publishes
    USERS ||--o{ ORDERS : buys
    LISTINGS ||--o| ORDERS : receives
```

| Таблиця | Поля | Обмеження |
| --- | --- | --- |
| `users` | `id`, `name`, `email`, `password_hash`, `role`, `created_at` | Унікальний email. У базі зберігається хеш пароля. Типова роль — `user`. |
| `listings` | `id`, `seller_id`, `title`, `description`, `price_minor`, `status`, `created_at` | `seller_id` посилається на `users.id`. Назва й опис обов’язкові. Ціна — додатне ціле число в копійках. |
| `orders` | `id`, `listing_id`, `buyer_id`, `price_minor`, `status`, `created_at`, `confirmed_at` | `listing_id` посилається на `listings.id` і є унікальним. `buyer_id` посилається на `users.id`. Ціна фіксується на момент замовлення. |

### Поля форм

| Дія | Поля |
| --- | --- |
| Реєстрація | Ім’я, email, пароль |
| Вхід | Email, пароль |
| Редагування профілю | Ім’я |
| Публікація оголошення | Назва, опис, ціна у гривнях |
| Замовлення | ID оголошення. Покупця визначає сесія. |

### Статуси товару й замовлення

| Подія | Товар | Замовлення |
| --- | --- | --- |
| Продавець публікує оголошення | `available` — Доступно | |
| Покупець резервує товар | `reserved` — Зарезервовано | `pending` — Очікує підтвердження |
| Продавець підтверджує продаж | `sold` — Продано | `confirmed` — Підтверджено |

Каталог показує лише `available`. «Мої оголошення» фільтруються за `seller_id`, «Мої покупки» — за `buyer_id`, а отримані замовлення — за продавцем пов’язаного оголошення.

Під час резервування backend має в одній транзакції змінити статус лише доступного чужого оголошення й створити замовлення. Якщо оновлено нуль рядків, замовлення не створюється. Унікальний `orders.listing_id` додатково захищає від дублювання. Підтверджувати продаж може лише продавець цього оголошення. Backend має в одній транзакції встановити `confirmed` і `confirmed_at` для замовлення та `sold` для зарезервованого товару.

## Локальний запуск і перевірка бази

Потрібні Git Bash і Node.js 24 або новіший. Модуль `node:sqlite` вбудовано в Node.js, тому встановлення пакетів не потрібне.

```bash
git clone https://github.com/antonyyy3/PostBuy.git
cd PostBuy
node --version
```

Запусти з кореня репозиторію. Команда ініціалізує окрему базу у тимчасовій папці й перевіряє таблиці та зовнішні ключі.

```bash
node --input-type=commonjs - <<'NODE'
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const path = join(mkdtempSync(join(tmpdir(), 'postbuy-')), 'postbuy.sqlite');
const db = new DatabaseSync(path);

try {
  db.exec(readFileSync('db/schema.sql', 'utf8'));
  const tables = db.prepare(
    "SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name"
  ).all().map(({ name }) => name);
  assert.deepEqual(tables, ['listing_images', 'listings', 'orders', 'record_id_sequences', 'users']);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);

  console.log('SQLite OK:', tables.join(', '));
  console.log('Database:', path);
} finally {
  db.close();
}
NODE
```

Очікуваний результат — `SQLite OK: listing_images, listings, orders, record_id_sequences, users` і шлях до файлу бази. Кожен запуск створює окрему базу, щоб перевірка не змінювала попередні дані.

Під час звичайного запуску Node.js обслуговує сторінки й API на одній локальній адресі. Схема KAN-16 охоплює також фото оголошень і лічильники ідентифікаторів. Під час відкриття старої бази openStore додає відсутні поля users.role та listings.deleted_at.

## Каталог KAN-8

Після запуску відкрийте http://127.0.0.1:3000/catalog. Публічний список працює окремо. Вхід, кабінет, публікація і замовлення використовують маршрути командного інтерфейсу з public/index.html, app.js, style.css і logo.png. Для повного сценарію потрібні ці файли.
