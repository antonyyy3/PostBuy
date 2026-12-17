# HTTP API PostBuy

Локальний базовий URL — `http://127.0.0.1:3000`. Запити з тілом надсилайте у форматі JSON із заголовком `Content-Type: application/json`. Для входу браузер отримує cookie сесії й додає її до наступних запитів. Значення `seller_id` і `buyer_id` у записах визначає сесія.

| Метод і шлях | Тіло | Успішна відповідь |
| --- | --- | --- |
| `POST /api/register` | `name`, `email`, `password` | `201 {user}` і cookie |
| `POST /api/login` | `email`, `password` | `200 {user}` і нова cookie |
| `POST /api/logout` | — | `200 {"user":null}` і очищення cookie |
| `GET /api/session` | — | `200 {user}` або `200 {"user":null}` |
| `PATCH /api/profile` | `name` | `200 {user}` |
| `GET /api/listings` | — | `200 {listings}` для всіх відвідувачів |
| `POST /api/listings` | `title`, `description`, `price` як рядок | `201 {listing}` |
| `GET /api/my/listings` | — | `200 {listings}` поточного продавця |
| `GET /api/admin/listings` | — | `200 {listings}` усіх невидалених товарів із будь-яким статусом |
| `PATCH /api/admin/listings/:id` | `title`, `description`, `price` як рядок | `200 {id}` |
| `DELETE /api/admin/listings/:id` | — | `200 {id}` |
| `DELETE /api/admin/listings/:id/permanent` | — | `200 {id}` |
| `GET /api/admin/users` | — | `200 {users}` |
| `PATCH /api/admin/users/:id` | `name`, `email`, `role` (`user` або `admin`) | `200 {user}` |
| `GET /api/admin/orders` | — | `200 {orders}` з іменами покупця та продавця |
| `PATCH /api/admin/orders/:id` | `price` як рядок, `status`, `expected_status` | `200 {id}` |
| `POST /api/orders` | `listing_id` як додатне ціле число | `201 {order}` зі статусом `pending` |
| `GET /api/my/purchases` | — | `200 {orders}` поточного покупця |
| `GET /api/my/incoming` | — | `200 {orders}` для оголошень поточного продавця |
| `POST /api/orders/:id/confirm` | — | `200 {order}` зі статусом `confirmed` |

`user` містить `id`, `name`, `email`, `role` (`user` або `admin`). Самостійна реєстрація завжди призначає роль `user`. `listing` має `id`, `seller_id`, `title`, `description`, `price_minor`, `status`, `created_at`. Каталог додає `seller_name`. `order` містить `id`, `listing_id`, `buyer_id`, `price_minor`, `status`, `created_at`, `confirmed_at`. Списки замовлень додають `title`, `seller_id` та ім’я іншого учасника.

| Код | Причина |
| --- | --- |
| 400 | Некоректні поля, ID або JSON |
| 401 | Потрібна сесія або дані входу неправильні |
| 403 | Бронювання власного оголошення, запит з іншого походження або відсутня роль адміністратора |
| 404 | Невідомий маршрут, товар відсутній чи замовлення недоступне цьому продавцю |
| 409 | Email зайнятий, товар уже зарезервовано або замовлення вже підтверджено |
| 413 / 415 | Завелике тіло або невідповідний формат запиту |

Помилки повертаються у вигляді `{"error":"Повідомлення українською."}`. Ціна `"250,50"` або `"250.50"` записується як `25050` копійок. Покупка зберігає ціну на момент резервування.

Маршрути `/api/admin/*` доступні користувачам із роллю `admin`. Додайте `?include_deleted=1` до запиту списку товарів або до запиту редагування, щоб включити архівні товари. Для зміни фото надішліть поля редагування та файл `image` як `multipart/form-data`. `DELETE /api/admin/listings/:id` переміщує товар в архів. Архівні товари зникають із каталогу та зі списку продавця. Пов’язані замовлення зберігаються.

`DELETE /api/admin/listings/:id/permanent` видаляє активний або архівний товар, його фото й пов’язане замовлення з бази даних в одній транзакції. Для відсутнього товару сервер повертає `404`.

Список користувачів містить ім’я, електронну пошту, роль, ідентифікатор і дату створення. Адміністратор може змінити роль іншого користувача.

Для редагування замовлення передайте поточний статус у `expected_status`. Якщо статус уже змінився, сервер поверне `409`. Статуси `pending` і `confirmed` оновлюють стан пов’язаного товару в тій самій транзакції.

## Запити після запуску

```bash
BASE=http://127.0.0.1:3000
curl -i "$BASE/api/listings"
curl -i "$BASE/api/my/listings"
```

Очікувані коди для гостя — `200` і `401` відповідно.
