"use strict";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (Math.round(n * 100) / 100).toLocaleString("ko-KR");
const ITEM = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
const COLORS = ["#2f5bd8", "#e07b39", "#2a9d8f", "#c0457a", "#7b61c9", "#8a9a2b", "#d4a017", "#5a7d9a", "#b5523b", "#4c956c"];

/* ---------- 탭 ---------- */
document.querySelectorAll("nav button").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll("main > section").forEach((s) => s.classList.toggle("hide", s.id !== "tab-" + b.dataset.tab));
  })
);

/* ---------- 공통 ---------- */
function classify(item, sum) {
  for (const [lim, code] of item.t) if (sum < lim) return code;
  return item.t[item.t.length - 1][1];
}
function groupOf(code, itemId) {
  if (code === "N2" && itemId === "gosiwon") return 5; // 다중생활시설은 영업시설군
  return CATS[code].g;
}
function thresholdText(item) {
  if (item.t.length === 1) return CATS[item.t[0][1]].name;
  return item.t
    .map(([lim, c], i) => {
      const prev = i ? item.t[i - 1][0] : 0;
      if (lim === Infinity) return `${fmt(prev)}㎡ 이상 ${CATS[c].name}`;
      return `${i ? fmt(prev) + "~" : ""}${fmt(lim)}㎡ 미만 ${CATS[c].name}`;
    })
    .join(" · ");
}

/* ---------- 1. 층별 분석 ---------- */
const itemOptions = (() => {
  const groups = [
    ["주택", (i) => ["H1", "H2"].includes(i.t[0][1])],
    ["근린생활시설 (면적 기준 있음)", (i) => i.t.length > 1],
    ["근린생활시설", (i) => i.t.length === 1 && ["N1", "N2"].includes(i.t[0][1])],
    ["그 밖의 용도", (i) => i.t.length === 1 && !["H1", "H2", "N1", "N2"].includes(i.t[0][1])],
  ];
  return (
    '<option value="">— 선택 —</option>' +
    groups.map(([g, f]) => `<optgroup label="${g}">` + ITEMS.filter(f).map((i) => `<option value="${i.id}">${esc(i.n)}</option>`).join("") + "</optgroup>").join("")
  );
})();
const catOptions =
  '<option value="">— 모름/생략 —</option>' + Object.entries(CATS).map(([c, v]) => `<option value="${c}">${v.name}</option>`).join("");

