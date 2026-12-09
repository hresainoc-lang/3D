// 自繪 SVG 圖示（灰階等角立方體風格）
const cube = (cx = 12, cy = 12, s = 7, f = ['#a7abb0', '#3f4449', '#6d7378']) => {
  const k = 0.87 * s;
  const P = (a) => a.map((p) => p.join(',')).join(' ');
  return `<polygon points="${P([[cx, cy - s], [cx + k, cy - s / 2], [cx, cy], [cx - k, cy - s / 2]])}" fill="${f[0]}"/>`
    + `<polygon points="${P([[cx - k, cy - s / 2], [cx, cy], [cx, cy + s], [cx - k, cy + s / 2]])}" fill="${f[1]}"/>`
    + `<polygon points="${P([[cx, cy], [cx + k, cy - s / 2], [cx + k, cy + s / 2], [cx, cy + s]])}" fill="${f[2]}"/>`;
};
const blue = ['#9fd3f0', '#1f7fb8', '#4aa6dc'];
const red = ['#f3a9a0', '#b53a2c', '#de6151'];
const S = (b) => `<svg viewBox="0 0 24 24" fill="none" stroke="#222" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${b}</svg>`;
const arrowHead = (x, y, dx, dy) => {
  const l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
  return `<path d="M${x - ux * 3 - uy * 2},${y - uy * 3 + ux * 2} L${x},${y} L${x - ux * 3 + uy * 2},${y - uy * 3 - ux * 2}"/>`;
};

