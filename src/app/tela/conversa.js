// A conversa: mensagens, bot trabalhando ao vivo, arquivos, fila, fio, reações e voz.
import { linhaDaObra, $, h, ler, fazer, icone, iconeBtn, acao, avatar, markdown, hora, dia, duracao, tamanho, copiar, recado, menu, janela, mil, trocar, juntar, nomeDe } from './nucleo.js';
import { traduzir } from './idioma.js';
import { app, mudarGrupo, rosto, nomeDaConversa } from './app.js';
import { cartaoDeAprovacao } from './inicio.js';
import { botaoDeVoz, gravarNaLigacao } from './voz.js';
import { enviarGravado, gravado, gravarRecado, liberar, prepararAnexo } from './recado.js';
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
    ? h('button.anexo-img', { type: 'button', 'aria-label': `Abrir ${a.nome}`, onclick: () => janela(a.nome, h('img.inteira', { src: anexoUrl(a), alt: a.nome }), { larga: true }) }, h('img', { src: anexoUrl(a), alt: a.nome, loading: 'lazy' }))
    : a.tipo.startsWith('audio/') ? h('audio', { src: anexoUrl(a), controls: true }) : a.tipo.startsWith('video/') ? h('video', { src: anexoUrl(a), controls: true, preload: 'metadata' })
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
const chipsDe = (bot, arquivos) => h('div.chips', arquivos.map((a) => { const rel = caminhoNaPasta(bot, a); return h('a.chip', app.resumo.pessoa ? { href: '#', onclick: async (x) => { x.preventDefault(); const j = open('', '_blank'); try { j.location = (await ler('arquivo', { bot, caminho: rel })).url; } catch (y) { j.close(); recado(y.message, true); } } } : { href: `#/arquivo/${bot}/${rel.split('/').map(encodeURIComponent).join('/')}`, title: rel }, icone('docs'), rel.split('/').at(-1)); }));
/** O que ele mostrou no meio do trabalho: a imagem aparece ali, o resto abre com um toque. */
function mostra(x) {
  const fotos = x.arquivos.filter((a) => /\.(png|jpe?g|webp|gif)$/i.test(a));
  return h('div.mostra', h('p', h('strong', `${nomeDe(x.bot)}: `), x.print ? traduzir('Print da tela') : x.texto), fotos.map((a) => { const i = h('img', { alt: a.split('/').at(-1), loading: 'lazy' }); ler('arquivo', { bot: x.bot, caminho: caminhoNaPasta(x.bot, a) }).then((r) => { i.src = r.url; }, () => i.remove()); return i; }), x.arquivos.length ? chipsDe(x.bot, x.arquivos) : null);
}

