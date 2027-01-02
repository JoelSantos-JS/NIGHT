// Gerado por scripts/gerar-desenhos.ts a partir do estúdio de vídeo. Não edite aqui.
// Monta nós de SVG, nunca texto de página: nome, cor ou id com sinais estranhos continua sendo só texto.
const SVG = 'http://www.w3.org/2000/svg';
const SEM_TRACO = new Set(['viewBox', 'gradientUnits', 'gradientTransform', 'preserveAspectRatio', 'clipPathUnits']);
const Tudo = ({ children }) => children;
function desenha(tag, p, ...filhos) {
  if (typeof tag === 'function') return tag({ ...p, children: filhos });
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(p || {})) {
    if (k === 'key' || k === 'children' || v === undefined || v === null || v === false) continue;
    el.setAttribute(SEM_TRACO.has(k) ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), String(v));
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || typeof f === 'boolean') continue;
    el.append(typeof f === 'object' ? f : document.createTextNode(String(f)));
  }
  return el;
}
const { Pessoa2D } = (() => {
const TRACO = "#17131F";
const FIO = 9;
const semente = (s) => [...s].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0) >>> 0, 7);
const entre = (a, b, t) => a + (b - a) * t;
const assenta = (t) => {
  const x = Math.max(0, Math.min(1, t));
  const c = 1.9;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};
