import { montarCena } from './escritorio-arte.js';

const chave = ({ x, y }) => x + ',' + y;
const ponto = (x, y) => ({ x, y });
const distancia = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function formato(total, largura, altura) {
  if (largura < 670) return { estreito: true, largura: 224, colunas: 2 };
  // Depois de 14, mantenha a escala e acrescente filas para baixo.
  let melhor;
  for (const colunas of [5, 6, 7]) {
    const filas = Math.max(1, Math.ceil((Math.min(total, 14) - 1) / colunas));
    const h = 208 + filas * 96;
    const w = Math.max(480, colunas * 88 + 32, largura * h / Math.max(1, altura));
    const base = Math.ceil(w / 16) * 16;
    if (!melhor || base < melhor.largura) melhor = { estreito: false, largura: base, colunas };
  }
  melhor.largura = Math.min(800, melhor.largura);
  return melhor;
}

// A grade marca os pés. Cada passo tem oito pixels da arte, em qualquer escala.
export function arranjo(total, estreito = false, largura = estreito ? 224 : 480, colunas = estreito ? 2 : 5) {
  const mesas = [], moveis = [], bloqueados = new Set();
  function movel(tipo, x, y, w, h) {
    moveis.push({ tipo, x, y, w, h });
    for (let i = x; i < x + w; i += 8) for (let j = y; j < y + h; j += 8) bloqueados.add(chave(ponto(i, j)));
  }
  function mesa(x, y) {
    mesas.push({ x, y, visita: ponto(x + 24, y + 32), espera: ponto(x - 16, y + 32) });
    movel('mesa', x - 32, y, 72, 24);
    bloqueados.delete(chave(ponto(x, y)));
  }
  const sala = 144, centro = largura / 2;
  const lider = estreito ? 248 : sala;
  if (total) mesa(centro, lider);
  for (let i = mesas.length, fila = 0; i < total; fila++) {
    const n = Math.min(total - i, colunas);
    const y = lider + (fila + 1) * 96;
    const passo = Math.floor((largura - 128) / (colunas - 1) / 8) * 8;
    for (let j = 0; j < n; j++, i++) mesa(centro + Math.round((j - (n - 1) / 2) * passo / 8) * 8, y);
    if (n < colunas - 1 || (estreito && n === 1)) {
      movel('planta', 16, y, 16, 16);
      movel('planta', largura - 24, y, 16, 16);
    }
  }
  const reuniao = estreito ? 56 : 96, copa = largura - reuniao;
  const altura = Math.max(sala, mesas.at(-1)?.y || 0, estreito ? 0 : 240) + 64;
  movel('redonda', reuniao - 32, sala - 8, 72, 40);
  movel('quadro', reuniao - 24, sala - 40, 56, 16);
  const sofa = copa - 24;
  movel('sofa', sofa - 32, sala - 16, 72, 16);
  movel('cafe', copa + 24, sala - 24, 24, 24);
  if (!estreito) {
    movel('estante', 16, 104, 40, 16);
    movel('estante', copa - 48, 104, 40, 16);
    for (const x of [152, copa - 80, largura - 32]) movel('planta', x, 112, 16, 16);
    for (const x of [16, largura - 32]) movel('planta', x, 168, 16, 16);
    if (total <= 1) {
      for (const x of [16, largura - 56]) movel('estante', x, 248, 40, 16);
      for (const x of [64, 104, largura - 120, largura - 80]) movel('planta', x, 256, 16, 16);
    }
  } else if (total) {
    movel('estante', 16, 216, 40, 16);
    movel('planta', 192, 216, 16, 16);
  }
  const livre = ({ x, y }) => x >= 16 && x <= largura - 16 && y >= 104 && y <= altura - 16 && !bloqueados.has(chave({ x, y }));
  const livres = [];
  function lugar(x, y, pose = 'parado', direcao = 'baixo', dupla) {
    const p = { x, y, pose, direcao, dupla };
    if (livre(p) && livres.every(q => distancia(p, q) >= 32)) livres.push(p);
  }
  lugar(copa + 32, sala + 8, 'cafe');
  lugar(sofa - 16, sala, 'sofa', 'direita', 'sofa');
  lugar(reuniao - 40, sala + 16, 'parado', 'direita', 'reuniao');
  lugar(reuniao + 40, sala + 16, 'parado', 'esquerda', 'reuniao');
  lugar(sofa + 16, sala, 'sofa', 'esquerda', 'sofa');
  lugar(estreito ? 104 : centro - 56, 104, 'janela', 'cima');
  lugar(estreito ? 24 : 16, estreito ? 248 : 120, 'estante', 'direita');
  lugar(largura - 32, estreito ? 248 : 192, 'planta', 'esquerda');
  lugar(reuniao + (estreito ? -32 : 32), 104, 'quadro', estreito ? 'direita' : 'esquerda');
  if (!estreito) {
    lugar(centro + 56, 104, 'janela', 'cima');
    lugar(176, 160, 'planta', 'esquerda');
    lugar(copa - 88, 160, 'planta', 'direita');
    lugar(copa + 16, 104, 'estante', 'esquerda');
    if (largura >= 576) {
      lugar(centro - 88, 176, 'parado', 'direita', 'corredor');
      lugar(centro - 48, 176, 'parado', 'esquerda', 'corredor');
      lugar(centro + 80, 168, 'cafe');
    }
  }
  if (estreito) {
    for (const x of [64, 152]) lugar(x, 216);
    for (const x of [32, 192]) lugar(x, 312);
  } else {
    for (const x of [24, largura - 88]) lugar(x, 200);
    for (const x of [104, largura - 136]) lugar(x, 192);
  }
  for (const mesa of mesas.slice(1)) lugar(mesa.x, mesa.y + 40);
  return { largura, altura, colunas, mesas, moveis, livres, livre, sala, reuniao, copa, estreito };
}

