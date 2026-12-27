// Rotinas (por horário) e gatilhos (por acontecimento).
import { h, ler, fazer, acao, avatar, cabeca, campo, texto, area, escolha, janela, copiar, quando, confirmar, iconeBtn, menu, trocar, nomeDe } from './nucleo.js';
import { app } from './app.js';
import { proxima, quandoVem } from './inicio.js';

const DIAS = [['seg', 'Seg'], ['ter', 'Ter'], ['qua', 'Qua'], ['qui', 'Qui'], ['sex', 'Sex'], ['sab', 'Sáb'], ['dom', 'Dom']]; const N = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
export const dizQuando = (r) => (r.diaDoMes !== null ? `todo dia ${r.diaDoMes}` : r.dias.length === 7 ? 'todo dia' : r.dias.join() === '1,2,3,4,5' ? 'de segunda a sexta' : r.dias.map((d) => N[d]).join(', ').replace('sab', 'sáb'));
const paraNome = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30);

export function editorDeRotina(r, refaz) {
  const nova = !r.nome; const nome = texto(r.nome || '', { maxLength: 30, placeholder: 'resumo-da-manha' }); const pedido = area(r.pedido || '', { rows: 4, maxLength: 600, placeholder: 'Leia as vendas de ontem e me diga o que mudou.' }); const hora = h('input', { type: 'time', value: r.hora || '08:00' });
  const bot = escolha(r.bot, app.resumo.bots.map((b) => [b.nome, nomeDe(b.nome)]), { disabled: !!r.bot }); const dias = new Set(r.dias ? r.dias.map((d) => N[d]) : ['seg', 'ter', 'qua', 'qui', 'sex']); const mes = texto(r.diaDoMes || '', { type: 'number', min: 1, max: 28 });
  const modo = escolha(r.diaDoMes ? 'mes' : 'semana', [['semana', 'Dias da semana'], ['mes', 'Dia do mês']], { onchange: () => troca() }); const caixas = h('div.varias', DIAS.map(([id, n]) => h('label.ficha-op', h('input', { type: 'checkbox', checked: dias.has(id), onchange: (e) => { if (e.target.checked) dias.add(id); else dias.delete(id); } }), h('span', n)))); const dm = campo('Dia (1 a 28)', mes);
  const troca = () => { caixas.hidden = modo.value !== 'semana'; dm.hidden = modo.value === 'semana'; }; troca();
  const salvar = (ligar) => async (_b) => { const q = modo.value === 'mes' ? `dia-${mes.value}` : dias.size === 7 ? 'todo-dia' : [...dias].join(','); const n = paraNome(nome.value); const x = await fazer('rotina-salvar', { bot: bot.value, nome: n, quando: q, hora: hora.value, pedido: pedido.value, antiga: r.nome, ligar }); j.fechar(); await refaz(); return x; };
  const j = janela(nova ? 'Nova rotina' : 'Mudar rotina', [h('div.par', campo('Bot', bot), campo('Nome', nome)), campo('O que ele faz', pedido), h('div.par', campo('Quando', modo), campo('Hora', hora)), caixas, dm, h('div.acoes.fim', acao('b', 'Salvar pausada', salvar(false)), acao('b.forte', 'Salvar e ligar', salvar(true)))]);
}
export function linhaDeRotina(r, refaz) {
  const p = r.situacao === 'ligada' ? proxima(r) : null;
  return h('div.lin.rot', avatar(app.bot(r.bot)), h('div.lin-t', h('strong', r.nome), h('span', r.pedido), h('span.sub', `${dizQuando(r)}, às ${r.hora}${p ? `. Próxima: ${quandoVem(p)}` : ''}${r.ultimaExecucao ? `. Última: ${quando(r.ultimaExecucao)}` : ''}`), r.situacao === 'mudou' ? h('span.selo.perguntar', 'Mudou: ligue de novo') : r.situacao === 'nova' ? h('span.selo', 'Nunca ligada') : null, r.problema ? h('span.selo.bloqueado', r.problema.slice(0, 160)) : null,
    r.ultimoResultado ? h('details', h('summary', 'O que deu da última vez'), h('p', r.ultimoResultado)) : null),
  h('div.acoes', acao(r.situacao === 'ligada' ? 'b.p' : 'b.p.forte', r.situacao === 'ligada' ? 'Pausar' : 'Ligar', async () => { const x = await fazer('rotina-decidir', { id: r.id, ligar: r.situacao !== 'ligada' }); await refaz(); return x; }), iconeBtn('pontos', 'Mais', (b) => { menu(b, [{ texto: 'Rodar agora', fn: () => fazer('rotina-ja', { id: r.id }) }, { texto: 'Mudar', fn: () => editorDeRotina(r, refaz) }, { texto: 'Tirar', perigo: true, fn: async () => { if (!(await confirmar(`Tirar a rotina ${r.nome}?`, 'Ela sai do bot. O que ela já fez continua guardado.', 'Tirar', true))) return; const x = await fazer('rotina-tirar', { bot: r.bot, nome: r.nome }); await refaz(); return x; } }]); })));
}