export const ICONS = {
  undo: S('<path d="M9 7 4 11l5 4"/><path d="M4 11h10a5 5 0 0 1 0 10h-3"/>'),
  redo: S('<path d="m15 7 5 4-5 4"/><path d="M20 11H10a5 5 0 0 0 0 10h3"/>'),
  file: S('<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5"/>'),
  transform: S(cube(11, 13, 7) + '<path d="M18 2v6M15 5h6"/>'),
  move: S('<path d="M12 3v18M3 12h18"/>' + arrowHead(12, 3, 0, -1) + arrowHead(12, 21, 0, 1) + arrowHead(3, 12, -1, 0) + arrowHead(21, 12, 1, 0)),
  rotate: S('<path d="M19 12a7 7 0 1 1-2.1-5"/>' + arrowHead(17, 7, 1, 1.4) + '<circle cx="12" cy="12" r="1.5" fill="#222"/>'),
  align: S('<path d="M4 3v18"/><rect x="6" y="5" width="12" height="5" fill="#6d7378" stroke="none"/><rect x="6" y="14" width="7" height="5" fill="#3f4449" stroke="none"/>'),
  scale: S(cube(9, 14, 6) + '<path d="M14 10 21 3M16 3h5v5"/>'),
  ruler: S('<path d="M3 3v18h18"/><path d="M3 8h3M3 13h3M3 18h3M8 21v-3M13 21v-3M18 21v-3"/>'),
  snap: S('<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z" fill="#d84a3c" stroke="#7a1f16"/><path d="M6 4h4v3H6zM14 4h4v3h-4z" fill="#ccc" stroke="#555"/>'),
  prims: S(cube(10, 13, 7) + '<circle cx="18" cy="6" r="4" fill="#8a9096" stroke="none"/>'),
  sketch: S('<path d="M3 19c3-6 6 2 9-4"/><path d="m14 14 6-9 2 1.4-6 9-2.6 1z" fill="#ddd"/>'),
  rect: S('<rect x="4" y="6" width="16" height="12"/>'),
  circle: S('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="1" fill="#222"/>'),
  ellipse: S('<ellipse cx="12" cy="12" rx="9" ry="5.5"/>'),
  polygon: S('<path d="M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z"/>'),
  polyline: S('<path d="M3 18 8 7l5 9 3-6 5 4"/><g fill="#222"><circle cx="3" cy="18" r="1.4"/><circle cx="8" cy="7" r="1.4"/><circle cx="13" cy="16" r="1.4"/><circle cx="16" cy="10" r="1.4"/><circle cx="21" cy="14" r="1.4"/></g>'),
  spline: S('<path d="M3 17C6 3 11 21 14 10s6-5 7-3"/><g fill="#222"><circle cx="3" cy="17" r="1.4"/><circle cx="14" cy="10" r="1.4"/><circle cx="21" cy="7" r="1.4"/></g>'),
  slot: S('<path d="M8 8h8a4 4 0 0 1 0 8H8a4 4 0 0 1 0-8z"/>'),
  offset: S('<rect x="7" y="9" width="10" height="7"/><rect x="3" y="5" width="18" height="15" rx="3" stroke-dasharray="2 2"/>'),
  construct: S(cube(12, 15, 6) + '<path d="M12 9V2"/>' + arrowHead(12, 2, 0, -1)),
  extrude: S('<path d="M4 19h12l4-3H8z" fill="#9fd3f0" stroke="#1f7fb8"/><path d="M4 19V9M16 19V9M20 16V6M4 9h12l4-3H8L4 9"/>'),
  revolve: S('<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M12 6h4l2 6-2 6h-4z" fill="#9fd3f0" stroke="#1f7fb8"/><path d="M8 18a6 3 0 0 1-2-1"/><path d="M4 12a8 3 0 0 0 16 0"/>'),
  sweep: S('<path d="M5 19c0-8 6-14 14-14" stroke-width="5" stroke="#9fd3f0"/><path d="M5 19c0-8 6-14 14-14" stroke-dasharray="2 2"/><rect x="2" y="17" width="6" height="5" fill="#1f7fb8" stroke="none"/>'),
  loft: S('<rect x="3" y="16" width="10" height="5" fill="#9fd3f0" stroke="#1f7fb8"/><circle cx="15" cy="6" r="4" fill="#9fd3f0" stroke="#1f7fb8"/><path d="M3 16 11 6M13 16l6-10"/>'),
  modify: S(cube(10, 14, 7) + '<path d="M17 2v6M14 5h6"/>'),
  presspull: S(cube(12, 14, 7, blue) + '<path d="M12 7V1"/>' + arrowHead(12, 1, 0, -1)),
  split: S(cube(12, 12, 8) + '<path d="M2 15 22 7" stroke="#d32f2f" stroke-width="2"/>'),
  shell: S(cube(12, 12, 8) + '<polygon points="12,8 15.5,10 12,12 8.5,10" fill="#fff" stroke="none"/>'),
  fillet: S('<path d="M4 20V10a6 6 0 0 1 6-6h10" stroke-width="2.2"/><path d="M4 20h16V4" stroke="#999"/>'),
  chamfer: S('<path d="M4 20V10l6-6h10" stroke-width="2.2"/><path d="M4 20h16V4" stroke="#999"/>'),
  smooth: S('<path d="M6 18c-4-4-2-12 6-12s11 7 7 11-9 5-13 1z" fill="#8a9096" stroke="#3f4449"/>'),
  hull: S('<circle cx="7" cy="15" r="4" fill="#8a9096" stroke="none"/><rect x="13" y="4" width="7" height="7" fill="#6d7378" stroke="none"/><path d="M3 15 13 4h7v7l-9 8H7z" stroke-dasharray="2 2"/>'),
  decompose: S(cube(7, 9, 5) + cube(17, 15, 5)),
  drop: S(cube(12, 9, 6) + '<path d="M3 21h18"/><path d="M12 16v3" />' + arrowHead(12, 19, 0, 1)),
  pattern: S(cube(7, 8, 4) + cube(17, 8, 4) + cube(7, 17, 4) + cube(17, 17, 4)),
  rectpattern: S('<g fill="#3f4449" stroke="none"><rect x="3" y="3" width="5" height="5"/><rect x="16" y="3" width="5" height="5"/><rect x="3" y="16" width="5" height="5"/><rect x="16" y="16" width="5" height="5"/></g><path d="M8 5.5h8M5.5 8v8" stroke-dasharray="1.5 1.5"/>'),
  circpattern: S('<circle cx="12" cy="12" r="7" stroke-dasharray="1.5 1.5"/><g fill="#3f4449" stroke="none"><rect x="10" y="2" width="4" height="4"/><rect x="18" y="10" width="4" height="4"/><rect x="10" y="18" width="4" height="4"/><rect x="2" y="10" width="4" height="4"/></g>'),
  mirror: S('<path d="M12 2v20" stroke-dasharray="2 2"/><path d="M10 6 3 18h7z" fill="#3f4449" stroke="none"/><path d="M14 6l7 12h-7z" fill="#a7abb0" stroke="none"/>'),
  group: S('<rect x="2" y="2" width="20" height="20" rx="2" stroke-dasharray="2.5 2"/>' + cube(9, 11, 4.5) + cube(15, 14, 4.5)),
  ungroup: S(cube(7, 8, 4.5) + cube(17, 16, 4.5) + '<path d="M4 20 20 4" stroke="#d32f2f" stroke-dasharray="2 2"/>'),
  combine: S(cube(10, 13, 7) + '<path d="M18 2v7M14.5 5.5h7"/>'),
  union: S('<circle cx="9" cy="12" r="6" fill="#4aa6dc" stroke="none"/><rect x="11" y="6" width="10" height="12" fill="#4aa6dc" stroke="none"/>'),
  subtract: S('<path d="M3 4h12v4a6 6 0 0 0 0 8v4H3z" fill="#4aa6dc" stroke="none"/><circle cx="17" cy="12" r="5" stroke-dasharray="2 2"/>'),
  intersect: S('<circle cx="9" cy="12" r="6" stroke="#888"/><circle cx="15" cy="12" r="6" stroke="#888"/><path d="M12 6.8a6 6 0 0 1 0 10.4 6 6 0 0 1 0-10.4z" fill="#4aa6dc" stroke="none"/>'),
  hole: S('<rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="2.5 2"/><circle cx="12" cy="12" r="5" fill="url(#h)"/><defs><pattern id="h" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.5" height="3" fill="#888"/></pattern></defs>'),
  holegroup: S(cube(12, 13, 7) + '<circle cx="12" cy="9.5" r="2.2" fill="#fff" stroke="none"/>'),
  text: S('<path d="M5 5h14M12 5v15M9 20h6" stroke-width="3"/>'),
  material: S('<path d="M12 3 3 8l9 5 9-5z" fill="#e57373"/><path d="m3 12 9 5 9-5" stroke="#64b5f6"/><path d="m3 16 9 5 9-5" stroke="#81c784"/>'),
  workplane: S('<path d="M3 17 8 7h13l-5 10z" fill="#bfe6f5" stroke="#1aa3d4"/><path d="M6 12h12M10 7l-4 10M15 7l-4 10" stroke="#1aa3d4" stroke-width="1"/>'),
  help: S('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7v.5"/><circle cx="12" cy="17" r=".8" fill="#222"/>'),
  pan: S('<path d="M12 3v18M3 12h18"/>' + arrowHead(12, 3, 0, -1) + arrowHead(12, 21, 0, 1) + arrowHead(3, 12, -1, 0) + arrowHead(21, 12, 1, 0)),
  orbit: S(cube(12, 12, 5) + '<path d="M4 9a9 9 0 0 1 14-4"/>' + arrowHead(18, 5, 1, 0.6) + '<path d="M20 15a9 9 0 0 1-14 4"/>' + arrowHead(6, 19, -1, -0.6)),
  zoom: S('<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>'),
  fit: S('<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/>' + cube(12, 12, 5)),
  persp: S(cube(12, 12, 8, ['#d6d9dc', '#6d7378', '#9aa0a6'])),
  eye: S('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  grid: S('<path d="M3 17 8 7h13l-5 10z"/><path d="M6 12h12M11.5 7l-4.5 10M16.5 7 12 17"/>'),
  edges: S(cube(12, 12, 8, ['#fff', '#fff', '#fff']) + '<path d="M12 4l7 4v8l-7 4-7-4V8zM12 12v8M5 8l7 4 7-4" stroke-width="1.8"/>'),
  camera: S('<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>'),
  select: S('<path d="M5 3l12 8-6 1.5L8 19z" fill="#fff"/>'),
};
