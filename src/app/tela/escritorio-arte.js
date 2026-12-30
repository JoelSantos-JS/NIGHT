// Arte em pixels da base. Os desenhos usam as mesmas coordenadas dos pés na grade.
const tinta = '#100f27', prata = '#a4bde1', creme = '#fff5bb', ouro = '#ffa452';
function tela(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function pincel(canvas) {
  const c = canvas.getContext('2d');
  function r(x, y, w, h, cor) { c.fillStyle = cor; c.fillRect(x, y, w, h); }
  function oval(x, y, a, b, cor) {
    for (let j = -b; j <= b; j++) {
      const dx = Math.round(a * Math.sqrt(1 - j * j / ((b + .35) ** 2)));
      r(x - dx, y + j, 2 * dx + 1, 1, cor);
    }
  }
  function luz(x, y, raio, cor) {
    const g = c.createRadialGradient(x, y, 0, x, y, raio);
    g.addColorStop(0, cor); g.addColorStop(1, cor.slice(0, 7) + '00');
    r(x - raio, y - raio, raio * 2, raio * 2, g);
  }
  function caixa(x, y, w, h, cor, topo, base) {
    r(x, y + 1, w, h - 2, tinta); r(x + 1, y, w - 2, h, tinta);
    r(x + 1, y + 1, w - 2, h - 2, cor);
    r(x + 2, y + 1, w - 4, 1, topo); r(x + 1, y + h - 3, w - 2, 2, base);
  }
  function sprite(x, y, linhas, cores) {
    linhas.forEach((linha, j) => {
      for (let i = 0; i < linha.length; i++) if (cores[linha[i]]) r(x + i, y + j, 1, 1, cores[linha[i]]);
    });
  }
  return { c, r, oval, luz, caixa, sprite };
}

function terra(r, cx, horizonte, giro) {
  for (let j = -25; j <= 25; j++) for (let i = -25; i <= 25; i++) {
    const d = i * i + j * j;
    if (d > 625 || 36 + j >= horizonte[cx + i]) continue;
    const z = Math.sqrt(625 - d);
    const sol = z * .65 - i * .75 - j * .45;
    const esfera = Math.atan2(i, z) * 22 + giro;
    const onda = Math.sin(esfera / 4 + j / 7) + Math.cos(j / 3 - esfera / 7) + Math.sin(esfera / 2 + j * .6) * .55;
    const nuvem = Math.sin(j * 1.6 + i * .34 + z * .54 + onda + giro * .3) + Math.cos(i * .19 - j * .52 + giro * .18);
    const faixa = sol < 0 ? 0 : sol < 6 ? 1 : sol < 17 ? 2 : 3;
    const tons = nuvem > 1.19 || Math.abs(j) > 22 ? ['#38478e', '#678fdb', '#bce5ff', '#f0ffff']
      : onda > .57 ? ['#16365e', '#237085', '#3dc1b2', '#88e8bd'] : ['#121f60', '#1f48a0', '#237ce2', '#42bbfc'];
    r(cx + i, 36 + j, 1, 1, d > 565 && sol > 0 ? '#bcfcff' : tons[faixa]);
  }
}

function paisagem(p, w, sorte) {
  const { r, oval, luz, caixa } = p;
  r(0, 0, w, 96, '#040619');
  for (let i = 0; i < 6; i++) luz(sorte(w), 32 + sorte(28), 72, '#4035aa30');
  for (let i = 0; i < w * .65; i++) {
    const x = sorte(w), y = sorte(65);
    if (i % 17 === 0) {
      r(x - 2, y, 5, 1, '#8786ef'); r(x, y - 2, 1, 5, '#7ec8ff'); luz(x, y, 6, '#628cff88');
    }
    r(x, y, 1, 1, i % 3 ? '#8b9bdf' : '#fff7de');
  }
  const cx = w === 224 ? 70 : Math.round(w * .315), horizonte = [];
  luz(cx, 36, 54, '#3193ff92');
  oval(cx, 36, 26, 26, '#3772d7');
  for (let x = 0; x < w; x++) {
    const y = Math.round(58 + 4 * Math.sin(x * .048) + 2 * Math.sin(x * .17) + Math.sin(x * .34)) + sorte(2);
    horizonte.push(y);
    r(x, y, 1, 84 - y, '#424677'); r(x, y, 1, 1, '#afa7ed');
    r(x, y + 1, 1, sorte(5), '#7979b1');
    const perto = Math.round(67 + Math.sin(x * .09) * 3 + Math.sin(x * .031) * 4);
    r(x, perto, 1, 84 - perto, '#7073a3'); r(x, perto, 1, 1, '#abaadc');
  }
  for (let i = 0; i < w; i++) r(sorte(w), 70 + sorte(12), sorte(4) + 1, 1, sorte(2) ? '#515581' : '#9094bf');
  for (const x of [35, 106, w - 77, w - 19]) {
    oval(x, 77, 18, 4, '#adb0d8'); oval(x, 76, 16, 3, '#353858'); oval(x - 3, 77, 12, 2, '#535783');
  }
  const base = Math.round(w * .71);
  for (let i = 0; i < 5; i++) {
    const x = base - 28 + i * 12, y = 62 + sorte(4);
    oval(x, y, 7, 6, '#262d58'); oval(x - 2, y - 2, 5, 4, '#929fda');
    r(x - 7, y - 1, 15, 6, '#252651'); r(x - 5, y, 9, 1, '#ffd07b');
  }
  r(base, 33, 2, 29, '#787aaa'); r(base - 3, 47, 8, 2, '#b2cef5');
  for (let i = 0; i < 14; i++) for (const s of [-1, 1]) r(base + s * (i >> 1), 49 + i, 2, 1, '#454669');
  r(base, 33, 2, 2, '#ff886d'); luz(base, 34, 7, '#ff426499');
  r(0, 0, w, 5, tinta); r(0, 5, w, 1, '#62658d');
  r(0, 82, w, 16, tinta); r(0, 83, w, 3, '#827fab'); r(0, 87, w, 6, '#333554'); r(0, 94, w, 1, '#555983');
  for (let x = 0; x < w; x += 32) {
    caixa(x + 2, 87, 28, 7, '#272a45', '#525277', '#1a1e3b');
    r(x + 8, 89, 16, 1, '#92daff');
  }
  const vigas = w > 300 ? [6, ...[94, 208, 272, 386].map(x => Math.round(w * x / 480)), w - 6] : [6, 130, w - 6];
  for (const x of vigas) {
    caixa(x - 5, 0, 11, 87, '#34375b', '#676e9f', '#252642');
    r(x - 4, 1, 1, 80, '#797daa'); r(x + 1, 0, 2, 82, '#191c37');
    for (let i = 0; i < 12; i++) for (const y of [5 + i, 82 - i]) {
      r(x - 16 + i, y, 32 - 2 * i, 1, '#303052');
      r(x - 16 + i, y, 2, 1, '#656992');
    }
    for (const y of [7, 69]) {
      caixa(x - 6, y, 13, 11, '#46476b', '#888aac', '#252641');
      r(x - 3, y + 4, 7, 2, '#ffbc7b'); luz(x, y + 5, 13, '#ff965340');
    }
  }
  return giro => terra(r, cx, horizonte, giro);
}

function piso(p, planta, sorte) {
  const { r, caixa, luz } = p, { largura: w, altura: h } = planta;
  r(0, 95, w, h - 95, '#1b1833');
  for (let y = 96; y < h; y += 12) for (let x = (y % 24 ? -16 : 0); x < w; x += 32) {
    r(x, y, 31, 11, ['#383456', '#40385b', '#43395b', '#3b3556'][sorte(4)]);
    r(x + 1, y, 29, 1, '#534868'); r(x, y + 10, 31, 1, '#2d2947');
    for (let i = 0; i < 6; i++) r(x + sorte(22), y + 1 + sorte(9), sorte(9) + 1, 1, i % 2 ? '#81749623' : '#1c132632');
    r(x + 2, y + 2, 1, 1, '#221f3f');
  }
  for (let x = 16; x < w; x += 32) luz(x, 94, 44, '#4a89ff40');
  for (let y = 96; y < h; y += 40) for (const x of [0, w - 9]) {
    caixa(x, y, 9, 40, '#3a3a5c', '#767197', '#25263e'); r(x + 3, y + 8, 2, 23, '#212340');
    r(x + 4, y + 9, 1, 19, '#74759d'); r(x + 3, y + 32, 3, 2, ouro);
  }
  r(0, h - 9, w, 9, tinta);
  for (let x = 0; x < w; x += 40) {
    caixa(x, h - 9, 40, 9, '#353351', '#696990', '#1e1e39');
    r(x + 5, h - 6, 2, 2, '#79759b'); r(x + 33, h - 6, 2, 2, '#79759b');
  }
}

function tapete({ r }, x, y, w, h, azul) {
  const cor = azul ? '#305075' : '#793955', borda = azul ? '#609cbd' : '#db886b';
  for (let i = 0; i < w; i += 3) r(x + i, y - 2, 1, h + 4, borda);
  r(x, y, w, h, '#241d40'); r(x + 1, y + 1, w - 2, h - 2, cor);
  r(x + 3, y + 3, w - 6, h - 6, borda); r(x + 4, y + 4, w - 8, h - 8, cor);
  for (let j = 6; j < h - 6; j += 4) for (let i = 6 + j % 8; i < w - 6; i += 8) r(x + i, y + j, 2, 1, '#eddfff17');
  for (const i of [6, w - 7]) for (const j of [6, h - 7]) {
    r(x + i - 2, y + j, 5, 1, borda); r(x + i, y + j - 2, 1, 5, borda);
  }
}

function plantaEmVaso({ sprite, caixa, r }, x, y) {
  const folha = [
    '........gg..........',
    '...gg...glg....ggg..',
    '..glmg..glmg..glmg..',
    '..glmgg.glmg.glmmg..',
    '...glmmggmmgglmmg...',
    '....ggmmggggmmgg....',
    '.gggg.gmgggmg.ggggg.',
    'gllmmgggggmg.glmmmg.',
    'ggmmlmmggggggmmmgg..',
    '..gggmmgggggmggg....',
    '.....gggggggg.......',
  ];
  r(x - 1, y - 24, 2, 15, '#204553');
  sprite(x - 9, y - 31, folha, { g: '#133447', l: '#96e585', m: '#30aa83' });
  sprite(x - 10, y - 23, folha, { g: '#142337', l: '#61d7a3', m: '#228577' });
  caixa(x - 7, y - 11, 14, 12, '#b26660', '#ffc887', '#6b3950');
  caixa(x - 9, y - 13, 18, 5, '#e5916b', '#ffdb96', '#844454');
  r(x - 5, y - 8, 2, 6, '#ffa673');
}

function salas(p, planta, sorte) {
  const { r, oval, caixa, luz } = p, { sala: y, copa, reuniao, estreito } = planta;
  const largura = estreito ? 90 : 146;
  tapete(p, reuniao - largura / 2, y - 18, largura, 62, true);
  tapete(p, copa - largura / 2, y - 17, largura, 61, false);
  if (!estreito && planta.mesas.length <= 1) {
    tapete(p, planta.largura / 2 - 108, 210, 216, 65, true);
    for (let i = -2; i <= 2; i++) {
      const x = planta.largura / 2 + i * 38;
      oval(x, 242, 16, 13, '#1c2a4b'); oval(x, 241, 14, 11, '#ffcc83');
      if (i) {
        for (let j = -11; j <= 11; j++) {
          const raio = Math.round(14 * Math.sqrt(1 - (j / 11.35) ** 2));
          const corte = Math.round(raio * (Math.abs(i) === 2 ? 1.65 : 1));
          r(i > 0 ? x - raio : x + raio - corte + 1, 241 + j, corte, 1, '#1c2a4b');
        }
      }
      else { oval(x - 4, 238, 4, 3, '#e7a36e'); oval(x + 5, 245, 3, 2, '#e7a36e'); }
    }
  }
  for (const m of planta.moveis) {
    const x = m.x + (m.w / 2 | 0) - 4, base = m.y + m.h - 4;
    if (m.tipo === 'mesa') continue;
    oval(x, base - 2, m.w / 2, 5, '#100e285e');
    if (m.tipo === 'planta') plantaEmVaso(p, x, base);
    if (m.tipo === 'estante') {
      caixa(x - 18, base - 35, 38, 36, '#804558', '#ffd283', '#40253b');
      for (let j = 0; j < 2; j++) {
        const linha = base - 20 + j * 14;
        r(x - 15, linha - 11, 32, 12, '#281837');
        for (let i = -14; i < 14; i += 4) {
          const h = 6 + sorte(5);
          r(x + i, linha - h, 3, h, ['#4e8bbb', '#de705f', '#ffc675', '#40ab9f', '#866ecd'][sorte(5)]);
          r(x + i, linha - h + 2, 3, 1, '#ffeabe99');
        }
        r(x - 16, linha + 1, 34, 2, '#cd7958');
      }
      r(x - 17, base - 33, 36, 2, '#d6865e');
    }
    if (m.tipo === 'quadro') {
      for (const i of [-19, 19]) r(x + i, base - 12, 2, 13, tinta);
      caixa(x - 25, base - 29, 51, 27, '#9295b7', '#edf9fa', '#494864');
      r(x - 22, base - 26, 45, 19, '#c9d9da');
      for (let i = 0; i < 4; i++) {
        r(x - 19, base - 23 + 4 * i, 2, 2, i % 2 ? '#e66e59' : '#219c8e');
        r(x - 15, base - 23 + 4 * i, 5 + sorte(8), 1, '#55618c');
        r(x + 4 + i * 4, base - 13 - i * 3, 3, 4 + i * 3, ['#4772b6', '#209e99', '#c65551', '#e6944c'][i]);
      }
      r(x + 12, base - 6, 8, 2, '#bb594b');
    }
    if (m.tipo === 'redonda') {
      for (const i of [-25, 25]) {
        caixa(x + i - 8, y - 19, 16, 23, '#327282', '#74d1c9', '#243153');
        caixa(x + i - 8, y + 9, 16, 19, '#275274', '#88ded4', '#18213e');
      }
      oval(x, y + 21, 29, 10, '#1c1a37');
      caixa(x - 13, y + 9, 27, 19, '#6a3440', '#ed9869', '#3f263e');
      oval(x, y + 7, 30, 16, tinta); oval(x, y + 6, 29, 16, '#904453');
      oval(x, y + 2, 30, 16, tinta); oval(x, y + 2, 29, 15, '#ffbe78');
      oval(x, y + 1, 28, 14, '#c57556'); oval(x, y, 25, 12, '#df915d');
      for (let i = 0; i < 28; i++) r(x - 18 + sorte(32), y - 8 + sorte(16), 2 + sorte(6), 1, '#98445742');
      r(x - 16, y, 10, 6, '#faf0ce'); r(x - 15, y + 1, 7, 1, '#8d88a1'); r(x - 15, y + 3, 5, 1, '#8d88a1');
      // Holograma no centro da mesa.
      oval(x + 4, y, 9, 4, tinta); oval(x + 4, y - 1, 8, 3, '#4dbacc');
      oval(x + 4, y - 1, 6, 2, '#213563'); oval(x + 4, y - 10, 6, 6, '#227bad');
      oval(x + 2, y - 12, 4, 4, '#51e9ff');
      for (let i = -11; i < 12; i++) r(x + 4 + i, y - 9 - Math.floor(i / 3), 1, 1, '#c2ffff');
      luz(x + 4, y - 9, 20, '#43eeff6b');
    }
    if (m.tipo === 'sofa') {
      caixa(x - 33, y - 26, 67, 30, '#aa4955', '#ffac75', '#572638');
      for (const i of [-29, 1]) {
        caixa(x + i, y - 24, 29, 15, '#c35955', '#f88b65', '#91394a');
        caixa(x + i, y - 10, 29, 10, '#ef795b', '#ffb076', '#bb4749');
      }
      for (const i of [-35, 28]) caixa(x + i, y - 15, 9, 18, '#e46551', '#ffb171', '#913447');
      caixa(x + 9, y - 18, 11, 11, '#efab55', '#ffdd85', '#bb6043');
      r(x + 14, y - 14, 2, 2, '#fff3ae');
    }
    if (m.tipo === 'cafe') {
      caixa(x - 12, base - 19, 26, 20, '#8d5361', '#ffb96a', '#4b2947');
      r(x - 10, base - 14, 22, 2, '#69324a'); r(x - 2, base - 10, 6, 2, '#f3aa74');
      caixa(x - 9, base - 43, 20, 25, '#976958', '#ffc99a', '#4d3449');
      r(x - 6, base - 36, 14, 14, '#23182d'); r(x - 5, base - 40, 7, 2, '#7be8ca');
      r(x + 5, base - 40, 2, 2, '#ff995d'); r(x - 1, base - 36, 4, 4, prata);
      r(x - 3, base - 28, 8, 6, '#f4ddd2'); r(x - 2, base - 28, 6, 1, '#692e39');
      luz(x, base - 24, 15, '#ffae5a42');
    }
  }
}

function bancada(p, x, y, lider, sorte) {
  const { r, oval, caixa, sprite } = p;
  if (lider) tapete(p, x - 44, y - 24, 88, 55, false);
  oval(x, y + 16, 39, 6, '#151026a1');
  caixa(x - 12, y - 23, 25, 31, lider ? '#864151' : '#413864', lider ? ouro : '#8585b0', '#2a1d36');
  caixa(x - 9, y - 20, 19, 16, '#30253f', '#4f3d58', '#21192f');
  for (const i of [-33, 19]) {
    caixa(x + i, y + 3, 15, 16, '#814157', '#d68263', '#3c203c');
    r(x + i + 2, y + 12, 11, 1, '#4c2a44'); r(x + i + 5, y + 14, 5, 1, '#f5ae6b');
  }
  const a = lider ? 39 : 36;
  caixa(x - a, y - 8, a * 2 + 1, 20, '#c37353', '#ffcb85', '#6c3648');
  r(x - a + 1, y + 6, 2 * a - 1, 2, '#fcab6c');
  for (let k = 0; k < 26; k++) r(x - a + 2 + sorte(a * 2 - 12), y - 6 + sorte(12), 2 + sorte(8), 1, '#77354842');
  if (lider) {
    caixa(x - 19, y + 7, 39, 10, '#4e2942', '#ffc36f', '#311f37');
    oval(x, y + 11, 4, 3, ouro); oval(x + 1, y + 10, 3, 2, '#39223f');
    for (const i of [-16, 6]) r(x + i, y + 11, 11, 1, '#eda35c');
  }
  r(x - 28, y - 6, 7, 7, tinta); r(x - 30, y, 13, 2, '#3e344c');
  caixa(x - 35, y - 21, 23, 18, '#535274', '#a8a3c6', '#28233b');
  r(x - 33, y - 18, 19, 11, '#181834'); r(x - 32, y - 17, 10, 1, '#2e3057');
  r(x - 10, y - 2, 21, 6, tinta);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) r(x - 9 + i * 3, y - 1 + j * 2, 2, 1, '#b7a0a2');
  // Luminária de latão com braço articulado.
  oval(x + 28, y - 1, 5, 2, '#522641'); r(x + 27, y - 23, 3, 22, '#5e3342');
  r(x + 28, y - 21, 1, 19, '#ffc77a'); r(x + 19, y - 24, 10, 2, ouro);
  sprite(x + 13, y - 25, ['.....###.....','....#yyy#....','...#ylyoo#...','..#ylyyooo#..','.#yyyyooooo#.','#ooooooooooo#','#lllllllllll#','..#lllllll#..'],
    { '#': '#43243c', y: '#b47756', o: '#a05042', l: '#77515a' });
  r(x + 14, y - 3, 6, 6, creme); r(x + 15, y - 3, 4, 1, '#844239'); r(x + 20, y - 2, 2, 3, '#ffdca3');
}

