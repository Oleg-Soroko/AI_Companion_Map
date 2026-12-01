"use strict";

const stage = document.querySelector("#stage");
const canvas = document.querySelector("#connections");
const ink = canvas.getContext("2d");
const nodeLayer = document.querySelector("#nodes");
const inspector = document.querySelector("#inspector");
const detail = document.querySelector("#detail");
const search = document.querySelector("#search");
const results = document.querySelector("#results");
const zoom = document.querySelector("#zoom");
const routes = document.querySelector("#routes");
const compact = matchMedia("(max-width: 820px)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const nodeById = new Map(atlas.nodes.map(node => [node.id, node]));
const branchLinks = atlas.nodes.filter(node => node.type !== "root")
  .map(node => [node.type === "hub" ? "oleg" : node.group, node.id]);
const flowLayout = {
  voice: [113, 327], chat: [260, 327], local: [428, 176], model: [428, 492],
  codec: [593, 492], queue: [630, 176], runner: [815, 176], port: [967, 176],
  agenda: [795, 453], entity: [967, 340], report: [967, 515],
};
const mobileFlowLayout = {
  voice: [54, 65], chat: [235, 65], local: [76, 172], model: [323, 193],
  codec: [323, 283], queue: [146, 324], runner: [146, 403], port: [146, 482],
  agenda: [323, 529], entity: [146, 573], report: [146, 667],
};
const groupSymbols = { input: "↳", context: "◇", execution: "≋", world: "▦" };
const sourceProject = "https://github.com/JeensLab/AI-Companion";
const sourceRevision = "234b6755e9f893740874324250c235945d80e31a";
const sourceRoot = "src/main/java/dev/aicompanion/";
const nodeButtons = new Map();
const camera = { x: 0, y: 0, scale: 1 };
const size = { width: 0, height: 0, ratio: 1 };
let view = "all";
let activeRoute = "";
let selected = "oleg";
let baseScale = 1;
let frame = 0;
let returnFocus = null;
let cameraTouched = false;

function make(tag, className, label) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (label) item.textContent = label;
  return item;
}

for (const node of atlas.nodes) {
  const button = make("button", `node ${node.type || "leaf"}`);
  button.type = "button";
  button.dataset.node = node.id;
  button.setAttribute("aria-label", node.title);
  button.style.setProperty("--node-color", atlas.groups[node.group].color);
  const pin = make("span", "pin", node.type === "hub" ? groupSymbols[node.group] : "");
  pin.setAttribute("aria-hidden", "true");
  if (node.id === "oleg") {
    const portrait = make("img");
    portrait.src = "oleg-face.png";
    portrait.alt = "";
    pin.append(portrait);
  }
  const title = make("span", "node-label", node.title);
  title.setAttribute("aria-hidden", "true");
  button.append(pin, title);
  button.addEventListener("click", () => select(node.id, { open: true, trigger: button }));
  button.addEventListener("focus", () => keepInView(node));
  nodeLayer.append(button);
  nodeButtons.set(node.id, button);
}

function isVisible(node) {
  switch (view) {
    case "flow": return Object.hasOwn(flowLayout, node.id);
    case "data": return node.group === "context";
    case "world": return node.group === "world";
    default: return true;
  }
}

function layout(node) {
  if (view === "flow") return (size.width <= 650 ? mobileFlowLayout : flowLayout)[node.id];
  return [node.x, size.width <= 540 && view === "all" ? node.y * 1.57 : node.y];
}

function point(node) {
  const [x, y] = layout(node);
  return { x: x * camera.scale + camera.x, y: y * camera.scale + camera.y };
}

function neighbors(id) {
  return new Set([...branchLinks, ...atlas.links].flatMap(([from, to]) => {
    if (from === id) return [to];
    if (to === id) return [from];
    return [];
  }));
}

function routeEdge(from, to) {
  if (!activeRoute || view !== "flow") return false;
  const path = atlas.routes[activeRoute].nodes;
  const index = path.indexOf(from);
  return index >= 0 && path[index + 1] === to;
}

