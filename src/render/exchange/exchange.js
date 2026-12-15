import { decodeBoard, filterRows } from "./snapshot.js";

const $ = selector => document.querySelector(selector);
const each = (selector, fn) => document.querySelectorAll(selector).forEach(fn);
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function icon(el, name = el.dataset.icon) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "./icons.svg#" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  el.prepend(svg);
}
each("[data-icon]", el => icon(el));
const dialog = $("dialog");
const content = $("#content");
function show(title, ...children) {
  $("#dialog-title").textContent = title;
  content.replaceChildren(...children);
  dialog.showModal();
}
$("dialog button").onclick = () => dialog.close();
function action(label, handler) {
  const button = node("button", label, "outline");
  button.onclick = () => { dialog.close(); handler(); };
  return button;
}

// The collection links to existing Living Reality routes, retaining the host prefix.
const objects = [
  ["TUMBO Treasury","asset-token"], ["Prediction Exchange",""], ["House & Pools","contracts"],
  ["Specialist Council","agent"], ["Person & Rooms","rooms"], ["Prime Archive","white-paper"],
  ["Living Chess Court","chess"], ["Pocket World","block-world"], ["Genesis Spiral","neural-mesh"],
  ["Voice Studio","person"], ["Reality Lens","reality-lens"], ["Companion","luna-companion"],
  ["Object Studio","original-seal"], ["Expedition","world-events"], ["Atelier","nft-atelier"],
];
function sprite(index) {
  const art = node("span", "", "object");
  art.style.backgroundPosition = [(index % 4) * 100 / 3, [0,31.5,64,98][Math.floor(index / 4)]]
    .map(n => n + "%").join(" ");
  return art;
}
let start = 0;
function tiles(container, count) {
  container.replaceChildren();
  for (let i=0; i<count; i++) {
    const index = ((count === objects.length ? 9 : start) + i) % objects.length;
    const [name, route] = objects[index];
    const link = node("a", "", "tile");
    link.href = route ? "../../../?feature=" + route : "#foundry";
    link.onclick = () => dialog.close();
    if (!route) link.setAttribute("aria-current", "page");
    link.append(node("small", String((index+6)%15+1).padStart(2,"0")), sprite(index), node("span", name));
    container.append(link);
  }
}
function shift(by) {
  start = (start + by + objects.length) % objects.length;
  tiles($("#strip"), 7);
}
shift(0);
$("#prev").onclick = () => shift(-1);
$("#next").onclick = () => shift(1);
each("[data-gallery]", button => button.onclick = () => {
  const all = node("div", "", "tiles");
  tiles(all, objects.length);
  show("Collection", all);
});
$("#menu").onclick = () => {
  const links = [...$("nav").children, $(".brain"), $("[data-inbox]")].map(el => {
    const copy = el.cloneNode(true);
    copy.onclick = () => { dialog.close(); el.click(); };
    if (!copy.textContent) copy.append("Forecast files");
    return copy;
  });
  show("maTumbo", ...links);
};

let balance;
const spin = $("#spin");
const aperture = $("#open");
const canvas = $("canvas");
function setSpin(value) {
  spin.setAttribute("aria-pressed", String(value));
  balance?.setSpin(value);
}
function reset() {
  setSpin(false);
  aperture.value = 0;
  balance?.reset();
}
spin.onclick = () => setSpin(spin.getAttribute("aria-pressed") !== "true");
$("#plus").onclick = () => balance?.zoom(1.1);
$("#minus").onclick = () => balance?.zoom(1/1.1);
$("#reset").onclick = reset;
aperture.oninput = () => balance?.setOpen(aperture.valueAsNumber / 100);
canvas.addEventListener("aperture", e => { aperture.value = e.detail * 100; });
const night = $("#night");
night.onclick = () => {
  const light = document.body.classList.toggle("twilight");
  night.textContent = light ? "Dusk" : "Night";
  icon(night, light ? "sun" : "moon");
  night.setAttribute("aria-pressed", String(!light));
};
$("#inspect").onclick = () => show("Prediction balance",
  node("p", balance ? "Drag to rotate or scroll to zoom. Select the balance to separate the cards. Reset restores the original view." : "3D rendering is unavailable. A still illustration is shown."),
  node("p", "The balance is an illustration. The saved model probabilities appear in Markets. Moving the cards never changes a forecast."),
  action("Open markets", () => $("#markets").scrollIntoView()));
function focus(mode) {
  const expanded = document.body.classList.toggle("focus");
  window.scrollTo(0,0);
  const toggle = $("#rail [data-mode]");
  toggle.replaceChildren();
  icon(toggle, expanded ? "minimize" : "maximize");
  toggle.setAttribute("aria-label", expanded ? "Exit projection" : "Expand view");
  if (expanded && mode === "motion" && !matchMedia("(prefers-reduced-motion: reduce)").matches) setSpin(true);
  if (!expanded) setSpin(false);
  (expanded ? $("#back") : $(".intro [data-mode]")).focus({preventScroll:true});
}
each("[data-mode]", button => button.onclick = () => focus(button.dataset.mode));
$("#back").onclick = () => focus();
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !dialog.open && document.body.classList.contains("focus")) focus();
});
each("[data-settings]", button => button.onclick = () => show("Display settings",
  action(night.textContent === "Night" ? "Switch to dusk" : "Switch to night", () => night.click()),
  action("Reset object position", reset),
  node("p", "Paper only · No audio, camera or account access is needed.")));
