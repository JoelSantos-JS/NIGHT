// Início: o que espera por você, quem trabalha agora e o que vem a seguir.
import { h, ler, fazer, postar, estado, acao, avatar, cabeca, duracao, vazio, quando, area, texto, trocar, janela, nomeDe, markdown, hora, icone } from './nucleo.js';
import { app, resumo, faseDe } from './app.js';
import { compositor, EXEMPLOS } from './conversa.js';
import { conviteDaManha } from './rotinas.js';

export const TURNO_LIDO = 'night-turno-lido';
function cartaoDoTurno(t) {
  if (!t) return null;
  const marcado = t.estado === 'marcado', andando = t.estado === 'andando';
  if (!marcado && !andando && (!t.relatorio || localStorage.getItem(TURNO_LIDO) === t.id)) return null;
  const decisoes = t.itens.filter(i => i.decisao || i.estado === 'esperando').length;
  return h('a.lin.tn-cartao', { href: '#/turno' }, icone('turno'), h('span.lin-t',
    h('strong', marcado || andando ? 'Turno da noite' : 'Relatório da manhã'),
    h('span.sub', marcado ? ['Marcado', ' · ', hora(t.inicio), ' → ', hora(t.ate)]
      : andando ? ['Em andamento até', ' ', hora(t.ate)] : 'Turno da noite',
    decisoes ? [' · ', h('span.tn-pede', 'Para você decidir', ' · ', decisoes)] : null)), icone('volta'));
}

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
/** O próximo horário de uma rotina, a partir de agora. */
export function proxima(r) {
  const [hh, mm] = r.hora.split(':').map(Number);
  for (let i = 0; i < 40; i++) { const d = new Date(); d.setDate(d.getDate() + i); d.setHours(hh, mm, 0, 0); if (d > new Date() && (r.diaDoMes !== null ? d.getDate() === r.diaDoMes : r.dias.includes(d.getDay()))) return d; }
  return null;
}
export const quandoVem = (d) => { const n = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); const hr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; return n === 0 ? `hoje, ${hr}` : n === 1 ? `amanhã, ${hr}` : `${DIAS[d.getDay()]} ${d.getDate()}, ${hr}`; };

/** Aprovação de ferramenta: mostra exatamente o que vai rodar. */
export function cartaoDeAprovacao(a, depois) {
  const t = a.rascunho ? area(a.rascunho.texto, { rows: Math.min(14, a.rascunho.texto.split('\n').length + 2), maxLength: 50000 }) : null; const as = a.rascunho?.assunto !== undefined ? texto(a.rascunho.assunto, { maxLength: 300 }) : null; let mudando = false;
  const decidir = (sim, sempre, ateFim) => async () => { const r = await fazer('aprovar', { id: a.id, sim, sempre, ateFim, ...(sim && mudando ? { corrigido: { texto: t.value, ...(as ? { assunto: as.value } : {}) } } : {}) }); depois?.(); return r; };
  const nao = async () => { const n = area('', { rows: 3, maxLength: 2000, placeholder: 'O que ele deve mudar? Pode deixar vazio.' }); janela('Recusar', (fechar) => [n, h('div.acoes.fim', acao('b.forte', 'Recusar', async () => { const r = await fazer('aprovar', { id: a.id, sim: false, nota: n.value }); fechar(); depois?.(); return r; }))]); n.focus(); };
  // Ficha de bot e habilidade: primeiro o que ela diz, com o texto exato a um toque.
  const [, ficha] = /^---\r?\n[\s\S]*?\n---\r?\n([\s\S]+)$/.exec(a.detalhe || '') || [];
  const corpo = h('div.pede-corpo', ficha ? [h('div.pede-d.lida', markdown(ficha)), h('details', h('summary', 'Ver o texto exato'), h('pre.pede-d', a.detalhe))]
    : a.detalhe ? h('pre.pede-d', a.detalhe) : null);
  const corrigir = t ? h('button.b', { type: 'button', onclick: (e) => { mudando = true; trocar(corpo, as ? h('label.campo', h('span', 'Assunto'), as) : null, h('label.campo', h('span', 'Texto'), t)); e.target.remove(); t.focus(); } }, 'Corrigir o texto') : null;
  return h('article.pede', h('div.pede-q', avatar(app.bot(a.bot)), h('div', h('strong', nomeDe(a.bot)), h('span.sub', ` precisa do seu sim, ${quando(a.criadoEm)}`))), h('p.pede-t', a.resumo), corpo,
    h('div.acoes', acao('b.forte', 'Aprovar', decidir(true, false)), corrigir, h('button.b', { type: 'button', onclick: nao }, 'Recusar'), a.ferramenta.includes('/') ? acao('b', 'Aprovar até ele terminar', decidir(true, false, true)) : null, a.ferramenta === 'usar a tela' ? acao('b.lk', 'Aprovar e não perguntar mais', decidir(true, true)) : a.ferramenta.includes('/') ? acao('b.lk', 'Aprovar sempre esta ferramenta', decidir(true, true)) : null));
}
/** Decisões que o DarkLune já tinha: campanha, oferta, código, Dr. Lune, bot com pergunta... */
export function cartaoDeDecisao(d, depois) {
  const nota = d.pedeNota ? area('', { rows: 2, maxLength: 2000, placeholder: d.pedeNota }) : null; const valor = d.pedeValor ? texto('', { type: 'number', min: 1, max: 200, inputMode: 'numeric' }) : null; const conf = d.pedeValor ? h('input', { type: 'checkbox' }) : null;
  return h('article.pede', h('span.olho', d.grupo), h('h3', d.titulo), h('p.sub', d.texto), nota, valor ? h('div.em-linha', h('label', 'R$ por dia ', valor), h('label.liga', conf, h('span', 'Confirmo criar pausada com esse valor'))) : null,
    h('div.acoes', d.acoes.map((a) => acao(a.estilo === 'ok' ? 'b.forte' : 'b', a.rotulo, async () => { const r = await postar('/api/decidir', { ...a.campos, ...(valor ? { valor: valor.value, confirmo: conf.checked ? 'sim' : '' } : {}), ...(nota ? { nota: nota.value } : {}) }); depois?.(); return r; }))));
}

