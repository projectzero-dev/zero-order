"use strict";

const storageKey = "zero-draw:v1";
const byId = (id) => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let state = loadState();
let drawing = false;
let shownResult = state.history[0];
const exportUrls = new Set();

function loadState() {
  const defaults = { entrants: [], history: [], winners: 1, alternates: 0, followOnly: false };
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved.entrants) || !Array.isArray(saved.history)) throw new Error();
    return { ...defaults, ...saved };
  } catch {
    byId("storage-status").textContent = "保存データを読み込めませんでした。";
    return defaults;
  }
}

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    byId("storage-status").textContent = "";
    return true;
  } catch {
    byId("storage-status").textContent = "ブラウザに保存できませんでした。この画面を閉じると、保存できなかった変更が失われます。";
    return false;
  }
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function addEntrants(input, bulk) {
  const values = input.value.trim();
  const known = new Set(state.entrants.map(({ name }) => name.toLowerCase()));
  const rejected = [];
  let added = 0;
  let duplicates = 0;
  for (const value of values ? (bulk ? values.split(/[\s,、，]+/u) : [values]) : []) {
    if (!value) continue;
    const name = value.replace(/^@/, "");
    if (!/^[A-Za-z0-9_]{1,15}$/.test(name)) {
      rejected.push(value);
    } else if (known.has(name.toLowerCase())) {
      duplicates++;
    } else {
      known.add(name.toLowerCase());
      state.entrants.push({ name, followed: false });
      added++;
    }
  }
  input.value = rejected.join("\n");
  byId("entry-status").textContent = !added && !duplicates && !rejected.length
    ? "ユーザー名を入力してください。"
    : [`${added} 名を追加しました。`, duplicates && `重複 ${duplicates} 件を除外しました。`,
      rejected.length && `無効な入力が ${rejected.length} 件あります。半角英数字と _ の1〜15文字で入力してください。`].filter(Boolean).join(" ");
  if (added) {
    persist();
    renderEntries();
  }
}

function eligibleEntrants() {
  return state.followOnly ? state.entrants.filter(({ followed }) => followed) : state.entrants;
}

function updateCounts() {
  byId("total").textContent = state.entrants.length;
  byId("confirmed").textContent = `フォロー確認済み ${state.entrants.filter(({ followed }) => followed).length} 名`;
  byId("eligible").textContent = `抽選対象 ${eligibleEntrants().length} 名`;
}

function renderEntries() {
  const rows = state.entrants.map((entrant) => {
    const row = element("li", undefined, "entry");
    const label = element("label", undefined, "check");
    const checkbox = element("input");
    checkbox.type = "checkbox";
    checkbox.checked = entrant.followed;
    checkbox.setAttribute("aria-label", `@${entrant.name} のフォロー確認`);
    checkbox.addEventListener("change", () => {
      entrant.followed = checkbox.checked;
      persist();
      updateCounts();
    });
    label.append(checkbox, element("span", `@${entrant.name}`));
    const remove = element("button", "削除", "remove");
    remove.type = "button";
    remove.setAttribute("aria-label", `@${entrant.name} を削除`);
    remove.addEventListener("click", () => {
      const index = state.entrants.indexOf(entrant);
      state.entrants.splice(index, 1);
      persist();
      renderEntries();
      const next = byId("entries").children[Math.min(index, state.entrants.length - 1)];
      (next?.querySelector("button") ?? byId("single")).focus();
      byId("entry-status").textContent = `@${entrant.name} を削除しました。`;
    });
    row.append(label, remove);
    return row;
  });
  byId("entries").replaceChildren(...(rows.length ? rows : [element("li", "応募者はまだ登録されていません。", "empty")]));
  updateCounts();
}

// Discard the incomplete range so each possible index has the same probability.
function randomIndex(length) {
  const range = 2 ** 32;
  const limit = range - (range % length);
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % length;
}

function sampleNames(entrants, count) {
  const names = entrants.map(({ name }) => name);
  for (let index = 0; index < count; index++) {
    const swap = index + randomIndex(names.length - index);
    [names[index], names[swap]] = [names[swap], names[index]];
  }
  return names.slice(0, count);
}

function resultGroups(result) {
  return [["当選", result.winners], ["補欠", result.alternates]];
}

function resultContents(result) {
  return resultGroups(result).map(([title, names]) => {
    const group = element("div", undefined, "result-group");
    group.append(element("h4", `${title} ${names.length} 名`));
    if (names.length) {
      const list = element("ol");
      list.append(...names.map((name) => element("li", `@${name}`)));
      group.append(list);
    }
    return group;
  });
}

function resultMeta(result) {
  return `${dateFormat.format(new Date(result.date))} ・ 抽選対象 ${result.eligible} 名`;
}

function renderResult(result) {
  byId("result").hidden = !result;
  if (!result) return;
  byId("result-meta").textContent = resultMeta(result);
  byId("result-lists").replaceChildren(...resultContents(result));
  resetImageExport();
}

