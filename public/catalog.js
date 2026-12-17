const $ = (id) => document.getElementById(id);
const currency = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
let user = null;

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function link(text, hash, className) {
  const node = element('a', text, className);
  node.href = hash;
  return node;
}

function empty(text, action) {
  const box = element('div', '', 'empty');
  box.append(element('p', text));
  if (action) {
    const paragraph = element('p');
    paragraph.append(action);
    box.append(paragraph);
  }
  return box;
}

function price(amount) {
  return element('span', currency.format(amount / 100), 'price');
}

function listingCard(listing) {
  const card = element('article', '', 'listing-card');
  const initials = listing.title.split(/\s+/u).slice(0, 2).map((word) => Array.from(word)[0]).join('').toLocaleUpperCase('uk-UA');
  const graphic = element('div', initials, 'listing-graphic');
  if (listing.image_url) {
    const image = element('img', '', 'listing-image');
    image.src = listing.image_url;
    image.alt = `Фото товару «${listing.title}»`;
    image.loading = 'lazy';
    graphic.replaceChildren(image);
  } else {
    graphic.setAttribute('aria-hidden', 'true');
  }
  const meta = element('div', '', 'meta');
  meta.append(price(listing.price_minor));
  if (!user) {
    meta.append(link('Увійти для замовлення', '/#login', 'button secondary'));
  } else if (user.id === listing.seller_id) {
    meta.append(element('span', 'Ваше оголошення', 'muted'));
  } else {
    meta.append(link('Перейти до замовлення', '/#catalog', 'button primary'));
  }
  card.append(graphic, element('h3', listing.title, 'listing-title'),
    element('p', listing.description, 'listing-description'),
    element('p', `Продавець · ${listing.seller_name}`), meta);
  return card;
}

async function get(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error('Не вдалося завантажити каталог.');
  return res.json();
}

async function loadCatalog() {
  const results = $('catalog-results');
  const counter = $('catalog-count');
  counter.textContent = '';
  results.setAttribute('aria-busy', 'true');
  results.replaceChildren(empty('Завантажуємо каталог…'));
  try {
    const [session, { listings }] = await Promise.all([get('/api/session'), get('/api/listings')]);
    user = session.user;
    $('account-link').hidden = !user;
    $('login-link').hidden = Boolean(user);
    $('publish-link').hidden = !user;
    const action = $('hero-action');
    action.href = user ? '/#publish' : '/#register';
    action.firstChild.textContent = user ? 'Створити оголошення ' : 'Створити акаунт ';
    counter.textContent = 'У каталозі: ' + listings.length;
    if (!listings.length) {
      results.replaceChildren(empty('Доступних товарів поки немає.'));
      return;
    }
    const grid = element('div', '', 'card-grid');
    for (const listing of listings) grid.append(listingCard(listing));
    results.replaceChildren(grid);
  } catch {
    const retry = element('button', 'Оновити', 'button secondary');
    retry.addEventListener('click', loadCatalog);
    results.replaceChildren(empty('Не вдалося завантажити каталог.', retry));
  } finally {
    results.setAttribute('aria-busy', 'false');
  }
}

window.addEventListener('pageshow', loadCatalog);