/** Algo que o Dr. Lune percebeu e ninguém pediu. Só acontece com um toque; dispensado não volta. */
export function cartaoDeSugestao(s, depois) {
  const vai = (aceita) => async () => { const r = await fazer('sugestao', { id: s.id, aceita }); depois?.(); return r; };
  const modelar = s.bot === 'olheiro' && s.pedido?.startsWith('Modela a ideia ');
  return h('article.pede.sugere', h('div.pede-q', avatar(app.bot(s.bot)), h('div', h('strong', s.titulo), h('span.sub', s.bot ? ` com ${nomeDe(s.bot)}` : ' para todos'))), h('p.sub', s.porque),
    s.falas?.length ? h('ul', s.falas.map((f) => h('li.sub', f))) : null, s.acerto ? h('p.pede-t', h('span.sub', s.acerto.habilidade ? 'A linha fica assim: ' : 'Passa a valer: '), s.acerto.fica) : null,
    h('div.acoes', acao('b.forte', modelar ? 'Modelar ideia' : s.acerto ? 'Pode valer' : s.pedido ? 'Pode fazer' : 'Adicionar', vai(true)), acao('b', 'Dispensar', vai(false))));
}

function pendencias(i, atualizar) {
  const botao = (acaoId, id, rotulo = 'Rodar agora') => acao('b.p', rotulo, async () => {
    const r = await fazer(acaoId, { id });
    await atualizar();
    return r;
  });
  const linha = (titulo, motivo, fazer, detalhe) => h('div.lin',
    h('span.lin-t', h('strong', titulo), detalhe && h('span.sub', detalhe), h('span', motivo)), fazer);
  const lista = [
    ...i.rotinas.filter(r => r.problema).map(r => linha(r.nome, r.problema,
      r.problema.startsWith(`O bot ${r.bot} tem uma pergunta`)
        ? h('a.b.p', { href: '#/conversa/' + encodeURIComponent('bot:' + r.bot) }, 'Abrir conversa')
        : botao('rotina-ja', r.id, r.problema.startsWith('não rodou: o teto de ') ? 'Rodar mesmo com o teto atingido' : 'Rodar agora'),
      nomeDe(r.bot) + ' · ' + r.hora)),
    ...i.pendencias.map(p => linha(nomeDe(p.bot), p.motivo, [p.incerta
      ? h('a.b.p', { href: '#/conversa/' + encodeURIComponent(p.canal) }, 'Abrir conversa')
      : botao('de-novo', p.id), botao('dispensar-pendencia', p.id, 'Dispensar')], [quando(p.em), p.pedido].filter(Boolean).join(' · '))),
    ...i.problemas.map(p => linha(p.titulo, p.motivo, p.tipo === 'pergunta'
      ? h('a.b.p', { href: '#/tarefas' }, 'Tarefas') : botao('tarefa-de-novo', p.id), nomeDe(p.bot))),
    ...i.avisos.filter(a => a.tipo === 'conta' || a.tipo === 'aprovacao-vencida')
      .map(a => linha(a.titulo, a.texto, botao('avisos-ler', a.id, 'Entendi'))),
    i.obra && linha('Obra parada', i.obra.motivo, botao('obra-continuar', i.obra.id), i.obra.pedido),
    i.garimpo && linha('Garimpo', i.garimpo, botao('garimpo-continuar')),
  ].filter(Boolean);
  return lista.length ? h('section.quadro', h('h2', 'O que ficou pendente'), lista) : null;
}