function personagem(bot, pose, direcao, fase, marca, pisca) {
  const quadro = tela(48, 48);
  const { r, oval, sprite, luz } = pincel(quadro);
  const x = 24, y = 43, cor = bot.comanda ? '#dac18e' : bot.cor;
  const sentou = ['digita', 'dorme', 'sofa'].includes(pose);
  const anda = pose === 'anda', dorme = pose === 'dorme';
  const lado = direcao === 'direita' ? 1 : direcao === 'esquerda' ? -1 : 0;
  const passo = anda ? [0, -2, 0, 2][fase] : 0;
  const sobe = anda ? fase % 2 : fase === 1 ? 1 : 0;
  const cabeca = y - 22 + (dorme ? 4 : pose === 'sofa' ? 2 : 0) - sobe;
  if (!sentou) oval(x, y, 10, 3, '#0e0b2599');
  for (const s of [-1, 1]) {
    const b = x + (pose === 'sofa' ? 6 : 4) * s + passo * s;
    r(b - 3, y - 6, 6, 7 - (passo * s > 0 ? 2 : 0), tinta);
    r(b - 2, y - 4, 4, 2, '#8177a1');
  }
  sprite(x - 8, y - 16 - sobe, [
    '...##########...', '..#wwwwwwwwww#..', '.#wwwwwwwwwwss#.', '.#wwooooooooss#.',
    '.#wwooooooooss#.', '..#wwwwwwwwws#..', '..#wswwwwwwws#..', '..#wsww#o#wws#..',
    '..#wsww###wws#..', '..#sswwwwwwss#..', '..#ssssssssss#..', '..############..',
  ], { '#': tinta, w: '#ebdcec', s: '#7c75a2', o: cor });
  if (sentou && pose !== 'sofa') {
    r(x - 9, y - 3, 19, 7, '#743c47'); r(x - 9, y - 2, 19, 5, '#302640');
    for (let i = 0; i < 6; i++) r(x - 8 + i * 3, y, 2, 1, '#d49b91');
  }
  if (bot.comanda) luz(x, cabeca, 21, '#ffe9aecc');
  oval(x, cabeca, 12, 12, tinta);
  oval(x, cabeca, 11, 11, bot.comanda ? creme : cor);
  if (bot.comanda) {
    oval(x + 1, cabeca + 1, 10, 10, '#08091a');
    oval(x + lado * 2, cabeca + 3, 9, 7, '#ffdb95');
    oval(x + lado * 2, cabeca + 2, 9, 7, '#fff5d5');
    r(x - 12, cabeca - 7, 6, 1, '#fff'); r(x - 10, cabeca - 9, 1, 6, '#fff');
  } else {
    oval(x + 2, cabeca + 2, 9, 9, '#27183f69');
    oval(x - 1, cabeca - 2, 9, 9, cor);
    oval(x - 3, cabeca - 4, 6, 5, '#fff4e333');
    r(x - 6, cabeca - 8, 5, 1, '#fff3ce99'); r(x - 8, cabeca - 6, 2, 2, '#fffeef99');
    for (const i of [-1, 1]) {
      const cy = cabeca - 5 + ((marca >> (i + 1)) % 3);
      oval(x + i * 7, cy, 2, 2, '#f5e8ff66'); oval(x + i * 7, cy - 1, 2, 2, '#29184555');
      r(x + i * 9, cy + 3, 1, 2, '#30144066');
    }
    const detalhe = (marca >>> 5) % 4;
    if (detalhe === 3) {
      for (let i = -15; i <= 15; i++) r(x + i, cabeca - 5 + Math.floor(i / 4), 1, 2, '#ffe396');
    } else if (detalhe === 0) {
      r(x - 9, cabeca - 7, 19, 2, '#3e315d'); r(x + 7, cabeca - 8, 3, 4, creme);
      r(x + 8, cabeca - 6, 4, 2, cor); r(x + 11, cabeca - 5, 3, 2, cor);
    } else if (detalhe === 1) {
      sprite(x - 5, cabeca - 16, ['....yy....','...yyyy...','..yyooyy..','.yyooyoyy.','yyyyyyyyyy'], { y: creme, o: ouro });
    } else {
      for (const s of [-1, 1]) {
        r(x + s * 11 - 2, cabeca - 2, 5, 8, tinta); r(x + s * 11 - 1, cabeca - 1, 3, 5, prata);
      }
    }
  }
  if (direcao !== 'cima') {
    const cara = x + lado * 4, olho = tinta;
    const atento = pose === 'digita', chama = pose === 'espera' || pose === 'conversa';
    for (const s of [-1, 1]) {
      const i = cara + s * (lado ? 3 : 4);
      if (dorme || pisca) {
        r(i - 1, cabeca + 3, 3, 1, olho);
        if (dorme) r(i + s * 2, cabeca + 2, 1, 1, olho);
      } else {
        const altura = atento ? 2 : chama ? 5 : 3 + (marca % 2);
        r(i - 1, cabeca + 1, 3, altura, olho);
        r(i - 1, cabeca + 1, 1, 1, '#fff');
        if (atento) { r(i - 2, cabeca - 1, 5, 1, olho); r(i - s * 2, cabeca, 1, 1, olho); }
        if (chama) r(i - 1, cabeca - 2, 3, 1, olho);
      }
      if (!lado && !atento) r(i + s * 2 - 1, cabeca + 5, 3, 1, '#ff918ba8');
    }
    if (chama) {
      oval(cara, cabeca + 6, 2, 2, olho); r(cara, cabeca + 6, 1, 2, '#ff9b85');
    } else if (dorme || atento) r(cara - 1, cabeca + 6, 3, 1, olho);
    else {
      r(cara - 2, cabeca + 5, 1, 2, olho); r(cara + 2, cabeca + 5, 1, 2, olho);
      r(cara - 1, cabeca + 7, 3, 1, olho);
      if (marca & 8) r(cara - 1, cabeca + 6, 3, 1, '#91394a');
    }
  }
  for (const s of [-1, 1]) {
    let i = x + s * 8 - passo * s, j = y - 7 - sobe;
    if (pose === 'digita') { i = x + s * 5; j = y - 2 + s * (fase % 2); }
    if (s === 1 && (pose === 'espera' || pose === 'conversa')) {
      i = x + 14; j -= (pose === 'espera' ? 15 : 6) + fase % 2;
      r(x + 6, y - 11, 10, 6, tinta); r(x + 7, y - 10, 7, 4, '#c4b7d7');
      r(i - 3, j, 5, y - j - 6, tinta); r(i - 2, j, 3, y - j - 7, '#c4b7d7');
    }
    oval(i, j, 3, 3, tinta); oval(i, j - 1, 2, 2, '#f4e7d8');
  }
  if (pose === 'cafe') {
    const j = y - (fase === 1 || fase === 2 ? 16 : 10);
    r(x, j, 10, 8, tinta); r(x + 1, j + 1, 8, 6, creme); r(x + 2, j + 1, 6, 1, '#804630');
    r(x + 3, j - 3, 1, 2, '#ffffffad'); r(x + 5, j - 6, 1, 2, '#ffffffad');
  }
  if (pose === 'espera') {
    luz(x + 14, y - 25, 10, '#ffb0349c'); r(x + 12, y - 35, 5, 11, '#672e3a');
    r(x + 13, y - 34, 3, 6, ouro); r(x + 13, y - 27, 3, 2, creme);
  }
  return quadro;
}