function line(from, to, { color, opacity, weight, bend, dashed, arrow }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 20) return;
  const cx = (from.x + to.x) / 2 - dy * bend;
  const cy = (from.y + to.y) / 2 + dx * bend;
  ink.save();
  ink.globalAlpha = opacity;
  ink.strokeStyle = color;
  ink.fillStyle = color;
  ink.lineWidth = weight;
  if (dashed) ink.setLineDash([3, 6]);
  ink.beginPath();
  ink.moveTo(from.x, from.y);
  ink.quadraticCurveTo(cx, cy, to.x, to.y);
  ink.stroke();
  if (arrow) {
    const angle = Math.atan2(to.y - cy, to.x - cx);
    const x = to.x - Math.cos(angle) * 15;
    const y = to.y - Math.sin(angle) * 15;
    ink.beginPath();
    ink.moveTo(x, y);
    ink.lineTo(x - 7 * Math.cos(angle - .42), y - 7 * Math.sin(angle - .42));
    ink.lineTo(x - 7 * Math.cos(angle + .42), y - 7 * Math.sin(angle + .42));
    ink.closePath();
    ink.fill();
  }
  ink.restore();
}

function drawGrid(origin) {
  ink.save();
  ink.strokeStyle = "#7ab0bb18";
  ink.lineWidth = 1;
  for (const distance of [102, 208, 314]) {
    ink.beginPath();
    ink.arc(origin.x, origin.y, distance * camera.scale, 0, Math.PI * 2);
    ink.stroke();
  }
  ink.setLineDash([2, 7]);
  ink.beginPath();
  ink.moveTo(0, origin.y);
  ink.lineTo(size.width, origin.y);
  ink.moveTo(origin.x, 0);
  ink.lineTo(origin.x, size.height);
  ink.stroke();
  ink.restore();
}

function draw() {
  ink.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
  ink.clearRect(0, 0, size.width, size.height);
  if (view === "all") drawGrid(point(nodeById.get("oleg")));
  const related = neighbors(selected);
  const focus = selected !== "oleg";
  const onRoute = activeRoute ? atlas.routes[activeRoute].nodes : [];
  stage.classList.toggle("flow-wide", view === "flow" && size.width > 650);

  for (const node of atlas.nodes) {
    const button = nodeButtons.get(node.id);
    const visible = isVisible(node);
    button.classList.toggle("filtered-out", !visible);
    if (!visible) continue;
    const { x, y } = point(node);
    button.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    const labelLeft = view === "flow" ? ["model", "codec", "agenda"].includes(node.id) : node.x >= 890;
    button.classList.toggle("label-left", labelLeft);
    button.classList.toggle("on-route", onRoute.includes(node.id));
    button.classList.toggle("dim", onRoute.length ? !onRoute.includes(node.id)
      : focus && node.id !== selected && !related.has(node.id));
  }

  if (view !== "flow") {
    for (const [from, to] of branchLinks) {
      const a = nodeById.get(from);
      const b = nodeById.get(to);
      if (!isVisible(a) || !isVisible(b)) continue;
      const adjacent = from === selected || to === selected;
      line(point(a), point(b), {
        color: atlas.groups[b.group].color, opacity: adjacent ? .72 : focus ? .19 : .43,
        weight: adjacent ? 1.55 : 1.1, bend: a.id === "oleg" ? -.1 : .13,
      });
    }
  }
  for (const [from, to] of atlas.links) {
    const a = nodeById.get(from);
    const b = nodeById.get(to);
    if (!isVisible(a) || !isVisible(b)) continue;
    const onPath = routeEdge(from, to);
    const adjacent = from === selected || to === selected;
    const strong = onPath || (adjacent && !onRoute.length);
    line(point(a), point(b), {
      color: onPath ? "#b0fbe2" : atlas.groups[a.group].color,
      opacity: strong ? .86 : view === "flow" ? .33 : focus ? .08 : .19,
      weight: strong ? 1.7 : 1,
      bend: view === "flow" ? .03 : -.17,
      dashed: view !== "flow" && !strong,
      arrow: view === "flow" || strong,
    });
  }
  stage.classList.toggle("sparse", camera.scale < (view === "flow" ? .54 : .61));
  zoom.value = `${Math.round(camera.scale / baseScale * 100)}%`;
}

