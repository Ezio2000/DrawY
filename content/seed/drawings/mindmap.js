// A mind map: a central idea with branches to either side, each branch in its own
// colour, and its points as words written on the ends of curved lines, as deep as the
// outline goes. For brainstorms, the facets of a topic and outlines.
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
    depth,
    w: depth === 1 ? measure(label, size, 700) + size * 1.6 : measure(label, wordSize(depth)),
  };
  node.children = kids.map((c, j) => walk(c, depth + 1, api.path(path + ".children", c, j)));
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
for (const { dir, list } of sides) {
  // The widest words at each depth, which the gaps between the levels make room for.
  const widest = [];
  const reach = (n) => {
    widest[n.depth] = Math.max(widest[n.depth] ?? 0, n.w + (n.depth > 1 ? size * 0.4 : 0));
    n.children.forEach(reach);
  };
  list.forEach(reach);
  const deeper = Math.max(0, widest.length - 2);
  const used = widest.reduce((s, w) => s + (w ?? 0), 0);
  const slack = avail - (cw / 2 + used);
  const gap1 =
    slack > 0
      ? Math.min(W * 0.14, deeper ? slack * 0.65 : slack)
      : size * 0.9;
  const gap = deeper
    ? slack > 0
      ? Math.min(W * 0.055, (slack * 0.35) / deeper)
      : size * 0.6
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
      shapes += `<g${api.part(n.path, { reorder: "y" })}><rect x="${bx - n.w / 2}" y="${n.y - bh / 2}" width="${n.w}" height="${bh}" rx="${bh / 2}" fill="${col}" fill-opacity=".15" stroke="${col}" stroke-width="${sw}"/><text x="${bx}" y="${n.y}" text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="700" fill="${ink}"${api.text(n.text)}>${esc(n.label)}</text></g>`;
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
      words += `<text x="${x1 + dir * size * 0.2}" y="${n.y - size * 0.1}" text-anchor="${dir > 0 ? "start" : "end"}" font-size="${fs}" fill="${ink}"${api.part(n.path, { reorder: "y" })}${api.text(n.text)}>${esc(n.label)}</text>`;
      api.slot(parent.path + ".children", parent.children.indexOf(n), { x: x1 + dir * size * 0.2, y: n.y - parent.row / 2 });
      n.end = { x: end, y: under };
      n.start = end + dir * gap;
    }
    n.children.forEach((c) => draw(c, n, col));
    // A new point goes after the node's last, or is its first.
    const last = n.children.at(-1);
    api.slot(n.path + ".children", n.children.length, {
      x: n.depth === 1 && !gap ? n.end.x + dir * size * 0.6 : n.start + dir * size * 0.2,
      y: last ? last.y + n.row / 2 : n.y,
    });
  };
  for (const b of list) draw(b, null, palette[b.i % palette.length]);
}
shapes += `<rect x="${cx - cw / 2}" y="${cy - ch / 2}" width="${cw}" height="${ch}" rx="${ch / 2}" fill="${d.color || ink}"/>`;
words += `<text x="${cx}" y="${cy}" text-anchor="middle" font-size="${cs}" font-weight="700" fill="${paper}"${api.text("center")}>${esc(d.center)}</text>`;
// A new branch grows from under the centre.
api.slot("branches", branches.length, { x: cx, y: Math.min(H - 4, cy + ch / 2 + size) });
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
