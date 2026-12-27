// O quadro: criar, arrastar, passar para outro bot e mandar começar.
import { nomeDe, h, ler, fazer, acao, avatar, cabeca, campo, texto, area, escolha, janela, quando, recado, trocar } from './nucleo.js';
import { app, resumo } from './app.js';

const COL = [['todo', 'A fazer'], ['working', 'Trabalhando'], ['blocked', 'Paradas'], ['review', 'Conferindo'], ['done', 'Feitas']];
const EU = 'voce';
const nomeDoDono = (d) => (d === EU ? 'Você' : nomeDe(d));
const botoes = (t, fim) => (t.dono === EU ? { todo: [acao('b.p.forte', 'Feita', () => fazer('tarefa-mudar', { id: t.id, estado: 'done' }).finally(fim))] } : {
  todo: [acao('b.p.forte', 'Começar', () => fazer('tarefa-comecar', { id: t.id }).finally(fim))],
  working: [acao('b.p', 'Parar', () => fazer('bot-parar', { bot: t.dono, tarefa: t.id }).finally(fim))],
  blocked: [acao('b.p.forte', 'Começar de novo', () => (t.pai ? fazer('tarefa-comecar', { id: t.id }) : fazer('tarefa-de-novo', { id: t.id })).catch((e) => { if (/pergunta/.test(e.message)) app.ir('#/inicio'); throw e; }).finally(fim))],
}[t.estado] || []);

function abrir(t, refaz) {
  const ti = texto(t?.titulo, { maxLength: 300, placeholder: 'O que deve existir no fim' }); const de = area(t?.detalhe, { rows: 7, maxLength: 8000, placeholder: 'Contexto, arquivos, como saber que deu certo' }); const dono = escolha(t?.dono || app.resumo.bots[0]?.nome, [[EU, 'Você: só anotar, nenhum bot faz'], ...app.resumo.bots.map((b) => [b.nome, `${nomeDe(b.nome)}: ${b.titulo}`])], { disabled: t?.estado === 'working' || t?.estado === 'done' }); const est = t ? escolha(t.estado, COL.filter(([c]) => c === t.estado || ['todo', 'blocked', 'done'].includes(c)), { disabled: t.estado === 'working' }) : null;
  // Tarefa dele é só anotação: não tem o que começar.
  let fecha = () => {}; const comeca = acao('b.forte', 'Criar e começar', async () => { const r = await fazer('tarefa-nova', { titulo: ti.value, detalhe: de.value, dono: dono.value }); fecha(); const x = await fazer('tarefa-comecar', { id: r.id }); await refaz(); return x; }); const ve = () => { comeca.hidden = dono.value === EU; }; dono.addEventListener('change', ve); ve();
  ({ fechar: fecha } = janela(t ? 'Tarefa' : 'Nova tarefa', (f) => [campo('Título', ti), campo('Detalhe', de), h('div.par', campo('Quem faz', dono), est ? campo('Coluna', est) : null), t?.motivo ? h('p.sub', t.motivo) : null,
    h('div.acoes.fim', t ? acao('b.forte', 'Salvar', async () => { await fazer('tarefa-mudar', { id: t.id, titulo: ti.value, detalhe: de.value, ...(dono.disabled || dono.value === t.dono ? {} : { dono: dono.value }), ...(est.value !== t.estado ? { estado: est.value } : {}) }); f(); await refaz(); })
      : [acao('b', 'Criar', async () => { await fazer('tarefa-nova', { titulo: ti.value, detalhe: de.value, dono: dono.value }); f(); await refaz(); }), comeca])]));
  ti.focus();
}

export async function tarefas(v) {
  let filtro = '';
  const pinta = async () => {
    const d = await ler('tarefas'); const ts = d.tarefas.filter((t) => !filtro || t.dono === filtro);
    const sel = escolha(filtro, [['', 'Todos os bots'], [EU, 'Você'], ...app.resumo.bots.map((b) => [b.nome, nomeDe(b.nome)])], { 'aria-label': 'Filtrar por bot', onchange: (e) => { filtro = e.target.value; pinta(); } });
    const rolX = v.querySelector('.kanban')?.scrollLeft || 0;
    trocar(v, cabeca('Tarefas', null, sel, acao('b.forte', 'Nova tarefa', () => { abrir(null, pinta); })),
      h('div.kanban', COL.map(([id, nome]) => {
        const l = ts.filter((t) => t.estado === id).slice(0, id === 'done' ? 30 : 200); const aceita = ['todo', 'blocked', 'done'].includes(id);
        const c = h('section.col', { 'aria-label': nome }, h('h2', nome, h('span.sub', String(l.length))), l.map((t) => h('article.tar', { draggable: t.estado !== 'working', ondragstart: (e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; } },
          h('button.tar-t', { type: 'button', onclick: () => abrir(t, pinta) }, t.titulo), t.motivo ? h('p.sub', t.motivo.slice(0, 180)) : null, h('div.tar-p', avatar(app.bot(t.dono), 'mini'), h('span.sub', `${nomeDoDono(t.dono)}, ${quando(t.atualizadoEm)}`), botoes(t, pinta)))),
          !l.length ? h('p.sub.nada', { todo: 'Nada a fazer.', working: 'Ninguém agora.', blocked: 'Nenhuma parada.', review: 'Nada conferindo.', done: 'Nenhuma ainda.' }[id]) : null);
        if (aceita) { c.ondragover = (e) => { e.preventDefault(); c.classList.add('alvo'); }; c.ondragleave = (e) => { if (!c.contains(e.relatedTarget)) c.classList.remove('alvo'); }; c.ondrop = async (e) => { e.preventDefault(); c.classList.remove('alvo'); try { await fazer('tarefa-mudar', { id: e.dataTransfer.getData('text/plain'), estado: id }); await pinta(); } catch (er) { recado(er.message, true); } }; }
        return c;
      })),
      d.mensagens.length ? h('details.quadro.entre', h('summary', 'O que um bot pediu a outro'), d.mensagens.slice(0, 30).map((m) => h('div.troca', h('strong', m.de === m.para ? nomeDe(m.de) : `${m.de} pediu a ${m.para}`), h('p', m.corpo?.objetivo || ''), m.resposta ? h('p.sub', `Resposta: ${m.resposta.resultado}`) : null))) : null);
    v.querySelector('.kanban').scrollLeft = rolX;
  };
  await pinta(); let t = null;
  return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'tarefas') { clearTimeout(t); t = setTimeout(() => pinta().catch(() => {}), 200); } }, sair: () => clearTimeout(t) };
}
export { resumo };