function moveCamera(target, animate = true) {
  cancelAnimationFrame(frame);
  if (!animate || reducedMotion.matches) {
    Object.assign(camera, target);
    draw();
    return;
  }
  const start = { ...camera };
  const beganAt = performance.now();
  function step(now) {
    const progress = Math.min(1, (now - beganAt) / 300);
    const eased = 1 - (1 - progress) ** 3;
    for (const key of ["x", "y", "scale"]) camera[key] = start[key] + (target[key] - start[key]) * eased;
    draw();
    if (progress < 1) frame = requestAnimationFrame(step);
  }
  frame = requestAnimationFrame(step);
}

function fit(animate = true) {
  const points = atlas.nodes.filter(isVisible).map(layout);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const midpoint = (a, b) => (a + b) / 2;
  const west = Math.min(...xs);
  const east = Math.max(...xs);
  const north = Math.min(...ys);
  const south = Math.max(...ys);
  const top = view === "flow" && size.width < 830 ? 135 : 100;
  const bottom = compact.matches ? 96 : 76;
  const padding = size.width <= 540 ? 50 : 120;
  baseScale = Math.min(1.36, Math.max(.18, Math.min(
    (size.width - padding) / (east - west), (size.height - top - bottom) / (south - north),
  )));
  cameraTouched = false;
  moveCamera({
    scale: baseScale,
    x: size.width / 2 - midpoint(west, east) * baseScale,
    y: (size.height + top - bottom) / 2 - midpoint(north, south) * baseScale,
  }, animate);
}

function scaleAt(scale, x = size.width / 2, y = size.height / 2, animate = false) {
  const next = Math.max(baseScale * .65, Math.min(baseScale * 5, scale));
  const factor = next / camera.scale;
  cameraTouched = true;
  moveCamera({ scale: next, x: x - (x - camera.x) * factor, y: y - (y - camera.y) * factor }, animate);
}

function keepInView(node) {
  if (!isVisible(node)) return;
  const location = point(node);
  if (location.x > 24 && location.x < size.width - 24 && location.y > 70 && location.y < size.height - 60) return;
  moveCamera({
    scale: camera.scale,
    x: camera.x + size.width / 2 - location.x,
    y: camera.y + size.height / 2 - location.y,
  });
}

function detailSection(title, rows) {
  const section = make("section", "detail-section");
  const list = make("div", "references");
  list.append(...rows);
  section.append(make("h3", "", title), list);
  return section;
}

function renderDetail(node) {
  const content = make("article");
  const heading = make("h2", "", node.title);
  heading.tabIndex = -1;
  detail.style.setProperty("--detail-color", atlas.groups[node.group].color);
  if (node.type === "root") {
    const cover = make("div", "detail-cover");
    const image = make("img");
    image.src = "overworld.webp";
    image.alt = "";
    cover.append(image, make("span", "", "MINECRAFT JAVA · 1.21.1"));
    content.append(cover);
  }
  const category = node.type === "hub" ? "Подсистема" : atlas.groups[node.group].label;
  content.append(make("div", "detail-category", category), heading);
  if (node.name) content.append(make("p", "class-name", node.name));
  content.append(make("p", "summary", node.description));
  const facts = make("ul", "facts");
  facts.append(...node.facts.map(fact => make("li", "", fact)));
  content.append(facts);

  const related = [...neighbors(node.id)].map(id => {
    const button = make("button", "", nodeById.get(id).title);
    button.type = "button";
    button.append(make("span", "arrow", "→"));
    button.addEventListener("click", () => select(id, { open: true, trigger: returnFocus, focusDetail: true }));
    return button;
  });
  const sources = node.files.map(path => {
    const label = path.split("/").filter(Boolean).at(-1);
    const link = make("a", "", label);
    const repoPath = path.startsWith("../../") ? path.slice(6) : sourceRoot + path;
    const kind = repoPath.endsWith("/") ? "tree" : "blob";
    link.href = `${sourceProject}/${kind}/${sourceRevision}/${repoPath}`;
    link.target = "_blank";
    link.rel = "noopener";
    link.title = path;
    link.append(make("span", "arrow", "↗"));
    return link;
  });
  if (related.length) content.append(detailSection(node.type === "root" ? "Подсистемы" : "Связанные узлы", related));
  content.append(detailSection("Исходники", sources));
  detail.replaceChildren(content);
  inspector.scrollTop = 0;
  return heading;
}

