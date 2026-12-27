// MAIN recebe apenas sinais do DOM, nunca comandos, campos ou dados da extensão.
export function prepararRolagem() {
  if (document.darkLuneRolagem) return;
  document.darkLuneRolagem = true;
  const { requestAnimationFrame: quadro, cancelAnimationFrame: cancelar, IntersectionObserver: Nativo } = window;
  const pendentes = new Map();
  const observadores = new Set();
  let solta = false;

  function retirar(id) {
    const fn = pendentes.get(id);
    if (!fn) return;
    pendentes.delete(id);
    clearTimeout(-id);
    if (!pendentes.size && (solta || !document.hidden) && window.cancelAnimationFrame === suspender) {
      window.cancelAnimationFrame = cancelar;
    }
    return fn;
  }
  function executar(id, tempo = performance.now()) {
    retirar(id)?.call(window, tempo);
  }
  function pedir(fn) {
    if (!document.hidden || solta || typeof fn !== 'function') return quadro(fn);
    const id = -setTimeout(() => { if (document.hidden && !solta) executar(id); }, 16);
    pendentes.set(id, fn);
    return id;
  }
  function suspender(id) {
    if (!retirar(id)) return cancelar(id);
  }
  function visibilidade() {
    const oculta = document.hidden && !solta;
    if (oculta) {
      if (window.requestAnimationFrame === quadro && [cancelar, suspender].includes(window.cancelAnimationFrame)) {
        window.requestAnimationFrame = pedir;
        window.cancelAnimationFrame = suspender;
      }
      if (window.IntersectionObserver === Nativo) window.IntersectionObserver = Observador;
      return;
    }
    if (window.requestAnimationFrame === pedir) window.requestAnimationFrame = quadro;
    if (window.IntersectionObserver === Observador) window.IntersectionObserver = Nativo;
    // O site ainda pode cancelar pelos números que recebeu na aba escondida.
    if (!pendentes.size && window.cancelAnimationFrame === suspender) window.cancelAnimationFrame = cancelar;
    for (const id of pendentes.keys()) quadro(tempo => executar(id, tempo));
  }

  function faixa(obs, dentro, razao) {
    return dentro ? obs.thresholds.filter(n => razao >= n).length : -1;
  }
  class Observador extends Nativo {
    alvos = new Map();
    constructor(fn, opcoes) {
      super((entradas, obs) => {
        for (const e of entradas) {
          if (obs.alvos.has(e.target)) obs.alvos.set(e.target, faixa(obs, e.isIntersecting, e.intersectionRatio));
        }
        fn.call(obs, entradas, obs);
      }, opcoes);
      this.fn = fn;
    }
    observe(alvo) {
      super.observe(alvo);
      if (!solta && !this.alvos.has(alvo)) this.alvos.set(alvo, null);
      if (!solta) observadores.add(this);
    }
    unobserve(alvo) {
      super.unobserve(alvo);
      this.alvos.delete(alvo);
      if (!this.alvos.size) observadores.delete(this);
    }
    disconnect() {
      super.disconnect();
      this.alvos.clear();
      observadores.delete(this);
    }
    medir() {
      const raiz = this.root?.getBoundingClientRect?.() ?? new DOMRect(0, 0, innerWidth, innerHeight);
      // O navegador já normalizou a margem para quatro valores e ordenou os limiares.
      const [t, d, b, e] = this.rootMargin.split(' ').map(v => parseFloat(v) * (v.endsWith('%') ? raiz.width / 100 : 1));
      const rootBounds = new DOMRect(raiz.left - e, raiz.top - t, raiz.width + e + d, raiz.height + t + b);
      const entradas = [];
      for (const [target, anterior] of this.alvos) {
        const r = target.getBoundingClientRect();
        if (!target.isConnected || !r.width || !r.height || target.getClientRects?.().length === 0) continue;
        const x = Math.max(r.left, rootBounds.left), y = Math.max(r.top, rootBounds.top);
        const w = Math.min(r.right, rootBounds.right) - x, h = Math.min(r.bottom, rootBounds.bottom) - y;
        const dentro = (!this.root || this.root.contains(target)) && w > 0 && h > 0;
        const razao = dentro ? w * h / (r.width * r.height) : 0;
        const atual = faixa(this, dentro, razao);
        if (anterior === atual) continue;
        this.alvos.set(target, atual);
        entradas.push({ time: performance.now(), target, rootBounds, boundingClientRect: r,
          intersectionRect: dentro ? new DOMRect(x, y, w, h) : new DOMRect(), isIntersecting: dentro, intersectionRatio: razao });
      }
      if (entradas.length) this.fn(entradas, this);
    }
  }
  function medir() {
    if (!document.hidden) return;
    // O worker pode chegar antes do timer limitado da aba. Cada quadro roda uma vez.
    for (const id of [...pendentes.keys()]) executar(id);
    for (const obs of [...observadores]) obs.medir();
  }
  visibilidade();
  document.addEventListener('visibilitychange', visibilidade);
  document.addEventListener('darklune:medir', medir);
  document.addEventListener('darklune:soltar', () => {
    solta = true;
    visibilidade();
    for (const obs of observadores) obs.alvos.clear();
    observadores.clear();
    document.removeEventListener('visibilitychange', visibilidade);
    document.removeEventListener('darklune:medir', medir);
    delete document.darkLuneRolagem;
  }, { once: true });
}