function explorar(livre, inicio, fim) {
  const fila = [inicio], pais = new Map([[chave(inicio), null]]);
  for (const p of fila) {
    if (fim && chave(p) === chave(fim)) break;
    for (const [dx, dy] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) {
      const q = ponto(p.x + dx, p.y + dy);
      if (!pais.has(chave(q)) && livre(q)) { pais.set(chave(q), p); fila.push(q); }
    }
  }
  return pais;
}

function trajeto(pais, inicio, fim) {
  if (!pais.has(chave(fim))) return null;
  const passos = [];
  for (let q = fim; chave(q) !== chave(inicio); q = pais.get(chave(q))) passos.push(ponto(q.x, q.y));
  return passos.reverse();
}

export function caminho(planta, inicio, fim) {
  return trajeto(explorar(planta.livre, inicio, fim), inicio, fim);
}

export function prioridade(a) {
  return a.pose === 'espera' ? 0 : a.pose === 'dorme' ? 3 : a.ativo ? 1 : 2;
}

export function estadoDoTime({ bots, vivos, pedindo = [] }, planta, atores = new Map()) {
  const ajudas = vivos.flatMap(v => v.ajuda ?? v.curso?.ajuda ?? []).filter(a => a.estado === 'trabalhando');
  const ocupados = new Set([...vivos, ...ajudas].map(v => v.bot));
  const ordem = b => b.comanda ? 0 : !planta.estreito ? 1 : ocupados.has(b.nome) || pedindo.includes(b.nome) ? 1 : 2;
  const time = [...bots].sort((a, b) => ordem(a) - ordem(b));
  const estados = time.map((bot, i) => {
    const mesa = planta.mesas[i];
    const trabalhos = vivos.filter(v => v.bot === bot.nome);
    const principal = trabalhos.find(v => !v.frente);
    const frentes = new Set(trabalhos.filter(v => v.frente).map(v => v.frente));
    for (const a of ajudas) if (a.pesquisa && a.de === bot.nome) frentes.add(a.id);
    const recebeu = ajudas.find(a => !a.pesquisa && a.bot === bot.nome);
    const pedido = ajudas.find(a => !a.pesquisa && a.de === bot.nome && a.bot !== bot.nome);
    const destino = pedido && planta.mesas[time.findIndex(b => b.nome === pedido.bot)];
    const vivo = principal || recebeu || trabalhos[0];
    const dados = { bot, mesa, frentes: frentes.size, ativo: !!vivo, desde: vivo?.desde };
    const em = (pose, alvo, acao) => ({ ...dados, pose, alvo, acao });
    if (pedindo.includes(bot.nome)) return em('espera', mesa.espera, 'Precisa do seu sim');
    if (vivo?.ferramenta?.startsWith('Na fila por ')) return em('espera', mesa.espera, vivo.ferramenta);
    if (destino) return em('conversa', destino.visita, 'Pediu ajuda');
    if (principal || recebeu) return { ...em('digita', mesa, 'Trabalhando'), ferramenta: principal?.ferramenta || recebeu?.ferramenta };
    if (bot.pausado || bot.desligado) return em('dorme', mesa, bot.pausado ? 'Pausado' : 'Desligado');
    return em(null, null, frentes.size ? 'Com ajuda' : 'Livre');
  });
  // Preserve o destino de quem já está passeando, inclusive entre dois resumos.
  const fixos = estados.filter(e => e.alvo);
  const vagas = new Set(planta.livres.filter(p => fixos.every(e => cabeAoLado(p, e))));
  for (const e of estados) if (!e.alvo) {
    const antes = atores.get(e.bot.nome)?.alvo;
    if (vagas.delete(antes)) e.alvo = antes;
  }
  for (const e of estados) if (!e.pose) {
    e.alvo ??= vagas.values().next().value;
    vagas.delete(e.alvo);
    e.pose = e.alvo.pose;
  }
  return estados;
}

