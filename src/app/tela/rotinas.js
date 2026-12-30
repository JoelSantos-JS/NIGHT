// Rotinas (por horário) e gatilhos (por acontecimento).
import { icone, semTraduzir, h, ler, fazer, acao, avatar, cabeca, liga, campo, texto, area, escolha, janela, copiar, quando, confirmar, iconeBtn, menu, trocar, nomeDe } from './nucleo.js';
import { traduzir } from './idioma.js';
import { app } from './app.js';
import { proxima, quandoVem } from './inicio.js';

const DIAS = [['seg', 'Seg'], ['ter', 'Ter'], ['qua', 'Qua'], ['qui', 'Qui'], ['sex', 'Sex'], ['sab', 'Sáb'], ['dom', 'Dom']]; const N = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
export const dizQuando = (r) => (r.diaDoMes !== null ? `todo dia ${r.diaDoMes}` : r.dias.length === 7 ? 'todo dia' : r.dias.join() === '1,2,3,4,5' ? 'de segunda a sexta' : r.dias.map(d => traduzir(DIAS[(d + 6) % 7][1])).join(', '));
const paraNome = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30);

const MANHA = 'night-dispensou-resumo-manha';
export function conviteDaManha(existe, refaz) {
  const lider = app.resumo.bots.find(b => b.comanda);
  if (!lider || app.resumo.pessoa || existe || localStorage.getItem(MANHA)) return null;
  const abrir = () => editorDeRotina({
    bot: lider.nome, titulo: traduzir('Resumo da manhã'), resumoManha: true, dias: [1, 2, 3, 4, 5, 6, 0],
    pedido: traduzir('Em até cinco linhas, comece pelo que espera minha decisão. Confira as pendências e o que os bots entregaram ontem. Inclua só o que importa hoje. Consulte agenda e e-mail apenas se estiverem conectados. Cite a fonte de cada novidade.'),
  }, () => { convite.remove(); return refaz?.(); });
  const convite = h('aside.rt-convite', icone('rotinas'),
    h('div.lin-t', acao('lk', 'Um resumo toda manhã', abrir), h('span.sub', 'O Dr. Lune reúne decisões e pendências na conversa dele. Você escolhe a hora.')),
    iconeBtn('x', 'Dispensar', () => { localStorage.setItem(MANHA, '1'); convite.remove(); }));
  return convite;
}

/** Depois do primeiro exemplo: a tarefa que ela já repete passa a chegar pronta. */
export function conviteDaTarefa(sugerido, respostas) {
  const pedido = [respostas.trabalho, respostas.pronto && traduzir('Entregue:') + ' ' + respostas.pronto].filter(Boolean).join('\n').slice(0, 600);
  if (!respostas.trabalho || app.resumo.pessoa) return null;
  const abrir = () => editorDeRotina({ sugerido, titulo: respostas.trabalho.split('\n')[0].slice(0, 48), pedido, dias: [1] }, () => { convite.remove(); });
  const convite = h('aside.rt-convite', icone('rotinas'),
    h('div.lin-t', acao('lk', 'Receber isso pronto toda semana', abrir), h('span.sub', 'O bot faz sozinho no dia e na hora que você escolher.')));
  return convite;
}

const SEMANA = ['Toda segunda', 'Toda terça', 'Toda quarta', 'Toda quinta', 'Toda sexta', 'Todo sábado', 'Todo domingo'];
function previaDaRotina(dias, mes, hora, bot) {
  if (!hora || (mes === null ? !dias.length : !(mes >= 1 && mes <= 28))) return 'Escolha o dia e a hora.';
  const quando = mes !== null ? `Todo dia ${mes} do mês` : dias.length === 7 ? 'Todos os dias'
    : dias.join() === 'seg,ter,qua,qui,sex' ? 'De segunda a sexta'
      : dias.length === 1 ? SEMANA[DIAS.findIndex(([id]) => id === dias[0])]
        : dias.map(d => traduzir(DIAS.find(([id]) => id === d)[1])).join(', ');
  const [h, m] = hora.split(':');
  return `${traduzir(quando)} às ${Number(h)}h${m === '00' ? '' : m}, o ${nomeDe(bot)} faz esse trabalho e responde na conversa dele.`;
}

