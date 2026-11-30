// A mind map: a central idea with branches to either side, each branch in its own
// colour, and its points as words written on the ends of curved lines, as deep as the
// outline goes. A topic can carry a priority (P0 to P3) and a note, and can be folded,
// its topics hidden behind a count of them. For brainstorms, the facets of a topic,
// outlines and test cases. The centre folds or opens all the branches at once.
const d = api.data,
  t = api.theme;
const W = api.width,
  H = api.height;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch],
  );
const font = t.font || "system-ui";
const ctx = document.createElement("canvas").getContext("2d");
const measure = (s, size, weight = 400) => {
  ctx.font = `${weight} ${size}px ${font}`;
  return ctx.measureText(String(s ?? "")).width;
};
const ink = t.ink || "#222",
  paper = t.paper || "#fff",
  muted = t.muted || "#888";
const palette = [t.accent || "#d97757", t.accent2 || "#4f7c8a", muted, ink];
const sw = Math.max(1.2, Number(t.stroke ?? 1.6));
const size = Number(d.size ?? 14);
// Words get smaller a step at a time below the branches, and their lines lighter.
const wordSize = (depth) => size * (depth === 2 ? 0.92 : 0.86);
// A priority is a small tag before the words, P0 the strongest colour; a note is a mark
// after them that shows the note on hover.
const priorities = { p0: t.accent || "#d97757", p1: t.accent2 || "#4f7c8a", p2: ink, p3: muted };
const badge = (n, fs) => (priorities[n.priority] ? fs * 1.7 + fs * 0.35 : 0);
const noteMark = (n, fs) => (n.note ? fs * 0.75 + fs * 0.35 : 0);
const count = (n) => n.children.reduce((s, c) => s + 1 + count(c), 0);
// Each node knows the path of its data and its words' own path (a point written as words
// alone is its own words).
const walk = (n, depth, path) => {
  const plain = typeof n === "string";
  const label = String(plain ? n : (n?.label ?? ""));
  const kids = plain || !Array.isArray(n?.children) ? [] : n.children;
  const node = {
    path,
    text: plain ? path : path + ".label",
    label,
    color: plain ? undefined : n?.color,
    priority: plain ? undefined : n?.priority,
    note: plain ? "" : String(n?.note ?? "").trim(),
    depth,
  };
  const fs = depth === 1 ? size : wordSize(depth);
  // Empty words still take a short stretch, so the topic can be seen, pointed at and retyped.
  node.tw = label.trim() ? measure(label, fs, depth === 1 ? 700 : 400) : fs * 2;
  node.w = node.tw + badge(node, fs) + noteMark(node, fs) + (depth === 1 ? size * 1.6 : 0);
  const all = kids.map((c, j) => walk(c, depth + 1, api.path(path + ".children", c, j)));
  // A folded topic hides its topics behind a count of them.
  node.folded = !plain && !!n?.collapsed && all.length > 0;
  node.hidden = node.folded ? all.reduce((s, c) => s + 1 + count(c), 0) : 0;
  node.parent = all.length > 0;
  node.total = all.length;
  node.children = node.folded ? [] : all;
  node.leaves = Math.max(1, node.children.reduce((s, c) => s + c.leaves, 0));
  return node;
};
const branches = (d.branches || []).map((b, i) => ({
  ...walk(b, 1, api.path("branches", b, i)),
  i,
}));
const cx = W / 2,
  cy = H / 2;
const cs = size * 1.25;
const cw = measure(d.center, cs, 700) + cs * 2,
  ch = cs * 2.6;
let lines = "",
  shapes = "",
  words = "";