function select(id, { open = false, trigger = null, focusDetail = false } = {}) {
  const node = nodeById.get(id);
  if (!node) return;
  if (!isVisible(node)) setView("all", { selectDefault: false });
  selected = id;
  for (const [item, button] of nodeButtons) button.setAttribute("aria-pressed", String(item === id));
  const heading = renderDetail(node);
  if (open) {
    inspector.classList.add("open");
    returnFocus = trigger;
  }
  if (focusDetail) heading.focus({ preventScroll: true });
  draw();
}

function setView(key, { selectDefault = true } = {}) {
  view = key;
  activeRoute = "";
  routes.hidden = key !== "flow";
  for (const button of document.querySelectorAll("[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === key));
  }
  updateRoutes();
  const visible = atlas.nodes.filter(isVisible);
  const count = visible.length;
  const form = new Intl.PluralRules("ru").select(count);
  document.querySelector("#map-stats").textContent = `${count} ${{ one: "узел", few: "узла" }[form] || "узлов"} · Мод AI-Companion ${atlas.modVersion}`;
  document.querySelector("#map-title").textContent = atlas.views[key].label;
  inspector.classList.remove("open");
  if (selectDefault) select({ all: "oleg", flow: "chat", data: "context", world: "world" }[key]);
  fit(size.width > 0);
}

function updateRoutes() {
  document.querySelector("#map-description").textContent =
    activeRoute ? atlas.routes[activeRoute].description : atlas.views[view].description;
  for (const button of document.querySelectorAll("[data-route]")) {
    button.setAttribute("aria-pressed", String(button.dataset.route === activeRoute));
  }
}

function closeInspector() {
  inspector.classList.remove("open");
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

for (const button of document.querySelectorAll("[data-view]")) {
  button.addEventListener("click", () => setView(button.dataset.view));
}
for (const button of document.querySelectorAll("[data-route]")) {
  button.addEventListener("click", () => {
    activeRoute = activeRoute === button.dataset.route ? "" : button.dataset.route;
    updateRoutes();
    if (activeRoute) select(activeRoute === "local" ? "local" : "model");
    draw();
  });
}
document.querySelector("#home").addEventListener("click", () => setView("all"));
document.querySelector("#close-inspector").addEventListener("click", closeInspector);
document.querySelector("#zoom-in").addEventListener("click", () => scaleAt(camera.scale * 1.25, undefined, undefined, true));
document.querySelector("#zoom-out").addEventListener("click", () => scaleAt(camera.scale / 1.25, undefined, undefined, true));
document.querySelector("#fit").addEventListener("click", () => fit());

function closeSearch() {
  results.hidden = true;
}

function showMatches() {
  const query = search.value.trim().toLowerCase();
  results.replaceChildren();
  if (!query) {
    closeSearch();
    return;
  }
  for (const node of atlas.nodes) {
    const terms = [node.title, node.name || "", node.description, ...node.files].join(" ").toLowerCase();
    if (!terms.includes(query)) continue;
    const button = make("button", "", node.title);
    button.type = "button";
    button.append(make("small", "", node.name || atlas.groups[node.group].label));
    button.addEventListener("click", () => {
      search.value = "";
      closeSearch();
      select(node.id, { open: true, trigger: search, focusDetail: true });
      if (cameraTouched) keepInView(node);
    });
    results.append(button);
  }
  if (!results.childElementCount) results.append(make("p", "", "Узлы не найдены"));
  results.hidden = false;
}

search.addEventListener("input", showMatches);
search.addEventListener("focus", showMatches);
search.addEventListener("keydown", event => {
  if (results.hidden) return;
  const first = results.querySelector("button");
  if (event.key === "ArrowDown") {
    event.preventDefault();
    first?.focus();
  }
  if (event.key === "Enter") {
    event.preventDefault();
    first?.click();
  }
});
results.addEventListener("keydown", event => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const next = event.key === "ArrowDown" ? event.target.nextElementSibling : event.target.previousElementSibling;
  if (next) next.focus();
  if (!next && event.key === "ArrowUp") search.focus();
});
document.addEventListener("focusin", event => {
  if (!event.target.closest(".search")) closeSearch();
});
document.addEventListener("pointerdown", event => {
  if (!event.target.closest(".search")) closeSearch();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !results.hidden) {
    search.focus();
    closeSearch();
  } else if (event.key === "Escape" && inspector.classList.contains("open") && compact.matches) {
    closeInspector();
  } else if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.matches("input, textarea")) {
    event.preventDefault();
    search.focus();
  }
});