function cabeAoLado(p, a) {
  const dy = a.alvo.y - p.y;
  return distancia(a.alvo, p) >= 32 && !(a.pose === 'digita' && dy >= 8 && dy <= 56 && Math.abs(p.x - a.alvo.x) < 56);
}

// Reserve também o percurso. Quem passeia contorna a dupla no sofá.
export function passeio(planta, ator, grupo, sorte = Math.random) {
  const ocupados = new Set();
  for (const a of grupo) if (a !== ator) {
    for (const p of [a, ...a.passos]) {
      const x = Math.round(p.x / 8) * 8, y = Math.round(p.y / 8) * 8;
      for (let i = -24; i <= 24; i += 8) for (let j = -24; j <= 24; j += 8) {
        if (i * i + j * j < 32 * 32) ocupados.add(chave(ponto(x + i, y + j)));
      }
    }
  }
  const livre = p => planta.livre(p) && !ocupados.has(chave(p));
  const vagas = planta.livres.filter(p => p !== ator.alvo && livre(p) && grupo.every(a => a === ator || cabeAoLado(p, a)));
  // Uma única busca encontra as vagas alcançáveis mesmo com a sala cheia.
  const pais = explorar(livre, ator);
  const custo = p => distancia(p, ator) + (p.pose === 'parado' && !p.dupla ? 120 : 0);
  const perto = vagas.filter(p => pais.has(chave(p))).sort((a, b) => custo(a) - custo(b));
  const alvo = perto[Math.floor(sorte() * Math.min(4, perto.length))];
  if (!alvo) return;
  return { alvo, pose: alvo.pose, passos: trajeto(pais, ator, alvo) };
}

// Coordenadas na arte. Se faltar espaço até na segunda linha, alterne a preferência.
export function rotulos(planta, grupo, turno = 0) {
  const caixas = grupo.map(a => ({ x: a.x - 14, y: a.y - 39, w: 28, h: 40 }));
  const ordem = grupo.slice(turno).concat(grupo.slice(0, turno));
  const lugares = new Map(grupo.map(a => [a, {}]));
  function tentar(a, tipo, x, y) {
    const { w, h } = a[tipo];
    x = Math.max(2, Math.min(planta.largura - w - 2, x - w / 2));
    if (y + h > planta.altura - 1 || caixas.some(b => x < b.x + b.w + 1 && x + w + 1 > b.x &&
      y < b.y + b.h + 1 && y + h + 1 > b.y)) return false;
    const caixa = { x, y, w, h };
    caixas.push(caixa);
    lugares.get(a)[tipo] = caixa;
    return true;
  }
  for (const a of ordem) if (a.balao) {
    const y = a.y - 46 - a.balao.h;
    for (const dx of [0, a.balao.w / 2 - 6, 6 - a.balao.w / 2]) {
      if (tentar(a, 'balao', a.x + dx, y)) break;
    }
  }
  for (const a of ordem) {
    const sentado = !a.passos.length && ['digita', 'dorme'].includes(a.pose);
    const y = a.y + (sentado ? 19 : 3);
    for (const dx of [0, -12, 12, -24, 24]) if (tentar(a, 'nome', a.x + dx, y)) break;
    if (lugares.get(a).nome || tentar(a, 'nome', a.x, y + a.nome.h + 2)) continue;
    if (!tentar(a, 'nome', a.x, a.y - 41 - a.nome.h)) {
      const lado = a.nome.w / 2 + 16;
      if (!tentar(a, 'nome', a.x - lado, a.y - 14)) tentar(a, 'nome', a.x + lado, a.y - 14);
    }
  }
  return lugares;
}