function novoGatilho(refaz) {
  const nome = texto('', { maxLength: 80, placeholder: 'Venda nova' }); const bots = app.resumo.bots.map((b) => [b.nome, nomeDe(b.nome)]); const bot = escolha('', bots); const antes = escolha('', bots); const pedido = area('', { rows: 4, maxLength: 2000, placeholder: 'Leia a venda que chegou e diga se o cliente precisa de algo.' }); const ca = campo('Depois de', antes);
  const tipo = escolha('endereco', [['endereco', 'Outro programa chama um endereço'], ['bot', 'Outro bot termina um trabalho']], { onchange: () => { ca.hidden = tipo.value !== 'bot'; } }); ca.hidden = true;
  const j = janela('Novo gatilho', [campo('Começa quando', tipo), ca, h('div.par', campo('Nome', nome), campo('Quem trabalha', bot)), campo('O que ele faz', pedido), h('div.acoes.fim', acao('b.forte', 'Criar', async () => {
    const r = await fazer('gatilho-novo', { tipo: tipo.value, bot: bot.value, nome: nome.value, pedido: pedido.value, depoisDe: tipo.value === 'bot' ? antes.value : undefined }); j.fechar(); await refaz();
    if (r.endereco) janela('Endereço do gatilho', [h('p', 'Copie agora: por segurança ele não aparece de novo. O outro programa manda um POST para cá, e o que vier no corpo vai para o bot.'), h('pre', r.endereco), h('div.acoes.fim', h('button.b.forte', { type: 'button', onclick: (e) => copiar(r.endereco, e.currentTarget) }, 'Copiar endereço'))], { larga: true });
    return r; }))]);
}

/** "Fica de olho nisto": o programa olha de graça e só chama o bot com a novidade. */
function novaVigia(refaz) {
  const nome = texto('', { maxLength: 80, placeholder: 'Preço do concorrente' }); const url = texto('', { type: 'url', maxLength: 2000, placeholder: 'https://' }); const pedido = area('', { rows: 3, maxLength: 1500, placeholder: 'Me diga o que mudou e se vale mexer no nosso preço.' }); const so = texto('', { maxLength: 400, placeholder: 'promoção, desconto' });
  const bot = h('select', app.resumo.bots.map((b) => h('option', { value: b.nome }, nomeDe(b.nome)))); const min = h('select', [[15, '15 minutos'], [60, '1 hora'], [360, '6 horas'], [1440, '1 dia']].map(([m, t]) => h('option', { value: m, selected: m === 60 }, t)));
  const j = janela('Ficar de olho', [campo('Página', url), h('div.par', campo('Nome', nome), campo('Quem acorda', bot)), h('div.par', campo('Olhar a cada', min), campo('Só se tiver a palavra', so)), campo('O que ele faz com a novidade', pedido), h('div.acoes.fim', acao('b.forte', 'Começar', async () => { const r = await fazer('vigia-nova', { nome: nome.value, url: url.value, bot: bot.value, minutos: min.value, soSe: so.value, pedido: pedido.value }); j.fechar(); await refaz(); return r; }))]);
}
const linhaDePainel = (p, pinta) => h('div.lin.rot', avatar(app.bot(p.bot)), h('div.lin-t', h('strong', h('a', { href: `#/arquivo/${p.bot}/${p.arquivo.split('/').map(encodeURIComponent).join('/')}` }, p.nome)), h('span.sub', p.atualizado ? `Atualizado ${quando(p.atualizado)}` : 'Ainda sem dado'), p.erro ? h('span.sub', `Não leu: ${p.erro}`) : null),
  h('div.acoes', acao('b.p', 'Atualizar agora', async () => { const r = await fazer('painel-agora', { id: p.id }); await pinta(); return r; }), acao(p.ligado ? 'b.p' : 'b.p.forte', p.ligado ? 'Desligar' : 'Ligar', async () => { const r = await fazer('painel-parar', { id: p.id, ligar: !p.ligado }); await pinta(); return r; }), acao('b.p', 'Tirar', async () => { const r = await fazer('painel-tirar', { id: p.id }); await pinta(); return r; })));