export async function editorDeRotina(r, refaz) {
  if (app.resumo.pessoa) return;
  const { rotinas, whatsapp, pausada, fontes } = await ler('rotinas');
  const nome = texto(r.titulo || '', { maxLength: 80, placeholder: 'Resumo da manhã', required: true });
  const pedido = area(r.pedido || '', { rows: 4, maxLength: 600, required: true, placeholder: 'Leia as vendas de ontem e me diga o que mudou.' });
  const hora = h('input', { type: 'time', value: r.hora || '08:00', required: true });
  const bot = escolha(r.bot || r.sugerido, app.resumo.bots.map(b => [b.nome, nomeDe(b.nome)]), { disabled: !!r.bot });
  const modo = escolha(r.diaDoMes ? 'mes' : 'semana', [['semana', 'Dias da semana'], ['mes', 'Dia do mês']]);
  const mes = texto(r.diaDoMes || '', { type: 'number', min: 1, max: 28, required: true });
  const dm = campo('Dia (1 a 28)', mes);
  const opcoes = DIAS.map(([id], i) => h('input', { type: 'checkbox', value: id, checked: r.dias ? r.dias.includes(N.indexOf(id)) : i < 5 }));
  const dias = () => opcoes.filter(c => c.checked).map(c => c.value);
  const caixas = h('div.rt-dias', DIAS.map(([, n], i) => h('label.ficha-op', opcoes[i], h('span', n))));
  const previa = h('p.rt-previa', { role: 'status' });
  const aviso = liga('Avisar também no meu WhatsApp', r.whatsapp ?? whatsapp?.respostas);
  const erro = h('p.sub', { role: 'alert', hidden: true });
  const atualizar = () => {
    caixas.hidden = modo.value === 'mes';
    dm.hidden = !caixas.hidden;
    erro.hidden = pedido.value.length <= 600;
    if (!erro.hidden) trocar(erro, 'Encurte o pedido para até 600 caracteres.');
    trocar(previa, previaDaRotina(dias(), dm.hidden ? null : mes.value, hora.value, bot.value));
  };
  const salvar = ligar => async () => {
    if (!nome.value.trim() || !pedido.value.trim() || !bot.value) {
      erro.hidden = false;
      trocar(erro, 'Preencha o nome, o bot e o pedido.');
      return (!nome.value.trim() ? nome : !bot.value ? bot : pedido).focus();
    }
    if (pedido.value.length > 600) return pedido.focus();
    if (!hora.reportValidity() || (!dm.hidden && !mes.reportValidity())) return;
    const ds = dias();
    if (dm.hidden && !ds.length) return opcoes[0].focus();
    const quando = !dm.hidden ? `dia-${mes.value}` : ds.length === 7 ? 'todo-dia' : ds.join(',');
    const base = paraNome(nome.value);
    const chave = base.length >= 2 ? base : 'rotina';
    let id = r.nome || chave;
    for (let i = 2; !r.nome && rotinas.some(x => x.bot === bot.value && x.nome === id); i++) id = chave.slice(0, 27) + '-' + i;
    const herdar = whatsapp && aviso.i.checked === whatsapp.respostas;
    const x = await fazer('rotina-salvar', {
      bot: bot.value, nome: id, titulo: nome.value.trim(), quando, hora: hora.value, pedido: pedido.value, antiga: r.nome, ligar,
      resumoManha: r.resumoManha, whatsapp: herdar ? null : whatsapp ? aviso.i.checked : r.whatsapp,
    });
    j.fechar();
    await refaz?.();
    return x;
  };
  const j = janela(r.nome ? 'Mudar rotina' : 'Nova rotina', [
    h('div.par', campo('Nome', nome), campo('Bot', bot)), campo('O que ele faz', pedido), erro,
    h('div.par.rt-hora', campo('Quando', modo), campo('Hora', hora)), caixas, dm,
    h('div.rt-entrega', previa, h('p.sub', 'Se o computador estiver desligado ou dormindo, ela roda quando ele voltar.'), whatsapp ? aviso.e : null,
      r.resumoManha && !fontes ? h('p.sub', 'Com seu e-mail ou sua agenda ligados, o resumo fica mais útil. ', h('a', { href: '#/ferramentas', onclick: () => j.fechar() }, 'Conectar')) : null, pausada ? h('p.sub', 'As rotinas estão pausadas.') : null),
    h('div.acoes.fim', acao('b', 'Salvar pausada', salvar(false)), acao('b.forte', 'Salvar e ligar', salvar(true))),
  ]);
  j.d.addEventListener('input', atualizar);
  atualizar();
}
export function linhaDeRotina(r, refaz, pausada = false) {
  const s = r.script;
  const titulo = r.titulo || r.nome;
  const medida = (nome, m) => m ? h('p.sub', nome, ' · ', `${m.ms} ms · ${m.tokens} tokens novos · IA × ${m.chamadas}`) : null;
  const ligada = r.situacao === 'ligada';
  const p = ligada && !pausada ? proxima(r) : null;
  const decidir = acao('rt-liga', h('span'), async () => {
    const x = await fazer('rotina-decidir', { id: r.id, ligar: !ligada });
    await refaz();
    return x;
  }, { role: 'switch', 'aria-checked': String(ligada), 'aria-label': (ligada ? 'Pausar rotina ' : 'Ligar rotina ') + titulo, title: ligada ? 'Pausar' : 'Ligar' });
  return h('div.rt-linha', { dados: { rotina: r.id } }, avatar(app.bot(r.bot)),
    h('details', h('summary', h('strong', semTraduzir(() => h('span', titulo)), icone('baixo')),
      h('span.sub', nomeDe(r.bot), ' · ', dizQuando(r), ' · ', r.hora, s?.ativo ? ' · Script' : s?.emProva ? ' · Script em teste' : null),
      h('span.rt-proxima', p ? ['Próxima', ' · ', quandoVem(p)] : r.situacao === 'mudou' ? 'Mudou: ligue de novo' : r.situacao === 'nova' ? 'Nunca ligada' : 'Pausada'),
      r.problema ? h('span.selo.bloqueado', r.problema.slice(0, 160)) : null),
    semTraduzir(() => h('p.pre', r.pedido)),
    s ? [medida('Jeito normal', s.normal), medida('Por script', s.porScript), medida('Criação do script', s.criacao),
      s.motivo ? h('p.sub', s.motivo) : null,
      s.ativo || s.emProva ? acao('b.p', 'Voltar ao jeito normal', async () => {
        const x = await fazer('rotina-normal', { id: r.id }); await refaz(); return x;
      }) : null] : null,
    r.ultimaExecucao ? h('p.sub', 'Última vez', ' · ', quando(r.ultimaExecucao)) : null,
    r.ultimoResultado ? h('details', h('summary', 'O que deu da última vez'), semTraduzir(() => h('p.pre', r.ultimoResultado))) : null),
  h('div.rt-acoes', decidir, iconeBtn('pontos', 'Mais', (b) => { menu(b, [{ texto: 'Rodar agora', fn: () => fazer('rotina-ja', { id: r.id }) }, { texto: 'Mudar', fn: () => editorDeRotina(r, refaz) }, { texto: 'Tirar', perigo: true, fn: async () => { if (!(await confirmar(`Tirar a rotina ${titulo}?`, 'Ela sai do bot. O que ela já fez continua guardado.', 'Tirar', true))) return; const x = await fazer('rotina-tirar', { bot: r.bot, nome: r.nome }); await refaz(); return x; } }]); })));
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
const linhaDePainel = (p, pinta) => h('div.lin.rot', avatar(app.bot(p.bot)), h('div.lin-t', h('strong', semTraduzir(() => h('a', { href: `#/arquivo/${p.bot}/${p.arquivo.split('/').map(encodeURIComponent).join('/')}` }, p.nome))), h('span.sub', p.atualizado ? `Atualizado ${quando(p.atualizado)}` : 'Ainda sem dado'), p.erro ? h('span.sub', `Não leu: ${p.erro}`) : null),
  h('div.acoes', acao('b.p', 'Atualizar agora', async () => { const r = await fazer('painel-agora', { id: p.id }); await pinta(); return r; }), acao(p.ligado ? 'b.p' : 'b.p.forte', p.ligado ? 'Desligar' : 'Ligar', async () => { const r = await fazer('painel-parar', { id: p.id, ligar: !p.ligado }); await pinta(); return r; }), acao('b.p', 'Tirar', async () => { const r = await fazer('painel-tirar', { id: p.id }); await pinta(); return r; })));
const linhaDeVigia = (g, pinta) => h('div.lin.rot', avatar(app.bot(g.bot)), h('div.lin-t', semTraduzir(() => [h('strong', g.nome), h('span', g.pedido)]), h('span.sub', `Olhou ${g.olhadas} ${g.olhadas === 1 ? 'vez' : 'vezes'}, acordou ${g.acordou}`), g.erro ? h('span.sub', `Não leu: ${g.erro}`) : null), h('div.acoes', acao(g.ligado ? 'b.p' : 'b.p.forte', g.ligado ? 'Desligar' : 'Ligar', async () => { const r = await fazer('vigia-ligar', { id: g.id, ligar: !g.ligado }); await pinta(); return r; }), iconeBtn('x', 'Tirar', async () => { const r = await fazer('vigia-tirar', { id: g.id }); await pinta(); return r; })));

export async function rotinas(v) {
  let versao = 0;
  const pinta = async () => {
    const vez = ++versao;
    const d = await ler('rotinas');
    if (vez !== versao) return;
    const abertas = new Map([...v.querySelectorAll('.rt-linha')].map(l => [l.dataset.rotina, [...l.querySelectorAll('details')].map(d => d.open)]));
    const foco = document.activeElement;
    const linha = foco.closest('.rt-linha');
    const controle = linha && ['summary', 'details details > summary', '.rt-liga', '.ib'].find(s => linha.querySelector(s) === foco);
    trocar(v, cabeca('Rotinas', d.pausada ? 'Tudo que roda sozinho está pausado.' : null, acao('b', d.pausada ? 'Voltar a rodar' : 'Pausar todas', async () => { const r = await fazer('rotinas-pausar', { pausar: !d.pausada }); await pinta(); return r; }), acao('b.forte', 'Nova rotina', () => editorDeRotina({}, pinta))),
      h('div.estreita', h('section.quadro', h('h2', 'Por horário'), d.rotinas.length ? [...d.rotinas].sort((a, b) => (a.situacao === 'ligada' ? 0 : 1) - (b.situacao === 'ligada' ? 0 : 1)).map((r) => linhaDeRotina(r, pinta, d.pausada)) : h('p.sub', 'Nenhuma rotina ainda.')),
        d.paineis.length ? h('section.quadro', h('h2', 'Painéis que se atualizam'), d.paineis.map((p) => linhaDePainel(p, pinta))) : null,
        d.prazos.length ? h('section.quadro', h('h2', 'Vai conferir antes do prazo'), d.prazos.map((p) => h('div.lin', avatar(app.bot(p.bot)), h('span.lin-t', semTraduzir(() => h('span', p.oque)), h('span.sub', new Date(p.quando).toLocaleString([], { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))), acao('b.p', 'Tirar', async () => { const r = await fazer('prazo-tirar', { id: p.id }); await pinta(); return r; })))) : null,
        h('section.quadro', h('div.quadro-t', h('h2', 'De olho'), acao('b', 'Ficar de olho', () => { novaVigia(pinta); })), d.vigias.length ? d.vigias.map((g) => linhaDeVigia(g, pinta)) : h('p.sub', 'O programa olha uma página ou um app sozinho, sem gastar nada, e só chama o bot quando aparece algo novo.')),
        h('section.quadro', h('div.quadro-t', h('h2', 'Quando algo acontece'), acao('b', 'Novo gatilho', () => { novoGatilho(pinta); })), d.gatilhos.length ? d.gatilhos.map((g) => h('div.lin.rot', avatar(app.bot(g.bot)), h('div.lin-t', semTraduzir(() => [h('strong', g.nome), h('span', g.pedido)]), h('span.sub', `${g.tipo === 'bot' ? `Depois que ${nomeDe(g.depoisDe)} termina` : 'Quando chamam o endereço'}${g.ultimaVez ? `. Última: ${quando(g.ultimaVez)}, ${g.ultimo}` : ''}`)), h('div.acoes', acao(g.ligado ? 'b.p' : 'b.p.forte', g.ligado ? 'Desligar' : 'Ligar', async () => { const r = await fazer('gatilho-ligar', { id: g.id, ligar: !g.ligado }); await pinta(); return r; }), iconeBtn('x', 'Tirar', async () => { if (!(await confirmar(`Tirar o gatilho ${g.nome}?`, 'O endereço dele para de funcionar.', 'Tirar', true))) return; const r = await fazer('gatilho-tirar', { id: g.id }); await pinta(); return r; })))) : h('p.sub', 'Um bot pode começar quando outro programa chama um endereço, ou quando outro bot termina.'))));
    for (const l of v.querySelectorAll('.rt-linha')) {
      const estados = abertas.get(l.dataset.rotina);
      if (estados) l.querySelectorAll('details').forEach((d, i) => { d.open = !!estados[i]; });
      if (controle && linha.dataset.rotina === l.dataset.rotina) l.querySelector(controle)?.focus({ preventScroll: true });
    }
  };
  await pinta();
  return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'rotinas') pinta().catch(() => {}); } };
}