const pointers = new Map();
stage.addEventListener("pointerdown", event => {
  if (event.button !== 0 || event.target.closest(".node")) return;
  stage.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  stage.classList.add("dragging");
});
stage.addEventListener("pointermove", event => {
  const old = pointers.get(event.pointerId);
  if (!old) return;
  const current = { x: event.clientX, y: event.clientY };
  pointers.set(event.pointerId, current);
  if (pointers.size > 1) {
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1];
    const previousDistance = Math.hypot(old.x - other.x, old.y - other.y);
    const distance = Math.hypot(current.x - other.x, current.y - other.y);
    if (previousDistance > 0) {
      const bounds = stage.getBoundingClientRect();
      scaleAt(camera.scale * distance / previousDistance,
        (current.x + other.x) / 2 - bounds.left, (current.y + other.y) / 2 - bounds.top);
    }
  } else {
    cameraTouched = true;
    moveCamera({ ...camera, x: camera.x + current.x - old.x, y: camera.y + current.y - old.y }, false);
  }
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
  stage.addEventListener(event, ({ pointerId }) => {
    pointers.delete(pointerId);
    if (!pointers.size) stage.classList.remove("dragging");
  });
}
stage.addEventListener("wheel", event => {
  event.preventDefault();
  const bounds = stage.getBoundingClientRect();
  const speed = event.deltaMode === 0 ? .0016 : .04;
  scaleAt(camera.scale * Math.exp(-event.deltaY * speed), event.clientX - bounds.left, event.clientY - bounds.top);
}, { passive: false });
stage.addEventListener("keydown", event => {
  if (event.target !== stage) return;
  const offsets = { ArrowLeft: [65, 0], ArrowRight: [-65, 0], ArrowUp: [0, 65], ArrowDown: [0, -65] };
  if (Object.hasOwn(offsets, event.key)) {
    event.preventDefault();
    const [x, y] = offsets[event.key];
    cameraTouched = true;
    moveCamera({ ...camera, x: camera.x + x, y: camera.y + y });
  }
  if (["+", "=", "-"].includes(event.key)) {
    event.preventDefault();
    scaleAt(camera.scale * (event.key === "-" ? .8 : 1.25), undefined, undefined, true);
  }
  if (event.key === "0") fit();
});

new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  size.width = width;
  size.height = height;
  size.ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * size.ratio);
  canvas.height = Math.round(height * size.ratio);
  fit(false);
}).observe(stage);

setView("all");