export function montarCena(canvas, planta) {
  const { largura: w, altura: h } = planta;
  canvas.width = w; canvas.height = h;
  let semente = 77;
  const sorte = n => { semente = semente * 16807 % 2147483647; return Math.floor(semente / 2147483647 * n); };
  const fundo = tela(w, h), p = pincel(fundo);
  piso(p, planta, sorte);
  const girar = paisagem(p, w, sorte);
  salas(p, planta, sorte);
  planta.mesas.forEach(({ x, y }, i) => {
    bancada(p, x, y, !i, sorte);
    if (i % 3 === 1) {
      p.r(x + 22, y + 1, 10, 5, '#853847'); p.r(x + 22, y, 10, 4, '#4a768c');
      p.r(x + 23, y + 2, 8, 1, '#a1efea');
    } else if (i % 3 === 2) {
      p.r(x + 22, y - 5, 6, 8, '#94404a'); p.r(x + 22, y - 4, 6, 1, '#ffbf6d');
      p.r(x + 23, y - 10, 1, 5, '#fff3b7'); p.r(x + 25, y - 12, 1, 7, '#c4f6ee');
    }
  });
  for (let y = planta.estreito ? 203 : 195; y < h - 18; y += 96) {
    for (const x of [12, w - 30]) {
      p.r(x, y, 18, 3, '#1c1e3c'); p.r(x + 2, y + 1, 14, 1, '#7fcee8');
      p.luz(x + 9, y + 1, 15, '#6fceff35');
    }
    for (let x = 44; x < w - 40; x += 8) p.r(x, y + 1, 4, 1, '#9484a44d');
  }
  const { c, r, oval, luz, sprite, caixa } = pincel(canvas), quadros = new Map();
  const lampada = tela(68, 68), acesa = pincel(lampada);
  acesa.r(29, 27, 11, 1, creme); acesa.r(30, 28, 9, 1, creme);
  for (let j = 0; j < 20; j++) acesa.r(30 - (j >> 2), 30 + j, 9 + (j >> 2) * 2, 1, '#ffe3861c');
  acesa.luz(34, 34, 33, '#ff994f8a'); acesa.luz(34, 29, 12, '#ffef8799');
  const estrelas = Array.from({ length: 14 }, () => [sorte(w - 30) + 15, sorte(36) + 10]);
  let giro;
  return (atores, t) => {
    if (giro !== Math.floor(t)) { giro = Math.floor(t); girar(giro * .22); }
    c.drawImage(fundo, 0, 0);
    const risco = (t + 42) % 83;
    if (risco < 1.1) {
      const x = Math.round(w * (w > 300 ? .78 : .94) - risco * 48);
      for (let i = 0; i < 14; i++) {
        r(x + i, 15 + Math.round(risco * 24 - i / 2), 1, 1, i ? '#839fff99' : '#e2fbff');
      }
    }
    estrelas.forEach(([x, y], i) => {
      if (Math.sin(t * 1.3 + i * 8) > .8) r(x, y, 1, 1, '#fff');
    });
    for (const a of atores) {
      const { x, y } = a.mesa;
      if (a.pose === 'dorme') luz(x, y - 5, 52, '#070622aa');
      if (a.pose === 'digita' && !a.passos.length) {
        c.drawImage(lampada, x - 15, y - 47);
        r(x - 33, y - 18, 19, 11, '#113764'); r(x - 33, y - 18, 19, 2, '#4aa2ce');
        for (let j = 0; j < 3; j++) r(x - 31, y - 15 + 3 * j, 3 + (j * 7 + Math.floor(t * 3) + x) % 12, 1, j === 1 ? '#ffa2b6' : '#62fdf3');
        luz(x - 23, y - 12, 21, '#37dbff5c');
      }
      for (let j = 0; j < a.frentes; j++) {
        const i = x - 33 + j % 4 * 10, k = y + 9 - Math.floor(j / 4) * 10 + Math.round(Math.sin(t * 3 + j));
        oval(i, k, 5, 5, tinta); oval(i, k, 4, 4, a.bot.comanda ? creme : a.bot.cor);
        oval(i - 1, k - 1, 2, 2, '#ffffff69'); r(i - 2, k, 1, 2, tinta); r(i + 1, k, 1, 2, tinta);
      }
    }
    for (const a of atores.sort((a, b) => a.y - b.y)) {
      const bot = a.bot;
      a.marca ??= [...bot.nome].reduce((n, letra) => (n * 31 + letra.charCodeAt(0)) >>> 0, 0);
      const festa = a.festa > t;
      const pose = festa ? 'festa' : a.passos.length ? 'anda' : a.pose;
      const direcao = festa ? 'baixo' : a.passos.length ? a.direcao : a.alvo.direcao || 'baixo';
      const fase = Math.floor(t * (pose === 'anda' || pose === 'digita' ? 7 : 1.6) + a.marca) % 4;
      const pisca = t > 0 && (t + a.marca % 17) % (3.7 + a.marca % 4) < .15;
      const id = [bot.nome, bot.cor, bot.comanda, pose, direcao, fase, pisca].join();
      if (!quadros.has(id)) quadros.set(id, personagem(bot, pose, direcao, fase, a.marca, pisca));
      const x = Math.round(a.x), y = Math.round(a.y);
      const salto = festa ? Math.round(9 * Math.sin((a.festa - t) * Math.PI / .65)) : 0;
      c.drawImage(quadros.get(id), x - 24, y - 43 - salto);
      if (festa) for (const s of [-1, 1]) {
        const i = x + s * (13 + salto), j = y - 27 - salto + s * 5;
        r(i - 2, j, 5, 1, creme); r(i, j - 2, 1, 5, ouro);
      }
      if (pose === 'dorme') {
        const sobe = Math.floor((t * 3 + a.marca) % 12);
        sprite(x + 9 + (sobe >> 2), y - 34 - sobe, ['wwwww','...w.','..w..','.w...','wwwww'], { w: '#ebdfff' });
      }
      const dupla = a.alvo.dupla;
      if (dupla && !a.passos.length && t % 9 < 3 && (direcao === 'direita') === (t % 9 < 1.5) &&
        atores.some(b => b !== a && b.alvo.dupla === dupla && !b.passos.length)) {
        caixa(x - 8, y - 49, 17, 9, '#f4e7d8', '#fff', '#b4bcdc');
        for (const i of [-4, 0, 4]) r(x + i, y - 45, 2, 2, tinta);
        r(x, y - 41, 2, 3, '#b4bcdc');
      }
    }
  };
}