function renderHistory() {
  const rows = state.history.map((result) => {
    const row = element("details");
    const lists = element("div", undefined, "result-lists");
    lists.append(...resultContents(result));
    row.append(element("summary", `${resultMeta(result)} ・ 当選 ${result.winners.length} 名 / 補欠 ${result.alternates.length} 名`), lists);
    return row;
  });
  byId("history-list").replaceChildren(...(rows.length ? rows : [element("p", "抽選履歴はまだありません。", "empty")]));
}

function draw(event) {
  event.preventDefault();
  if (drawing) return;
  const entrants = eligibleEntrants().slice();
  const winners = byId("winners").valueAsNumber;
  const alternates = byId("alternates").valueAsNumber;
  const total = winners + alternates;
  const status = byId("draw-status");

  if (!Number.isSafeInteger(winners) || winners < 1 || !Number.isSafeInteger(alternates) || alternates < 0) {
    status.textContent = "当選人数は1以上、補欠人数は0以上の整数を入力してください。";
    return;
  }
  if (total > entrants.length) {
    status.textContent = `抽選対象は ${entrants.length} 名です。当選と補欠の合計を対象人数以内にしてください。`;
    return;
  }

  let names;
  try {
    names = sampleNames(entrants, total);
  } catch {
    status.textContent = "このブラウザでは抽選に必要な乱数を取得できませんでした。";
    return;
  }
  const result = {
    date: new Date().toISOString(),
    eligible: entrants.length,
    winners: names.slice(0, winners),
    alternates: names.slice(winners)
  };
  drawing = true;
  byId("start").disabled = true;
  byId("result").hidden = true;
  status.textContent = "抽選中…";
  const reel = byId("reel");
  const finish = () => {
    reel.parentElement.classList.remove("spinning");
    reel.textContent = `@${result.winners[0]}`;
    state.history.unshift(result);
    persist();
    shownResult = result;
    renderResult(result);
    renderHistory();
    status.textContent = `抽選完了。当選 ${winners} 名、補欠 ${alternates} 名。`;
    drawing = false;
    byId("start").disabled = false;
    celebrate();
  };
  if (reducedMotion.matches) {
    finish();
    return;
  }
  reel.parentElement.classList.add("spinning");
  let position = 0;
  const spin = () => {
    reel.textContent = `@${entrants[position++ % entrants.length].name}`;
  };
  spin();
  const timer = window.setInterval(spin, 85);
  window.setTimeout(() => {
    window.clearInterval(timer);
    finish();
  }, 1450);
}

let confettiFrame;
function celebrate() {
  if (reducedMotion.matches) return;
  const canvas = byId("confetti");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  cancelAnimationFrame(confettiFrame);
  const width = canvas.width = window.innerWidth;
  const height = canvas.height = window.innerHeight;
  const colors = ["#efcc79", "#faebc3", "#c1873e", "#fff7df"];
  const pieces = Array.from({ length: 105 }, (_, index) => ({
    x: width * (.15 + Math.random() * .7), y: -Math.random() * height * .65,
    speed: 3 + Math.random() * 6, drift: Math.random() * 4 - 2,
    angle: Math.random() * 6.28, color: colors[index % colors.length]
  }));
  const start = performance.now();
  const frame = (now) => {
    ctx.clearRect(0, 0, width, height);
    if (now - start > 2400) return;
    ctx.globalAlpha = Math.min(1, (2400 - (now - start)) / 450);
    for (const piece of pieces) {
      piece.x += piece.drift;
      piece.y += piece.speed;
      piece.angle += .075;
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.angle);
      ctx.fillStyle = piece.color;
      ctx.fillRect(-3, -2, 8, 4);
      ctx.restore();
    }
    confettiFrame = requestAnimationFrame(frame);
  };
  confettiFrame = requestAnimationFrame(frame);
}

function resetImageExport() {
  for (const url of exportUrls) URL.revokeObjectURL(url);
  exportUrls.clear();
  byId("image-exports").replaceChildren();
  byId("save-status").textContent = "";
  byId("save").disabled = false;
}

