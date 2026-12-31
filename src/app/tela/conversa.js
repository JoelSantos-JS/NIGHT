// A conversa: mensagens, bot trabalhando ao vivo, arquivos, fila, fio, reações e voz.
import { graficosEmTexto } from './grafico-dados.js';
import { linhaDaObra, $, h, ler, fazer, icone, iconeBtn, acao, avatar, markdown, hora, dia, duracao, tamanho, copiar, recado, menu, janela, mil, trocar, juntar, nomeDe } from './nucleo.js';
import { criarAjudantes, guardarLeitura, juntarAtualizacao } from './ajudantes.js';
import { traduzir } from './idioma.js';
import { app, mudarGrupo, rosto, nomeDaConversa } from './app.js';
import { cartaoDeAprovacao } from './inicio.js';
import { botaoDeVoz, gravarNaLigacao } from './voz.js';
import { enviarGravado, erroDosAnexos, gravado, gravarRecado, liberar, prepararAnexo } from './recado.js';
import { contextoDaResposta } from './memorias.js';
import { avisoDoPlano } from './consumo.js';
import { barraDoProjeto } from './comeco.js';
import { denuncia } from './contato.js';
import { editorDeRotina } from './rotinas.js';

const EMOJIS = ['👍', '❤️', '🎉', '👀', '✅', '👎'];
const rascunhos = new Map();
const STATUS = { bloqueado: 'Precisa de você', continuar: 'Não terminou' };
const anexoUrl = (a, baixar) => `/api/casa/anexo?arquivo=${encodeURIComponent(a.arquivo)}${baixar ? '&baixar=1' : ''}`;

function anexos(l) {
  return l.length ? h('div.anexos', l.map((a) => (a.tipo.startsWith('image/') && a.tipo !== 'image/svg+xml'
    ? h('button.anexo-img', { type: 'button', 'aria-label': `Abrir ${a.nome}`, onclick: () => janela(a.nome, h('img.inteira', { src: anexoUrl(a), alt: a.nome }), { larga: true }) }, h('img', { src: anexoUrl(a), alt: a.nome, width: 280, height: 210, miniatura: true }))
    : a.tipo.startsWith('audio/') ? h('audio', { src: anexoUrl(a), controls: true }) : a.tipo.startsWith('video/') ? h('video', { preload: 'none', controls: true, width: 320, height: 180, src: anexoUrl(a) })
      : h('a.anexo', { href: anexoUrl(a, true) }, icone('arquivos'), h('span', a.nome), h('small', tamanho(a.bytes)))))) : null;
}
const IA = { claude: 'Claude', codex: 'ChatGPT' };
export const passoCurto = (f, simples) => {
  const [n, ...r] = String(f || '').split(': ');
  if (simples) {
    const ferramenta = n.replace('mcp__night__', '').replace('mcp:night/', '');
    if (['web_search', 'WebSearch'].includes(ferramenta)) return simples === 'canal' ? 'Procurando canais parecidos'
      : simples === 'bot' ? 'Pesquisando' : 'Procurando ofertas parecidas';
    if (['WebFetch', 'pagina_ler', 'navegador_abrir'].includes(ferramenta)) return 'Lendo uma página';
    if (['arquivo_ler', 'Read'].includes(ferramenta)) return 'Lendo um arquivo';
    if (['equipe_ver', 'bot_ler'].includes(ferramenta)) return 'Conferindo quem pode ajudar';
    return { Glob: 'Procurando arquivos', TodoWrite: 'Organizando' }[ferramenta] || 'Preparando sua resposta';
  }
  const alvo = r.join(': ').split(/[\\/]/).slice(-2).join('/').slice(0, 90); const nomes = { Read: 'lendo', Write: 'escrevendo', Edit: 'mudando', Bash: 'rodando', comando: 'rodando', arquivo: 'escrevendo', Skill: 'abrindo a habilidade', WebSearch: 'pesquisando', web_search: 'pesquisando', WebFetch: 'lendo na internet', Glob: 'procurando arquivos', Grep: 'procurando', TodoWrite: 'organizando os passos' }; const m = /^mcp(?:__|:)night(?:__|\/)(.+)$/.exec(n); return m ? `usando ${m[1].replace(/__/g, ', ').replace(/_/g, ' ')}` : `${nomes[n] || n} ${alvo}`.trim(); };