import("./mechanism.js").then(({mountMechanism}) => {
  balance = mountMechanism(canvas);
  aperture.oninput();
  setSpin(spin.getAttribute("aria-pressed") === "true");
}).catch(() => {
  canvas.hidden = true;
  const fallback = $("#fallback");
  fallback.hidden = false;
  fallback.append(sprite(1));
  each("#spin, .cluster, #rail label", el => { el.hidden = true; });
});

const number = n => n.toLocaleString("en-US");
const pct = n => (100*n).toFixed(1) + "%";
const date = ms => new Date(ms).toISOString().slice(0,16).replace("T"," ") + " UTC";
const query = $(".filters input");
const sport = $("select");
const detail = $("#analysis");
const pageSize = 12;
let board, filtered, page, request = 0;
function analyze(row) {
  detail.replaceChildren();
  if (!row) {
    detail.append(node("p","No matching fixtures. Try another team, league or sport."));
    return;
  }
  const chart = node("div", "", "chart");
  const legend = node("div", "", "legend");
  const colors = ["#75edda","#ffe2a1","#b9a5fc"];
  row.probabilities.forEach((p,i) => {
    if (i === 1 && !row.allowsDraw && !p) return;
    const segment = node("div");
    segment.style.width = p*100 + "%";
    segment.style.background = colors[i];
    chart.append(segment);
    const label = node("span", ["Home","Draw","Away"][i] + " " + pct(p));
    label.style.color = colors[i];
    legend.append(label);
  });
  detail.append(node("h2",row.home + " vs " + row.away),
    node("p", row.name + " · " + date(row.time), "detail"), chart, legend);
  if (row.explanation) detail.append(node("h3","Model analysis"), node("p",row.explanation));
  if (row.risk) detail.append(node("h3","Uncertainty"), node("p",row.risk));
  if (row.markets.length) detail.append(node("h3","Related questions"));
  for (const market of row.markets) {
    const line = node("div","","question");
    line.append(node("span",market.question),node("b",pct(market.probability)));
    detail.append(line);
  }
}
function render() {
  const first = page * pageSize;
  const rows = filtered.slice(first,first+pageSize);
  $("tbody").replaceChildren();
  for (const row of rows) {
    const tr = node("tr");
    const name = node("button",row.home + " vs " + row.away);
    const cell = node("td");
    cell.append(name,node("small",row.league + " · " + date(row.time)));
    tr.append(cell);
    row.probabilities.forEach((p,i) => tr.append(node("td", i === 1 && !row.allowsDraw && !p ? "—" : pct(p))));
    tr.setAttribute("aria-selected",String(row === rows[0]));
    tr.onclick = () => {
      each("tbody tr", other => other.setAttribute("aria-selected",String(tr === other)));
      analyze(row);
      if (matchMedia("(max-width:820px)").matches) {
        detail.focus({preventScroll:true});
        detail.scrollIntoView();
      }
    };
    $("tbody").append(tr);
  }
  const pages = Math.ceil(filtered.length / pageSize);
  $("#count").textContent = number(filtered.length) + " fixtures";
  $("#pager span").textContent = pages ? "Page " + number(page+1) + " of " + number(pages) : "No matches";
  $("#older").disabled = page === 0;
  $("#newer").disabled = page + 1 >= pages;
  analyze(rows[0]);
}
function filter() {
  filtered = filterRows(board.rows,sport.value,query.value);
  page = 0;
  render();
}
query.oninput = sport.onchange = filter;
$("#older").onclick = () => { page--; render(); };
$("#newer").onclick = () => { page++; render(); };
async function load(file) {
  const id = ++request;
  const status = $("#status");
  status.textContent = "Reading saved forecasts…";
  $("#choose").hidden = true;
  try {
    let stream;
    if (file) stream = file.stream();
    else {
      const response = await fetch("../../../forecast-board.html", {
        credentials:"omit", mode:"same-origin", redirect:"error", cache:"no-store",
        referrerPolicy:"no-referrer", signal:AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error("Board unavailable");
      stream = response.body;
    }
    const next = await decodeBoard(stream);
    if (id !== request) return;
    board = next;
    status.textContent = "Snapshot · " + date(board.now) + "  ·  " + number(board.questions) +
      " questions across " + number(board.leagues) + " leagues";
    sport.replaceChildren(new Option("All sports",""));
    for (const name of [...new Set(board.rows.map(row => row.sport))].sort()) {
      sport.append(new Option(name[0].toUpperCase()+name.slice(1), name));
    }
    query.value = "";
    $("#data").hidden = false;
    filter();
  } catch {
    if (id !== request) return;
    status.textContent = "Couldn’t read the saved board. " + (board ? "Still showing " + date(board.now) + "." : "Choose a local forecast-board.html export.");
    $("#choose").hidden = false;
  }
}
each("[data-inbox]", button => button.onclick = () => {
  const input = node("input");
  input.type = "file";
  input.accept = ".html";
  input.setAttribute("aria-label","Choose a forecast board export");
  input.onchange = () => {
    if (!input.files.length) return;
    dialog.close();
    $("#markets").scrollIntoView();
    load(input.files[0]);
  };
  show("Forecast files", node("p","Select a saved forecast-board.html export. It stays in this tab and is never uploaded."), input);
});
$("#search").onclick = () => {
  $("#markets").scrollIntoView();
  if (board) query.focus({preventScroll:true});
  else $("[data-inbox]").click();
};
each("[data-analysis]", button => button.onclick = () => {
  if (!board) return $("[data-inbox]").click();
  detail.scrollIntoView();
  detail.focus({preventScroll:true});
});
load();