function detalhe(m) {
  const x = m.meta; const partes = [];
  if (x.arquivos?.length) partes.push(chipsDe(m.autor, x.arquivos));
  const anteriores = x.mostras?.filter((a) => !a.print);
  if (anteriores?.length) partes.push(h('details.passos', h('summary', 'O que foi mostrado no caminho'), anteriores.map(mostra)));
  const linhas = [
    x.prova ? ['Como conferiu', x.prova] : null, x.falta ? ['O que faltou', x.falta.join('; ')] : null, x.gravado?.length ? ['Na gravação', x.gravado.join('; ')] : null,
    x.erro ? ['O que o programa disse', x.erro] : null, x.tokens ? ['Gastou', `${mil(x.tokens)} tokens`] : null, x.recusados?.length ? ['Recusado', x.recusados.join('; ')] : null].filter(Boolean);
  for (const f of x.filhos || []) partes.push(h('details.ajudou', h('summary', avatar(app.bot(f.bot)), h('span', `${nomeDe(f.bot)} ajudou`)), markdown(f.texto || 'Sem texto.')));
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
  const frentes = ((m.estado === 'feita' ? m.meta.ajuda : v?.ajuda) || []).filter(a => a.pesquisa && a.estado === 'trabalhando');
  if (frentes.length) {
    return h('div.vivo-c', h('span.sub', frentes.length === 1 ? '1 frente' : frentes.length + ' frentes'), frentes.map(a => {
      const fonte = v?.ajuda?.find(f => f.id === a.id)?.ferramenta || a.ferramenta;
      return h('div.vivo', { dados: { frente: a.id }, style: { 'min-width': '0' } }, h('span.uma', { title: a.objetivo }, a.objetivo), fonte ? h('span.sub.uma', passoCurto(fonte)) : null);
    }));
  }
  if (v?.rascunho && m.estado === 'trabalhando') return h('div.vivo-c', { 'aria-live': 'off' }, markdown(v.rascunho));
  const passo = h('span', app.resumo.pedindo?.includes(m.autor) ? 'esperando o seu sim' : v?.ferramenta ? passoCurto(v.ferramenta) : v?.ajuda?.some((a) => a.estado === 'trabalhando') ? 'esperando a resposta' : 'pensando'); const tempo = h('span.tempo', { dados: { desde: v?.desde || m.mudouEm } }, duracao(v?.desde || m.mudouEm));
  const falas = v?.falas || [];
  return h('div.vivo-c', { 'aria-live': 'off' }, falas.map((f) => markdown(f)), (v?.mostras || []).map(mostra), (v?.ajuda || []).map(ajuda), h('div.vivo', h('span.onda', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), passo, tempo));
}
/** Quem está com uma parte do trabalho agora. */
const ajuda = (a) => h('div.ajuda', { class: a.estado }, avatar(app.bot(a.bot), '', a.estado === 'trabalhando' ? 'anda' : ''), h('span.lin-t', h('strong', a.de === undefined || a.de === a.bot ? nomeDe(a.bot) : `${nomeDe(a.de)} pediu a ${nomeDe(a.bot)}`), h('span.sub.uma', a.objetivo)), a.estado === 'trabalhando' ? h('span.sub', a.ferramenta ? passoCurto(a.ferramenta) : 'trabalhando') : h('span.selo', { class: a.estado === 'feito' ? 'vivo-s' : 'perguntar' }, a.estado === 'feito' ? 'entregou' : 'parou'));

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
  const corpo = m.estado === 'fila' ? h('p.sub', ctx.ocupado?.(m.autor) ? `Na fila. ${nomeDe(m.autor)} está terminando outro trabalho.` : 'Já vai responder.')
    : m.estado === 'trabalhando' || (andando(m) && m.meta.ajuda.some(a => a.pesquisa)) ? vivo(m, ctx.vivos.get(m.id)) : [deGente ? null : (m.meta.falas || []).map((f) => h('div.fala', markdown(f))), m.texto ? markdown(m.meta.avisoLimite ? traduzir(m.texto) : m.texto) : null, anexos(m.anexos), deGente ? null : perguntas(m), deGente ? null : m.meta.mostras?.filter((a) => a.print || andando(m)).map(mostra), andando(m) ? m.meta.ajuda.map(ajuda) : null, deGente ? null : detalhe(m)];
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
  const repetir = repetirTrabalho(m); const denunciar = !deGente && denuncia(m.texto, nomeDe(m.autor));
  return h('article.msg', { id: `m-${m.id}`, dados: repetir ? { repetir: '1' } : undefined, class: `${meu ? 'minha' : ''} ${junto ? 'junto' : ''}` },
    junto ? h('span.av-esp', h('time', hora(m.criadoEm))) : deGente ? h('span.av.eu', { 'aria-hidden': 'true' }, (nomeDele || eu || app.resumo.dono || 'Você')[0].toUpperCase()) : avatar(b, '', m.estado === 'trabalhando' ? (app.resumo.pedindo?.includes(m.autor) ? 'pede' : 'anda') : ''),
    h('div.msg-c', junto ? null : h('div.msg-q', h('strong', meu ? 'Você' : nomeDele || nomeDe(m.autor)), h('time', { title: new Date(m.criadoEm).toLocaleString('pt-BR') }, hora(m.criadoEm)), m.meta.rotina ? h('span.selo', 'rotina') : null), m.meta.whatsapp ? h('span.selo', 'WhatsApp') : null, st,
      corpo, acoes.length ? h('div.acoes', acoes) : null,
      m.reacoes.length ? h('div.reacoes', m.reacoes.map((r) => acao('reacao', r.emoji, () => fazer('reagir', { id: m.id, emoji: r.emoji }).then(() => null), { 'aria-label': `Tirar ${r.emoji}` }))) : null,
      !ctx.noFio && ctx.fios[m.id] ? h('button.lk.abre-fio', { type: 'button', onclick: () => abrirFio({ canal: m.canal, id: m.id }) }, icone('fio'), `${ctx.fios[m.id]} no fio`) : null),
    pronto ? h('div.msg-a', iconeBtn('rir', 'Reagir', (b2) => { menu(b2, EMOJIS.map((e) => ({ texto: e, fn: () => fazer('reagir', { id: m.id, emoji: e }).then(() => null) }))); }), iconeBtn('copiar', 'Copiar', (b2) => { copiar(m.texto, b2); }), ctx.noFio ? null : iconeBtn('fio', 'Responder num fio', () => { abrirFio({ canal: m.canal, id: m.fio || m.id }); }),
      eu ? null : iconeBtn('pontos', 'Mais', (b2) => { menu(b2, [repetir, { texto: 'Virar tarefa', fn: () => fazer('tarefa-nova', { titulo: m.texto.split('\n')[0].slice(0, 200), detalhe: m.texto, dono: meu ? (ctx.canal.bots[0] || app.resumo.bots[0]?.nome) : m.autor === 'night' ? app.resumo.bots[0]?.nome : m.autor }).then(() => ({ texto: 'Tarefa criada em A fazer.' })) }, { texto: 'Guardar como documento', fn: async () => { const d = await fazer('doc-novo', { titulo: m.texto.split('\n')[0].replace(/[#*]/g, '').trim().slice(0, 80), corpo: m.texto }); app.ir(`#/doc/${d.id}`); } }, guardarComoHabilidade(m), { texto: 'Guardar na memória', fn: () => fazer('memoria-por', { texto: m.texto.slice(0, 500), bot: meu || m.autor === 'night' ? '' : m.autor }) }, denunciar && { texto: 'Denunciar resposta', fn: () => { open(denunciar, '_blank'); } }]); })) : null);
}
/** Lista de mensagens + caixa de escrever; serve para a conversa e para o fio. */
function painel(raiz, canal, fio) {
  const ctx = { vivos: new Map(), fios: {}, noFio: !!fio, canal, ocupado: (b) => app.resumo.vivos.some((v) => v.bot === b && !v.frente) };
  let msgs = []; let maisAntigas = true; let carregando = null;
  const lista = h('div.msgs', { role: 'log', 'aria-label': 'Mensagens' }); const rola = h('div.rola', lista);
  const noFim = () => rola.scrollHeight - rola.scrollTop - rola.clientHeight < 120;
  const pinta = (forcar) => {
    const fim = forcar || noFim(); const abertos = new Set([...lista.querySelectorAll('details[open]')].map((d) => d.closest('.msg').id)); const topo = rola.scrollTop; const alt = rola.scrollHeight;
    const out = []; let ant = null; ctx.meus = new Set(msgs.filter((m) => m.autor === 'voce' && m.meta.pessoa === app.resumo.pessoa).map((m) => m.id));
    for (const m of msgs) {
      // Recebeu a palavra na ligação e não tinha nada a acrescentar.
      if (!andando(m) && (m.meta.passado || m.meta.fala || m.meta.ajuda?.some(a => a.pesquisa)) && /^[\s\-–—.]*(?:[-–—]\s*ok[.!]?)?$/i.test(m.texto || '-') && m.estado === 'feita') continue;
      if (!ant || new Date(ant.criadoEm).toDateString() !== new Date(m.criadoEm).toDateString()) { out.push(h('div.dia', h('span', dia(m.criadoEm)))); ant = null; }
      out.push(linhaDeMensagem(m, ctx, ant && ant.autor === m.autor && ant.meta.pessoa === m.meta.pessoa && new Date(m.criadoEm) - new Date(ant.criadoEm) < 300_000 && !m.meta.rotina)); ant = m;
    }
    trocar(lista, ...(msgs.length ? out : [boasVindas(canal)]));
    for (const id of abertos) { const d = document.getElementById(id)?.querySelector('details'); if (d) d.open = true; }
    rola.scrollTop = fim ? rola.scrollHeight : topo + (carregando === 'antes' ? rola.scrollHeight - alt : 0);
  };
  const li = () => { if (document.visibilityState === 'visible') fazer('li', { canal: canal.id }).catch(() => {}); };
  let leitura = 0, aplicada = 0;
  const carregar = async (forcar) => {
    const vez = ++leitura;
    const r = await ler('mensagens', { canal: canal.id, fio });
    if (vez < aplicada) return;
    aplicada = vez;
    const novas = new Map(r.mensagens.map((m) => [m.id, m]));
    msgs = [...msgs.filter((m) => r.mensagens[0] && m.seq < r.mensagens[0].seq), ...novas.values()]; if (msgs.length < 60) maisAntigas = false;
    ctx.fios = r.fios;
    for (const m of novas.values()) if (m.estado !== 'trabalhando' && m.estado !== 'fila' && !andando(m)) ctx.vivos.delete(m.id);
    for (const c of r.cursos || []) if (novas.get(c.id)?.estado === 'trabalhando' && !ctx.vivos.has(c.id)) ctx.vivos.set(c.id, { ...r.vivos.find((v) => v.bot === c.bot && !v.frente), ...c });
    pinta(forcar); li();
  };
  rola.addEventListener('scroll', async () => {
    if (rola.scrollTop > 80 || !maisAntigas || carregando || !msgs.length) return;
    carregando = 'antes';
    try { const r = await ler('mensagens', { canal: canal.id, fio, antes: msgs[0].seq }); if (r.mensagens.length < 60) maisAntigas = false; msgs = [...r.mensagens, ...msgs]; pinta(); } finally { carregando = null; }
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
    carregar, foco: caixa.foco,
    ouvir: (e) => {
      if (!fio && e.tipo === 'mudou' && e.o === 'aprovacoes') aprovacoes().catch(() => {});
      if (e.tipo === 'mensagem' && e.canal === canal.id) {
        const atual = msgs.find(m => m.id === e.id);
        if (atual && (atual.estado === 'trabalhando' || atual.estado === 'fila' || andando(atual))) {
          ler('mensagem', { canal: canal.id, id: e.id }).then(m => {
            const i = msgs.findIndex(x => x.id === e.id);
            if (i < 0 || m.mudouEm < msgs[i].mudouEm) return;
            msgs[i] = m;
            if (m.estado !== 'trabalhando' && m.estado !== 'fila' && !andando(m)) ctx.vivos.delete(m.id);
            pinta(); li();
          }).catch(() => {});
        } else carregar().catch(() => {});
      }
      if (e.tipo === 'resumo') {
        const atual = app.resumo.canais.find(x => x.id === canal.id);
        if (atual) canal.bots = atual.bots;
        barra();
      }
      if (e.tipo === 'mudou' && e.o === 'canais') {
        msgs = [];
        ctx.vivos.clear();
        carregar().catch(() => {});
      }
      if (e.tipo === 'vivo' && e.canal === canal.id) {
        const m = msgs.find(x => x.id === e.id);
        if (m && m.estado !== 'trabalhando' && m.estado !== 'fila' && !andando(m)) return;
        ctx.vivos.set(e.id, e);
        const el = lista.querySelector(`#m-${CSS.escape(e.id)} .vivo-c`);
        if (m && el) {
          const fim = noFim(), topo = rola.scrollTop;
          el.replaceWith(vivo(m, e));
          rola.scrollTop = fim ? rola.scrollHeight : topo;
        }
      }
    },
    sair: () => { clearInterval(relogio); document.removeEventListener('visibilitychange', li); caixa.sair(); },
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
    for (const f of fs.slice(0, 10 - arqs.length - (gravacao ? 1 : 0))) arqs.push(prepararAnexo(f, pintaArqs));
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
      if (arqs.some(a => a.tocador)) {
        const antes = arqs; ta.value = ''; arqs = []; pintaArqs();
        return await enviarGravado(t, antes, enviar);
      }
      await Promise.all(arqs.map(a => a.espera));
      if (arqs.some(a => a.erro)) throw new Error('Tire o arquivo que não subiu e envie de novo.');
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

export async function conversa(v, id, fio) {
  const { canal } = await ler('mensagens', { canal: id || 'night' });
  const b = canal.tipo === 'direto' ? app.bot(canal.nome) : null;
  const topo = h('header.topo.fina', h('button.ib.so-cel', { type: 'button', 'aria-label': 'Conversas', onclick: () => app.ir('#/conversas') }, icone('volta')), rosto(canal),
    h('div.topo-t', h('h1', nomeDaConversa(canal)), h('p.sub.uma', canal.id === 'night' ? 'Conversa, pesquisa e o que está acontecendo' : b?.titulo || canal.topico || canal.bots.map(nomeDe).join(', '))),
    app.resumo.pessoa ? null : h('div.acoes', botaoDeVoz(canal), canal.tipo === 'grupo' ? iconeBtn('ajustes', 'Mudar o grupo', () => { mudarGrupo(canal); }) : canal.id !== 'night' ? h('a.ib', { href: `#/bot/${canal.nome}`, title: 'Página do bot', 'aria-label': 'Página do bot' }, icone('ajustes')) : null));
  juntar(v, topo, b?.comanda && !app.resumo.pessoa ? linhaDaObra() : null);
  const p = painel(v, canal);
  await p.carregar(true); p.foco();
  if (fio) abrirFio({ canal: canal.id, id: fio });
  return { ouvir: (e) => {
    if (e.tipo === 'resumo') {
      topo.querySelector('h1').textContent = nomeDaConversa(canal);
      if (canal.tipo === 'direto' && canal.id !== 'night' && !app.resumo.bots.some(b => b.nome === canal.nome)) app.ir('#/equipe');
    }
    p.ouvir(e); fioAberto?.ouvir(e); }, sair: () => { p.sair(); fioAberto?.sair(); fioAberto = null; } };
}

let fioAberto = null;
export async function abrirFio({ canal: id, id: raiz }) {
  const lado = $('#fio'); fioAberto?.sair(); lado.replaceChildren();
  const { canal } = await ler('mensagens', { canal: id });
  lado.hidden = false; $('#app').classList.add('com-fio');
  juntar(lado, h('header.topo.fina', h('div.topo-t', h('h1', 'Fio')), h('div.acoes', iconeBtn('x', 'Fechar o fio', () => { fioAberto?.sair(); fioAberto = null; lado.hidden = true; $('#app').classList.remove('com-fio'); }))));
  fioAberto = painel(lado, canal, raiz);
  await fioAberto.carregar(true); fioAberto.foco();
}