const linhaDeVigia = (g, pinta) => h('div.lin.rot', avatar(app.bot(g.bot)), h('div.lin-t', h('strong', g.nome), h('span', g.pedido), h('span.sub', `Olhou ${g.olhadas} ${g.olhadas === 1 ? 'vez' : 'vezes'}, acordou ${g.acordou}`), g.erro ? h('span.sub', `Não leu: ${g.erro}`) : null), h('div.acoes', acao(g.ligado ? 'b.p' : 'b.p.forte', g.ligado ? 'Desligar' : 'Ligar', async () => { const r = await fazer('vigia-ligar', { id: g.id, ligar: !g.ligado }); await pinta(); return r; }), iconeBtn('x', 'Tirar', async () => { const r = await fazer('vigia-tirar', { id: g.id }); await pinta(); return r; })));

export async function rotinas(v) {
  const pinta = async () => {
    const d = await ler('rotinas');
    trocar(v, cabeca('Rotinas', d.pausada ? 'Tudo que roda sozinho está pausado.' : null, acao('b', d.pausada ? 'Voltar a rodar' : 'Pausar todas', async () => { const r = await fazer('rotinas-pausar', { pausar: !d.pausada }); await pinta(); return r; }), acao('b.forte', 'Nova rotina', () => { editorDeRotina({}, pinta); })),
      h('div.estreita', h('section.quadro', h('h2', 'Por horário'), d.rotinas.length ? [...d.rotinas].sort((a, b) => (a.situacao === 'ligada' ? 0 : 1) - (b.situacao === 'ligada' ? 0 : 1)).map((r) => linhaDeRotina(r, pinta)) : h('p.sub', 'Nenhuma rotina ainda.')),
        d.paineis.length ? h('section.quadro', h('h2', 'Painéis que se atualizam'), d.paineis.map((p) => linhaDePainel(p, pinta))) : null,
        d.prazos.length ? h('section.quadro', h('h2', 'Vai conferir antes do prazo'), d.prazos.map((p) => h('div.lin', avatar(app.bot(p.bot)), h('span.lin-t', h('span', p.oque), h('span.sub', new Date(p.quando).toLocaleString([], { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))), acao('b.p', 'Tirar', async () => { const r = await fazer('prazo-tirar', { id: p.id }); await pinta(); return r; })))) : null,
        h('section.quadro', h('div.quadro-t', h('h2', 'De olho'), acao('b', 'Ficar de olho', () => { novaVigia(pinta); })), d.vigias.length ? d.vigias.map((g) => linhaDeVigia(g, pinta)) : h('p.sub', 'O programa olha uma página ou um app sozinho, sem gastar nada, e só chama o bot quando aparece algo novo.')),
        h('section.quadro', h('div.quadro-t', h('h2', 'Quando algo acontece'), acao('b', 'Novo gatilho', () => { novoGatilho(pinta); })), d.gatilhos.length ? d.gatilhos.map((g) => h('div.lin.rot', avatar(app.bot(g.bot)), h('div.lin-t', h('strong', g.nome), h('span', g.pedido), h('span.sub', `${g.tipo === 'bot' ? `Depois que ${nomeDe(g.depoisDe)} termina` : 'Quando chamam o endereço'}${g.ultimaVez ? `. Última: ${quando(g.ultimaVez)}, ${g.ultimo}` : ''}`)), h('div.acoes', acao(g.ligado ? 'b.p' : 'b.p.forte', g.ligado ? 'Desligar' : 'Ligar', async () => { const r = await fazer('gatilho-ligar', { id: g.id, ligar: !g.ligado }); await pinta(); return r; }), iconeBtn('x', 'Tirar', async () => { if (!(await confirmar(`Tirar o gatilho ${g.nome}?`, 'O endereço dele para de funcionar.', 'Tirar', true))) return; const r = await fazer('gatilho-tirar', { id: g.id }); await pinta(); return r; })))) : h('p.sub', 'Um bot pode começar quando outro programa chama um endereço, ou quando outro bot termina.'))));
  };
  await pinta();
  return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'rotinas') pinta().catch(() => {}); } };
}
