// Início: o que espera por você, quem trabalha agora e o que vem a seguir.
import { h, ler, fazer, postar, estado, acao, avatar, cabeca, duracao, vazio, quando, area, texto, trocar, janela } from './nucleo.js';
import { app, resumo } from './app.js';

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
  const corpo = h('div.pede-corpo', a.detalhe ? h('pre.pede-d', a.detalhe) : null);
  const corrigir = t ? h('button.b', { type: 'button', onclick: (e) => { mudando = true; trocar(corpo, as ? h('label.campo', h('span', 'Assunto'), as) : null, h('label.campo', h('span', 'Texto'), t)); e.target.remove(); t.focus(); } }, 'Corrigir o texto') : null;
  return h('article.pede', h('div.pede-q', avatar(app.bot(a.bot)), h('div', h('strong', a.bot), h('span.sub', ` quer usar uma ferramenta, ${quando(a.criadoEm)}`))), h('p.pede-t', a.resumo), corpo,
    h('div.acoes', acao('b.forte', 'Aprovar', decidir(true, false)), corrigir, h('button.b', { type: 'button', onclick: nao }, 'Recusar'), a.ferramenta.includes('/') ? acao('b', 'Aprovar até ele terminar', decidir(true, false, true)) : null, a.ferramenta.includes('/') ? acao('b.lk', 'Aprovar sempre esta ferramenta', decidir(true, true)) : null));
}
/** Decisões que o Night já tinha: campanha, oferta, código, Dr. Night, bot com pergunta... */
export function cartaoDeDecisao(d, depois) {
  const nota = d.pedeNota ? area('', { rows: 2, maxLength: 2000, placeholder: d.pedeNota }) : null; const valor = d.pedeValor ? texto('', { type: 'number', min: 1, max: 200, inputMode: 'numeric' }) : null; const conf = d.pedeValor ? h('input', { type: 'checkbox' }) : null;
  return h('article.pede', h('span.olho', d.grupo), h('h3', d.titulo), h('p.sub', d.texto), nota, valor ? h('div.em-linha', h('label', 'R$ por dia ', valor), h('label.liga', conf, h('span', 'Confirmo criar pausada com esse valor'))) : null,
    h('div.acoes', d.acoes.map((a) => acao(a.estilo === 'ok' ? 'b.forte' : 'b', a.rotulo, async () => { const r = await postar('/api/decidir', { ...a.campos, ...(valor ? { valor: valor.value, confirmo: conf.checked ? 'sim' : '' } : {}), ...(nota ? { nota: nota.value } : {}) }); depois?.(); return r; }))));
}

export async function inicio(v) {
  let relogio = null;
  const pinta = async () => {
    if (v.contains(document.activeElement) && /TEXTAREA|INPUT/.test(document.activeElement.tagName)) return;
    const [i, e, c] = await Promise.all([ler('inicio'), estado(), ler('comeco')]);
    if (c.mostrar) { location.replace('#/comeco'); return; }
    const nome = c.nome ? `, ${c.nome}` : '';
    const de = (depois) => async () => { await new Promise((ok) => setTimeout(ok, 250)); await Promise.all([pinta(), resumo()]); depois?.(); };
    const rotinasNovas = e.decisoes.filter((d) => d.acoes.some((a) => a.campos.tipo === 'rotina' || a.campos.tipo === 'rotinas-pausa'));
    const decisoes = e.decisoes.filter((d) => !rotinasNovas.includes(d) && !d.acoes.some((a) => a.campos.tipo === 'parar-bot'));
    const n = i.aprovacoes.length + decisoes.length;
    const pendOb = e.openbot?.pendentes || [];
    const prox = i.rotinas.map((r) => ({ ...r, d: proxima(r) })).filter((r) => r.d).sort((a, b) => a.d - b.d).slice(0, 5);
    const horaDoDia = new Date().getHours();
    trocar(v, cabeca(horaDoDia < 5 || horaDoDia >= 18 ? `Boa noite${nome}` : horaDoDia < 12 ? `Bom dia${nome}` : `Boa tarde${nome}`, n + pendOb.length ? `${n + pendOb.length} ${n + pendOb.length > 1 ? 'coisas esperam' : 'coisa espera'} por você.` : 'Nada espera por você agora.', h('a.b', { href: '#/comeco' }, 'Começar um projeto'), acao('b.forte', 'Falar com o NIGHT', () => { app.ir('#/conversa/night'); })),
      h('div.duas', h('div',
        i.aprovacoes.map((a) => cartaoDeAprovacao(a, de())), decisoes.map((d) => cartaoDeDecisao(d, de())),
        pendOb.map((p) => h('article.pede', h('span.olho', 'OpenBot'), h('h3', p.agente), h('p.sub', p.texto), p.tipo === 'aprovacao' ? h('div.acoes', ...[['Aceitar', 'accept', 'b.forte'], ['Recusar', 'decline', 'b']].map(([t, d, c]) => acao(c, t, async () => { const r = await postar('/api/openbot/responder', { agenteId: p.agenteId, pedidoId: p.id, decisao: d }); pinta(); return r; }))) : h('p.sub', 'Responda no OpenBot.'))),
        !n && !pendOb.length ? vazio('Tudo em dia.', 'Quando um bot precisar do seu sim, o pedido aparece aqui.', h('a.b', { href: '#/tarefas' }, 'Ver as tarefas')) : null,
        rotinasNovas.length ? h('a.lin.leve', { href: '#/rotinas' }, h('span.lin-t', h('strong', `${rotinasNovas.length} rotina${rotinasNovas.length > 1 ? 's' : ''} para você ver`), h('span.sub', 'As pausadas só rodam depois do seu sim.'))) : null),
      h('div.coluna',
        h('section.quadro', h('h2', 'Trabalhando agora'), i.vivos.length ? i.vivos.map((x) => h('a.lin', { href: `#/conversa/${encodeURIComponent(`bot:${x.bot}`)}` }, avatar(app.bot(x.bot)), h('span.lin-t', h('strong', x.bot), h('span.sub.uma', x.pedido)), h('span.sub.tempo', { dados: { desde: x.desde } }, duracao(x.desde)))) : h('p.sub', 'Ninguém. Mande um pedido para começar.')),
        h('section.quadro', h('h2', 'A seguir'), i.pausada ? h('p.sub', 'As rotinas estão pausadas.') : prox.length ? prox.map((r) => h('a.lin', { href: '#/rotinas' }, avatar(app.bot(r.bot)), h('span.lin-t', h('strong', r.nome), h('span.sub', quandoVem(r.d))))) : h('p.sub', 'Nenhuma rotina ligada.')),
        h('section.quadro', h('h2', 'Quadro'), h('a.lin', { href: '#/tarefas' }, h('span.lin-t', `${i.tarefas.aFazer} a fazer`)), i.tarefas.paradas ? h('a.lin', { href: '#/tarefas' }, h('span.lin-t', `${i.tarefas.paradas} parada${i.tarefas.paradas > 1 ? 's' : ''}`)) : null))));
  };
  await pinta();
  relogio = setInterval(() => { for (const t of v.querySelectorAll('.tempo')) t.textContent = duracao(t.dataset.desde); }, 1000);
  const volta = setInterval(() => { if (document.visibilityState === 'visible') pinta().catch(() => {}); }, 15_000);
  let espera = null;
  return { ouvir: (e) => { if (e.tipo === 'vivo') return; clearTimeout(espera); espera = setTimeout(() => pinta().catch(() => {}), 400); }, sair: () => { clearInterval(relogio); clearInterval(volta); clearTimeout(espera); } };
}