const PARADO = { esq: { x: -176, y: 30 }, dir: { x: 176, y: 30 }, ombro: 0 };
const POSES = {
  parado: PARADO,
  explica: { esq: { x: -168, y: 20 }, dir: { x: 262, y: -292 }, ombro: 0, maoDir: "aberta" },
  aponta: { esq: { x: -150, y: 0 }, dir: { x: 336, y: -352 }, ombro: 6, maoDir: "dedo" },
  "cruza-bracos": { esq: { x: 86, y: -176 }, dir: { x: -86, y: -150 }, ombro: 8 },
  "mao-na-cabeca": { esq: { x: -160, y: 20 }, dir: { x: 150, y: -566 }, ombro: 10, maoDir: "aberta" },
  comemora: { esq: { x: -258, y: -560 }, dir: { x: 258, y: -560 }, ombro: 20 },
  "da-de-ombros": { esq: { x: -276, y: -300 }, dir: { x: 276, y: -300 }, ombro: 34, maoEsq: "aberta", maoDir: "aberta" }
};
const ROSTOS = {
  neutro: { sobe: 0, gira: 0, palpebra: 0.1, baixo: 0, pupila: 1, canto: 3, cabeca: 0 },
  feliz: { sobe: 9, gira: -3, palpebra: 0.06, baixo: 0.26, pupila: 1.05, canto: 17, cabeca: -3 },
  bravo: { sobe: -11, gira: 19, palpebra: 0.27, baixo: 0.1, pupila: 0.86, canto: -11, cabeca: 4 },
  triste: { sobe: 5, gira: -17, palpebra: 0.3, baixo: 0, pupila: 1, canto: -14, cabeca: 6 },
  surpreso: { sobe: 23, gira: -4, palpebra: -0.16, baixo: -0.06, pupila: 0.7, canto: 0, cabeca: -5 },
  desconfiado: { sobe: -3, gira: 7, palpebra: 0.44, baixo: 0.2, pupila: 0.9, canto: -5, cabeca: 7 },
  "sem-graca": { sobe: 12, gira: -12, palpebra: 0.16, baixo: 0.1, pupila: 0.8, canto: -4, cabeca: -6 }
};
function cotovelo(o, m, a, b, fora) {
  const dx = m.x - o.x, dy = m.y - o.y;
  const d = Math.min(a + b - 1, Math.max(Math.abs(a - b) + 1, Math.hypot(dx, dy)));
  const k = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - k * k));
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
  const um = { x: o.x + ux * k - uy * h, y: o.y + uy * k + ux * h };
  const dois = { x: o.x + ux * k + uy * h, y: o.y + uy * k - ux * h };
  if (m.y < o.y + 110 && m.y > o.y - 90) return um.y > dois.y ? um : dois;
  return (um.x - dois.x) * fora > 0 ? um : dois;
}
function Braco({ ombro, mao, fora, roupa, pele, forma, giro }) {
  const c = cotovelo(ombro, mao, 168, 160, fora);
  const pulso = { x: entre(c.x, mao.x, 0.86), y: entre(c.y, mao.y, 0.86) };
  const curva = `M ${ombro.x} ${ombro.y} L ${c.x} ${c.y} L ${pulso.x} ${pulso.y}`;
  const angulo = Math.atan2(mao.y - c.y, mao.x - c.x) * 180 / Math.PI;
  return /* @__PURE__ */ desenha("g", { strokeLinecap: "round", strokeLinejoin: "round", fill: "none" }, /* @__PURE__ */ desenha("g", { transform: `translate(${mao.x} ${mao.y}) rotate(${angulo + giro})` }, forma === "aberta" ? /* @__PURE__ */ desenha("g", { fill: pele, stroke: TRACO, strokeWidth: FIO - 1 }, /* @__PURE__ */ desenha("path", { d: "M -14 -25 C 6 -37 24 -40 46 -37 C 58 -35 58 -22 46 -21 C 64 -23 70 -9 56 -5 C 69 -3 68 12 53 12 C 62 16 56 29 42 27 C 22 31 0 32 -14 25 Z" }), /* @__PURE__ */ desenha("path", { d: "M 2 -28 C 2 -44 15 -56 25 -52 C 34 -48 27 -36 19 -28" })) : forma === "dedo" ? /* @__PURE__ */ desenha("g", { fill: pele, stroke: TRACO, strokeWidth: FIO - 1 }, /* @__PURE__ */ desenha("path", { d: "M -14 -25 C 6 -34 20 -33 30 -25 L 74 -21 C 88 -19 88 -3 74 -2 L 36 0 C 44 12 34 31 14 31 C 0 31 -8 29 -14 25 Z" }), /* @__PURE__ */ desenha("path", { d: "M 10 4 C 22 2 30 4 36 0", fill: "none" })) : /* @__PURE__ */ desenha("g", { fill: pele, stroke: TRACO, strokeWidth: FIO - 1 }, /* @__PURE__ */ desenha("path", { d: "M -14 -25 C 4 -35 34 -32 38 -10 C 42 14 26 32 4 31 C -4 31 -10 28 -14 25 Z" }), /* @__PURE__ */ desenha("path", { d: "M 10 -12 C 20 -14 28 -10 28 0", fill: "none" }))), /* @__PURE__ */ desenha("path", { d: curva, stroke: TRACO, strokeWidth: 80 }), /* @__PURE__ */ desenha("path", { d: curva, stroke: roupa, strokeWidth: 80 - FIO * 2 }));
}
const CABECAS = {
  // Três silhuetas que se separam de longe: caixote, gota e pera.
  caixa: { d: "M -104 -150 C -102 -186 -72 -200 0 -200 C 72 -200 102 -186 104 -150 L 108 18 C 106 70 62 98 0 98 C -62 98 -106 70 -108 18 Z", larg: 108, olhos: -62, boca: 30, topo: -200 },
  gota: { d: "M -112 -84 C -116 -168 -66 -210 0 -210 C 66 -210 116 -168 112 -84 C 108 -12 62 52 24 88 C 8 102 -8 102 -24 88 C -62 52 -108 -12 -112 -84 Z", larg: 112, olhos: -72, boca: 16, topo: -210 },
  pera: { d: "M -76 -134 C -74 -180 -44 -198 0 -198 C 44 -198 74 -180 76 -134 C 80 -84 128 -40 128 20 C 126 78 74 106 0 106 C -74 106 -126 78 -128 20 C -128 -40 -80 -84 -76 -134 Z", larg: 118, olhos: -70, boca: 32, topo: -198 }
};
function CabeloAtras({ tipo, cor, topo }) {
  const s = { fill: cor, stroke: TRACO, strokeWidth: FIO, strokeLinejoin: "round" };
  if (tipo === "cacheado") {
    const bolas = [[-118, -40, 52], [-132, -112, 56], [-104, -182, 58], [-40, -222, 60], [36, -224, 60], [102, -184, 58], [132, -114, 56], [120, -42, 52], [-98, 22, 42], [100, 20, 42]];
    return /* @__PURE__ */ desenha("g", null, bolas.map(([x, y, r], i) => /* @__PURE__ */ desenha("circle", { key: `c${i}`, cx: x, cy: y, r: r + FIO / 2, fill: TRACO })), bolas.map(([x, y, r], i) => /* @__PURE__ */ desenha("circle", { key: i, cx: x, cy: y, r: r - FIO / 2, fill: cor })), /* @__PURE__ */ desenha("ellipse", { cx: 0, cy: -90, rx: 126, ry: 126, fill: cor }));
  }
  if (tipo === "longo") return /* @__PURE__ */ desenha("path", { ...s, d: `M -124 ${topo + 70} C -130 ${topo - 40} 130 ${topo - 40} 124 ${topo + 70} C 150 20 150 110 128 168 C 70 190 -70 190 -128 168 C -150 110 -150 20 -124 ${topo + 70} Z` });
  if (tipo === "coque") return /* @__PURE__ */ desenha("circle", { ...s, cx: -34, cy: topo - 44, r: 54 });
  return null;
}
function CabeloFrente({ tipo, cor, topo, larg }) {
  const s = { fill: cor, stroke: TRACO, strokeWidth: FIO, strokeLinejoin: "round" };
  const t = topo;
  switch (tipo) {
    case "topete":
      return /* @__PURE__ */ desenha("path", { ...s, d: `M ${-larg + 1} ${t + 86} C ${-larg - 8} ${t + 28} -84 ${t - 8} -46 ${t - 6} C -34 ${t - 62} 52 ${t - 82} 118 ${t - 44} C 104 ${t - 30} 100 ${t - 22} 104 ${t - 8} C 112 ${t + 20} ${larg + 4} ${t + 52} ${larg} ${t + 84} C 86 ${t + 76} 82 ${t + 44} 60 ${t + 36} C 14 ${t + 48} -40 ${t + 48} -74 ${t + 36} C -84 ${t + 52} -86 ${t + 76} ${-larg + 1} ${t + 86} Z` });
    case "cacheado":
      return /* @__PURE__ */ desenha("path", { ...s, d: `M -98 ${t + 92} C -112 ${t + 44} -84 ${t + 8} -48 ${t + 14} C -30 ${t - 10} 6 ${t - 10} 20 ${t + 12} C 56 ${t - 2} 106 ${t + 30} 98 ${t + 92} C 76 ${t + 96} 66 ${t + 72} 48 ${t + 66} C 26 ${t + 82} 4 ${t + 74} -8 ${t + 60} C -30 ${t + 82} -62 ${t + 66} -98 ${t + 92} Z` });
    case "careca":
      return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("path", { ...s, d: `M ${-larg + 24} ${t + 78} C ${-larg - 16} ${t + 80} ${-larg - 14} ${t + 156} ${-larg - 2} ${t + 176} C ${-larg + 12} ${t + 150} ${-larg + 30} ${t + 120} ${-larg + 24} ${t + 78} Z` }), /* @__PURE__ */ desenha("path", { ...s, d: `M ${larg - 24} ${t + 78} C ${larg + 16} ${t + 80} ${larg + 14} ${t + 156} ${larg + 2} ${t + 176} C ${larg - 12} ${t + 150} ${larg - 30} ${t + 120} ${larg - 24} ${t + 78} Z` }), /* @__PURE__ */ desenha("path", { d: `M 18 ${t + 20} C 34 ${t + 20} 48 ${t + 30} 54 ${t + 44}`, fill: "none", stroke: "#FFFFFF", strokeOpacity: 0.55, strokeWidth: 9, strokeLinecap: "round" }));
    case "longo":
      return /* @__PURE__ */ desenha("path", { ...s, d: `M ${-larg - 2} ${t + 130} C ${-larg - 12} ${t + 10} -60 ${t - 18} 8 ${t - 14} C 84 ${t - 12} ${larg + 12} ${t + 30} ${larg + 2} ${t + 130} C 92 ${t + 96} 58 ${t + 60} 30 ${t + 30} C -10 ${t + 66} -70 ${t + 84} ${-larg - 2} ${t + 130} Z` });
    case "coque":
      return /* @__PURE__ */ desenha("path", { ...s, d: `M ${-larg} ${t + 104} C ${-larg - 8} ${t + 14} -60 ${t - 12} 0 ${t - 12} C 60 ${t - 12} ${larg + 8} ${t + 14} ${larg} ${t + 104} C 84 ${t + 62} 44 ${t + 42} 0 ${t + 42} C -44 ${t + 42} -84 ${t + 62} ${-larg} ${t + 104} Z` });
    default:
      return /* @__PURE__ */ desenha("path", { ...s, d: `M ${-larg} ${t + 110} C ${-larg - 10} ${t + 20} -70 ${t - 16} 0 ${t - 16} C 70 ${t - 16} ${larg + 10} ${t + 20} ${larg} ${t + 110} C 88 ${t + 84} 88 ${t + 58} 78 ${t + 44} C 40 ${t + 58} 10 ${t + 40} -18 ${t + 54} C -44 ${t + 40} -64 ${t + 50} -80 ${t + 46} C -88 ${t + 62} -88 ${t + 86} ${-larg} ${t + 110} Z` });
  }
}
function Boca({ forma, canto, x, y }) {
  if (forma === 0) {
    return /* @__PURE__ */ desenha("path", { d: `M ${x - 30} ${y - canto * 0.35} Q ${x} ${y + canto} ${x + 30} ${y - canto * 0.35}`, fill: "none", stroke: TRACO, strokeWidth: FIO, strokeLinecap: "round" });
  }
  if (forma === 4) {
    return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("ellipse", { cx: x, cy: y + 8, rx: 19, ry: 24, fill: "#5A1622", stroke: TRACO, strokeWidth: FIO }), /* @__PURE__ */ desenha("ellipse", { cx: x, cy: y + 20, rx: 11, ry: 8, fill: "#E0636B" }));
  }
  const alt = [0, 14, 31, 47][forma], l = [0, 25, 32, 35][forma];
  const c = canto * 0.45;
  const d = `M ${x - l} ${y - c} Q ${x} ${y - 8 + c * 0.3} ${x + l} ${y - c} Q ${x + l * 0.86} ${y + alt} ${x} ${y + alt + 3} Q ${x - l * 0.86} ${y + alt} ${x - l} ${y - c} Z`;
  const id = `b${forma}${Math.round(x)}${Math.round(y)}${Math.round(canto)}`;
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("clipPath", { id }, /* @__PURE__ */ desenha("path", { d })), /* @__PURE__ */ desenha("path", { d, fill: "#5A1622" }), /* @__PURE__ */ desenha("g", { clipPath: `url(#${id})` }, /* @__PURE__ */ desenha("rect", { x: x - l, y: y - 24, width: l * 2, height: forma === 1 ? 24 : 31, fill: "#FFFDF8" }), forma > 1 ? /* @__PURE__ */ desenha("ellipse", { cx: x, cy: y + alt + 4, rx: l * 0.66, ry: alt * 0.42, fill: "#E0636B" }) : null), /* @__PURE__ */ desenha("path", { d, fill: "none", stroke: TRACO, strokeWidth: FIO, strokeLinejoin: "round" }));
}
function Pessoa2D(p) {
  const { ficha, lado, frame } = p;
  const { visual: v } = ficha;
  const s = semente(ficha.id);
  const forma = CABECAS[v.cabeca] ?? CABECAS.caixa;
  const rosto = ROSTOS[p.emocao] ?? ROSTOS.neutro;
  const pose = POSES[p.gesto] ?? PARADO;
  const t = Math.min(assenta(p.entrou / 9), Math.max(0, Math.min(1, p.sai / 10)));
  const mao = (a, b) => ({ x: entre(a.x, b.x, t), y: entre(a.y, b.y, t) });
  const pulsa = p.falando && p.gesto !== "cruza-bracos" ? p.energia * 20 : 0;
  const esq = mao(PARADO.esq, pose.esq), dir = mao(PARADO.dir, pose.dir);
  const treme = p.gesto === "comemora" ? Math.sin(frame * 0.75) * 14 * t : 0;
  const mEsq = { x: esq.x, y: esq.y + treme - (pose.maoEsq ? pulsa * t : 0) };
  const mDir = { x: dir.x, y: dir.y - treme - (pose.maoDir && p.gesto !== "mao-na-cabeca" ? pulsa * t : 0) };
  const respira = Math.sin((frame + s % 60) * 0.055) * 2.5;
  const ombroY = -318 - pose.ombro * t + respira;
  const ciclo = 76 + s % 71, q = (frame + s % 97) % ciclo;
  const pisca = q < 2 || q > 2 && q < 5 ? 1 : q === 2 ? 1 : q === 5 ? 0.5 : (s + Math.floor(frame / ciclo)) % 4 === 0 && q > 9 && q < 13 ? 1 : 0;
  const palpebra = Math.max(rosto.palpebra, pisca);
  const giro = (rosto.cabeca + (p.falando ? p.energia * 3.2 * Math.sin(frame * 0.21 + s) : 0)) * lado;
  const sobeCabeca = p.falando ? -p.energia * 9 : 0;
  const gx = 20 * 1;
  const olhoY = forma.olhos, sobr = olhoY - 62 - rosto.sobe - (p.falando ? p.energia * 7 : 0);
  const olhos = [[-38 + gx, 33, 41], [44 + gx, 31, 40]];
  const roupaEsc = "rgba(15, 8, 30, 0.22)";
  const id = `p-${ficha.id}`;
  return /* @__PURE__ */ desenha("g", { transform: `scale(${lado} 1)` }, /* @__PURE__ */ desenha("defs", null, /* @__PURE__ */ desenha("clipPath", { id: `${id}-t` }, /* @__PURE__ */ desenha("path", { d: `M -142 ${ombroY + 8} C -120 ${ombroY - 34} -62 ${ombroY - 40} -44 ${ombroY - 44} L 44 ${ombroY - 44} C 62 ${ombroY - 40} 120 ${ombroY - 34} 142 ${ombroY + 8} L 150 60 L -150 60 Z` })), /* @__PURE__ */ desenha("clipPath", { id: `${id}-c` }, /* @__PURE__ */ desenha("path", { d: forma.d }))), p.gesto !== "cruza-bracos" ? /* @__PURE__ */ desenha(Braco, { ombro: { x: -128, y: ombroY + 22 }, mao: mEsq, fora: -1, roupa: v.roupa, pele: v.pele, forma: t > 0.5 ? pose.maoEsq ?? "punho" : "punho", giro: 0 }) : null, /* @__PURE__ */ desenha("g", { transform: `translate(0 ${ombroY - 104 + sobeCabeca}) rotate(${giro * lado})` }, /* @__PURE__ */ desenha(CabeloAtras, { tipo: v.cabelo, cor: v.corCabelo, topo: forma.topo })), /* @__PURE__ */ desenha("path", { d: `M -38 ${ombroY - 96} L -42 ${ombroY - 20} Q 0 ${ombroY + 16} 42 ${ombroY - 20} L 38 ${ombroY - 96} Z`, fill: v.pele, stroke: TRACO, strokeWidth: FIO }), /* @__PURE__ */ desenha("path", { d: `M -38 ${ombroY - 70} Q 0 ${ombroY - 20} 38 ${ombroY - 70} L 38 ${ombroY - 96} L -38 ${ombroY - 96} Z`, fill: "rgba(20, 8, 30, 0.25)" }), /* @__PURE__ */ desenha("g", { clipPath: `url(#${id}-t)` }, /* @__PURE__ */ desenha("rect", { x: -170, y: ombroY - 60, width: 340, height: 480, fill: v.roupa }), /* @__PURE__ */ desenha("path", { d: `M -170 ${ombroY - 60} L -66 ${ombroY - 60} C -96 ${ombroY + 90} -92 ${ombroY + 260} -74 120 L -170 120 Z`, fill: roupaEsc }), /* @__PURE__ */ desenha("path", { d: `M -48 ${ombroY - 52} Q 0 ${ombroY + 44} 48 ${ombroY - 52}`, fill: v.pele, stroke: TRACO, strokeWidth: FIO })), /* @__PURE__ */ desenha("path", { d: `M -142 ${ombroY + 8} C -120 ${ombroY - 34} -62 ${ombroY - 40} -44 ${ombroY - 44} M 44 ${ombroY - 44} C 62 ${ombroY - 40} 120 ${ombroY - 34} 142 ${ombroY + 8} M -142 ${ombroY + 8} L -150 60 M 142 ${ombroY + 8} L 150 60`, fill: "none", stroke: TRACO, strokeWidth: FIO, strokeLinecap: "round" }), /* @__PURE__ */ desenha("g", { transform: `translate(0 ${ombroY - 104 + sobeCabeca}) rotate(${giro * lado})` }, /* @__PURE__ */ desenha("g", { fill: v.pele, stroke: TRACO, strokeWidth: FIO }, /* @__PURE__ */ desenha("ellipse", { cx: -forma.larg + 2, cy: -44, rx: 22, ry: 31 })), /* @__PURE__ */ desenha("path", { d: `M ${-forma.larg - 4} -56 Q ${-forma.larg + 10} -46 ${-forma.larg} -32`, fill: "none", stroke: TRACO, strokeOpacity: 0.6, strokeWidth: 6, strokeLinecap: "round" }), /* @__PURE__ */ desenha("path", { d: forma.d, fill: v.pele, stroke: TRACO, strokeWidth: FIO }), /* @__PURE__ */ desenha("g", { clipPath: `url(#${id}-c)` }, /* @__PURE__ */ desenha("path", { d: "M -150 -230 L -74 -230 C -104 -120 -98 20 -22 120 L -150 120 Z", fill: "rgba(60, 10, 40, 0.16)" }), /* @__PURE__ */ desenha("ellipse", { cx: -44 + gx, cy: 4, rx: 24, ry: 14, fill: "#F0574F", opacity: p.emocao === "sem-graca" ? 0.5 : p.emocao === "feliz" ? 0.3 : 0.14 }), /* @__PURE__ */ desenha("ellipse", { cx: 66 + gx, cy: 4, rx: 22, ry: 14, fill: "#F0574F", opacity: p.emocao === "sem-graca" ? 0.5 : p.emocao === "feliz" ? 0.3 : 0.14 }), v.acessorio === "barba" ? /* @__PURE__ */ desenha("path", { d: "M -150 -30 C -110 -34 -100 -6 -72 2 C -40 -10 60 -12 88 2 C 110 -6 118 -30 150 -30 L 150 140 L -150 140 Z", fill: v.corCabelo, stroke: TRACO, strokeWidth: FIO }) : null), v.acessorio === "barba" ? /* @__PURE__ */ desenha("path", { d: forma.d, fill: "none", stroke: TRACO, strokeWidth: FIO }) : null, olhos.map(([x, rx, ry], i) => {
    const aberto = Math.max(0.05, 1 - palpebra);
    const topo = olhoY - ry + (1 - aberto) * ry * 1.5;
    const fundo = olhoY + ry - rosto.baixo * ry;
    const cid = `${id}-o${i}`;
    return /* @__PURE__ */ desenha("g", { key: i }, palpebra > 0.9 ? /* @__PURE__ */ desenha("path", { d: `M ${x - rx} ${olhoY + 6} Q ${x} ${olhoY + 22} ${x + rx} ${olhoY + 6}`, fill: "none", stroke: TRACO, strokeWidth: FIO, strokeLinecap: "round" }) : /* @__PURE__ */ desenha(Tudo, null, /* @__PURE__ */ desenha("clipPath", { id: cid }, /* @__PURE__ */ desenha("ellipse", { cx: x, cy: olhoY, rx, ry })), /* @__PURE__ */ desenha("ellipse", { cx: x, cy: olhoY, rx, ry, fill: "#FFFDF8" }), /* @__PURE__ */ desenha("g", { clipPath: `url(#${cid})` }, /* @__PURE__ */ desenha("circle", { cx: x + 11, cy: olhoY + 3, r: 17 * rosto.pupila, fill: TRACO }), /* @__PURE__ */ desenha("circle", { cx: x + 17, cy: olhoY - 5, r: 5.5, fill: "#FFFFFF" }), /* @__PURE__ */ desenha("rect", { x: x - rx - 6, y: olhoY - ry - 8, width: rx * 2 + 12, height: Math.max(0, topo - (olhoY - ry) + 8), fill: v.pele }), /* @__PURE__ */ desenha("rect", { x: x - rx - 6, y: fundo, width: rx * 2 + 12, height: ry, fill: v.pele }), palpebra > 0.02 ? /* @__PURE__ */ desenha("line", { x1: x - rx - 6, x2: x + rx + 6, y1: topo, y2: topo, stroke: TRACO, strokeWidth: FIO - 1 }) : null, rosto.baixo > 0.05 ? /* @__PURE__ */ desenha("line", { x1: x - rx - 6, x2: x + rx + 6, y1: fundo, y2: fundo, stroke: TRACO, strokeWidth: FIO - 3 }) : null), /* @__PURE__ */ desenha("ellipse", { cx: x, cy: olhoY, rx, ry, fill: "none", stroke: TRACO, strokeWidth: FIO - 1 })), /* @__PURE__ */ desenha(
      "line",
      {
        x1: x - 31,
        x2: x + 31,
        y1: sobr + (i === 0 ? -rosto.gira : rosto.gira) + (p.emocao === "desconfiado" && i === 1 ? -24 : 0),
        y2: sobr + (i === 0 ? rosto.gira : -rosto.gira) + (p.emocao === "desconfiado" && i === 1 ? -28 : 0),
        stroke: v.cabelo === "careca" ? "#6E6862" : v.corCabelo,
        strokeWidth: 15,
        strokeLinecap: "round"
      }
    ));
  }), /* @__PURE__ */ desenha("path", { d: `M ${8 + gx} ${olhoY + 22} C ${34 + gx} ${olhoY + 30} ${40 + gx} ${olhoY + 52} ${20 + gx} ${olhoY + 57} C ${12 + gx} ${olhoY + 59} ${4 + gx} ${olhoY + 57} ${-2 + gx} ${olhoY + 52}`, fill: v.pele, stroke: TRACO, strokeWidth: FIO - 1, strokeLinecap: "round" }), /* @__PURE__ */ desenha(Boca, { forma: p.falando ? p.boca : 0, canto: rosto.canto, x: 6 + gx, y: forma.boca }), v.acessorio === "bigode" ? /* @__PURE__ */ desenha("path", { d: `M ${6 + gx} ${forma.boca - 24} C ${-14 + gx} ${forma.boca - 36} ${-48 + gx} ${forma.boca - 30} ${-58 + gx} ${forma.boca - 2} C ${-36 + gx} ${forma.boca - 12} ${-16 + gx} ${forma.boca - 6} ${6 + gx} ${forma.boca - 10} C ${28 + gx} ${forma.boca - 6} ${48 + gx} ${forma.boca - 12} ${70 + gx} ${forma.boca - 2} C ${60 + gx} ${forma.boca - 30} ${26 + gx} ${forma.boca - 36} ${6 + gx} ${forma.boca - 24} Z`, fill: v.corCabelo, stroke: TRACO, strokeWidth: FIO - 3, strokeLinejoin: "round" }) : null, /* @__PURE__ */ desenha(CabeloFrente, { tipo: v.cabelo, cor: v.corCabelo, topo: forma.topo, larg: forma.larg }), v.acessorio === "oculos" ? /* @__PURE__ */ desenha("g", { fill: "rgba(255,255,255,0.1)", stroke: "#FFC857", strokeWidth: 9 }, olhos.map(([x, rx, ry], i) => /* @__PURE__ */ desenha("rect", { key: i, x: x - rx - 7, y: olhoY - ry - 5, width: rx * 2 + 14, height: ry * 2 + 10, rx: 24 })), /* @__PURE__ */ desenha("path", { d: `M ${olhos[0][0] - 40} ${olhoY - 10} L ${-forma.larg + 4} ${olhoY - 2}`, fill: "none", strokeLinecap: "round" })) : null, v.acessorio === "brinco" ? /* @__PURE__ */ desenha("circle", { cx: -forma.larg, cy: -2, r: 11, fill: "#FFC857", stroke: TRACO, strokeWidth: 6 }) : null, v.acessorio === "bone" ? /* @__PURE__ */ desenha("g", { fill: v.roupa, stroke: TRACO, strokeWidth: FIO, strokeLinejoin: "round" }, /* @__PURE__ */ desenha("path", { d: `M ${-forma.larg - 4} ${forma.topo + 78} C ${-forma.larg} ${forma.topo - 30} ${forma.larg} ${forma.topo - 30} ${forma.larg + 4} ${forma.topo + 78} Z` }), /* @__PURE__ */ desenha("path", { d: `M 10 ${forma.topo + 78} C 70 ${forma.topo + 52} 160 ${forma.topo + 62} 182 ${forma.topo + 86} C 130 ${forma.topo + 96} 60 ${forma.topo + 96} 10 ${forma.topo + 78} Z` })) : null), p.gesto === "cruza-bracos" ? /* @__PURE__ */ desenha(Braco, { ombro: { x: -128, y: ombroY + 22 }, mao: mEsq, fora: -1, roupa: v.roupa, pele: v.pele, forma: "punho", giro: 0 }) : null, /* @__PURE__ */ desenha(Braco, { ombro: { x: 128, y: ombroY + 22 }, mao: mDir, fora: 1, roupa: v.roupa, pele: v.pele, forma: t > 0.5 ? pose.maoDir ?? "punho" : "punho", giro: p.gesto === "mao-na-cabeca" ? -30 : 0 }));
}
return { Pessoa2D };
})();
const { FundoConversa, FrenteConversa } = (() => {
const TRACO = "#17131F";
const t = { stroke: TRACO, strokeWidth: 8, strokeLinejoin: "round", strokeLinecap: "round" };
function Lua({ x, y, r }) {
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("circle", { cx: x, cy: y, r: r * 2.1, fill: "#FFF3C9", opacity: 0.1 }), /* @__PURE__ */ desenha("circle", { cx: x, cy: y, r: r * 1.45, fill: "#FFF3C9", opacity: 0.14 }), /* @__PURE__ */ desenha("circle", { cx: x, cy: y, r, fill: "#FFF1C4" }), /* @__PURE__ */ desenha("g", { fill: "#E9D6A0" }, /* @__PURE__ */ desenha("circle", { cx: x - r * 0.35, cy: y - r * 0.2, r: r * 0.2 }), /* @__PURE__ */ desenha("circle", { cx: x + r * 0.3, cy: y + r * 0.32, r: r * 0.26 }), /* @__PURE__ */ desenha("circle", { cx: x + r * 0.24, cy: y - r * 0.46, r: r * 0.11 })));
}
function Janela({ x, y, l, a, lua }) {
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x, y, width: l, height: a, rx: 10, fill: "#1B2A55", ...t }), /* @__PURE__ */ desenha("g", { fill: "#DCE6FF", opacity: 0.8 }, [0.14, 0.33, 0.62, 0.85, 0.5].map((f, i) => /* @__PURE__ */ desenha("circle", { key: i, cx: x + l * f, cy: y + a * [0.2, 0.46, 0.14, 0.4, 0.62][i], r: 4 }))), lua ? /* @__PURE__ */ desenha(Lua, { x: x + l * lua[0], y: y + a * lua[1], r: lua[2] }) : null, /* @__PURE__ */ desenha("path", { d: `M ${x} ${y + a} L ${x} ${y + a * 0.8} L ${x + l * 0.2} ${y + a * 0.8} L ${x + l * 0.2} ${y + a * 0.7} L ${x + l * 0.42} ${y + a * 0.7} L ${x + l * 0.42} ${y + a * 0.84} L ${x + l * 0.7} ${y + a * 0.84} L ${x + l * 0.7} ${y + a * 0.74} L ${x + l} ${y + a * 0.74} L ${x + l} ${y + a} Z`, fill: "#111A38" }), /* @__PURE__ */ desenha("path", { d: `M ${x + l / 2} ${y} V ${y + a} M ${x} ${y + a * 0.5} H ${x + l}`, stroke: "#F2E3C6", strokeWidth: 16 }), /* @__PURE__ */ desenha("rect", { x, y, width: l, height: a, rx: 10, fill: "none", stroke: "#F2E3C6", strokeWidth: 22 }), /* @__PURE__ */ desenha("rect", { x: x - 14, y: y - 14, width: l + 28, height: a + 28, rx: 14, fill: "none", ...t }), /* @__PURE__ */ desenha("rect", { x: x - 40, y: y + a + 10, width: l + 80, height: 34, rx: 8, fill: "#F2E3C6", ...t }));
}
const Planta = ({ x, y, e = 1 }) => /* @__PURE__ */ desenha("g", { transform: `translate(${x} ${y}) scale(${e})` }, /* @__PURE__ */ desenha("g", { fill: "#3E8E6B", ...t }, /* @__PURE__ */ desenha("path", { d: "M 0 0 C -90 -60 -120 -170 -70 -230 C -30 -170 0 -90 0 0 Z" }), /* @__PURE__ */ desenha("path", { d: "M 0 0 C 90 -50 140 -130 110 -210 C 50 -170 10 -90 0 0 Z" }), /* @__PURE__ */ desenha("path", { d: "M 0 0 C -30 -110 -10 -240 30 -290 C 60 -200 40 -90 0 0 Z", fill: "#57AD84" })), /* @__PURE__ */ desenha("path", { d: "M -62 0 H 62 L 46 110 H -46 Z", fill: "#D9794A", ...t }));
const Quadro = ({ x, y, l, a, cor, children }) => /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x, y, width: l, height: a, rx: 6, fill: cor, ...t }), /* @__PURE__ */ desenha("rect", { x: x + 16, y: y + 16, width: l - 32, height: a - 32, fill: "#FFF7E6", opacity: 0.92 }), children);
function Sala() {
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x: -1400, y: -1400, width: 2800, height: 2800, fill: "#5B4B8A" }), /* @__PURE__ */ desenha("g", { stroke: "#53437F", strokeWidth: 26 }, Array.from({ length: 22 }, (_, i) => /* @__PURE__ */ desenha("path", { key: i, d: `M ${-1350 + i * 130} -1400 V 420` }))), /* @__PURE__ */ desenha(Janela, { x: 60, y: -640, l: 430, a: 470, lua: [0.28, 0.27, 52] }), /* @__PURE__ */ desenha("path", { d: "M -10 -720 H 560 M 6 -716 C 30 -500 -6 -300 20 -60 L 74 -60 C 90 -300 70 -520 100 -716 Z M 544 -716 C 520 -500 556 -300 530 -60 L 476 -60 C 460 -300 480 -520 450 -716 Z", fill: "#E4A94F", ...t }), /* @__PURE__ */ desenha(Quadro, { x: -470, y: -560, l: 200, a: 250, cor: "#D9794A" }, /* @__PURE__ */ desenha("path", { d: "M -446 -340 L -390 -430 L -350 -380 L -322 -420 L -294 -340 Z", fill: "#3E8E6B" }), /* @__PURE__ */ desenha("circle", { cx: -330, cy: -490, r: 20, fill: "#E4A94F" })), /* @__PURE__ */ desenha(Quadro, { x: -236, y: -470, l: 150, a: 150, cor: "#2A9D8F" }, /* @__PURE__ */ desenha("path", { d: "M -200 -360 C -190 -420 -130 -420 -122 -360 Z", fill: "#E4572E" })), /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("path", { d: "M -560 400 L -560 -190", stroke: TRACO, strokeWidth: 22 }), /* @__PURE__ */ desenha("path", { d: "M -660 -180 L -610 -350 H -510 L -460 -180 Z", fill: "#FFD98A", ...t }), /* @__PURE__ */ desenha("ellipse", { cx: -560, cy: -150, rx: 230, ry: 120, fill: "#FFD98A", opacity: 0.16 })), /* @__PURE__ */ desenha("rect", { x: -1400, y: 330, width: 2800, height: 1100, fill: "#40335F" }), /* @__PURE__ */ desenha("path", { d: "M -1400 330 H 1400", ...t }), /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("path", { d: "M -430 420 C -450 60 -430 10 -350 10 H 350 C 430 10 450 60 430 420 Z", fill: "#C4503C", ...t }), /* @__PURE__ */ desenha("path", { d: "M 0 20 V 400", ...t, opacity: 0.5 })));
}
function Cozinha() {
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x: -1400, y: -1400, width: 2800, height: 2800, fill: "#2F7F86" }), /* @__PURE__ */ desenha("g", { fill: "#F4E8CF", opacity: 0.94 }, Array.from({ length: 24 }, (_, i) => Array.from({ length: 4 }, (_2, j) => /* @__PURE__ */ desenha("rect", { key: `${i}-${j}`, x: -1400 + i * 120 + 5, y: -130 + j * 110 + 5, width: 110, height: 100, rx: 6, opacity: (i * 7 + j * 3) % 5 === 0 ? 0.72 : 1 })))), /* @__PURE__ */ desenha("g", { fill: "#E8A24A", ...t }, /* @__PURE__ */ desenha("rect", { x: -760, y: -760, width: 250, height: 430, rx: 10 }), /* @__PURE__ */ desenha("rect", { x: -500, y: -760, width: 250, height: 430, rx: 10 }), /* @__PURE__ */ desenha("rect", { x: 470, y: -760, width: 250, height: 430, rx: 10 }), /* @__PURE__ */ desenha("rect", { x: 730, y: -760, width: 250, height: 430, rx: 10 })), /* @__PURE__ */ desenha("g", { stroke: TRACO, strokeWidth: 14, strokeLinecap: "round" }, /* @__PURE__ */ desenha("path", { d: "M -540 -420 V -370 M -470 -420 V -370 M 510 -420 V -370" })), /* @__PURE__ */ desenha(Janela, { x: -170, y: -700, l: 420, a: 400, lua: [0.73, 0.26, 46] }), /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("path", { d: "M -560 -60 H -260", stroke: TRACO, strokeWidth: 14 }), /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("path", { d: "M -530 -56 V 20" }), /* @__PURE__ */ desenha("circle", { cx: -530, cy: 70, r: 46, fill: "#4A4458" }), /* @__PURE__ */ desenha("path", { d: "M -430 -56 V 10" }), /* @__PURE__ */ desenha("rect", { x: -462, y: 14, width: 64, height: 104, rx: 26, fill: "#D95B43" }), /* @__PURE__ */ desenha("path", { d: "M -330 -56 V 20" }), /* @__PURE__ */ desenha("circle", { cx: -330, cy: 62, r: 38, fill: "#B9BECF" }))), /* @__PURE__ */ desenha("rect", { x: -1400, y: 300, width: 2800, height: 1100, fill: "#D9794A", ...t }), /* @__PURE__ */ desenha("rect", { x: -1400, y: 262, width: 2800, height: 50, fill: "#F4E8CF", ...t }), /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("rect", { x: 400, y: 60, width: 190, height: 200, rx: 20, fill: "#E9EDF5" }), /* @__PURE__ */ desenha("path", { d: "M 425 110 H 565" }), /* @__PURE__ */ desenha("path", { d: "M 590 110 C 650 110 650 200 590 200", fill: "none" })), /* @__PURE__ */ desenha(Planta, { x: -620, y: 170, e: 0.7 }));
}
function Rua() {
  const predio = (x, l, y, cor, n) => /* @__PURE__ */ desenha("g", { key: x }, /* @__PURE__ */ desenha("rect", { x, y, width: l, height: 900, fill: cor, ...t }), Array.from({ length: 8 }, (_, r) => Array.from({ length: Math.floor((l - 40) / 74) }, (_2, c) => /* @__PURE__ */ desenha("rect", { key: `${r}-${c}`, x: x + 32 + c * 74, y: y + 46 + r * 96, width: 40, height: 56, rx: 4, fill: (r * 5 + c * 3 + n) % 4 === 0 ? "#FFD98A" : "#1D2448" }))));
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x: -1400, y: -1400, width: 2800, height: 2800, fill: "#233063" }), /* @__PURE__ */ desenha("rect", { x: -1400, y: -500, width: 2800, height: 900, fill: "#3D3F7D", opacity: 0.6 }), /* @__PURE__ */ desenha("g", { fill: "#DCE6FF" }, Array.from({ length: 40 }, (_, i) => /* @__PURE__ */ desenha("circle", { key: i, cx: -1100 + i * 373 % 2200, cy: -1100 + i * 197 % 760, r: 2 + i % 3 }))), /* @__PURE__ */ desenha(Lua, { x: 250, y: -610, r: 92 }), predio(-1e3, 300, -360, "#343A72", 1), predio(-700, 260, -520, "#2B3164", 2), predio(-110, 250, -250, "#343A72", 0), predio(480, 330, -430, "#2B3164", 3), predio(810, 300, -300, "#343A72", 2), /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x: -480, y: -170, width: 420, height: 560, fill: "#B5533C", ...t }), /* @__PURE__ */ desenha("path", { d: "M -520 -170 H -20 L -50 -50 H -490 Z", fill: "#F4E8CF", ...t }), /* @__PURE__ */ desenha("path", { d: "M -424 -170 L -404 -50 M -328 -170 L -318 -50 M -232 -170 L -232 -50 M -136 -170 L -146 -50", ...t }), /* @__PURE__ */ desenha("rect", { x: -430, y: 0, width: 180, height: 230, rx: 8, fill: "#FFD98A", ...t }), /* @__PURE__ */ desenha("rect", { x: -210, y: -10, width: 120, height: 400, rx: 8, fill: "#5A2B2B", ...t })), /* @__PURE__ */ desenha("rect", { x: -1400, y: 330, width: 2800, height: 1100, fill: "#4B4A63" }), /* @__PURE__ */ desenha("path", { d: "M -1400 330 H 1400", ...t }), /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("path", { d: "M 400 420 V -330 C 400 -400 330 -410 290 -400", fill: "none", stroke: TRACO, strokeWidth: 24, strokeLinecap: "round" }), /* @__PURE__ */ desenha("path", { d: "M 240 -400 H 340 L 320 -350 H 260 Z", fill: "#FFE7A8", ...t }), /* @__PURE__ */ desenha("path", { d: "M 262 -346 L 120 340 H 470 L 318 -346 Z", fill: "#FFE7A8", opacity: 0.12 })));
}
function Escritorio() {
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x: -1400, y: -1400, width: 2800, height: 2800, fill: "#3F6C8F" }), /* @__PURE__ */ desenha("rect", { x: -1400, y: 40, width: 2800, height: 300, fill: "#365E7E" }), /* @__PURE__ */ desenha(Janela, { x: -420, y: -690, l: 560, a: 440, lua: [0.77, 0.27, 50] }), /* @__PURE__ */ desenha("g", { stroke: "#DDE6EE", strokeWidth: 12, opacity: 0.75 }, Array.from({ length: 5 }, (_, i) => /* @__PURE__ */ desenha("path", { key: i, d: `M -410 ${-676 + i * 26} H 130` }))), /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("rect", { x: 270, y: -560, width: 330, height: 560, fill: "#8C5A3C" }), [-380, -200].map((y) => /* @__PURE__ */ desenha("path", { key: y, d: `M 270 ${y} H 600` })), [[290, -520, 40, 140, "#E4572E"], [334, -500, 34, 120, "#F4E8CF"], [372, -530, 44, 150, "#2A9D8F"], [470, -490, 110, 110, "#E8A24A"], [292, -340, 36, 140, "#5B5EA6"], [332, -320, 42, 120, "#E8A24A"], [460, -330, 40, 130, "#E4572E"], [504, -310, 38, 110, "#F4E8CF"], [300, -140, 120, 130, "#F4E8CF"]].map(([x, y, l, a, c], i) => /* @__PURE__ */ desenha("rect", { key: i, x, y, width: l, height: a, fill: c }))), /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("circle", { cx: -580, cy: -500, r: 82, fill: "#FFF7E6" }), /* @__PURE__ */ desenha("path", { d: "M -580 -500 V -556 M -580 -500 L -540 -480" })), /* @__PURE__ */ desenha("rect", { x: -1400, y: 330, width: 2800, height: 1100, fill: "#2B3F57" }), /* @__PURE__ */ desenha("path", { d: "M -1400 330 H 1400", ...t }), /* @__PURE__ */ desenha(Planta, { x: -590, y: 230, e: 1.15 }), /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("path", { d: "M -230 400 C -240 130 -210 90 -130 90 H 130 C 210 90 240 130 230 400 Z", fill: "#2B2B40" })));
}
function Loja() {
  const cores = ["#E4572E", "#F4E8CF", "#2A9D8F", "#E8A24A", "#5B5EA6", "#C94B6A"];
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x: -1400, y: -1400, width: 2800, height: 2800, fill: "#C9793E" }), /* @__PURE__ */ desenha("g", { fill: "#8C4A2F", ...t }, [-470, -230, 10, 250].map((y) => /* @__PURE__ */ desenha("rect", { key: y, x: -1400, y, width: 2800, height: 32 }))), [-470, -230, 10, 250].map((y, r) => Array.from({ length: 24 }, (_, i) => {
    const x = -1150 + i * 98, h = 96 + (i * 31 + r * 17) % 60, c = cores[(i * 5 + r * 2) % 6];
    if ((i + r * 3) % 11 === 0) return null;
    return (i + r) % 3 === 0 ? /* @__PURE__ */ desenha("g", { key: `${r}-${i}`, ...t }, /* @__PURE__ */ desenha("path", { d: `M ${x + 26} ${y} V ${y - h + 30} C ${x + 26} ${y - h} ${x + 62} ${y - h} ${x + 62} ${y - h + 30} V ${y} Z`, fill: c }), /* @__PURE__ */ desenha("rect", { x: x + 32, y: y - h - 14, width: 24, height: 22, fill: "#F4E8CF" })) : /* @__PURE__ */ desenha("g", { key: `${r}-${i}`, ...t }, /* @__PURE__ */ desenha("rect", { x: x + 6, y: y - h, width: 76, height: h, rx: 6, fill: c }), /* @__PURE__ */ desenha("rect", { x: x + 6, y: y - h * 0.62, width: 76, height: h * 0.3, fill: "#FFF7E6" }));
  })), /* @__PURE__ */ desenha(Janela, { x: -90, y: -800, l: 330, a: 210, lua: [0.74, 0.36, 36] }), /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("path", { d: "M -330 -1400 V -700", stroke: TRACO, strokeWidth: 10 }), /* @__PURE__ */ desenha("path", { d: "M -420 -640 C -420 -720 -240 -720 -240 -640 Z", fill: "#3E8E6B", ...t }), /* @__PURE__ */ desenha("path", { d: "M -410 -636 L -560 300 H -100 L -250 -636 Z", fill: "#FFE7A8", opacity: 0.13 })));
}
const FUNDOS = { sala: Sala, cozinha: Cozinha, rua: Rua, escritorio: Escritorio, loja: Loja };
function FundoConversa({ nome }) {
  const F = FUNDOS[nome] ?? Sala;
  return /* @__PURE__ */ desenha(F, null);
}
function FrenteConversa({ nome }) {
  const cor = { sala: ["#A8643C", "#7E4526"], cozinha: ["#F4E8CF", "#D9794A"], rua: ["#6C6A88", "#4B4A63"], escritorio: ["#C98B52", "#8C5A3C"], loja: ["#F0C277", "#A4512F"] };
  const [tampo, corpo] = cor[nome] ?? cor.sala;
  return /* @__PURE__ */ desenha("g", null, /* @__PURE__ */ desenha("rect", { x: -1400, y: 40, width: 2800, height: 1500, fill: corpo }), /* @__PURE__ */ desenha("g", { stroke: TRACO, strokeOpacity: 0.28, strokeWidth: 7 }, [-900, -600, -300, 0, 300, 600, 900].map((x) => /* @__PURE__ */ desenha("path", { key: x, d: `M ${x} 62 V 1500` }))), /* @__PURE__ */ desenha("rect", { x: -1400, y: -14, width: 2800, height: 62, fill: tampo, ...t }), /* @__PURE__ */ desenha("rect", { x: -1400, y: 48, width: 2800, height: 22, fill: "#000", opacity: 0.2 }), nome === "cozinha" ? /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("path", { d: "M -70 -14 C -70 -92 70 -92 70 -14 Z", fill: "#5B5EA6" }), /* @__PURE__ */ desenha("circle", { cx: -24, cy: -82, r: 30, fill: "#E4572E" }), /* @__PURE__ */ desenha("circle", { cx: 26, cy: -86, r: 30, fill: "#E8A24A" })) : null, nome === "escritorio" ? /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("path", { d: "M -110 -14 L -92 -120 H 92 L 110 -14 Z", fill: "#B9BECF" }), /* @__PURE__ */ desenha("circle", { cx: 0, cy: -68, r: 12, fill: "#FFF7E6" })) : null, nome === "loja" ? /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("path", { d: "M -80 -14 V -80 H 80 V -14 Z", fill: "#3E8E6B" }), /* @__PURE__ */ desenha("path", { d: "M -56 -80 L -44 -134 H 44 L 56 -80 Z", fill: "#2B2B40" }), /* @__PURE__ */ desenha("path", { d: "M -40 -48 H 40" })) : null, nome === "sala" ? /* @__PURE__ */ desenha("g", { ...t }, /* @__PURE__ */ desenha("path", { d: "M -42 -14 V -74 H 34 V -14 Z", fill: "#F4E8CF" }), /* @__PURE__ */ desenha("path", { d: "M 34 -62 C 72 -62 72 -26 34 -26", fill: "none" })) : null);
}
return { FundoConversa, FrenteConversa };
})();

/** Uma pessoa parada, olhando para quem assiste escolher. */
export const pessoa = (ficha, mais = {}) => desenha('svg', { viewBox: '-230 -720 460 620', 'aria-hidden': 'true' }, Pessoa2D({ lado: 1, frame: 20, entrou: 99, sai: 99, falando: false, boca: 0, energia: 0, emocao: 'feliz', gesto: 'parado', ficha, ...mais }));
export const cenario = (nome) => desenha('svg', { viewBox: '-760 -900 1520 1080', 'aria-hidden': 'true' }, desenha('g', { transform: 'translate(0 -330)' }, FundoConversa({ nome })), FrenteConversa({ nome }));