function addRow(r = {}) {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><input class="f" placeholder="예: 1층" value="${esc(r.floor || "")}"></td>
    <td class="c-use"><select class="u">${itemOptions}</select></td>
    <td><input class="a" type="number" min="0" step="0.01" inputmode="decimal" placeholder="㎡" value="${r.area ?? ""}"></td>
    <td class="c-reg"><select class="r">${catOptions}</select></td>
    <td><button class="btn x" title="삭제">✕</button></td>`;
  tr.querySelector(".u").value = r.item || "";
  tr.querySelector(".r").value = r.reg || "";
  tr.querySelector(".x").onclick = () => { tr.remove(); analyze(); };
  tr.querySelectorAll("input,select").forEach((el) => el.addEventListener("input", analyze));
  $("#rows tbody").appendChild(tr);
}
function readRows() {
  return [...document.querySelectorAll("#rows tbody tr")].map((tr) => ({
    floor: tr.querySelector(".f").value.trim(),
    item: tr.querySelector(".u").value,
    area: parseFloat(tr.querySelector(".a").value) || 0,
    reg: tr.querySelector(".r").value,
  }));
}

function analyze() {
  const rows = readRows().filter((r) => r.item && r.area > 0);
  const out = $("#result");
  if (!rows.length) { out.innerHTML = '<div class="card"><p class="hint" style="margin:0">세부용도와 면적을 넣으면 결과가 여기 나옴.</p></div>'; return; }

  // 같은 묶음 면적 합계
  const sums = {};
  rows.forEach((r) => { const k = ITEM[r.item].s || r.item; sums[k] = (sums[k] || 0) + r.area; });

  const total = rows.reduce((a, r) => a + r.area, 0);
  const byCat = {};
  const checks = [];
  const judged = rows.map((r) => {
    const it = ITEM[r.item];
    const key = it.s || r.item;
    const code = classify(it, sums[key]);
    byCat[code] = (byCat[code] || 0) + r.area;
    return { ...r, it, code, sum: sums[key], g: groupOf(code, r.item) };
  });

  // 점검사항
  const seen = new Set();
  const once = (k, li) => { if (!seen.has(k)) { seen.add(k); checks.push(li); } };

  judged.forEach((j) => {
    if (j.reg && j.reg !== j.code)
      checks.push(["bad", `<b>${esc(j.floor || "층 미기재")}</b> 대장상 <b>${CATS[j.reg].name}</b> ↔ 실제 판정 <b>${CATS[j.code].name}</b> 불일치 — 무단 용도변경·위반건축물 여부 확인 필요`]);
    // 기준면적 근접
    if (j.it.t.length > 1) {
      const lim = j.it.t.find(([l]) => j.sum < l)?.[0];
      if (lim && lim !== Infinity && j.sum >= lim * 0.9)
        once("near" + (j.it.s || j.it.id), ["warn", `<b>${esc(j.it.n)}</b> 합계 ${fmt(j.sum)}㎡ — 기준 ${fmt(lim)}㎡에 근접. 증축·추가 입점 시 용도 바뀔 수 있음`]);
      if (rows.filter((r) => (ITEM[r.item].s || r.item) === (j.it.s || j.it.id)).length > 1)
        once("sum" + (j.it.s || j.it.id), ["info", `<b>${esc(j.it.n)}</b> 여러 층 합산 ${fmt(j.sum)}㎡ 기준으로 판정함 (같은 건축물 바닥면적 합계 기준)`]);
    }
    if (j.it.live)
      once("live" + j.it.id, ["warn", `<b>${esc(j.it.n)}</b> 포함 — 사실상 주거로 쓰이면 주택임대차보호법 적용 가능성 있음. 전입세대·실사용 현장 확인, 소액임차 차감 검토`]);
    if (j.it.note && ["dagagu", "multi_house"].includes(j.it.id))
      once("note" + j.it.id, ["info", `<b>${esc(j.it.n)}</b>: ${esc(j.it.note)}`]);
  });

  const homeArea = judged.filter((j) => CATS[j.code].home).reduce((a, j) => a + j.area, 0);
  const shopArea = judged.filter((j) => CATS[j.code].shop).reduce((a, j) => a + j.area, 0);
  if (homeArea) checks.push(["info", `주거용 ${fmt(homeArea)}㎡ 포함 — 주택임대차보호법 최우선변제(소액임차) 차감 대상 확인`]);
  if (shopArea) checks.push(["info", `근생·판매 ${fmt(shopArea)}㎡ 포함 — 상가건물임대차보호법 소액임차 차감 대상 확인 (환산보증금 기준)`]);
  if (homeArea && homeArea < total) checks.push(["info", `주거·비주거 혼합 건물 — 주거 비율 ${fmt((homeArea / total) * 100)}%`]);
  if (byCat.A) checks.push(["warn", `위락시설 ${fmt(byCat.A)}㎡ 포함 — 조합 내규상 담보 취급 제한 여부 확인`]);
  if (judged.some((j) => j.it.id === "gosiwon" && j.code === "N2"))
    checks.push(["info", "고시원(다중생활시설)은 2종 근생이라도 시설군은 영업시설군 — 근생 간 용도변경 시 허가 대상 될 수 있음"]);

  // 주용도
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const main = cats[0];

  out.innerHTML = `
  <div class="card">
    <h2>분석 결과</h2>
    <div class="stats">
      <div class="stat"><span>연면적(입력 합계)</span><b>${fmt(total)}㎡</b></div>
      <div class="stat"><span>면적 최대 용도</span><b>${CATS[main[0]].name}</b><span>${fmt((main[1] / total) * 100)}%</span></div>
      <div class="stat"><span>주거 비율</span><b>${fmt((homeArea / total) * 100)}%</b></div>
      <div class="stat"><span>용도 종류</span><b>${cats.length}개</b></div>
    </div>
    <div class="bar">${cats.map(([c, a], i) => `<div style="width:${(a / total) * 100}%;background:${COLORS[i % COLORS.length]}" title="${CATS[c].name} ${fmt(a)}㎡"></div>`).join("")}</div>
    <div class="legend">${cats.map(([c, a], i) => `<span><i style="background:${COLORS[i % COLORS.length]}"></i>${CATS[c].name} ${fmt(a)}㎡ (${fmt((a / total) * 100)}%)</span>`).join("")}</div>
  </div>

  <div class="card">
    <h2>층별 판정</h2>
    <div style="overflow-x:auto"><table>
      <thead><tr><th>층</th><th>세부용도</th><th>면적</th><th>판정 용도</th><th>시설군</th><th>대장 비교</th></tr></thead>
      <tbody>${judged.map((j) => `<tr>
        <td>${esc(j.floor || "-")}</td>
        <td>${esc(j.it.n)}${j.it.t.length > 1 ? `<div class="sm">합계 ${fmt(j.sum)}㎡ 기준</div>` : ""}</td>
        <td>${fmt(j.area)}㎡</td>
        <td><span class="tag">${CATS[j.code].name}</span></td>
        <td class="sm">${j.g}. ${GROUPS[j.g]}</td>
        <td>${!j.reg ? '<span class="sm">-</span>' : j.reg === j.code ? '<span class="tag ok">일치</span>' : '<span class="tag bad">불일치</span>'}</td>
      </tr>`).join("")}</tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>점검사항</h2>
    <ul class="checks">${checks.map(([lv, t]) => `<li class="${lv}">${t}</li>`).join("") || '<li class="info">특이사항 없음</li>'}</ul>
    <p class="sm" style="margin:10px 0 0">자동 판정은 참고용. 층수·세대수·배출시설 등 면적 외 요건과 개정 법령은 원문·관할 구청 확인.</p>
  </div>`;
}

$("#add").onclick = () => addRow();
$("#clear").onclick = () => { $("#rows tbody").innerHTML = ""; addRow(); analyze(); };
$("#print").onclick = () => window.print();
$("#sample").onclick = () => {
  $("#rows tbody").innerHTML = "";
  [
    { floor: "B1", item: "gym", area: 320, reg: "N2" },
    { floor: "1층", item: "cafe", area: 180, reg: "N1" },
    { floor: "1층", item: "retail", area: 95, reg: "N1" },
    { floor: "2층", item: "cafe", area: 160, reg: "N1" },
    { floor: "3층", item: "office", area: 210, reg: "N2" },
    { floor: "4층", item: "gosiwon", area: 290, reg: "N2" },
    { floor: "5층", item: "dagagu", area: 150, reg: "H1" },
  ].forEach(addRow);
  analyze();
};
addRow(); addRow(); analyze();

/* ---------- 2. 용도 찾기 ---------- */
function search() {
  const q = $("#q").value.replace(/\s/g, "").toLowerCase();
  const list = !q ? ITEMS : ITEMS.filter((i) => (i.n + i.k + thresholdText(i)).replace(/\s/g, "").toLowerCase().includes(q));
  $("#qres").innerHTML = list.length
    ? list.map((i) => {
        const codes = [...new Set(i.t.map((x) => x[1]))];
        return `<div class="list-item">
          <b>${esc(i.n)}</b> ${codes.map((c) => `<span class="tag">${CATS[c].name}</span>`).join(" ")}
          <div class="sm">${esc(i.note || thresholdText(i))}</div>
          <div class="sm">시설군: ${codes.map((c) => { const g = groupOf(c, i.id); return `${g}. ${GROUPS[g]}`; }).join(" / ")}${i.live ? " · <b>주거 사용 점검 대상</b>" : ""}</div>
        </div>`;
      }).join("")
    : '<p class="hint">검색 결과 없음. 다른 이름으로 검색하거나 법제처 원문 확인.</p>';
}
$("#q").addEventListener("input", search);
search();

/* ---------- 3. 용도변경 ---------- */
const chOpts =
  Object.entries(CATS).map(([c, v]) => `<option value="${c}">${v.name} (${v.g}. ${GROUPS[v.g]})</option>`).join("") +
  `<option value="N2_GOSI">제2종 근린생활시설 중 다중생활시설 (5. ${GROUPS[5]})</option>`;
$("#from").innerHTML = chOpts;
$("#to").innerHTML = chOpts;
$("#from").value = "N1";
$("#to").value = "N2";
const gOf = (v) => (v === "N2_GOSI" ? 5 : CATS[v].g);
const nameOf = (v) => (v === "N2_GOSI" ? "제2종 근린생활시설(다중생활시설)" : CATS[v].name);
function change() {
  const f = $("#from").value, t = $("#to").value;
  const gf = gOf(f), gt = gOf(t);
  let res, cls, why;
  if (f === t) { res = "변경 없음"; cls = "ok"; why = "같은 용도"; }
  else if (gt < gf) { res = "허가"; cls = "bad"; why = `${gf}군 → ${gt}군 : 상위 시설군으로 변경`; }
  else if (gt > gf) { res = "신고"; cls = "warn"; why = `${gf}군 → ${gt}군 : 하위 시설군으로 변경`; }
  else { res = "건축물대장 기재내용 변경 신청"; cls = "ok"; why = `같은 ${gf}. ${GROUPS[gf]} 안에서 변경`; }
  $("#chres").innerHTML = `<div class="res">
    <div class="sm">${esc(nameOf(f))} → ${esc(nameOf(t))}</div>
    <b class="big">${res}</b> <span class="tag ${cls}">${why}</span>
    <p class="sm" style="margin:8px 0 0">같은 시설군 안이라도 대통령령으로 정한 경우(같은 호 안의 변경 등)는 기재변경 신청 불요. 허가·신고 대상으로 변경 부분 바닥면적 합계 100㎡ 이상이면 사용승인 규정 준용(일부 예외), 허가 대상으로 500㎡ 이상이면 건축사 설계 규정 준용 등 별도 요건 있음 — 관할 구청 확인.</p>
  </div>`;
}
$("#from").addEventListener("input", change);
$("#to").addEventListener("input", change);
change();

$("#gtable").innerHTML = `<table><thead><tr><th style="width:150px">시설군</th><th>포함 용도</th></tr></thead><tbody>${Object.entries(GROUPS)
  .map(([g, gn]) => {
    const names = Object.values(CATS).filter((c) => c.g == g).map((c) => c.name);
    if (g == 5) names.push("제2종 근린생활시설 중 다중생활시설");
    if (g == 7) names[names.indexOf("제2종 근린생활시설")] = "제2종 근린생활시설(다중생활시설 제외)";
    return `<tr><td><b>${g}.</b> ${gn}</td><td class="sm">${names.join(", ")}</td></tr>`;
  })
  .join("")}</tbody></table><p class="sm" style="margin:8px 0 0">위쪽(1번)이 상위군. 상위군으로 올리면 허가, 내리면 신고.</p>`;
