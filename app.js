'use strict';

const app = document.querySelector('#app');
const storageKey = 'zero-order.v1';
const categories = {
  material: '材質', length: '長さ', diameter: '太さ', shape: '形状', grip: 'グリップカラー'
};
const statuses = {
  payment: ['未入金', '入金済み'],
  production: ['未着手', '制作中', '完成'],
  shipping: ['未発送', '発送済み']
};
const statusLabels = { payment: '入金', production: '制作', shipping: '発送' };
const defaults = {
  name: 'マイバチ工房', image: '', bio: '', x: '', open: true, base: 3000, wrapPrice: 150,
  options: {
    material: [{ label: '朴', price: 0 }, { label: '米ヒバ', price: 500 }],
    length: [{ label: '38 cm', price: 0 }, { label: '40 cm', price: 0 }],
    diameter: [{ label: '18 mm', price: 0 }, { label: '20 mm', price: 0 }],
    shape: [{ label: '標準', price: 0 }, { label: 'ロール処理型', price: 300 }],
    grip: [{ label: 'ブラック', price: 0 }, { label: 'ホワイト', price: 0 }]
  }
};
const clean = () => ({ version: 1, shop: defaults, orders: [], next: 1 });
const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const money = value => yen.format(value);
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const brand = '<div class="brand"><span class="brand-mark" aria-hidden="true">Z</span><div><strong>ZERO ORDER</strong><small>PRODUCT 003 / v0.1.0</small></div></div>';
const validText = (value, limit) => typeof value === 'string' && value.length <= limit;
const validPrice = value => Number.isSafeInteger(value) && value >= 0 && value <= 99999999;
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const localDate = (date = new Date()) => [
  String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');

function readShop(shop) {
  if (!shop || !validText(shop.name, 60) || !shop.name.trim() || !validText(shop.bio, 500)
    || !validText(shop.image, 18000) || (shop.image && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(shop.image))
    || !validText(shop.x, 15) || !/^[A-Za-z0-9_]*$/.test(shop.x) || typeof shop.open !== 'boolean'
    || !validPrice(shop.base) || !validPrice(shop.wrapPrice) || !shop.options) {
    throw new Error('工房設定の形式が正しくありません。');
  }
  const options = {};
  for (const key of Object.keys(categories)) {
    const list = shop.options[key];
    if (!Array.isArray(list) || list.length < 1 || list.length > 12 || list.some(item =>
      !item || !validText(item.label, 40) || !item.label.trim() || !validPrice(item.price))) {
      throw new Error('各項目に1〜12件の選択肢と有効な料金を設定してください。');
    }
    options[key] = list.map(({ label, price }) => ({ label, price }));
  }
  const { name, image, bio, x, open, base, wrapPrice } = shop;
  return { name, image, bio, x, open, base, wrapPrice, options };
}

function readData(data) {
  if (!data || data.version !== 1 || !Array.isArray(data.orders)
    || !Number.isSafeInteger(data.next) || data.next < 1) {
    throw new Error('ZERO ORDERのバックアップ形式ではありません。');
  }
  const ids = new Set();
  for (const order of data.orders) {
    if (!order || !Number.isSafeInteger(order.id) || order.id < 1 || order.id >= data.next
      || ids.has(order.id) || !validText(order.buyer, 100) || !order.buyer.trim()
      || !validText(order.details, 4000) || !order.details.trim() || !validPrice(order.amount)
      || !validDate(order.received) || (order.due !== '' && (!validDate(order.due) || order.due < order.received))
      || Object.keys(statuses).some(key => !statuses[key].includes(order[key]))) {
      throw new Error('注文データの形式が正しくありません。');
    }
    ids.add(order.id);
  }
  return { version: 1, shop: readShop(data.shop), orders: data.orders, next: data.next };
}

function publicURL(shop) {
  const bytes = new TextEncoder().encode(JSON.stringify(readShop(shop)));
  const token = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = new URL(location.href);
  url.search = '';
  url.hash = 'order=' + token;
  return url.href;
}

function decodeShop(hash) {
  const match = /^#order=([\w-]{1,70000})$/.exec(hash);
  if (!match) throw new Error('無効なURL');
  const [, token] = match;
  const bytes = Uint8Array.from(atob(token.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  return readShop(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
}

let state;
let active = 'orders';
let month = localDate().slice(0, 7);
let filters = { search: '', payment: '', production: '', shipping: '' };
let toastTimer;
let storageSource;

function load() {
  storageSource = localStorage.getItem(storageKey);
  return storageSource === null ? clean() : readData(JSON.parse(storageSource));
}

function save(data) {
  if (localStorage.getItem(storageKey) !== storageSource) {
    throw new Error('別のタブでデータが更新されました。画面を再読み込みしてください。');
  }
  const serialized = JSON.stringify(data);
  try {
    localStorage.setItem(storageKey, serialized);
  } catch {
    throw new Error('保存できませんでした。ブラウザの保存容量や設定を確認してください。');
  }
  storageSource = serialized;
  state = data;
}

function toast(message) {
  const output = document.querySelector('#toast');
  output.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { output.textContent = ''; }, 3600);
}

async function copy(field, message) {
  try {
    await navigator.clipboard.writeText(field.value);
    toast(message);
  } catch {
    field.focus();
    field.select();
    if (document.execCommand('copy')) toast(message);
    else toast('テキストを選択しました。端末のコピー操作を使ってください。');
  }
}

function selectOptions(values, selected) {
  return values.map(value => '<option' + (value === selected ? ' selected' : '') + '>' + escape(value) + '</option>').join('');
}

function showPublic(shop, preview = false) {
  const xURL = shop.x ? 'https://x.com/' + shop.x : '';
  app.innerHTML = '<main class="public stack">' + brand + (preview ? '<button id="return" type="button">← 工房設定に戻る</button>' : '') + `
    <section class="panel hero">
      ${shop.image ? '<img class="avatar" src="' + shop.image + '" alt="">' : ''}
      <div><span class="pill ${shop.open ? 'good' : 'warn'}">${shop.open ? '受付中' : '受付停止中'}</span></div>
      <h1>${escape(shop.name)}</h1>
      ${shop.bio ? '<p class="muted">' + escape(shop.bio) + '</p>' : ''}
    </section>
    ${shop.open ? `<form id="estimate" class="panel stack">
      <h2>マイバチの仕様</h2>
      <div class="grid">
        ${Object.entries(categories).map(([key, label]) => `<label>${label}<select name="${key}">
          ${shop.options[key].map((item, index) => `<option value="${index}">${escape(item.label)}${item.price ? ' (+' + money(item.price) + ')' : ''}</option>`).join('')}
        </select></label>`).join('')}
        <label>グリップの巻き数<select name="wraps">${Array.from({ length: 11 }, (_, i) => '<option' + (i === 1 ? ' selected' : '') + '>' + i + '</option>').join('')}</select></label>
      </div>
      <p class="small">基本料金 ${money(shop.base)} ／ グリップ1巻あたり ${money(shop.wrapPrice)}</p>
      <label>その他の要望<textarea name="notes" rows="3" maxlength="500" placeholder="仕上がりの希望など"></textarea></label>
      <div class="row"><h2>見積金額</h2><output id="estimate-total" class="total" aria-live="polite"></output></div>
      <button class="primary" type="submit">注文内容を確認</button>
    </form>
    <section id="confirmation" class="panel stack" hidden>
      <h2>注文内容の確認</h2>
      <label>DM用テキスト<textarea id="order-text" rows="10" readonly></textarea></label>
      <p class="small">${xURL ? '注文内容をコピーし、工房のXプロフィールからDMに貼り付けて送信してください。' : '注文内容をコピーし、工房が案内する連絡先から送信してください。'}</p>
      <div class="actions"><button id="copy-order" class="primary" type="button">注文内容をコピー</button>
      ${xURL ? `<a class="button" href="${xURL}" target="_blank" rel="noopener noreferrer">工房のXプロフィール ↗</a>` : ''}</div>
    </section>` : `<section class="panel stack"><h2>現在は受付を停止しています</h2>
      ${xURL ? `<div><a class="button" href="${xURL}" target="_blank" rel="noopener noreferrer">工房のXプロフィール ↗</a></div>` : ''}</section>`}
  </main>`;
  if (preview) app.querySelector('#return').onclick = renderAdmin;
  if (!shop.open) return;
  const form = app.querySelector('#estimate');
  const confirmation = app.querySelector('#confirmation');
  const result = app.querySelector('#order-text');
  function quote() {
    const values = new FormData(form);
    let total = shop.base;
    const lines = Object.entries(categories).map(([key, label]) => {
      const item = shop.options[key][Number(values.get(key))];
      total += item.price;
      return label + '：' + item.label;
    });
    const wraps = Number(values.get('wraps'));
    total += wraps * shop.wrapPrice;
    lines.push('巻き数：' + wraps + '巻', '見積金額：' + money(total));
    const notes = values.get('notes').trim();
    if (notes) lines.push('その他の要望：' + notes);
    form.querySelector('#estimate-total').value = money(total);
    return ['【マイバチ オーダー希望】', '工房：' + shop.name, ...lines].join('\n');
  }
  quote();
  form.oninput = () => {
    const summary = quote();
    if (!confirmation.hidden) result.value = summary;
  };
  form.onsubmit = event => {
    event.preventDefault();
    result.value = quote();
    confirmation.hidden = false;
    result.focus({ preventScroll: true });
    confirmation.scrollIntoView({ block: 'nearest' });
  };
  app.querySelector('#copy-order').onclick = () => copy(result, '注文内容をコピーしました。');
}

const orderNumber = id => 'ZO-' + String(id).padStart(5, '0');
const navItems = { orders: ['▤', '注文管理'], shop: ['◈', '工房設定'], data: ['◫', 'データ管理'] };

function renderAdmin() {
  app.innerHTML = `<div class="shell">
    <aside class="sidebar">${brand}<nav class="nav" aria-label="製作者メニュー">
      ${Object.entries(navItems).map(([key, [icon, label]]) => `<button type="button" data-view="${key}" ${key === active ? 'aria-current="page"' : ''}>
        <span class="nav-symbol" aria-hidden="true">${icon}</span>${label}</button>`).join('')}
    </nav></aside><main class="workspace" id="workspace"></main></div>`;
  app.querySelectorAll('[data-view]').forEach(button => {
    button.onclick = () => {
      active = button.dataset.view;
      renderAdmin();
      app.querySelector('[aria-current=page]').focus();
    };
  });
  const main = app.querySelector('#workspace');
  ({ orders: showOrders, shop: showSettings, data: showData })[active](main);
}

function pageHeading(title, description, action = '') {
  return `<header class="page-head"><div><div class="eyebrow">MAKER WORKSPACE</div>
    <h1>${title}</h1><p class="muted">${description}</p></div>${action}</header>`;
}

function deadline(order) {
  if (!order.due || order.shipping === '発送済み') return '';
  const today = localDate();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + 3);
  if (order.due < today) return '納期超過';
  if (order.due === today) return '本日が納期';
  if (order.due <= localDate(cutoff)) return '納期間近';
  return '';
}

function showOrders(main) {
  main.innerHTML = pageHeading('注文管理', 'DMで受け付けた注文と制作の進捗を管理します。',
    '<button class="primary" type="button" id="new-order">＋ 注文を登録</button>') + `
    <div class="stack">
      <section class="stack" aria-labelledby="sales-heading">
        <div class="panel-head"><h2 id="sales-heading">月別集計</h2>
          <label class="inline">対象月<input id="month" type="month" placeholder="YYYY-MM" inputmode="numeric" aria-describedby="month-format" value="${escape(month)}"></label><span id="month-format" class="sr-only">西暦4桁-月2桁</span></div>
        <div class="metrics" id="metrics"></div>
      </section>
      <section class="panel stack">
        <div class="panel-head"><h2>注文一覧</h2><span id="order-count" class="small"></span></div>
        <div class="filters">
          <label>検索<input id="search" type="search" placeholder="注文番号・ユーザー名・内容" value="${escape(filters.search)}"></label>
          ${Object.entries(statuses).map(([key, values]) => `<label>${statusLabels[key]}状況<select data-filter="${key}">
            <option value="">すべて</option>${selectOptions(values, filters[key])}</select></label>`).join('')}
        </div>
        <div id="order-list"></div>
      </section>
    </div>`;
  function updateMetrics() {
    const orders = state.orders.filter(order => order.received.slice(0, 7) === month);
    const sum = items => items.reduce((total, order) => total + order.amount, 0);
    const warnings = state.orders.filter(order => deadline(order)).length;
    main.querySelector('#metrics').innerHTML = [
      ['受注額', money(sum(orders)), '受注日で集計'],
      ['入金済み売上', money(sum(orders.filter(order => order.payment === '入金済み'))), '受注日で集計'],
      ['受注件数', orders.length + '件', '全体で納期の警告 ' + warnings + '件']
    ].map(([label, value, detail]) => `<div class="panel metric"><div class="small">${label}</div><strong>${value}</strong><div class="small">${detail}</div></div>`).join('');
  }
  function updateOrders() {
    const query = filters.search.trim().toLowerCase();
    const orders = state.orders.filter(order =>
      [orderNumber(order.id), order.buyer, order.details].some(text => text.toLowerCase().includes(query))
      && Object.keys(statuses).every(key => !filters[key] || filters[key] === order[key])
    ).sort((first, second) => second.received.localeCompare(first.received) || second.id - first.id);
    main.querySelector('#order-count').textContent = orders.length + '件';
    const list = main.querySelector('#order-list');
    if (!orders.length) {
      list.innerHTML = '<p class="empty">' + (state.orders.length ? '条件に一致する注文はありません。' : '登録された注文はまだありません。') + '</p>';
      return;
    }
    list.innerHTML = `<div class="table-wrap"><table aria-label="注文一覧"><thead><tr>
      <th scope="col">注文番号・購入者</th><th scope="col">金額</th><th scope="col">受注日・納期</th>
      <th scope="col">入金・制作・発送</th><th scope="col">操作</th>
      </tr></thead><tbody>${orders.map(order => {
        const warning = deadline(order);
        return `<tr><td><strong>${orderNumber(order.id)}</strong><br>${escape(order.buyer)}</td>
          <td class="list-amount">${money(order.amount)}</td><td class="list-dates">${order.received}<br>
          <span class="small">納期 ${order.due || '未設定'}</span>
          ${warning ? '<br><span class="pill warn">' + warning + '</span>' : ''}</td>
          <td class="list-status">${Object.keys(statuses).map(key => '<span class="pill">' + order[key] + '</span>').join(' ')}</td>
          <td class="list-edit"><button type="button" data-edit="${order.id}" aria-label="${orderNumber(order.id)}を編集">編集</button></td></tr>`;
      }).join('')}</tbody></table></div>`;
    list.querySelectorAll('[data-edit]').forEach(button => {
      button.onclick = () => editOrder(state.orders.find(order => order.id === Number(button.dataset.edit)));
    });
  }
  main.querySelector('#month').onchange = event => {
    const value = event.target.value;
    month = /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : localDate().slice(0, 7);
    event.target.value = month;
    updateMetrics();
  };
  main.querySelector('#search').oninput = event => {
    filters.search = event.target.value;
    updateOrders();
  };
  main.querySelectorAll('[data-filter]').forEach(select => {
    select.onchange = () => {
      filters[select.dataset.filter] = select.value;
      updateOrders();
    };
  });
  main.querySelector('#new-order').onclick = () => editOrder();
  updateMetrics();
  updateOrders();
}

function editOrder(existing) {
  const order = existing || { buyer: '', details: '', amount: '', received: localDate(), due: '' };
  const dialog = document.createElement('dialog');
  dialog.className = 'panel';
  dialog.setAttribute('aria-labelledby', 'order-heading');
  dialog.innerHTML = `<form class="stack">
    <div class="panel-head"><h2 id="order-heading">${existing ? orderNumber(order.id) + ' の編集' : '新規注文'}</h2>
      <button type="button" id="close-order">閉じる</button></div>
    <label>購入者のユーザー名<input name="buyer" required maxlength="100" value="${escape(order.buyer)}" placeholder="@username"></label>
    <label>注文内容<textarea name="details" rows="5" required maxlength="4000" placeholder="DMで受け取った仕様・要望">${escape(order.details)}</textarea></label>
    <label>販売金額（円）<input name="amount" type="number" required min="0" max="99999999" value="${order.amount}"></label>
    <div class="grid"><label>受注日<input name="received" type="date" required value="${order.received}"></label>
      <label>納期<input name="due" type="date" value="${order.due}"></label>
      ${Object.entries(statuses).map(([key, values]) => `<label>${statusLabels[key]}状況<select name="${key}">${selectOptions(values, order[key])}</select></label>`).join('')}
    </div>
    <p class="form-message" role="alert"></p>
    <div class="row"><button class="primary" type="submit">注文を保存</button>
      ${existing ? '<button class="danger" type="button" id="delete-order">注文を削除</button>' : ''}</div>
  </form>`;
  app.append(dialog);
  const form = dialog.querySelector('form');
  const error = dialog.querySelector('[role=alert]');
  const received = form.elements.namedItem('received');
  const due = form.elements.namedItem('due');
  due.min = received.value;
  received.oninput = () => { due.min = received.value; };
  dialog.querySelector('#close-order').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  form.onsubmit = event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    const updated = {
      ...fields, buyer: fields.buyer.trim(), details: fields.details.trim(), amount: Number(fields.amount),
      id: existing ? existing.id : state.next
    };
    const orders = existing ? state.orders.map(item => item.id === order.id ? updated : item) : [...state.orders, updated];
    try {
      if (!updated.buyer || !updated.details) throw new Error('ユーザー名と注文内容を入力してください。');
      save(readData({ ...state, orders, next: existing ? state.next : state.next + 1 }));
      dialog.close();
      renderAdmin();
      toast(orderNumber(updated.id) + ' を保存しました。');
    } catch (failure) {
      error.textContent = failure.message;
    }
  };
  if (existing) dialog.querySelector('#delete-order').onclick = () => {
    if (!confirm(orderNumber(order.id) + ' を削除しますか？')) return;
    try {
      save({ ...state, orders: state.orders.filter(item => item.id !== order.id) });
      dialog.close();
      renderAdmin();
      toast('注文を削除しました。');
    } catch (failure) {
      error.textContent = failure.message;
    }
  };
  dialog.showModal();
}

async function resizeProfile(file) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif'].includes(file.type)) {
    throw new Error('JPEG、PNG、WebP、GIF、HEIC、AVIFの画像を選択してください。');
  }
  if (file.size > 15000000) throw new Error('15 MB以下の画像を選択してください。');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error('この画像を読み込めませんでした。JPEGまたはPNGでお試しください。');
    }
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 80;
    const context = canvas.getContext('2d');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.fillStyle = '#191917';
    context.fillRect(0, 0, 80, 80);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, 0, 0, 80, 80);
    return canvas.toDataURL('image/jpeg', 0.55);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function optionRow(item = { label: '', price: 0 }) {
  return `<div class="option-row"><label>選択肢<input class="option-label" maxlength="40" required value="${escape(item.label)}"></label>
    <label>加算額（円）<input class="option-price" type="number" min="0" max="99999999" required value="${item.price}"></label>
    <button type="button" class="remove-option danger" aria-label="この選択肢を削除">削除</button></div>`;
}