function renderPng(result, groups, page, pages, pageSize, rowCount) {
  const offset = page * pageSize;
  const canvas = element("canvas");
  canvas.width = 960;
  canvas.height = 260 + Math.min(pageSize, rowCount - offset) * 40;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#141210";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#987442";
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);
  ctx.fillStyle = "#efcc79";
  ctx.font = "bold 44px system-ui, sans-serif";
  ctx.fillText("ZERO DRAW", 55, 83);
  ctx.fillStyle = "#f7f1e6";
  ctx.font = "bold 29px system-ui, sans-serif";
  ctx.fillText("バチ プレゼント抽選結果", 55, 128);
  ctx.font = "20px system-ui, sans-serif";
  ctx.fillText(resultMeta(result), 55, 166);
  if (pages > 1) ctx.fillText(`${page + 1} / ${pages}`, 825, 83);
  groups.forEach(([title, names], column) => {
    const x = 55 + column * 450;
    ctx.fillStyle = "#efcc79";
    ctx.font = "bold 26px system-ui, sans-serif";
    ctx.fillText(`${title} ${names.length} 名`, x, 213);
    ctx.fillStyle = "#f7f1e6";
    ctx.font = "24px ui-monospace, monospace";
    names.slice(offset, offset + pageSize).forEach((name, index) => {
      ctx.fillText(`${offset + index + 1}. @${name}`, x, 252 + index * 40, 410);
    });
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === "image/png" && blob.size) resolve(blob);
      else reject(new Error("PNG encoding failed"));
    }, "image/png");
  });
}

function appendImageExport(blob, filename, pageLabel) {
  const url = URL.createObjectURL(blob);
  exportUrls.add(url);
  let shareData;
  try {
    const data = { files: [new File([blob], filename, { type: "image/png" })] };
    if (typeof navigator.share === "function" && navigator.canShare?.(data)) shareData = data;
  } catch {
    // Keep the preview available if file sharing is blocked.
  }

  const group = element("div", undefined, "image-export");
  const actions = element("div", undefined, "image-actions");
  const preview = element("details", undefined, "image-preview");
  preview.open = !shareData;
  const image = element("img");
  image.src = url;
  image.alt = `抽選結果${pageLabel}`;
  preview.append(element("summary", `画像プレビュー${pageLabel}`),
    element("p", "iPhoneでは、画像を長押しして保存できます。", "hint"), image);

  if (shareData) {
    const share = element("button", `画像を共有${pageLabel}`, "secondary");
    share.type = "button";
    share.addEventListener("click", async () => {
      try {
        // Invoke share directly in the tap handler, after PNG generation has finished.
        await navigator.share(shareData);
      } catch (error) {
        if (error.name !== "AbortError" && group.isConnected) {
          preview.open = true;
          byId("save-status").textContent = "共有メニューを開けませんでした。プレビューから画像を保存できます。";
        }
      }
    });
    actions.append(share);
  }

  const download = element("a", `PNGをダウンロード${pageLabel}`, "secondary");
  download.href = url;
  download.download = filename;
  actions.append(download);
  group.append(actions, preview);
  byId("image-exports").append(group);
}

async function saveImage() {
  if (!shownResult) return;
  const result = shownResult;
  const status = byId("save-status");
  const exports = byId("image-exports");
  if (exports.childElementCount) {
    exports.querySelector("button, a")?.focus();
    return;
  }
  byId("save").disabled = true;
  status.textContent = "PNG画像を作成中…";
  const groups = resultGroups(result);
  const rowCount = Math.max(...groups.map(([, names]) => names.length));
  // Keep each canvas within mobile limits by splitting long results.
  const pageSize = 40;
  const pages = Math.ceil(rowCount / pageSize);
  const stamp = result.date.slice(0, 19).replace(/[:T]/g, "-");
  try {
    for (let page = 0; page < pages; page++) {
      const blob = await renderPng(result, groups, page, pages, pageSize, rowCount);
      if (result !== shownResult) return;
      const suffix = pages === 1 ? "" : `-${page + 1}`;
      const pageLabel = pages === 1 ? "" : `（${page + 1}/${pages}）`;
      appendImageExport(blob, `zero-draw-${stamp}${suffix}.png`, pageLabel);
    }
    status.textContent = exports.querySelector("button")
      ? "「画像を共有」を押し、共有メニューで保存先を選んでください。"
      : "プレビューから画像を保存するか、PNGをダウンロードできます。";
  } catch {
    if (result !== shownResult) return;
    resetImageExport();
    status.textContent = "画像を作成できませんでした。";
  } finally {
    if (result === shownResult) byId("save").disabled = false;
  }
}

byId("bulk-form").addEventListener("submit", (event) => {
  event.preventDefault();
  addEntrants(byId("bulk"), true);
});
byId("single-form").addEventListener("submit", (event) => {
  event.preventDefault();
  addEntrants(byId("single"), false);
});
for (const id of ["winners", "alternates"]) {
  const input = byId(id);
  input.value = state[id];
  input.addEventListener("change", () => {
    if (input.checkValidity() && Number.isSafeInteger(input.valueAsNumber)) {
      state[id] = input.valueAsNumber;
      persist();
    }
  });
}
byId("follow-only").checked = state.followOnly;
byId("follow-only").addEventListener("change", (event) => {
  state.followOnly = event.target.checked;
  persist();
  updateCounts();
});
byId("draw-form").addEventListener("submit", draw);
byId("save").addEventListener("click", saveImage);
renderEntries();
renderResult(shownResult);
renderHistory();
if (shownResult) byId("reel").textContent = `@${shownResult.winners[0]}`;