export async function inicio(v) {
  let relogio = null; let caixa = null;
  const turno = h('div');
  let versao = 0;
  const atualizarTurno = async () => {
    const vez = ++versao;
    const dados = await ler('turno').catch(() => null);
    if (dados && vez === versao && v.isConnected) trocar(turno, cartaoDoTurno(dados.turno));
  };
  const pinta = async () => {
    if (v.contains(document.activeElement) && /TEXTAREA|INPUT/.test(document.activeElement.tagName)) return;
    const [i, e, c] = await Promise.all([ler('inicio'), estado(), ler('comeco')]);
    if (c.mostrar || c.primeiro) { location.replace('#/comeco'); return; }
    const nome = c.nome ? `, ${c.nome}` : '';
    const de = (depois) => async () => { await new Promise((ok) => setTimeout(ok, 250)); await Promise.all([pinta(), resumo()]); depois?.(); };
    const rotinasNovas = e.decisoes.filter((d) => d.acoes.some((a) => a.campos.tipo === 'rotina' || a.campos.tipo === 'rotinas-pausa'));
    const decisoes = e.decisoes.filter((d) => !rotinasNovas.includes(d) && !d.acoes.some((a) => a.campos.tipo === 'parar-bot'));
    const n = i.aprovacoes.length + decisoes.length;
    const pendOb = e.openbot?.pendentes || [];
    const prox = i.rotinas.map((r) => ({ ...r, d: proxima(r) })).filter((r) => r.d).sort((a, b) => a.d - b.d).slice(0, 5);
    const horaDoDia = new Date().getHours(); const ola = `${horaDoDia < 5 || horaDoDia >= 18 ? 'Boa noite' : horaDoDia < 12 ? 'Bom dia' : 'Boa tarde'}${nome}.`; const total = n + pendOb.length;
    const chefe = app.resumo.bots.find((b) => b.comanda); const time = app.resumo.bots.filter((b) => b !== chefe); const peso = (b) => ({ pede: 0, anda: 1 }[faseDe(b.nome)] ?? 2);
    const frentes = i.vivos.filter(t => t.frente);
    caixa?.sair(); caixa = chefe ? compositor({ id: `bot:${chefe.nome}`, nome: chefe.nome, tipo: 'direto', bots: [chefe.nome] }, 'inicio', async (d) => { await fazer('enviar', { canal: `bot:${chefe.nome}`, ...d }); app.ir(`#/conversa/${encodeURIComponent(`bot:${chefe.nome}`)}`); }) : null;
    const pedidos = total ? h('section.bloco', h('div.bloco-t', h('h2', total > 1 ? `${total} coisas precisam de você` : 'Uma coisa precisa de você')),
      i.aprovacoes.map((a) => cartaoDeAprovacao(a, de())), decisoes.map((d) => cartaoDeDecisao(d, de())),
      pendOb.map((p) => h('article.pede', h('span.olho', 'OpenBot'), h('h3', p.agente), h('p.sub', p.texto), p.tipo === 'aprovacao' ? h('div.acoes', ...[['Aceitar', 'accept', 'b.forte'], ['Recusar', 'decline', 'b']].map(([t, d, c]) => acao(c, t, async () => { const r = await postar('/api/openbot/responder', { agenteId: p.agenteId, pedidoId: p.id, decisao: d }); pinta(); return r; }))) : h('p.sub', 'Responda no OpenBot.')))) : null;
    trocar(v, h('div.pedir', chefe ? avatar(chefe, 'grande', faseDe(chefe.nome)) : null, h('h1', chefe ? `${ola} O que vamos resolver?` : ola), h('p.sub', chefe ? 'Peça do seu jeito. O Dr. Lune faz, ou passa para quem é bom nisso.' : 'Escolha com quem falar.'),
      caixa?.e, h('div.chips', chefe ? EXEMPLOS.map((t) => h('button.chip', { type: 'button', onclick: () => { const ta = caixa.e.querySelector('textarea'); ta.value = t; ta.focus(); ta.dispatchEvent(new Event('input')); } }, t)) : null, h('a.chip', { href: '#/comeco' }, 'Começar com um passo a passo'))),
      turno, pedidos,
      pendencias(i, de()),
      conviteDaManha(i.resumoManha, pinta),
      i.paineis?.length ? h('section.bloco', h('div.bloco-t', h('h2', 'Painéis')), i.paineis.map((p) => h('a.lin', { href: `#/arquivo/${p.bot}/${p.arquivo.split('/').map(encodeURIComponent).join('/')}` }, avatar(app.bot(p.bot), 'p'), h('span.lin-t', h('strong', p.nome), h('span.sub', p.erro ? 'Uma fonte não respondeu' : p.atualizado ? `Atualizado ${quando(p.atualizado)}` : 'Ainda sem dado'))))) : null,
      i.sugestoes?.length ? h('section.bloco', h('div.bloco-t', h('h2', 'O Dr. Lune sugere')), i.sugestoes.map((s) => cartaoDeSugestao(s, de()))) : null,
      h('section.bloco', h('div.bloco-t', h('h2', 'O time agora'), i.vivos.length ? acao('b.p.para', 'Parar tudo', () => fazer('parar-tudo', {})) : null, h('a', { href: '#/equipe' }, 'Ver todos')),
        i.fila?.map(f => h('p.sub', h('span', f.motivo), ' · ' + f.quantidade, f.nome ? ' · ' + f.nome : '',
          f.desde ? h('span.tempo', { dados: { desde: new Date(f.desde).toISOString() } }, duracao(f.desde)) : null,
          f.ate ? h('span', ' · ', quandoVem(new Date(f.ate))) : null,
          f.id ? acao('b.p', 'Usar a reserva nesta tarefa', async () => { await fazer('usar-reserva', { id: f.id }); pinta(); }) : null)),
        time.length || frentes.length ? h('div.ceu',
          frentes.map(t => h('a', { href: `#/conversa/${encodeURIComponent(`bot:${t.bot}`)}`, dados: { frente: t.frente }, title: t.pedido },
            avatar(app.bot(t.bot), 'medio', 'anda'), h('span.uma', { style: { 'max-width': '100%' } }, t.pedido), h('small.anda', h('span.tempo', { dados: { desde: t.desde } }, duracao(t.desde))))),
          time.map((b, k) => [b, k]).sort((x, y) => peso(x[0]) - peso(y[0]) || x[1] - y[1]).map(([b]) => {
            const f = faseDe(b.nome);
            const t = i.vivos.find(x => x.bot === b.nome && !x.frente);
            return h('a', { href: `#/conversa/${encodeURIComponent(`bot:${b.nome}`)}`, title: t?.pedido || b.titulo }, avatar(b, 'medio', f), h('span.uma', nomeDe(b.nome)), h('small', { class: f }, f === 'pede' ? 'espera você' : t ? h('span.tempo', { dados: { desde: t.desde } }, duracao(t.desde)) : 'livre'));
          })) : h('p.sub', 'O time ainda está vazio. Peça ao Dr. Lune para montar.')),
      h('div.dois',
        h('section.quadro', h('h2', 'A seguir'), i.pausada ? h('p.sub', 'As rotinas estão pausadas.') : prox.length ? prox.map((r) => h('a.lin', { href: '#/ajustes/rotinas' }, avatar(app.bot(r.bot)), h('span.lin-t', h('strong', r.nome), h('span.sub', quandoVem(r.d))))) : h('p.sub', 'Nada marcado. Diga a um bot "todo dia às 8" e ele faz sozinho.'),
          rotinasNovas.length ? h('a.lin', { href: '#/ajustes/rotinas' }, h('span.lin-t', h('strong', rotinasNovas.length > 1 ? `${rotinasNovas.length} rotinas esperando para ligar` : 'Uma rotina esperando para ligar'), h('span.sub', 'Só rodam depois do seu sim.'))) : null),
        h('section.quadro', h('h2', 'Tarefas'), i.tarefas.aFazer || i.tarefas.paradas ? [h('a.lin', { href: '#/tarefas' }, h('span.lin-t', `${i.tarefas.aFazer} a fazer`)), i.tarefas.paradas ? h('a.lin', { href: '#/tarefas' }, h('span.lin-t', `${i.tarefas.paradas} parada${i.tarefas.paradas > 1 ? 's' : ''}`)) : null] : h('p.sub', 'Nenhuma tarefa aberta.'))));
  };
  await pinta();
  atualizarTurno();
  relogio = setInterval(() => { for (const t of v.querySelectorAll('.tempo')) t.textContent = duracao(t.dataset.desde); }, 1000);
  const volta = setInterval(() => { if (document.visibilityState === 'visible') pinta().catch(() => {}); }, 15_000);
  let espera = null;
  return { ouvir: (e) => {
    if (e.tipo === 'mudou' && e.o === 'turno') return atualizarTurno();
    if (e.tipo === 'vivo') return;
    clearTimeout(espera); espera = setTimeout(() => pinta().catch(() => {}), 400);
  }, sair: () => { caixa?.sair(); clearInterval(relogio); clearInterval(volta); clearTimeout(espera); } };
}