function showSettings(main) {
  const shop = state.shop;
  const url = publicURL(shop);
  main.innerHTML = pageHeading('工房設定', '購入者に公開するプロフィールと受付条件を設定します。') + `
    <div class="stack">
      <section class="panel stack">
        <div class="panel-head"><h2>専用オーダーページ</h2><span class="pill ${shop.open ? 'good' : 'warn'}">${shop.open ? '受付中' : '受付停止中'}</span></div>
        <label>共有URL<input id="public-url" readonly></label>
        <div class="actions"><button id="copy-url" class="primary" type="button">URLをコピー</button>
        <button id="preview" type="button">購入者画面をプレビュー</button></div>
        <p class="small">工房設定を保存したら、新しいURLに貼り替えてください。以前のURLには作成時の受付状況・料金が残ります。</p>
        ${location.protocol === 'file:' ? '<p class="small">別端末で開くには、HTTPSで配信したアプリを開いて共有URLを発行してください。</p>' : ''}
      </section>
      <form id="settings" class="stack">
        <section class="panel stack">
          <h2>プロフィール</h2>
          <div class="grid">
            <label>工房名<input name="name" required maxlength="60" value="${escape(shop.name)}"></label>
            <label>Xアカウント<input name="x" maxlength="16" autocapitalize="none" spellcheck="false" value="${shop.x ? '@' + shop.x : ''}" placeholder="@username"></label>
          </div>
          <label>紹介文<textarea name="bio" rows="3" maxlength="500">${escape(shop.bio)}</textarea></label>
          ${shop.image ? '<img class="avatar" src="' + shop.image + '" alt="現在のプロフィール画像">' : ''}
          <label>プロフィール画像<input name="image" type="file" accept="image/*"></label>
          ${shop.image ? '<label class="inline"><input name="removeImage" type="checkbox">現在の画像を削除する</label>' : ''}
          <label class="inline"><input type="checkbox" name="open" ${shop.open ? 'checked' : ''}>新規オーダーを受け付ける</label>
        </section>
        <section class="panel stack">
          <h2>料金と選択肢</h2>
          <div class="grid">
            <label>基本料金（円）<input name="base" type="number" min="0" max="99999999" required value="${shop.base}"></label>
            <label>グリップ1巻あたり（円）<input name="wrapPrice" type="number" min="0" max="99999999" required value="${shop.wrapPrice}"></label>
          </div>
          ${Object.entries(categories).map(([key, label]) => `<section class="stack option-group" data-category="${key}">
            <div class="row"><h3>${label}</h3><button type="button" class="add-option">＋ 選択肢を追加</button></div>
            <div class="stack option-list">${shop.options[key].map(optionRow).join('')}</div></section>`).join('')}
        </section>
        <p class="form-message" role="alert"></p>
        <div><button type="submit" class="primary">工房設定を保存</button></div>
      </form>
    </div>`;
  const urlField = main.querySelector('#public-url');
  urlField.value = url;
  main.querySelector('#copy-url').onclick = () => copy(urlField, '専用URLをコピーしました。');
  main.querySelector('#preview').onclick = () => showPublic(shop, true);
  const form = main.querySelector('#settings');
  const error = form.querySelector('[role=alert]');
  form.onclick = event => {
    const add = event.target.closest('.add-option');
    const remove = event.target.closest('.remove-option');
    if (!add && !remove) return;
    const list = event.target.closest('[data-category]').querySelector('.option-list');
    if (add && list.children.length < 12) {
      list.insertAdjacentHTML('beforeend', optionRow());
      list.lastElementChild.querySelector('input').focus();
    } else if (remove && list.children.length > 1) {
      remove.closest('.option-row').remove();
    } else {
      toast('各項目に1〜12件の選択肢を設定できます。');
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    error.textContent = '';
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    const fields = new FormData(form);
    const options = Object.fromEntries([...form.querySelectorAll('[data-category]')].map(group =>
      [group.dataset.category, [...group.querySelectorAll('.option-row')].map(row => ({
        label: row.querySelector('.option-label').value.trim(),
        price: Number(row.querySelector('.option-price').value)
      }))]));
    try {
      const file = fields.get('image');
      const image = file.size ? await resizeProfile(file) : fields.has('removeImage') ? '' : shop.image;
      if (!form.isConnected) return;
      const x = fields.get('x').trim().replace(/^@/, '');
      if (!/^[A-Za-z0-9_]{0,15}$/.test(x)) throw new Error('Xには半角英数字とアンダースコアでユーザー名を入力してください。');
      const updated = readShop({
        name: fields.get('name').trim(), bio: fields.get('bio').trim(), x, image, options,
        open: fields.has('open'), base: Number(fields.get('base')), wrapPrice: Number(fields.get('wrapPrice'))
      });
      save({ ...state, shop: updated });
      renderAdmin();
      toast('工房設定と専用URLを更新しました。');
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      submit.disabled = false;
    }
  };
}

function download(filename, type, contents) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function csvCell(value) {
  let text = String(value);
  if (/^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function showData(main) {
  main.innerHTML = pageHeading('データ管理', '注文の出力や、別のブラウザへのデータ移行ができます。') + `
    <div class="stack">
      <section class="panel stack"><h2>注文一覧を出力</h2>
        <p class="small">登録されたすべての注文をCSVでダウンロードします。</p>
        <div><button id="csv" type="button">CSVをダウンロード</button></div></section>
      <section class="panel stack"><h2>バックアップと復元</h2>
        <p class="small">JSONには公開用の工房設定と注文・購入者情報が含まれます。ご自身で保管してください。</p>
        <div><button id="backup" type="button">バックアップをダウンロード</button></div>
        <form id="restore" class="stack">
          <label>復元するファイル<input name="backup" type="file" accept=".json,application/json" required></label>
          <p class="small">復元すると、現在の工房設定と注文がファイルの内容に置き換わります。</p>
          <p class="form-message" role="alert"></p>
          <div><button class="danger" type="submit">バックアップから復元</button></div>
        </form>
      </section>
    </div>`;
  main.querySelector('#csv').onclick = () => {
    const rows = [['注文番号', '購入者のユーザー名', '注文内容', '販売金額（円）', '受注日', '納期', '入金状況', '制作状況', '発送状況'],
      ...state.orders.map(order => [orderNumber(order.id), order.buyer, order.details, order.amount,
        order.received, order.due, order.payment, order.production, order.shipping])];
    download('zero-order-' + localDate() + '.csv', 'text/csv;charset=utf-8', '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'));
  };
  main.querySelector('#backup').onclick = () => {
    download('zero-order-backup-' + localDate() + '.json', 'application/json', JSON.stringify(state, null, 2));
  };
  const form = main.querySelector('#restore');
  const error = form.querySelector('[role=alert]');
  form.onsubmit = async event => {
    event.preventDefault();
    error.textContent = '';
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      const file = new FormData(form).get('backup');
      let parsed;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new Error('JSONファイルを読み込めませんでした。');
      }
      if (!form.isConnected) return;
      const restored = readData(parsed);
      if (!confirm('現在の工房設定と注文をバックアップの内容に置き換えますか？')) return;
      save({ ...restored, next: Math.max(state.next, restored.next) });
      filters = { search: '', payment: '', production: '', shipping: '' };
      renderAdmin();
      toast('バックアップを復元しました。');
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      submit.disabled = false;
    }
  };
}

function start() {
  if (location.hash.startsWith('#order')) {
    try {
      showPublic(decodeShop(location.hash));
    } catch {
      app.innerHTML = `<main class="public stack">${brand}<section class="panel stack">
        <h1>専用URLを確認してください</h1><p>工房設定を読み込めませんでした。製作者に最新のURLをご確認ください。</p>
      </section></main>`;
    }
    return;
  }
  try {
    state = load();
  } catch {
    app.innerHTML = `<main class="public stack">${brand}<section class="panel stack">
      <h1>管理データを読み込めませんでした</h1><p>ブラウザの保存設定を確認し、ページを再読み込みしてください。</p>
    </section></main>`;
    return;
  }
  renderAdmin();
}

window.addEventListener('hashchange', start);
start();