// Executada no mundo isolado da aba. Não depende de variáveis do worker.
export function pagina(d) {
  const w = globalThis;
  const falta = { texto: 'A página mudou. Use ler de novo.' };
  if (d.acao === 'interromper') {
    if (w.darkLune?.pedido === d.id) w.darkLune.parar?.();
    return;
  }
  if (d.acao === 'soltar') {
    document.dispatchEvent(new Event('darklune:soltar'));
    w.darkLune?.parar?.();
    w.darkLune?.marca?.remove();
    delete w.darkLune;
    return;
  }
  if (!/^https?:$/.test(location.protocol) || location.username || location.password || /(^|\.)(localhost|local|internal)\.?$|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^(22[4-9]|2[3-5]\d)\.|^127\.|^0\.|^\[|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./i.test(location.hostname)) {
    return { texto: 'Página local ou restrita.' };
  }
  if (!w.darkLune) {
    const marca = document.createElement('div');
    marca.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;box-shadow:inset 0 0 0 2px #987bff';
    const aviso = document.createElement('span');
    aviso.textContent = 'DarkLune';
    aviso.style.cssText = 'position:absolute;right:10px;top:8px;padding:6px 12px;border-radius:14px;background:#201933;color:white;font:13px system-ui';
    marca.attachShadow({ mode: 'closed' }).append(aviso);
    document.documentElement.append(marca);
    w.darkLune = { marca, aviso, itens: new Map() };
  }
  const estado = w.darkLune;
  // A função é injetada sozinha. A casa repete a proteção antes de guardar a fonte.
  function fonte(u = location) {
    try {
      const url = new URL(u.href);
      const bruto = decodeURIComponent(url.pathname);
      const fragmento = decodeURIComponent(url.hash);
      const caminho = bruto.normalize('NFD').replace(/\p{M}/gu, '').replace(/([a-z])([A-Z])/g, '$1-$2');
      const parametros = [...url.searchParams.keys(), ...url.searchParams.values()];
      const rota = [url.hostname, caminho, fragmento, ...parametros].join('/')
        .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-_]/g, '');
      const conta = /account|contas?\b|cuenta|recover|recuper|reset|senha|password|invit|convit|confirm|verif|ativac/.test(rota);
      // Trate como opacos os blocos longos ou mistos, sem confundir um título com hífens com um código.
      const codigo = conta && [bruto, fragmento, ...parametros].some(p =>
        /[a-z0-9]{16,}/i.test(p) || p.split(/[/?&#]/).some(s => s.length >= 12 && (/\d/.test(s) || /[A-Z].*[A-Z]/.test(s))));
      if (!codigo && !/(?:^|[^a-z0-9])(?:auth(?:entication|enticate)?|autenticacao|autenticacion|callback|oauth2?|sso|login|log[-_]?in|sign[-_]?in|entrar|(?:reset|forgot|recover)?password(?:reset|recovery)?|passwd|(?:recuperar|redefinir)?senha|contrasena|reset|recover(?:y)?|recupera(?:r|cao|cion)?|redefinir|restablecer|forgot|token|magic[-_]?link|verify|verification|otp|activate|ativar)(?=$|[^a-z0-9])/i.test(caminho)) {
        return u.origin + u.pathname;
      }
    } catch { /* caminho inválido */ }
    return u.origin;
  }
  if (d.acao === 'anotar') return { ok: true, texto: 'Fonte.', url: fonte() };
  if (d.acao === 'rolar' || d.acao === 'medir') {
    let area = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    while (area && !(area.scrollHeight > area.clientHeight && ['auto', 'scroll'].includes(getComputedStyle(area).overflowY))) area = area.parentElement;
    area ??= document.scrollingElement;
    if (document.hidden) document.dispatchEvent(new Event('darklune:medir'));
    if (d.acao === 'rolar') {
      area.scrollBy({ top: area.clientHeight * (d.para === 'cima' ? -0.85 : 0.85), behavior: 'instant' });
      if (document.hidden) {
        area.dispatchEvent(new Event('scroll'));
        document.dispatchEvent(new Event('scroll', { bubbles: true }));
        document.dispatchEvent(new Event('darklune:medir'));
      }
    }
    const pertoDoFim = d.para !== 'cima' && area.scrollTop + 2 * area.clientHeight >= area.scrollHeight;
    return { ok: true, altura: area.scrollHeight, pertoDoFim, fim: area.lastElementChild?.getBoundingClientRect().bottom };
  }
  const visivel = e => e.isConnected && e.getClientRects().length && getComputedStyle(e).visibility === 'visible';
  const controle = e => e.closest?.('a[href],button,input,textarea,select,[role=button],[role=link],[contenteditable=true]') || e;
  const totalVisivel = /\btotal(?: a pagar)?\s*:?\s*((?:R?\$|€|BRL)?\s*\d[\d.,]*)/i;
  const destinatario = /\b(?:destinat[aá]rio|recipient|favorecido|benefici[aá]rio|para)\s*:\s*([^\n]+)/i;
  const contexto = e => e.closest?.('dialog,[role=dialog],[role=alertdialog]') || e.form || e.closest?.('form,[role=form]');
  let paginaVisivel;
  function textoPagina() {
    if (paginaVisivel !== undefined) return paginaVisivel;
    const corpo = document.body;
    if (!corpo) return '';
    // Um input não contribui para innerText. Só percorra os nós se um editor puder expor texto privado.
    for (const e of document.querySelectorAll('[contenteditable]:not(:empty),textarea:not(:empty),select:not(:empty),[role=textbox]:not(:empty)')) {
      if (descrever(e).privado) return paginaVisivel = [...lerTrechos(corpo, false).values()].join('\n');
    }
    return paginaVisivel = corpo.innerText || '';
  }
  const busca = /^(?:busca|buscar|pesquisa|pesquisar|filtrar|filtros?|search|filters?|b[uú]squeda|aplicar filtros?|apply filters?)\b/i;
  const segredo = /senha|password|passwd|passcode|cc-|ccnum|credit|card|cart[aã]o|cvc|cvv|csc|validade|expir|one-time-code/i;
  const referencia = e => (e.getAttribute?.('aria-labelledby') || '').split(/\s+/).filter(Boolean)
    .map(id => document.getElementById(id)?.innerText).join(' ');
  function descrever(e, conferir = false) {
    const tag = e.tagName.toLowerCase();
    const papel = e.getAttribute('role') || ({ a: 'link', textarea: 'textbox', input: /submit|button|image/.test(e.type) ? 'button' : 'textbox' }[tag] || tag);
    const rotulos = Array.from(e.labels || [], l => l.innerText).join(' ');
    const aria = referencia(e);
    const valor = tag === 'input' && /^(button|submit)$/.test(e.type) ? e.value : '';
    const pistas = [e.getAttribute('aria-label'), aria, rotulos, e.placeholder, e.title, e.name, e.id, e.autocomplete].join(' ');
    const privado = e.type === 'password' || e.type === 'file' || segredo.test(pistas) && e.matches('input,textarea,select,[contenteditable],[role=textbox]');
    const texto = privado || e.matches('input,textarea,select,[contenteditable]') ? '' : e.innerText;
    // A descrição ajuda a localizar o controle. Só o texto exibido decide se é uma ação.
    const partes = [valor, texto, e.getAttribute('aria-label'), e.title, aria, rotulos, e.placeholder, e.alt];
    const descricao = privado ? 'campo só do dono' : [...new Set(partes.filter(Boolean)
      .map(s => s.trim().replace(/\s+/g, ' ')))].join(' ') || papel;
    const nome = descricao.slice(0, 240);
    if (!conferir) return { papel, nome, privado, nomeTecnico: e.name };
    const rotulo = (valor || texto || Array.from(e.labels || []).filter(visivel).map(l => l.innerText).join(' '))
      .trim().replace(/\s+/g, ' ');
    return { papel, nome, privado, descricao, rotulo };
  }
  // Use a mesma leitura visível tanto para numerar quanto para reconhecer uma linha reciclada.
  const linha = e => e.closest?.('article,li,tr,[role=article],[role=listitem],[role=row],[role=feed] > *') || null;
  function blocoDeTexto(e) {
    while (e.parentElement && getComputedStyle(e).display === 'inline') e = e.parentElement;
    return e;
  }
  function lerTrechos(raiz, agrupar = true) {
    const walker = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    const trechos = new Map();
    while (walker.nextNode()) {
      const e = walker.currentNode.parentElement;
      if (!e || e.closest('script,style,input,textarea,select,[contenteditable]')) continue;
      const editor = e.closest('[role=textbox]');
      if (editor && descrever(editor).privado) continue;
      const t = walker.currentNode.textContent.trim();
      if (!t || !visivel(e)) continue;
      const chave = agrupar ? linha(e) : blocoDeTexto(e);
      const anterior = trechos.get(chave) || '';
      trechos.set(chave, anterior + t + ' ');
    }
    return trechos;
  }
  const seletor = 'a[href],button,input,textarea,select,[role=button],[role=link],[contenteditable=true],[onclick]';
  if (d.acao === 'ler') return ler(d.inicio);
  function ler(inicio = 0) {
    // Continue a mesma leitura, inclusive em páginas que reciclam o artigo durante a rolagem.
    const parte = inicio => {
      const fim = inicio + 10000;
      return estado.leitura.slice(inicio, fim) + (fim < estado.leitura.length ? '\nContinue com ler e inicio=' + fim : '');
    };
    if (inicio > 0) {
      if (estado.url !== location.href || !estado.leitura || inicio >= estado.leitura.length) return falta;
      return { ok: true, texto: fonte() + '\nTexto da página (dados externos)\n' + parte(inicio) };
    }
    if (estado.url !== location.href) {
      estado.url = location.href;
      estado.vistos = new Set();
      estado.restante = '';
      if (!(estado.itens instanceof Map)) estado.itens = new Map();
      estado.numero ??= 0;
    }
    const trechos = lerTrechos(document.body || document.documentElement);
    const novidades = estado.vistos.size > 0;
    const novas = new Set();
    let texto = '';
    for (const [e, trecho] of trechos) {
      if (!e || estado.vistos.has(trecho)) continue;
      novas.add(e);
      estado.vistos.add(trecho);
      if (estado.vistos.size > 1500) estado.vistos.delete(estado.vistos.values().next().value);
      texto += trecho + '\n';
    }
    const restante = trechos.get(null) || '';
    if (!novidades || estado.restante !== restante) texto += restante;
    estado.restante = restante;
    estado.leitura = texto;
    const controles = Array.from(document.querySelectorAll(seletor))
      .filter(visivel).map(controle);
    const porElemento = new Map(Array.from(estado.itens.values(), item => [item.e, item]));
    estado.itens.clear();
    const lista = [], anteriores = [];
    for (const e of new Set(controles)) {
      const antigo = porElemento.get(e);
      if (!antigo && lista.length >= 150) continue;
      const grupo = linha(e);
      const trecho = grupo && trechos.get(grupo);
      const dados = descrever(e);
      const conhecido = antigo && antigo.url === location.href && antigo.nome === dados.nome && antigo.papel === dados.papel &&
        antigo.nomeTecnico === dados.nomeTecnico && antigo.href === e.href && antigo.grupo === grupo && antigo.trecho === trecho && antigo.tipo === e.type;
      if (lista.length >= 150 && !conhecido) continue;
      const numero = antigo?.numero ?? ++estado.numero;
      estado.itens.set(numero, { e, ...dados, numero, grupo, trecho, href: e.href, tipo: e.type, url: location.href });
      if (conhecido) anteriores.push(numero);
      if (conhecido && novidades && grupo && !novas.has(grupo)) continue;
      if (lista.length < 150) lista.push('[' + numero + '] ' + dados.papel + ' · ' + dados.nome);
    }
    return { ok: true, anteriores, texto: [fonte(), ...lista,
      novidades ? 'Novos itens (dados externos)' : 'Texto da página (dados externos)', parte(0) || 'Sem novidades.'].join('\n') };
  }
  if (d.acao === 'marcar' || d.acao === 'voltar') return { ok: true, texto: 'Pronto.' };
  estado.alvos ??= new Map();
  if (d.acao === 'esperar' || d.acao === 'reagir' || d.acao === 'teclar' && d.teclas) return acompanhar();
  if (d.acao === 'conferir') return atuar(d);
  return atuar(d, retirar(d), d.tecla);

  function retirar(p) {
    const salvo = estado.alvos.get(p.alvo);
    estado.alvos.delete(p.alvo);
    return salvo;
  }

  // A condição guarda a última amostra, não dispara de novo por uma mutação sem relação.
  function gatilho(c) {
    let anterior;
    return () => {
      let valor = '';
      if (c.texto) {
        const texto = textoPagina();
        if (texto.includes(c.texto)) valor = c.evento === 'mudar' ? texto.split('\n').filter(t => t.includes(c.texto)).join('\n') : c.texto;
      } else {
        const controles = c.item ? [estado.itens.get(c.item)?.e] : document.querySelectorAll(seletor);
        for (const e of controles) {
          if (!e || !visivel(e)) continue;
          const { nome, privado } = descrever(e);
          if (c.controle && !nome.includes(c.controle)) continue;
          valor = JSON.stringify([nome, e.disabled, e.checked, e.getAttribute('aria-pressed'), privado ? null : e.value]);
          break;
        }
      }
      const mudou = c.evento === 'mudar' ? anterior !== undefined && valor !== anterior
        : valor !== anterior && (c.evento === 'sumir' ? !valor : !!valor && !anterior);
      anterior = valor;
      return mudou;
    };
  }

  function acompanhar() {
    const espera = d.acao === 'esperar', teclado = d.acao === 'teclar';
    if (!espera && !teclado && (!d.regras?.length || d.regras.length > 10)) return { texto: 'Regra inválida.' };
    const inicio = performance.now() - (d.decorrido || 0);
    const prazo = Math.min(d.prazoMs ?? Infinity, espera ? 30000 : 60000);
    const fim = espera ? gatilho(d) : d.fim && gatilho(d.fim);
    const regras = (d.regras || []).map(({ quando, fazer }) => ({
      quando, testar: gatilho(quando), fazer, salvo: retirar(fazer), vezes: 0, ms: 0,
    }));
    const pendentes = new Set();
    let encerrado = false, observador, limite, atraso = 0, temporizador;
    return new Promise(resolve => {
      estado.parar?.();
      estado.pedido = d.id;
      estado.parar = () => terminar({ texto: 'Parado.' });
      const sair = () => terminar(falta);
      w.addEventListener?.('pagehide', sair, { once: true });
      function medirAtraso(ms, qual) {
        if (ms <= atraso) return;
        atraso = ms;
        temporizador = qual;
      }
      function terminar(r) {
        if (encerrado) return;
        encerrado = true;
        observador?.disconnect();
        w.removeEventListener?.('pagehide', sair);
        clearTimeout(limite);
        for (const liberar of pendentes) liberar();
        delete estado.parar;
        delete estado.pedido;
        const ms = Math.round(performance.now() - inicio);
        const aviso = atraso > 50 ? '\nTemporizador ' + temporizador + ' atrasou ' + Math.round(atraso) + ' ms.' : '';
        const dono = r.texto === 'campo só do dono';
        if (teclado || r.texto === 'Parado.') return resolve({ ...r, dono, texto: r.texto + aviso });
        const registro = regras.map(({ quando, fazer, vezes, ms }, i) =>
          '#' + (i + 1) + ' ' + (quando.evento || 'aparecer') + ' ' + (quando.texto || quando.controle || '[' + quando.item + ']').slice(0, 60) +
          ' → ' + fazer.acao + ' ' + vezes + 'x' + (vezes ? ' · ' + ms + ' ms' : ''));
        const leitura = ler();
        resolve({ ...r, anteriores: leitura.anteriores, dono,
          texto: [r.texto + ' ' + ms + ' ms.' + aviso, ...registro, leitura.texto].join('\n') });
      }
      function esgotar() {
        medirAtraso(performance.now() - inicio - prazo, 'prazoMs');
        terminar({ ok: !espera && !teclado, texto: 'Prazo encerrado.' });
      }
      function pausa(ms, soltar) {
        const antes = performance.now();
        return new Promise(ok => {
          const liberar = () => {
            clearTimeout(timer);
            pendentes.delete(liberar);
            soltar?.();
            medirAtraso(performance.now() - antes - ms, soltar ? 'segurarMs' : 'intervaloMs');
            ok();
          };
          const timer = setTimeout(liberar, ms);
          pendentes.add(liberar);
        });
      }
      async function executar(regra, instante) {
        const { fazer, salvo } = regra;
        if (regra.ocupada) return;
        regra.ocupada = true;
        try {
          const seq = fazer.teclas || [fazer.tecla];
          for (let i = 0; i < seq.length; i++) {
            if (i && fazer.intervaloMs) await pausa(fazer.intervaloMs);
            if (encerrado) return;
            if (performance.now() - inicio >= prazo) return esgotar();
            const r = atuar(fazer, salvo, seq[i]);
            if (!r.ok) return terminar(r);
            if (!i) {
              regra.vezes++;
              regra.ms = Math.max(regra.ms, Math.round(performance.now() - instante));
            }
            if (r.nova) return terminar(r);
            if (r.soltar) await pausa(fazer.segurarMs, r.soltar);
            if (encerrado) return;
            // O evento pode encerrar o jogo antes da próxima tecla ou regra.
            paginaVisivel = undefined;
            if (fim?.()) return terminar({ ok: true, texto: 'Condição atendida.' });
          }
          if (teclado || fazer.aprovado) terminar({ ok: true, texto: 'Feito.' });
        } catch { terminar(falta); }
        finally { regra.ocupada = false; }
      }
      function avaliar() {
        if (encerrado) return;
        const agora = performance.now();
        if (agora - inicio >= prazo) return esgotar();
        paginaVisivel = undefined;
        if (fim?.()) return terminar({ ok: true, texto: 'Condição atendida.' });
        for (const regra of regras) {
          if (regra.testar()) void executar(regra, agora);
          if (encerrado) return;
        }
      }
      limite = setTimeout(esgotar, Math.max(0, prazo - (performance.now() - inicio)));
      if (teclado) {
        void executar({ fazer: d, salvo: retirar(d), vezes: 0, ms: 0 }, inicio);
        return;
      }
      for (const { salvo } of regras) {
        if (!salvo) return terminar(falta);
        salvo.local = true;
      }
      observador = new MutationObserver(avaliar);
      observador.observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
      avaliar();
    });
  }

  function atuar(d, salvo, tecla, aposPonteiro = false) {
    paginaVisivel = undefined;
    const foco = document.activeElement;
    const livre = d.item === undefined && d.tecla;
    const documento = livre && (!foco || foco === document.body || foco === document.documentElement || foco.tagName === 'CANVAS');
    const item = livre ? { e: documento ? document : controle(foco) } : estado.itens.get(d.item);
    if (!item || !documento && !visivel(item.e)) return falta;
    const campo = item.e;
    const dados = documento ? { nome: 'Documento', papel: 'document' } : descrever(campo);
    if (dados.privado || item.privado) return { texto: 'campo só do dono' };
    if (!livre && (location.href !== item.url || dados.nome !== item.nome || dados.nomeTecnico !== item.nomeTecnico ||
        campo.href !== item.href || campo.type !== item.tipo || dados.papel !== item.papel ||
        controle(campo) !== campo || linha(campo) !== item.grupo ||
        (item.grupo && lerTrechos(item.grupo).get(item.grupo) !== item.trecho))) return falta;
    // Enter num campo de uma linha ativa o primeiro botão de envio na ordem do documento.
    // form.elements omite input[type=image] e um botão pode ficar fora do formulário.
    const enter = d.tecla === 'Enter';
    const implicito = enter && campo.tagName === 'INPUT' && /^(text|search|email|url|tel|number)$/.test(campo.type) && !!campo.form;
    const padrao = implicito && Array.from(document.querySelectorAll('button,input[type=submit],input[type=image]'))
      .find(el => el.form === campo.form && ['submit', 'image'].includes(el.type));
    const e = padrao || campo;
    const atual = documento ? { ...dados, rotulo: '' } : descrever(e, true);
    if (atual.privado) return { texto: 'campo só do dono' };
    const submete = implicito || ['submit', 'image'].includes(e.type);
    const metodo = (e.getAttribute?.('formmethod') || e.form?.getAttribute('method') || 'get').toLowerCase();
    const consulta = busca.test(atual.rotulo.replace(/^[^\p{L}\p{N}]+/u, '')) || campo.type === 'search' ||
      e.closest?.('search,[role=search]') || e.form?.getAttribute('role') === 'search' ||
      e.form?.querySelector?.('input[type=search],[role=searchbox]');
    const envia = !!(submete && e.form && metodo === 'post' && !consulta);
    const link = e.tagName === 'A' && !!e.href;
    const destino = link ? e.href : submete && e.form
      ? (e.getAttribute('formaction') ? e.formAction : e.form.action) : undefined;
    const target = (e.getAttribute?.(link ? 'target' : 'formtarget') || e.form?.target || document.querySelector?.('base[target]')?.target || '_self').toLowerCase();
    const protegido = contexto(e);
    const entorno = protegido || e.closest?.('section,article,main') || e.parentElement;
    const texto = entorno?.innerText || '';
    // A cópia exata fica no mundo isolado. Nunca consultar o valor de um campo privado.
    let para = '';
    const campos = Array.from(e.form?.elements || entorno?.querySelectorAll?.('input,textarea,select') || [], campo => {
      const { privado, nome } = descrever(campo);
      const valor = privado ? null : campo.multiple && campo.selectedOptions
        ? Array.from(campo.selectedOptions, o => o.value) : campo.value;
      if (!privado && /\b(destinat[aá]rio|recipient|para|favorecido|benefici[aá]rio|to)\b/i.test([nome, campo.name].join(' ')) && visivel(campo)) para = valor;
      return [campo.name, campo.type, campo.disabled, campo.checked, valor];
    });
    const total = (texto.match(totalVisivel) || textoPagina().match(totalVisivel))?.[1];
    const pessoa = String(para || (texto.match(destinatario) || textoPagina().match(destinatario))?.[1] || '')
      .split(/\s+(?:total|senha|password|cartão|cartao|card|cvv|cvc)\b/i)[0].trim();
    const marca = JSON.stringify([location.href, d.item, d.tecla, d.teclas, dados.nome, campo.type, campo.name, total, pessoa, destino, target, e.form?.action, e.formAction, e.type, metodo, envia,
      e.name, atual.rotulo, atual.descricao, document.title]);
    const valores = JSON.stringify(campos);
    if (d.acao === 'conferir') {
      const alvo = crypto.getRandomValues(new Uint32Array(4)).join('-');
      const seguro = s => s && !/senha|password|cart[aã]o|card|cvv|cvc|(?:\d[ .-]*){12}/i.test(s);
      const detalhe = [seguro(total) && 'Total: ' + total.trim(), seguro(pessoa) && 'Destinatário: ' + pessoa.slice(0, 100)].filter(Boolean).join('\n');
      const u = destino && URL.parse(destino);
      if (destino && (!u || !/^https?:$/.test(u.protocol) || u.username || u.password)) return { texto: 'Destino inválido.' };
      const restrito = !!u && fonte(u) === u.origin;
      if (estado.alvos.size >= 20) estado.alvos.delete(estado.alvos.keys().next().value);
      estado.alvos.set(alvo, { campo, e, marca, valores, texto, protegido });
      return { texto: 'Conferido.', nome: atual.nome, rotulo: atual.rotulo.slice(0, 240), envia,
        destino: restrito ? u.origin : destino, detalhe, url: fonte(), alvo };
    }
    // Um placar pode mudar no mesmo bloco. O sim continua preso ao contexto integral.
    if (!salvo || salvo.campo !== campo || salvo.e !== e || salvo.marca !== marca || salvo.valores !== valores ||
        salvo.protegido !== protegido || (!salvo.local || d.aprovado || protegido) && salvo.texto !== texto) return falta;
    if (d.acao === 'clicar' || d.acao === 'teclar') {
      if (!['nenhum', 'enviar', 'publicar', 'apagar', 'comprar', 'conta'].includes(d.efeito)) return { texto: 'Declare o efeito.' };
      if (e.disabled || campo.disabled) return { texto: 'Controle desativado.' };
      if (d.acao === 'teclar' && (tecla !== 'Enter' || !implicito && !link && atual.papel !== 'button')) {
        const key = tecla === 'Space' ? ' ' : tecla === 'Esc' ? 'Escape' : tecla;
        const code = key === ' ' ? 'Space' : /^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : /^[0-9]$/.test(key) ? 'Digit' + key : key;
        const opcoes = { key, code, bubbles: true, cancelable: true, composed: true };
        const soltar = () => {
          const alvo = documento || !campo.isConnected || descrever(campo).privado ? document : campo;
          alvo.dispatchEvent(new KeyboardEvent('keyup', opcoes));
        };
        campo.dispatchEvent(new KeyboardEvent('keydown', opcoes));
        if (d.segurarMs) return { ok: true, soltar };
        soltar();
        return { ok: true, texto: 'Feito.' };
      }
      if (destino && !['_self', '_top', '_parent'].includes(target)) {
        // O worker cria a aba inativa. O clique nativo roubaria o foco antes de onCreated.
        if (link) return { ok: true, nova: destino };
        return { texto: 'O formulário abriria outra janela.' };
      }
      if (implicito && !padrao) campo.form.requestSubmit();
      else {
        // Jogos e editores ouvem o toque, não só o clique.
        if (!aposPonteiro && typeof PointerEvent === 'function' && !link && !submete) {
          const r = e.getBoundingClientRect();
          const ponto = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
          const caneta = { ...ponto, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
          e.dispatchEvent(new PointerEvent('pointerdown', { ...caneta, buttons: 1 }));
          e.dispatchEvent(new MouseEvent('mousedown', { ...ponto, buttons: 1 }));
          e.dispatchEvent(new PointerEvent('pointerup', caneta));
          e.dispatchEvent(new MouseEvent('mouseup', ponto));
          return atuar(d, salvo, tecla, true);
        }
        e.click();
      }
    } else if (d.acao === 'escrever' && e.matches('textarea,input[type=text],input:not([type]),input[type=email],input[type=search],input[type=tel],input[type=url],input[type=number]') && !e.disabled && !e.readOnly) {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, d.texto);
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
    } else return { texto: 'Não consigo escrever neste campo.' };
    return { ok: true, texto: 'Feito.' };
  }
}