// Right side first, clockwise from the top; the left continues from the bottom.
const rightCount = Math.ceil(branches.length / 2);
const sides = [
  { dir: 1, list: branches.slice(0, rightCount) },
  { dir: -1, list: branches.slice(rightCount).reverse() },
];
const pad = size * 0.5;
const avail = cx - pad;
// How wide and tall the map must be for its words to sit apart: each side as wide as the
// centre, its widest words at each level and the least gaps between them, and as tall as
// its points stacked a line apart.
const room = { width: 0, height: ch + size * 2 };
// A topic's priority tag, words and note mark in a row from `x`, going `dir`.
const marked = (n, x, dir, fs, weight, y = n.y) => {
  let out = "";
  let at = x;
  const b = badge(n, fs);
  if (b) {
    const bw = fs * 1.7,
      bh = fs * 1.1,
      bx = dir > 0 ? at : at - bw;
    out += `<rect x="${bx}" y="${y - bh / 2}" width="${bw}" height="${bh}" rx="${bh / 2}" fill="${priorities[n.priority]}"/><text x="${bx + bw / 2}" y="${y}" text-anchor="middle" font-size="${fs * 0.7}" font-weight="700" fill="${paper}">${n.priority.toUpperCase()}</text>`;
    at += dir * b;
  }
  if (!n.label.trim()) out += `<rect x="${dir > 0 ? at : at - n.tw}" y="${y - fs * 0.6}" width="${n.tw}" height="${fs * 1.2}" fill="none"/>`;
  out += `<text x="${at}" y="${y}" text-anchor="${dir > 0 ? "start" : "end"}" font-size="${fs}" font-weight="${weight}" fill="${ink}"${api.text(n.text)}>${esc(n.label)}</text>`;
  at += dir * (n.tw + fs * 0.35);
  if (n.note) {
    const m = fs * 0.75,
      mx = dir > 0 ? at : at - m;
    out += `<g stroke="${muted}" stroke-width="${Math.max(1, fs / 12)}" stroke-linecap="round"><title>${esc(n.note)}</title><rect x="${mx}" y="${y - m / 2}" width="${m}" height="${m}" fill="${paper}" rx="${m / 6}"/><path d="M${mx + m * 0.22} ${y - m * 0.15}H${mx + m * 0.78}M${mx + m * 0.22} ${y + m * 0.15}H${mx + m * 0.6}"/></g>`;
  }
  return out;
};
for (const { dir, list } of sides) {
  // The widest words at each depth, which the gaps between the levels make room for.
  const widest = [];
  const reach = (n) => {
    widest[n.depth] = Math.max(widest[n.depth] ?? 0, n.w + (n.depth > 1 ? size * 0.4 : 0) + (n.folded ? size * 1.4 : 0));
    n.children.forEach(reach);
  };
  list.forEach(reach);
  const deeper = Math.max(0, widest.length - 2);
  const used = widest.reduce((s, w) => s + (w ?? 0), 0);
  // The least gaps between the levels keep a topic's fold mark and the start of its lines
  // clear of the words on either side; what room is left over widens them, the first most.
  const least1 = size * 2,
    least = size * 1.8;
  const leastAll = least1 + least * deeper;
  room.width = Math.max(room.width, 2 * (cw / 2 + used + leastAll + pad));
  room.height = Math.max(room.height, list.reduce((s, b) => s + b.leaves, 0) * size * 2.2 + size * 2);
  const slack = avail - (cw / 2 + used);
  const spare = slack - leastAll;
  const squeeze = Math.max(0.45, Math.min(1, slack / leastAll));
  const gap1 =
    spare > 0
      ? Math.max(least1, Math.min(W * 0.14, least1 + (deeper ? spare * 0.65 : spare)))
      : least1 * squeeze;
  const gap = deeper
    ? spare > 0
      ? Math.max(least, Math.min(W * 0.055, least + (spare * 0.35) / deeper))
      : least * squeeze
    : 0;
  // Each branch takes a share of the height by the points at its ends, and each point
  // its share of its parent's, packed no further apart than a comfortable line.
  const total = list.reduce((s, b) => s + b.leaves, 0) || 1;
  const place = (n, top, bottom) => {
    n.y = (top + bottom) / 2;
    const row = Math.min(size * 2.4, (bottom - top) / n.leaves);
    let at = n.y - (row * n.leaves) / 2;
    for (const c of n.children) {
      place(c, at, at + row * c.leaves);
      at += row * c.leaves;
    }
    n.row = row;
  };
  let acc = 0;
  for (const b of list) {
    place(b, (acc / total) * H, ((acc + b.leaves) / total) * H);
    acc += b.leaves;
  }
  // A point hangs off its parent's end: the branch's pill, or the line under its words.
  const draw = (n, parent, col) => {
    col = n.color || col;
    if (n.depth === 1) {
      const bh = size * 2.2;
      const bx = cx + dir * (cw / 2 + gap1 + n.w / 2);
      const sx = cx + (dir * cw) / 2 - dir * 4;
      const ex = bx - (dir * n.w) / 2;
      lines += `<path d="M${sx} ${cy}C${(sx + ex) / 2} ${cy} ${(sx + ex) / 2} ${n.y} ${ex} ${n.y}" stroke="${col}" stroke-width="${sw * 1.8}"/>`;
      // A branch is its pill and its name, one part to select and drag up or down.
      const inner = n.w - size * 1.6;
      shapes += `<g${api.part(n.path, { reorder: "y" })}><rect x="${bx - n.w / 2}" y="${n.y - bh / 2}" width="${n.w}" height="${bh}" rx="${bh / 2}" fill="${col}" fill-opacity=".15" stroke="${col}" stroke-width="${sw}"/><g dominant-baseline="central">${marked(n, bx - inner / 2, 1, size, 700)}</g></g>`;
      n.end = { x: bx + (dir * n.w) / 2, y: n.y };
      n.start = n.end.x + dir * gap;
    } else {
      const fs = wordSize(n.depth);
      const x0 = parent.end.x,
        x1 = parent.start;
      const under = n.y + size * 0.55;
      const end = x1 + dir * (n.w + size * 0.4);
      const fade = n.depth === 2 ? 0.8 : 0.6;
      lines += `<path d="M${x0} ${parent.end.y}C${(x0 + x1) / 2} ${parent.end.y} ${(x0 + x1) / 2} ${under} ${x1} ${under}H${end}" stroke="${col}" stroke-width="${n.depth === 2 ? sw : sw * 0.8}" stroke-opacity="${fade}"/>`;
      words += `<g${api.part(n.path, { reorder: "y" })}>${marked(n, x1 + dir * size * 0.2, dir, fs, 400, n.y - size * 0.1)}</g>`;
      api.slot(parent.path + ".children", parent.children.indexOf(n), { x: x1 + dir * size * 0.2, y: n.y - parent.row / 2 });
      n.end = { x: end, y: under };
      n.start = end + dir * gap;
    }
    // A folded topic ends in the count of what it hides; any topic with topics can be folded
    // or opened there.
    const knob = { x: n.end.x + dir * size * 0.65, y: n.end.y };
    if (n.folded) {
      const r = size * 0.55;
      lines += `<path d="M${n.end.x} ${n.end.y}H${knob.x - dir * r}" stroke="${col}" stroke-width="${sw}"/>`;
      shapes += `<circle cx="${knob.x}" cy="${knob.y}" r="${r}" fill="${col}"/><text x="${knob.x}" y="${knob.y}" text-anchor="middle" dominant-baseline="central" font-size="${size * (n.hidden > 99 ? 0.45 : 0.6)}" font-weight="700" fill="${paper}">${n.hidden}</text>`;
    }
    if (n.parent) api.toggle(n.path + ".collapsed", knob);
    n.children.forEach((c) => draw(c, n, col));
    // A new point goes after the node's last (after all it hides, when folded), or is its first.
    const last = n.children.at(-1);
    api.slot(n.path + ".children", n.total, {
      x: n.depth === 1 && !gap ? n.end.x + dir * size * 0.6 : n.start + dir * size * 0.2,
      y: last ? last.y + n.row / 2 : n.y,
    });
  };
  for (const b of list) draw(b, null, palette[b.i % palette.length]);
}
// The centre is a part too, whose items are the branches.
shapes += `<rect x="${cx - cw / 2}" y="${cy - ch / 2}" width="${cw}" height="${ch}" rx="${ch / 2}" fill="${d.color || ink}"${api.part("center", { children: "branches" })}/>`;
words += `<text x="${cx}" y="${cy}" text-anchor="middle" font-size="${cs}" font-weight="700" fill="${paper}"${api.text("center")}>${esc(d.center)}</text>`;
// The centre folds or opens every branch with points at once, at its right edge.
// With all of them folded, a plus there says so.
const folding = branches.filter((b) => b.parent);
const hub = { x: cx + cw / 2 + size * 0.65, y: cy };
if (folding.length) api.toggle(folding.map((b) => b.path + ".collapsed"), hub, { part: "center" });
if (folding.length && folding.every((b) => b.folded)) {
  const r = size * 0.5;
  shapes += `<circle cx="${hub.x}" cy="${hub.y}" r="${r}" fill="${paper}" stroke="${d.color || ink}" stroke-width="${sw}"/><path d="M${hub.x - r * 0.5} ${hub.y}H${hub.x + r * 0.5}M${hub.x} ${hub.y - r * 0.5}V${hub.y + r * 0.5}" stroke="${d.color || ink}" stroke-width="${sw}" stroke-linecap="round"/>`;
}
// A new branch grows from under the centre.
api.slot("branches", branches.length, { x: cx, y: Math.min(H - 4, cy + ch / 2 + size) });
api.needs(room);
const svg = api.svg(
  `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="overflow:visible" font-family="${esc(font)}"><g fill="none" stroke-linecap="round">${lines}</g>${shapes}<g dominant-baseline="central">${words}</g></svg>`,
);
// The style's texture on the shapes, never on the words.
if (d.effect) {
  const fx = api.effect(d.effect);
  for (const el of svg.querySelectorAll("rect,circle,path"))
    el.setAttribute("filter", fx);
}
return svg;