function acaoCurta(ferramenta, passoCurto) {
  const verbo = passoCurto(ferramenta.split(': ')[0]);
  return ({ lendo: 'Lendo um arquivo', escrevendo: 'Escrevendo', mudando: 'Editando', rodando: 'Executando',
    pesquisando: 'Pesquisando', 'lendo na internet': 'Lendo na internet', 'procurando arquivos': 'Procurando arquivos',
    procurando: 'Procurando', 'organizando os passos': 'Organizando', 'abrindo a habilidade': 'Usando habilidade' })[verbo] || 'Trabalhando';
}

export function transicao(planta, a, estado, tempo) {
  if (a.alvo === estado.alvo && a.pose === estado.pose) return;
  const proximo = a.passos[0];
  const passos = caminho(planta, proximo || a, estado.alvo);
  a.festa = a.pose === 'digita' && !proximo && estado.alvo.pose ? tempo + .65 : 0;
  a.passos = proximo ? [proximo, ...passos] : passos;
  a.volta = tempo + 18;
}

export async function escritorio(v, app, passoCurto, atualizar) {
  const { h, trocar, janela, nomeDe, avatar, duracao, acao, fazer } = await import('./nucleo.js');
  const { traduzir } = await import('./idioma.js');
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const mapa = h('div.esc-mapa', { 'aria-hidden': 'true' }, canvas);
  const moldura = h('div.esc-moldura', mapa);
  const lista = h('div.esc-time');
  const total = h('span.sub');
  const cheia = document.fullscreenEnabled ? acao('b.p', 'Tela cheia', () => moldura.requestFullscreen()) : null;
  const reduzir = matchMedia('(prefers-reduced-motion: reduce)');
  // Sem escolha do dono, vale a preferência do sistema.
  const parado = () => { const e = localStorage.getItem('night-animar'); return e ? e === 'nao' : reduzir.matches; };
  const mover = h('button.b.p', { type: 'button', onclick: () => {
    localStorage.setItem('night-animar', parado() ? 'sim' : 'nao');
    visibilidade();
  } });
  const topo = h('header.esc-topo', h('h1', 'Escritório'), total, mover, cheia);
  trocar(v, topo, moldura,
    h('section.esc-agora', h('h2', 'Agora'), lista));
  const atores = new Map();
  let planta, cena, dados = app.resumo, quadro, ultimo, cartao, saiu = false, visivel = true;
  let tempo = 0, proximoPasseio = 0, medidas, posicoes;

  function relogio() {
    if (!cartao) return;
    const a = atores.get(cartao.nome);
    if (!a) return cartao.fechar();
    cartao.texto.textContent = a.descricao;
    cartao.tempo.textContent = a.desde ? traduzir(`Em atividade há ${duracao(a.desde)}`) : '';
    cartao.parar.hidden = !a.ativo;
  }
  function abrir(nome) {
    const texto = h('strong'), tempo = h('p.sub');
    const parar = acao('b.perigo', 'Parar', async () => {
      const r = await fazer('bot-parar', { bot: nome });
      await atualizar();
      return r;
    });
    const j = janela(nomeDe(nome), fechar => [texto, tempo, h('div.acoes', h('a.b.forte', {
      href: '#/conversa/' + encodeURIComponent('bot:' + nome), onclick: fechar,
    }, 'Conversar'), parar)], { aoFechar: () => { cartao = null; } });
    j.d.classList.add('esc-cartao');
    cartao = { ...j, texto, tempo, parar, nome };
    relogio();
  }

  function sincronizar() {
    const telaCheia = document.fullscreenElement === moldura;
    const altura = telaCheia ? moldura.clientHeight : v.clientHeight - topo.offsetHeight - 4;
    const { estreito, largura, colunas } = formato(dados.bots.length, moldura.clientWidth, altura);
    const novo = !planta || planta.largura !== largura || planta.colunas !== colunas || planta.mesas.length !== dados.bots.length;
    if (novo) {
      planta = arranjo(dados.bots.length, estreito, largura, colunas);
      cena = montarCena(canvas, planta);
      mapa.style.setProperty('--esc-largura', planta.largura);
    }
    mapa.style.maxWidth = telaCheia && !estreito && dados.bots.length <= 14 ? Math.floor(altura * largura / planta.altura) + 'px' : '';
    const estados = estadoDoTime(dados, planta, atores);
    for (const [nome, a] of atores) if (!estados.some(e => e.bot.nome === nome)) {
      a.etiqueta.remove(); a.botao.remove(); atores.delete(nome);
    }
    let ativos = 0;
    let indice = 0;
    for (const e of estados.sort((a, b) => prioridade(a) - prioridade(b))) {
      const nome = e.bot.nome;
      let a = atores.get(nome);
      if (!a) {
        const etiqueta = h('div.esc-rotulo'), botao = h('button', { type: 'button', onclick: () => abrir(nome) });
        mapa.append(etiqueta); lista.append(botao);
        a = { etiqueta, botao, passos: [], volta: tempo + 6 + atores.size * 2 };
        atores.set(nome, a);
      }
      if (lista.children[indice] !== a.botao) lista.insertBefore(a.botao, lista.children[indice]);
      indice++;
      if (novo || !a.alvo || parado()) { a.x = e.alvo.x; a.y = e.alvo.y; a.passos = []; a.festa = 0; }
      else transicao(planta, a, e, tempo);
      Object.assign(a, e);
      if (a.ativo) ativos++;
      const titulo = nomeDe(nome);
      const texto = traduzir(e.ferramenta ? acaoCurta(e.ferramenta, passoCurto) : e.acao);
      const frentes = e.frentes === 1 ? '1 frente' : `${e.frentes} frentes`;
      a.descricao = e.frentes ? texto + ' · ' + traduzir(frentes) : texto;
      const id = [titulo, a.descricao, e.pose, e.bot.cor, e.bot.comanda].join('|');
      if (a.id !== id) {
        a.id = id;
        a.etiqueta.dataset.pose = e.pose;
        trocar(a.etiqueta, h('span', titulo), ['digita', 'conversa', 'espera'].includes(e.pose) ? h('b', [...texto].slice(0, 22).join('')) : null);
        a.botao.dataset.pose = e.pose;
        const luas = e.frentes ? h('span.esc-luas', { title: frentes, 'aria-label': frentes }, e.frentes) : null;
        trocar(a.botao, avatar({ ...e.bot, icone: '' }, 'medio'), h('span', h('strong.uma', titulo), h('small', texto, luas)));
      }
    }
    medidas = true;
    total.textContent = traduzir(`${ativos} de ${estados.length} em atividade`);
    if (!estados.length) trocar(lista, h('p.sub', 'O time ainda está vazio. Peça ao Dr. Lune para montar.'));
    else lista.querySelector('p')?.remove();
    relogio();
    if (!document.hidden && visivel && (parado() || novo || !quadro)) pintar(0);
  }
  function pintar(dt) {
    tempo += dt;
    const grupo = [...atores.values()];
    if (dt && tempo > proximoPasseio) {
      const a = grupo.filter(a => a.alvo.pose && !a.passos.length && tempo > a.volta).sort((a, b) => a.volta - b.volta)[0];
      if (a) {
        const plano = passeio(planta, a, grupo);
        if (plano) Object.assign(a, plano);
        a.volta = tempo + 22 + Math.random() * 20;
        proximoPasseio = tempo + (plano ? 4 : 1);
      }
    }
    for (const a of grupo) {
      const p = a.passos[0];
      if (p && tempo >= a.festa) {
        const passo = dt * (a.alvo.pose ? 22 : 72);
        const dx = p.x - a.x, dy = p.y - a.y;
        a.direcao = dx ? dx > 0 ? 'direita' : 'esquerda' : dy > 0 ? 'baixo' : 'cima';
        a.x += Math.sign(dx) * Math.min(passo, Math.abs(dx));
        a.y += Math.sign(dy) * Math.min(passo, Math.abs(dy));
        if (a.x === p.x && a.y === p.y) a.passos.shift();
      }
    }
    const turno = Math.floor(tempo / 4) % (grupo.length || 1);
    const pos = turno + '|' + grupo.map(a => [Math.round(a.x), Math.round(a.y), !!a.passos.length]).join('|');
    if (medidas) {
      const escala = mapa.clientWidth / planta.largura || 1;
      const medir = el => el && { el, w: (el.offsetWidth + 1) / escala, h: (el.offsetHeight + 1) / escala };
      for (const a of grupo) {
        a.nome = medir(a.etiqueta.firstChild);
        a.balao = medir(a.etiqueta.children[1]);
      }
    }
    if (medidas || pos !== posicoes) {
      medidas = false;
      posicoes = pos;
      for (const [a, lugar] of rotulos(planta, grupo, turno)) {
        for (const tipo of ['nome', 'balao']) if (a[tipo]) {
          const { style } = a[tipo].el, caixa = lugar[tipo];
          style.visibility = caixa ? 'visible' : 'hidden';
          if (!caixa) continue;
          style.left = 100 * caixa.x / planta.largura + '%';
          style.top = 100 * caixa.y / planta.altura + '%';
          if (tipo === 'balao') style.setProperty('--ponta', 100 * (a.x - caixa.x) / caixa.w + '%');
        }
      }
    }
    cena(grupo, tempo);
  }

  function animar(t) {
    if (t - ultimo >= 50) { pintar(Math.min(.1, (t - ultimo) / 1000)); ultimo = t; }
    quadro = requestAnimationFrame(animar);
  }
  function visibilidade() {
    cancelAnimationFrame(quadro); quadro = 0;
    mover.textContent = traduzir(parado() ? 'Animar' : 'Parar animação');
    if (saiu || document.hidden || !visivel) return;
    sincronizar();
    ultimo = performance.now();
    if (!parado()) quadro = requestAnimationFrame(animar);
  }
  function atingido(e) {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * planta.largura / r.width;
    const y = (e.clientY - r.top) * planta.altura / r.height;
    return [...atores.values()].reverse().find(a => Math.abs(x - a.x) < 17 && y >= a.y - 36 && y <= a.y + 6);
  }
  canvas.onclick = e => { const a = atingido(e); if (a) abrir(a.bot.nome); };
  canvas.onpointermove = e => { canvas.style.cursor = atingido(e) ? 'pointer' : ''; };
  const tamanho = new ResizeObserver(() => { if (!saiu) sincronizar(); });
  const exibicao = new IntersectionObserver(([e]) => { visivel = e.isIntersecting; visibilidade(); });
  tamanho.observe(moldura); tamanho.observe(v); exibicao.observe(mapa);
  document.addEventListener('fullscreenchange', sincronizar);
  document.addEventListener('visibilitychange', visibilidade);
  reduzir.addEventListener('change', visibilidade);
  visibilidade();
  const segundos = setInterval(relogio, 1000);
  // Tarefas sem conversa não emitem os passos no SSE.
  const revisao = setInterval(() => { if (visivel && !document.hidden) atualizar().catch(() => {}); }, 15000);
  return {
    ouvir(e) {
      if (e.tipo === 'resumo') dados = app.resumo;
      else if (e.tipo === 'vivo') {
        const mesma = v => v.bot === e.bot && v.frente === e.frente;
        const outros = dados.vivos.filter(v => !mesma(v));
        const anterior = dados.vivos.find(mesma);
        const passo = e.frente ? { ...anterior, bot: e.bot, frente: e.frente, ferramenta: e.ferramenta, chamadas: e.chamadas } : e;
        dados = { ...dados, vivos: [...outros, { ...passo, desde: anterior?.desde || e.desde }] };
      } else return;
      sincronizar();
    },
    sair() {
      saiu = true;
      cancelAnimationFrame(quadro); tamanho.disconnect(); exibicao.disconnect();
      clearInterval(segundos); clearInterval(revisao); cartao?.fechar();
      document.removeEventListener('visibilitychange', visibilidade);
      document.removeEventListener('fullscreenchange', sincronizar);
      reduzir.removeEventListener('change', visibilidade);
    },
  };
}