const caminhoNaPasta = (bot, a) => { const p = a.replace(/\\/g, '/'); return p.startsWith('/') || /^[a-z]:/i.test(p) ? p.split(new RegExp(`/bots/${bot}/`)).at(-1) : p.replace(/^\.\//, ''); };
/** Arquivos de um bot, para abrir com um toque. */
const chipsDe = (bot, arquivos) => h('div.chips', arquivos.map((a) => { const rel = caminhoNaPasta(bot, a); return h('a.chip', app.resumo.pessoa ? { href: '#', onclick: async (x) => { x.preventDefault(); const j = open('', '_blank'); try { j.location = (await ler('arquivo', { bot, caminho: rel })).url; } catch (y) { j.close(); recado(y.message, true); } } } : { href: `#/arquivo/${bot}/${rel.split('/').map(encodeURIComponent).join('/')}`, title: rel }, icone('docs'), /^turno-.*\/resposta\.md$/.test(rel) ? 'Texto completo' : rel.split('/').at(-1)); }));
/** O que ele mostrou no meio do trabalho: a imagem aparece ali, o resto abre com um toque. */
function mostra(x) {
  const fotos = x.arquivos.filter((a) => /\.(png|jpe?g|webp|gif)$/i.test(a));
  return h('div.mostra', h('p', h('strong', `${nomeDe(x.bot)}: `), x.print ? traduzir('Print da tela') : x.texto), fotos.map(a =>
    h('img', { alt: a.split('/').at(-1), width: 480, height: 320, miniatura: true,
      src: async () => (await ler('arquivo', { bot: x.bot, caminho: caminhoNaPasta(x.bot, a) })).url })), x.arquivos.length ? chipsDe(x.bot, x.arquivos) : null);
}

function detalhe(m) {
  const x = m.meta; const partes = [];
  if (x.arquivos?.length) partes.push(chipsDe(m.autor, x.arquivos));
  const anteriores = x.mostras?.filter((a) => !a.print);
  // De manhã a entrega fica à vista, item por item, sem abrir nada.
  if (x.turno) partes.push(...(anteriores || []).map(mostra), h('a.b', { href: '#/turno' }, icone('turno'), 'Ver o turno inteiro'));
  else if (anteriores?.length) partes.push(h('details.passos', h('summary', 'O que foi mostrado no caminho'), anteriores.map(mostra)));
  const linhas = [
    x.prova ? ['Como conferiu', x.prova] : null, x.falta ? ['O que faltou', x.falta.join('; ')] : null, x.gravado?.length ? ['Na gravação', x.gravado.join('; ')] : null,
    x.erro ? ['O que o programa disse', x.erro] : null, x.tokens ? ['Gastou', `${mil(x.tokens)} tokens`] : null, x.recusados?.length ? ['Recusado', x.recusados.join('; ')] : null].filter(Boolean);
  for (const g of x.guardou || []) partes.push(h('p.guardou', icone('habilidades'), h('span', `Guardei: ${g.texto}`), acao('b.lk', 'Desfazer', async (b) => { const r = await fazer('memoria-tirar', { id: g.id, original: g.texto }); b.closest('.guardou').replaceChildren(traduzir(r.texto)); })));
  for (const g of x.aprendeu || []) partes.push(h('p.guardou', icone('certo'), h('span', `Aprendi: ${g.texto}`), acao('b.lk', 'Desfazer', async (b) => { const r = await fazer('licao-desfazer', { id: g.id, original: g.original ?? g.texto, versao: g.versao }); b.closest('.guardou').replaceChildren(traduzir(r.texto)); })));
  for (const g of x.mudancas || []) partes.push(h('p.guardou', icone('equipe'), h('span', `Mudei no time: ${g.texto}`), acao('b.lk', 'Desfazer', async (b) => { const r = await fazer('desfazer-mudanca', { id: g.id }); b.closest('.guardou').replaceChildren(r.texto); })));
  const contexto = x.rodada && !app.resumo.pessoa && contextoDaResposta(x.rodada);
  if (x.passos?.length || linhas.length || contexto) {
    partes.push(h('details.passos', { ontoggle: contexto?.abrir }, h('summary', ['Ver o que ele fez', x.segundos >= 60 ? `${Math.round(x.segundos / 60)} min` : null, x.motor ? `com o ${IA[x.motor]}` : null, ...[...new Set((x.partes || []).map((p) => `${p.tipo} com o ${IA[p.motor]}`))]].filter(Boolean).join(', ')),
      contexto?.el, linhas.map(([a, b]) => h('p', h('strong', `${a}: `), b)),
      x.passos ? h('ol', x.passos.map((p) => h('li', { class: p.erro ? 'erro' : '' }, passoCurto(`${p.nome}: ${p.alvo}`)))) : null));
  }
  return partes;
}

function vivo(m, v) {
  if (v?.rascunho && m.estado === 'trabalhando') return h('div.vivo-c', { 'aria-live': 'off' }, markdown(v.rascunho, { id: m.id, parcial: true }));
  const passo = h('span', app.resumo.pedindo?.includes(m.autor) ? 'esperando o seu sim' : v?.ferramenta ? passoCurto(v.ferramenta) : v?.ajuda?.some((a) => a.estado === 'trabalhando') ? 'esperando a resposta' : 'pensando'); const tempo = h('span.tempo', { dados: { desde: v?.desde || m.mudouEm } }, duracao(v?.desde || m.mudouEm));
  const falas = v?.falas || [];
  return h('div.vivo-c', { 'aria-live': 'off' }, falas.map((f) => markdown(f)), (v?.mostras || []).map(mostra), h('div.vivo', h('span.onda', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), passo, tempo));
}

/** Perguntas de tocar: uma por vez; na última, vai tudo junto. Sempre dá para escrever outra resposta. */
export function perguntas(m, depois) {
  const ps = m.meta.perguntas; if (!ps?.length) return null;
  if (m.meta.respondida) return h('div.respondida', ps.map((p, i) => (m.meta.respondida[i] ? h('p', icone('certo'), h('span', ps.length > 1 ? `${p.pergunta} ` : ''), h('strong', m.meta.respondida[i])) : null)));
  if (app.resumo.pessoa) return h('div.perguntas', ps.map((p) => h('p', p.pergunta)));
  const caixa = h('div.perguntas'); const dadas = []; let n = 0;
  const mostra = () => {
    const p = ps[n]; const outra = h('input', { type: 'text', maxLength: 1000, placeholder: 'Outra resposta', 'aria-label': 'Outra resposta' });
    const da = async (t) => { if (!t) return; dadas[n] = t; if (n < ps.length - 1) { n++; mostra(); } else { try { await fazer('responder-perguntas', { id: m.id, respostas: dadas }); await depois?.(); } catch (e) { recado(e.message, true); } } };
    trocar(caixa, h('p.perg', h('strong', p.pergunta), ps.length > 1 ? h('span.sub', `${n + 1} de ${ps.length}`) : null),
      p.opcoes.map((o, i) => h('button.opcao', { type: 'button', onclick: () => da(o.texto) }, h('span.letra', 'ABCDE'[i]), h('span', h('strong', o.texto), o.detalhe ? h('small', o.detalhe) : null))),
      h('form.em-linha', { onsubmit: (e) => { e.preventDefault(); da(outra.value.trim()); } }, outra, h('button.b', 'Responder')), n ? h('button.b.lk', { type: 'button', onclick: () => { n--; mostra(); } }, 'Voltar') : null);
  };
  mostra(); return caixa;
}

/** Ele já respondeu, mas alguém ainda está com uma parte. */
const andando = (m) => m.estado === 'feita' && !!m.meta.ajuda?.some((a) => a.estado === 'trabalhando');

function repetirTrabalho(m) {
  if (app.resumo.pessoa || m.estado !== 'feita' || !m.meta.pedido || andando(m) || m.meta.ajudaPendente ||
      m.meta.avisoLimite || (m.meta.status && m.meta.status !== 'pronto') || !app.resumo.bots.some(b => b.nome === m.autor)) return;
  return { texto: 'Repetir este trabalho', fn: async () => {
    // O pedido pode estar fora da página atual ou ter chegado em partes.
    const ids = new Set([m.meta.pedido, ...(m.meta.juntos || []), ...(m.meta.rotasWhatsApp || [])]);
    const partes = await Promise.all([...ids].map(id => ler('mensagem', { id })));
    const pedido = partes.filter(p => p.autor === 'voce' && p.canal === m.canal && !p.meta.pessoaId)
      .sort((a, b) => a.seq - b.seq).map(p => p.texto.trim()).join('\n').trim();
    if (!pedido) throw Error('Não encontrei o texto do pedido original.');
    await editorDeRotina({ bot: m.autor, titulo: pedido.split('\n')[0].slice(0, 48), pedido });
  } };
}

function guardarComoHabilidade(m) {
  if (app.resumo.pessoa || m.estado !== 'feita' || m.meta.status !== 'pronto' || !m.meta.rodada || !m.meta.passos?.length || andando(m)) return;
  const lider = app.resumo.bots.find(b => b.comanda);
  if (!lider) return;
  return { texto: 'Guardar como habilidade', fn: async () => {
    const canal = 'bot:' + lider.nome;
    await fazer('enviar', { canal, texto: `Use habilidade_do_trabalho com a rodada ${m.meta.rodada} e prepare uma habilidade para ${m.autor}. Ensaie e me mostre antes de instalar.` });
    app.ir('#/conversa/' + encodeURIComponent(canal));
  } };
}

/** Uma mensagem. `ctx`: vivos (id -> estado), fios (id -> n), noFio. */
function linhaDeMensagem(m, ctx, junto) {
  const eu = app.resumo.pessoa || ''; const deGente = m.autor === 'voce'; const meu = deGente && (m.meta.pessoa || '') === eu; const nomeDele = deGente && !meu ? m.meta.pessoa || app.resumo.dono || 'Dono' : null; const b = meu ? null : app.bot(m.autor);
  const vivoAgora = ctx.vivos.get(m.id);
  const cartao = !eu && !deGente && (m.meta.ajuda?.length || vivoAgora?.ajuda?.length || m.meta.filhos?.length)
    ? (ctx.ajudantes ??= criarAjudantes(app, passoCurto)).cartao(m, vivoAgora) : null;
  const corpo = m.estado === 'fila' ? h('p.sub', ctx.ocupado?.(m.autor) ? `Na fila. ${nomeDe(m.autor)} está terminando outro trabalho.` : 'Já vai responder.')
    : m.estado === 'trabalhando' ? vivo(m, vivoAgora) : [deGente ? null : (m.meta.falas || []).map((f) => h('div.fala', markdown(f))), m.texto ? markdown(m.meta.avisoLimite ? traduzir(m.texto) : m.texto, { id: m.id }) : null, anexos(m.anexos), deGente ? null : perguntas(m), deGente ? null : m.meta.mostras?.filter((a) => a.print || andando(m)).map(mostra), deGente ? null : detalhe(m)];
  const st = !andando(m) && !deGente && STATUS[m.meta.status] ? h('span.selo', { class: m.meta.status }, STATUS[m.meta.status]) : m.estado === 'falhou' ? h('span.selo.bloqueado', 'Falhou') : m.estado === 'parada' ? h('span.selo', 'Parada') : null;
  const acoes = [];
  if (eu && (m.estado === 'trabalhando' || m.estado === 'fila') && ctx.meus?.has(m.meta.pedido)) acoes.push(acao('b.p', 'Parar', () => fazer('parar-mensagem', { id: m.id })));
  if (eu) { /* o resto é do dono */ } else if (m.estado === 'trabalhando' && m.autor !== 'night') acoes.push(acao('b.p', 'Parar', () => fazer('parar-mensagem', { id: m.id })));
  if (!eu && andando(m)) acoes.push(acao('b.p', 'Parar', () => fazer('parar-mensagem', { id: m.id })));
  if (!eu && m.estado === 'fila') acoes.push(acao('b.p', 'Tirar da fila', () => fazer('parar-mensagem', { id: m.id })));
  if (!eu && !m.meta.seguiu && m.meta.ofertaClaudeAte > Date.now()) acoes.push(acao('b.p', 'Sim, usar Claude só desta vez', () => fazer('claude-uma-vez', { id: m.id })));
  if (!eu && !deGente && !m.meta.seguiu && (m.estado === 'falhou' || m.estado === 'parada' || (m.estado === 'feita' && STATUS[m.meta.status]))) acoes.push(acao('b.p', m.autor === 'night' ? 'Tentar de novo' : 'Continuar', () => fazer('de-novo', { id: m.id }).then(() => null)));
  if (m.meta.desbloqueia && m.meta.status === 'bloqueado') acoes.unshift(h('p.desbloqueia', h('strong', 'Para continuar: '), m.meta.desbloqueia));
  if (m.meta.naoSaiu && !m.meta.seguiu) acoes.unshift(h('p.desbloqueia', 'Parte do trabalho não chegou a quem ia fazer, e ninguém começou. Toque em Continuar.'));
  const pronto = m.estado === 'feita' || m.estado === 'falhou';
  const textoFora = graficosEmTexto(m.texto);
  const repetir = repetirTrabalho(m); const denunciar = !deGente && denuncia(textoFora, nomeDe(m.autor));
  return h('article.msg', { id: `m-${m.id}`, dados: repetir ? { repetir: '1' } : undefined, class: `${meu ? 'minha' : ''} ${junto ? 'junto' : ''}` },
    junto ? h('span.av-esp', h('time', hora(m.criadoEm))) : deGente ? h('span.av.eu', { 'aria-hidden': 'true' }, (nomeDele || eu || app.resumo.dono || 'Você')[0].toUpperCase()) : avatar(b, '', m.estado === 'trabalhando' ? (app.resumo.pedindo?.includes(m.autor) ? 'pede' : 'anda') : ''),
    h('div.msg-c', junto ? null : h('div.msg-q', h('strong', meu ? 'Você' : nomeDele || nomeDe(m.autor)), h('time', { title: new Date(m.criadoEm).toLocaleString('pt-BR') }, hora(m.criadoEm)), m.meta.rotina ? h('span.selo', 'rotina') : null), m.meta.whatsapp ? h('span.selo', 'WhatsApp') : null, st,
      corpo, cartao, acoes.length ? h('div.acoes', acoes) : null,
      m.reacoes.length ? h('div.reacoes', m.reacoes.map((r) => acao('reacao', r.emoji, () => fazer('reagir', { id: m.id, emoji: r.emoji }).then(() => null), { 'aria-label': `Tirar ${r.emoji}` }))) : null,
      !ctx.noFio && ctx.fios[m.id] ? h('button.lk.abre-fio', { type: 'button', onclick: () => abrirFio({ canal: m.canal, id: m.id }) }, icone('fio'), `${ctx.fios[m.id]} no fio`) : null),
    pronto ? h('div.msg-a', iconeBtn('rir', 'Reagir', (b2) => { menu(b2, EMOJIS.map((e) => ({ texto: e, fn: () => fazer('reagir', { id: m.id, emoji: e }).then(() => null) }))); }), iconeBtn('copiar', 'Copiar', (b2) => { copiar(textoFora, b2); }), ctx.noFio ? null : iconeBtn('fio', 'Responder num fio', () => { abrirFio({ canal: m.canal, id: m.fio || m.id }); }),
      eu ? null : iconeBtn('pontos', 'Mais', (b2) => { menu(b2, [repetir, { texto: 'Virar tarefa', fn: () => fazer('tarefa-nova', { titulo: textoFora.split('\n')[0].slice(0, 200), detalhe: textoFora, dono: meu ? (ctx.canal.bots[0] || app.resumo.bots[0]?.nome) : m.autor === 'night' ? app.resumo.bots[0]?.nome : m.autor }).then(() => ({ texto: 'Tarefa criada em A fazer.' })) }, { texto: 'Guardar como documento', fn: async () => { const d = await fazer('doc-novo', { titulo: textoFora.split('\n')[0].replace(/[#*]/g, '').trim().slice(0, 80), corpo: m.texto }); app.ir(`#/doc/${d.id}`); } }, guardarComoHabilidade(m), { texto: 'Guardar na memória', fn: () => fazer('memoria-por', { texto: textoFora.slice(0, 500), bot: meu || m.autor === 'night' ? '' : m.autor }) }, denunciar && { texto: 'Denunciar resposta', fn: () => { open(denunciar, '_blank'); } }]); })) : null);
}
/** Lista de mensagens + caixa de escrever; serve para a conversa e para o fio. */
function painel(raiz, canal, fio) {
  const ctx = { vivos: new Map(), fios: {}, noFio: !!fio, canal, ocupado: (b) => app.resumo.vivos.some((v) => v.bot === b && !v.frente) };
  let msgs = []; let maisAntigas = true; let carregando = null;
  const lista = h('div.msgs', { role: 'log', 'aria-label': 'Mensagens' }); const rola = h('div.rola', lista);
  const noFim = () => rola.scrollHeight - rola.scrollTop - rola.clientHeight < 120;
  const pagina = 60, abertas = new Map(), linhas = new Map();
  // As ativas preservadas antes da janela contínua não são o cursor da paginação.
  let fixas = 0;
  let repouso, pendente = false, saiu = false;
  // Recebeu a palavra na ligação e não tinha nada a acrescentar.
  const oculta = m => m.meta.semNovidade || (!m.meta.ajuda?.length && !m.meta.filhos?.length && (m.meta.passado || m.meta.fala) && /^[\s\-–—.]*(?:[-–—]\s*ok[.!]?)?$/i.test(m.texto || '-') && m.estado === 'feita');
  const selecionada = el => {
    const s = document.getSelection?.();
    return s && !s.isCollapsed && s.containsNode(el, true);
  };
  const guardarDetalhes = (id, el) => {
    const estados = [...el.querySelectorAll('details')].map(d => d.open);
    if (estados.some(Boolean)) abertas.set(id, estados); else abertas.delete(id);
  };
  const montar = (m, junto) => {
    const el = linhaDeMensagem(m, ctx, junto);
    const estados = abertas.get(m.id);
    if (estados) el.querySelectorAll('details').forEach((d, i) => { d.open = !!estados[i]; });
    return { el, m, junto, fios: ctx.fios[m.id], vivo: ctx.vivos.get(m.id) };
  };
  // Não desmonte texto selecionado nem um formulário que está sendo preenchido.
  const emUso = el => selecionada(el) || (el.contains(document.activeElement) && !document.activeElement.closest('[data-leitura]'));
  const agendar = () => {
    if (msgs.length - fixas <= pagina || saiu) return;
    clearTimeout(repouso);
    repouso = setTimeout(() => {
      if (!noFim() || carregando || msgs.length - fixas <= pagina) return;
      const antigas = msgs.slice(0, -pagina);
      const foco = document.activeElement;
      if (antigas.some(m => {
        const el = linhas.get(m.id)?.el;
        return el && (el.contains(foco) || selecionada(el));
      })) {
        pendente = true;
        return;
      }
      const manter = antigas.filter(ativa);
      fixas = manter.length;
      msgs = [...manter, ...msgs.slice(-pagina)];
      maisAntigas = true;
      pinta(false, 'reduzir');
    }, 350);
  };
  const pinta = (forcar, modo) => {
    const restaurar = guardarLeitura(lista, rola);
    const fim = forcar || (!modo && noFim() && !selecionada(lista)), topo = rola.scrollTop, alt = rola.scrollHeight;
    const out = [], presentes = new Set();
    let ant = null;
    ctx.meus = new Set(msgs.filter(m => m.autor === 'voce' && m.meta.pessoa === app.resumo.pessoa).map(m => m.id));
    for (const m of msgs) {
      if (oculta(m)) continue;
      let linha = linhas.get(m.id);
      if (!ant || new Date(ant.criadoEm).toDateString() !== new Date(m.criadoEm).toDateString()) {
        out.push(linha?.data || h('div.dia', h('span', dia(m.criadoEm))));
        ant = null;
      }
      const junto = !!ant && ant.autor === m.autor && ant.meta.pessoa === m.meta.pessoa && new Date(m.criadoEm) - new Date(ant.criadoEm) < 300_000 && !m.meta.rotina;
      if (!linha || linha.m !== m || linha.junto !== junto || linha.fios !== ctx.fios[m.id] || linha.vivo !== ctx.vivos.get(m.id)) {
        if (linha?.el && emUso(linha.el)) pendente = true;
        else {
          if (linha?.el) guardarDetalhes(m.id, linha.el);
          linha = montar(m, junto);
          linhas.set(m.id, linha);
        }
      }
      linha.data = ant ? null : out.at(-1);
      out.push(linha.el);
      presentes.add(m.id);
      ant = m;
    }
    for (const [id, linha] of linhas) if (!presentes.has(id)) {
      guardarDetalhes(id, linha.el);
      linhas.delete(id);
      ctx.vivos.delete(id);
    }
    if (!msgs.length) out.push(boasVindas(canal));
    if (!lista.firstChild) trocar(lista, ...out);
    else {
      // A ordem por sequência nunca muda. Insira só os novos nós entre os antigos.
      const manter = new Set(out);
      for (let el = lista.firstChild, prox; el; el = prox) {
        prox = el.nextSibling;
        if (!manter.has(el)) el.remove();
      }
      let ref = lista.firstChild;
      for (const el of out) {
        if (el === ref) ref = ref.nextSibling;
        else lista.insertBefore(el, ref);
      }
    }
    rola.scrollTop = fim ? rola.scrollHeight : topo + (modo ? rola.scrollHeight - alt : 0);
    restaurar(!forcar && !modo);
    if (fim) agendar();
  };
  const substituir = (el, novo) => {
    const fim = noFim() && !selecionada(lista), topo = rola.scrollTop;
    const acima = !fim && el.getBoundingClientRect().bottom <= rola.getBoundingClientRect().top;
    const alt = acima ? rola.scrollHeight : 0;
    el.replaceWith(novo);
    rola.scrollTop = fim ? rola.scrollHeight : topo + (acima ? rola.scrollHeight - alt : 0);
    return acima;
  };
  const atualizar = m => {
    const linha = linhas.get(m.id);
    if (!linha?.el) return pinta();
    if (emUso(linha.el)) { pendente = true; return; }
    if (oculta(m)) return pinta();
    const restaurar = guardarLeitura(lista, rola);
    guardarDetalhes(m.id, linha.el);
    const nova = montar(m, linha.junto);
    nova.data = linha.data;
    linhas.set(m.id, nova);
    const acima = substituir(linha.el, nova.el);
    restaurar(!acima);
    if (noFim()) agendar();
  };
  const retomar = () => {
    if (!pendente || saiu || selecionada(lista)) return;
    pendente = false;
    pinta();
  };
  document.addEventListener('selectionchange', retomar);
  lista.addEventListener('focusout', () => { if (pendente) queueMicrotask(retomar); });
  let relendo = 0;
  const li = () => { if (!saiu && !relendo && document.visibilityState === 'visible') fazer('li', { canal: canal.id }).catch(() => {}); };
  const ativa = m => m.estado === 'trabalhando' || m.estado === 'fila' || andando(m);
  const reler = async id => {
    relendo++;
    try {
      const m = await ler('mensagem', { canal: canal.id, id });
      const i = msgs.findIndex(x => x.id === id);
      if (saiu || i < 0 || m.mudouEm < msgs[i].mudouEm) return;
      msgs[i] = m;
      if (!ativa(m)) ctx.vivos.delete(m.id);
      atualizar(m);
    } finally { relendo--; }
    li();
  };
  const cursosDaPagina = r => {
    for (const c of r.cursos || []) {
      if (!msgs.some(m => m.id === c.id && m.estado === 'trabalhando')) continue;
      const vivo = ctx.vivos.get(c.id);
      if (!vivo || (c.revisao ?? 0) > (vivo.revisao ?? 0)) {
        ctx.vivos.set(c.id, { ...r.vivos.find(v => v.bot === c.bot && !v.frente), ...c });
      }
    }
  };
  const mesclarPagina = (recebidas, anteriores) => recebidas.map(m => {
    const anterior = anteriores.get(m.id);
    const igual = anterior && anterior.mudouEm === m.mudouEm && anterior.estado === m.estado && anterior.texto === m.texto;
    const atual = igual || anterior?.mudouEm > m.mudouEm ? anterior : m;
    if (!ativa(atual)) ctx.vivos.delete(atual.id);
    return atual;
  });
  let leitura = 0, aplicada = 0;
  const carregar = async (forcar, inicial, reconectou) => {
    const vez = ++leitura;
    if (reconectou) ctx.vivos.clear();
    const r = inicial ?? await ler('mensagens', { canal: canal.id, fio });
    if (saiu || vez < aplicada) return;
    aplicada = vez;
    const anteriores = new Map(msgs.map(m => [m.id, m]));
    const novas = mesclarPagina(r.mensagens, anteriores);
    let antigas = novas.length < pagina ? [] : msgs.filter(m => m.seq < novas[0].seq);
    if (novas.length < pagina || !anteriores.has(novas[0].id)) {
      // Sem sobreposição, volte a paginar a partir da página nova.
      antigas = antigas.filter(ativa);
      fixas = antigas.length;
      maisAntigas = novas.length === pagina;
    }
    msgs = [...antigas, ...novas];
    ctx.fios = r.fios || {};
    cursosDaPagina(r);
    if (reconectou) for (const m of antigas) if (ativa(m) && !ctx.vivos.has(m.id)) reler(m.id).catch(() => {});
    pinta(forcar); li();
    return r.cursos;
  };
  rola.addEventListener('scroll', async () => {
    agendar();
    if (rola.scrollTop > 80 || !maisAntigas || carregando || !msgs.length) return;
    carregando = 'antes';
    const antes = msgs[fixas].seq;
    try {
      const r = await ler('mensagens', { canal: canal.id, fio, antes });
      if (saiu || msgs[fixas]?.seq !== antes || noFim()) return;
      maisAntigas = r.mensagens.length === pagina;
      const preservadas = msgs.slice(0, fixas);
      const fora = preservadas.filter(m => maisAntigas && m.seq < r.mensagens[0].seq);
      const recebidas = fixas ? mesclarPagina(r.mensagens, new Map(preservadas.map(m => [m.id, m]))) : r.mensagens;
      msgs.splice(0, fixas, ...fora, ...recebidas);
      fixas = fora.length;
      cursosDaPagina(r);
      pinta(false, 'antes');
    } finally { carregando = null; if (noFim()) agendar(); }
  });
  const relogio = setInterval(() => { for (const t of lista.querySelectorAll('.tempo')) t.textContent = duracao(t.dataset.desde); }, 1000);
  document.addEventListener('visibilitychange', li);
  const caixa = compositor(canal, fio, async (d) => {
    await fazer('enviar', { canal: canal.id, fio, ...d });
    carregar(true).catch(e => recado(e.message, true));
  }, () => msgs);
  const pedidos = h('div.pedidos'); const projeto = h('div.projeto-c'); juntar(raiz, rola, pedidos, projeto, caixa.e);
  const barra = () => { if (!fio && !app.resumo.pessoa && canal.tipo === 'grupo') { const fim = noFim(); barraDoProjeto(projeto, canal, () => { barra(); carregar(true); }).then(() => { if (fim) rola.scrollTop = rola.scrollHeight; }, () => {}); } }; barra();
  // O bot parado esperando o seu sim mostra o pedido aqui mesmo.
  const aprovacoes = async () => { if (app.resumo.pessoa) return; const l = (await ler('inicio')).aprovacoes.filter((a) => (a.canal ? a.canal === canal.id : canal.bots.includes(a.bot))); const fim = noFim(); if (pedidos.contains(document.activeElement) && l.length === pedidos.childElementCount) return; trocar(pedidos, l.map((a) => cartaoDeAprovacao(a))); caixa.dica(l.length ? 'Sim, não ou o que mudar' : null); if (fim) rola.scrollTop = rola.scrollHeight; };
  if (!fio) aprovacoes().catch(() => {});
  return {
    carregar, reconectar: () => carregar(false, null, true), foco: caixa.foco,
    ouvir: (e) => {
      if (saiu) return;
      if (!fio && e.tipo === 'mudou' && e.o === 'aprovacoes') aprovacoes().catch(() => {});
      if (e.tipo === 'mensagem' && e.canal === canal.id) {
        const atual = msgs.find(m => m.id === e.id);
        // Rascunho de outro fio não tem linha aqui, então a limpeza da lista não o alcança.
        if (!atual) ctx.vivos.delete(e.id);
        if (atual && ativa(atual)) reler(e.id).catch(() => {});
        else carregar().catch(() => {});
      }
      if (e.tipo === 'resumo') {
        const atual = app.resumo.canais.find(x => x.id === canal.id);
        if (atual) canal.bots = atual.bots;
        barra();
      }
      if (e.tipo === 'mudou' && e.o === 'canais') {
        msgs = [];
        fixas = 0;
        ctx.vivos.clear();
        carregar().catch(() => {});
      }
      if (e.tipo === 'vivo' && e.canal === canal.id) {
        const linha = linhas.get(e.id);
        const m = linha?.m;
        if (m && !ativa(m)) return;
        const anterior = ctx.vivos.get(e.id);
        if (e.revisao < anterior?.revisao) return;
        const atual = e.posicao > 0 ? { ...anterior, ...e } : juntarAtualizacao(anterior, e);
        ctx.vivos.set(e.id, atual);
        if (!linha) return;
        if (selecionada(linha.el)) { pendente = true; return; }
        if (e.ajuda?.length && !app.resumo.pessoa) {
          if (!ctx.ajudantes?.atualizar(lista, rola, m, atual)) return atualizar(m);
        }
        linha.vivo = atual;
        if (e.frente) return;
        const el = linha.el.querySelector('.vivo-c');
        if (el) substituir(el, vivo(m, atual));
      }
    },
    sair: () => { saiu = true; clearTimeout(repouso); document.removeEventListener('selectionchange', retomar); clearInterval(relogio); document.removeEventListener('visibilitychange', li); caixa.sair(); },
  };
}
/** Pedidos que mostram do que o Dr. Lune é capaz, para quem ainda não sabe o que pedir. */
export const EXEMPLOS = ['Modela uma oferta de até R$ 50 para mim', 'Acha algo que dê dinheiro com pouco investimento', 'Cria um bot que me ajuda toda semana'];
function boasVindas(c) {
  const b = c.tipo === 'direto' ? app.bot(c.nome) : null;
  const ex = c.id === 'night' ? ['O que está rodando agora?', 'Pesquisa a cotação do dólar hoje', 'Quais bots eu tenho?'] : b?.comanda ? EXEMPLOS : b ? ['O que você faz e o que precisa de mim?'] : [];
  return h('div.vazio.ini', b ? avatar(b, 'grande') : rosto(c), h('p.vazio-t', nomeDaConversa(c)), h('p.sub', c.id === 'night' ? 'Pesquisa, resume o que está acontecendo e passa trabalho para os bots.' : b?.titulo || c.topico || `Com ${c.bots.map(nomeDe).join(', ')}.`),
    ex.length ? h('div.chips', ex.map((t) => h('button.chip', { type: 'button', onclick: () => { const ta = $('.escreve textarea'); ta.value = t; ta.focus(); ta.dispatchEvent(new Event('input')); } }, t))) : null);
}

export function compositor(canal, fio, enviar, mensagens) {
  const chave = `${canal.id}/${fio || ''}`; let arqs = rascunhos.get(chave)?.arqs || [];
  const ta = h('textarea', { rows: 1, placeholder: matchMedia('(max-width: 760px)').matches ? 'Mensagem' : canal.tipo === 'grupo' ? `Mensagem para ${canal.nome}. Use @ para chamar um bot` : `Mensagem para ${nomeDe(canal.nome)}`, 'aria-label': 'Mensagem', value: rascunhos.get(chave)?.texto || '' });
  const chips = h('div.arqs'); const sug = h('div.sug', { hidden: true, role: 'listbox' });
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { por([...input.files]); input.value = ''; } });
  const mandar = h('button.ib.mandar', { type: 'submit', 'aria-label': 'Enviar', title: 'Enviar' }, icone('enviar'));
  let gravacao, saiu = false;
  const altura = () => {
    if (saiu) return;
    ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
    rascunhos.set(chave, { texto: ta.value, arqs: arqs.some(a => a.tocador) ? arqs : [] });
    mandar.disabled = !!gravacao || (!ta.value.trim() && !arqs.length);
  };
  const pintaArqs = () => {
    if (saiu) return;
    trocar(chips, ...arqs.map(a => {
      const tirar = () => { liberar(a); arqs = arqs.filter(x => x !== a); pintaArqs(); };
      const nome = a.erro ? `${a.nome}: ${a.erro}` : a.anexo ? a.nome : `${a.nome}…`;
      return a.tocador ? h('div.ouvir-recado', a.tocador, h('button.b', { type: 'button', onclick: tirar }, 'Descartar'))
        : h('span.chip', { class: a.erro ? 'erro' : '' }, nome, h('button', { type: 'button', 'aria-label': `Tirar ${a.nome}`, onclick: tirar }, icone('x')));
    }));
    altura();
  };
  const por = (fs) => {
    const erro = erroDosAnexos(arqs, fs, gravacao ? 1 : 0, !!app.resumo.pessoa);
    if (erro) return recado(erro, true);
    for (const f of fs) arqs.push(prepararAnexo(f, pintaArqs));
    pintaArqs();
  };
  const ditar = ditado(ta, altura);
  const acoes = h('div.voz-escrita', h('button.b', { type: 'button', onclick: () => {
    if (f.dataset.indo || gravacao) return;
    if (arqs.length >= 10) return recado('Tire um anexo antes de gravar.', true);
    if (ditar?.classList.contains('gravando')) ditar.click();
    const pronto = arquivo => {
      gravacao.e.replaceWith(acoes);
      gravacao = null;
      if (arquivo) arqs.push(gravado(arquivo));
      pintaArqs();
    };
    const naLigacao = gravarNaLigacao('', pronto);
    gravacao = naLigacao === false ? gravarRecado(pronto) : naLigacao;
    if (gravacao) { acoes.replaceWith(gravacao.e); altura(); }
  } }, icone('onda'), 'Gravar recado'), ditar);
  let ops = []; let sel = 0;
  const fechaSug = () => { sug.hidden = true; ops = []; };
  const usa = (n) => { const p = ta.selectionStart; const antes = ta.value.slice(0, p).replace(/@[^@\n]*$/, `@${n === 'todos' ? n : app.bot(n).nomeExibicao || n} `); ta.value = antes + ta.value.slice(p); ta.selectionStart = ta.selectionEnd = antes.length; fechaSug(); altura(); ta.focus(); };
  const pintaSug = () => { sug.hidden = !ops.length; trocar(sug, ...ops.map((o, i) => h('button', { type: 'button', role: 'option', class: i === sel ? 'sel' : '', onmousedown: (e) => { e.preventDefault(); usa(o.nome); } }, o.nome === 'todos' ? h('span.av.grupo', '@') : avatar(app.bot(o.nome)), h('strong', nomeDe(o.nome)), h('small', o.titulo)))); };
  ta.addEventListener('input', () => {
    altura();
    const m = canal.tipo === 'grupo' ? /(?:^|\s)@([^@\n]{0,60})$/u.exec(ta.value.slice(0, ta.selectionStart)) : null;
    ops = m ? [...canal.bots.map((b) => ({ nome: b, titulo: app.bot(b).titulo || '' })), { nome: 'todos', titulo: 'o grupo inteiro' }].filter(o => [o.nome, nomeDe(o.nome)].some(n => n.slice(0, m[1].length).localeCompare(m[1], 'pt', { sensitivity: 'base' }) === 0)).slice(0, 7) : []; sel = 0; pintaSug();
  });
  ta.addEventListener('blur', fechaSug);
  ta.addEventListener('keydown', (e) => {
    if (ops.length && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) { e.preventDefault(); if (e.key === 'Escape') return fechaSug(); if (e.key === 'Enter' || e.key === 'Tab') return usa(ops[sel].nome); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + ops.length) % ops.length; return pintaSug(); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); f.requestSubmit(); }
  });
  ta.addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); por(fs); } });
  const f = h('form.escreve', { onsubmit: async (e) => {
    e.preventDefault();
    if (f.dataset.indo || gravacao) return; const t = ta.value.trim(); if (!t && !arqs.length) return;
    f.dataset.indo = '1';
    try {
      const erro = erroDosAnexos(arqs);
      if (erro) throw new Error(erro);
      if (arqs.some(a => a.tocador)) {
        const antes = arqs; ta.value = ''; arqs = []; pintaArqs();
        return await enviarGravado(t, antes, enviar);
      }
      await Promise.all(arqs.map(a => a.espera));
      const falhou = arqs.find(a => a.erro || !a.anexo?.arquivo);
      if (falhou) throw new Error(falhou.erro || 'Tire o arquivo que não subiu e envie de novo.');
      if (!t && !arqs.length) return;
      const antes = arqs; ta.value = ''; arqs = []; pintaArqs();
      try { await enviar({ texto: t, anexos: antes.map(a => a.anexo) }); }
      catch (er) { ta.value = t; arqs = antes; pintaArqs(); throw er; }
    } catch (er) { recado(er.message, true); } finally { delete f.dataset.indo; altura(); ta.focus(); }
  } }, sug, canal.tipo === 'direto' && !app.resumo.pessoa && avisoDoPlano(ta, canal.nome, fio), chips, h('div.escreve-l', h('button.ib', { type: 'button', title: 'Mandar arquivo', 'aria-label': 'Mandar arquivo', onclick: () => input.click() }, icone('clipe')), input, fotoDaTela(por), ta, mandar), acoes);
  const solta = (e) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); if (e.type === 'drop') por([...e.dataTransfer.files]); };
  const v = $('#vista'); if (!fio) { v.addEventListener('dragover', solta); v.addEventListener('drop', solta); }
  pintaArqs();
  requestAnimationFrame(altura);
  const dicaDeSempre = ta.placeholder;
  return { e: f, dica: (t) => { ta.placeholder = t || dicaDeSempre; }, foco: () => { if (!matchMedia('(pointer:coarse)').matches) ta.focus(); }, sair: () => { saiu = true; gravacao?.cancelar(); arqs.forEach(a => a.tocador?.pause()); if (ditar?.classList.contains('gravando')) ditar.click(); v.removeEventListener('dragover', solta); v.removeEventListener('drop', solta); }, mensagens };
}
/** Uma foto da tela ou da janela que a pessoa escolher, para perguntar sobre ela. A captura para assim que a foto sai. */
function fotoDaTela(por) {
  if (!navigator.mediaDevices?.getDisplayMedia || matchMedia('(pointer: coarse)').matches) return null;
  return iconeBtn('tela', 'Mostrar a minha tela', async () => {
    let s; try { s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); } catch (e) { if (e.name === 'NotAllowedError' || e.name === 'AbortError') return; throw new Error('este navegador não deixou mostrar a tela'); }
    try {
      const v = h('video', { muted: true, playsInline: true }); v.srcObject = s; await v.play();
      if (!v.videoWidth) await new Promise((ok, no) => { v.onresize = ok; setTimeout(() => no(new Error('a tela não apareceu; tente de novo')), 5000); });
      const lado = Math.min(1, 2000 / Math.max(v.videoWidth, v.videoHeight)); const c = h('canvas'); c.width = Math.round(v.videoWidth * lado); c.height = Math.round(v.videoHeight * lado); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      const b = await new Promise((ok) => { c.toBlob(ok, 'image/png'); }); por([new File([b], `tela-${new Date().toTimeString().slice(0, 5).replace(':', 'h')}.png`, { type: 'image/png' })]);
    } finally { for (const t of s.getTracks()) t.stop(); }
  });
}
/** Ditar com o reconhecimento de fala do próprio navegador, quando ele tem. */
function ditado(ta, altura) {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R || navigator.userAgent.includes('Electron')) return null;
  let r = null; const b = h('button.b', { type: 'button', 'aria-pressed': 'false' }, icone('mic'), 'Ditar texto');
  const parar = () => { r?.stop(); r = null; b.classList.remove('gravando'); b.setAttribute('aria-pressed', 'false'); };
  b.onclick = () => { if (r) return parar(); const antes = ta.value ? `${ta.value.trimEnd()} ` : ''; r = new R(); r.lang = 'pt-BR'; r.continuous = true; r.interimResults = true; r.onresult = (e) => { ta.value = antes + [...e.results].map((x) => x[0].transcript).join(''); altura(); }; r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') recado('O navegador não deixou usar o microfone.', true); parar(); }; r.onend = parar; r.start(); b.classList.add('gravando'); b.setAttribute('aria-pressed', 'true'); };
  return b;
}

// Uma sequência por mensagem, compartilhada pela conversa e pelo fio. Posições em UTF-16.
export function recomporRascunhos(ouvir, canal, cursos = []) {
  const estados = new Map(), buscando = new Map();
  const sincronizar = cursos => {
    for (const c of cursos || []) {
      const anterior = estados.get(c.id);
      if (!anterior || c.revisao > anterior.revisao) estados.set(c.id, c);
    }
  };
  sincronizar(cursos);
  const receber = e => {
    if (e.tipo === 'mensagem') { estados.delete(e.id); buscando.delete(e.id); }
    if (e.tipo !== 'vivo' || e.revisao === undefined) return ouvir(e);
    if (canal && e.canal !== canal) return;
    const fila = buscando.get(e.id);
    if (fila) { fila.push(e); return; }
    const anterior = estados.get(e.id);
    const texto = anterior?.rascunho ?? '', revisao = anterior?.revisao ?? 0;
    const mudou = e.posicao !== undefined;
    if (e.revisao < revisao || (mudou && e.revisao === revisao)) return;
    if (e.revisao !== revisao + Number(mudou) || (e.posicao > 0 && e.posicao !== texto.length)) {
      const pendentes = [];
      buscando.set(e.id, pendentes);
      // O convidado só tem acesso ao estado filtrado dos grupos dele.
      const lerEstado = app.resumo.pessoa
        ? ler('mensagens', { canal: e.canal }).then(r => r.cursos.find(c => c.id === e.id))
        : ler('rascunho', { canal: e.canal, id: e.id, bot: e.bot });
      lerEstado.then(c => {
        if (buscando.get(e.id) !== pendentes) return;
        buscando.delete(e.id);
        if (!c) return ouvir({ tipo: 'mensagem', canal: e.canal, id: e.id });
        const inteiro = { ...e, ...c, posicao: 0, revisao: c.revisao ?? e.revisao };
        estados.set(e.id, inteiro);
        ouvir(inteiro);
        pendentes.forEach(receber);
      }, () => { if (buscando.get(e.id) === pendentes) buscando.delete(e.id); });
      return;
    }
    const rascunho = mudou ? (e.posicao ? texto : '') + e.trecho : texto;
    estados.set(e.id, { revisao: e.revisao, rascunho });
    ouvir({ ...e, rascunho });
  };
  return { ouvir: receber, sincronizar, limpar() { estados.clear(); buscando.clear(); } };
}

export async function conversa(v, id, fio) {
  const inicial = await ler('mensagens', { canal: id || 'night' });
  if (!v.isConnected) return;
  const { canal } = inicial;
  const b = canal.tipo === 'direto' ? app.bot(canal.nome) : null;
  const topo = h('header.topo.fina', h('button.ib.so-cel', { type: 'button', 'aria-label': 'Conversas', onclick: () => app.ir('#/conversas') }, icone('volta')), rosto(canal),
    h('div.topo-t', h('h1', nomeDaConversa(canal)), h('p.sub.uma', canal.id === 'night' ? 'Conversa, pesquisa e o que está acontecendo' : b?.titulo || canal.topico || canal.bots.map(nomeDe).join(', '))),
    app.resumo.pessoa ? null : h('div.acoes', botaoDeVoz(canal), canal.tipo === 'grupo' ? iconeBtn('ajustes', 'Mudar o grupo', () => { mudarGrupo(canal); }) : canal.id !== 'night' ? h('a.ib', { href: `#/bot/${canal.nome}`, title: 'Página do bot', 'aria-label': 'Página do bot' }, icone('ajustes')) : null));
  juntar(v, topo, b?.comanda && !app.resumo.pessoa ? linhaDaObra() : null);
  const p = painel(v, canal);
  await p.carregar(true, inicial); p.foco();
  if (fio) abrirFio({ canal: canal.id, id: fio });
  const vivos = recomporRascunhos(e => {
    if (e.tipo === 'resumo') {
      topo.querySelector('h1').textContent = nomeDaConversa(canal);
      if (canal.tipo === 'direto' && canal.id !== 'night' && !app.resumo.bots.some(b => b.nome === canal.nome)) app.ir('#/equipe');
    }
    p.ouvir(e); fioAberto?.ouvir(e);
  }, canal.id, inicial.cursos);
  return {
    ouvir: vivos.ouvir,
    reconectar: async () => {
      vivos.limpar();
      const cursos = await Promise.all([p.reconectar(), fioAberto?.reconectar()]);
      cursos.forEach(vivos.sincronizar);
    },
    sair: () => { vivos.limpar(); p.sair(); vezDoFio++; fioAberto?.sair(); fioAberto = null; },
  };
}

let fioAberto = null, vezDoFio = 0;
export async function abrirFio({ canal: id, id: raiz }) {
  const vez = ++vezDoFio;
  const lado = $('#fio'); fioAberto?.sair(); lado.replaceChildren();
  const pendentes = [];
  let caiu = false;
  fioAberto = {
    ouvir: e => { if (e.canal === id) pendentes.push(e); },
    sair() {}, reconectar() { caiu = true; },
  };
  let inicial;
  try { inicial = await ler('mensagens', { canal: id, fio: raiz }); }
  finally { if (vez === vezDoFio) fioAberto = null; }
  if (vez !== vezDoFio) return;
  const { canal } = inicial;
  lado.hidden = false; $('#app').classList.add('com-fio');
  juntar(lado, h('header.topo.fina', h('div.topo-t', h('h1', 'Fio')), h('div.acoes', iconeBtn('x', 'Fechar o fio', () => { fioAberto?.sair(); fioAberto = null; lado.hidden = true; $('#app').classList.remove('com-fio'); }))));
  fioAberto = painel(lado, canal, raiz);
  await fioAberto.carregar(true, inicial);
  if (vez !== vezDoFio || !fioAberto) return;
  pendentes.forEach(fioAberto.ouvir);
  // A conexão caiu enquanto o fio abria: o que chegou nesse meio-tempo só aparece relendo.
  if (caiu) fioAberto.reconectar().catch(() => {});
  fioAberto.foco();
}
