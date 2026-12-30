// Equipe: todos os bots, a página de cada um (o que ele é, sabe, pode e gastou) e criar um novo.
import { h, ler, fazer, subir, acao, avatar, cabeca, campo, texto, area, escolha, liga, varias, janela, confirmar, vazio, quando, mil, recado, iconeBtn, tamanho, trocar, nomeDe, icone } from './nucleo.js';
import { app, desenhar, resumo, faseDe } from './app.js';
import { editorDeRotina, linhaDeRotina } from './rotinas.js';
import { andamento, dado } from './principios.js';

const AUT = [['investigar', 'Só lê e responde'], ['rascunho', 'Cria e muda arquivos na pasta dele'], ['piloto', 'Trabalha solto dentro das regras']];

const etiqueta = (n) => ({ pede: h('span.selo.perguntar', 'espera você'), anda: h('span.selo.anda', 'trabalhando') }[faseDe(n)] || null);

function apagar(bot, nome, historico = false) {
  const titulo = historico ? 'Apagar histórico' : 'Apagar de vez';
  const detalhe = historico
    ? 'Apaga a conversa direta e as falas dele nos grupos e ligações. O bot e as memórias ficam.'
    : 'O bot sai da equipe e da ligação. Apaga arquivos, cópias arquivadas, conversas, memórias, tarefas e rotinas. Nos grupos, só as falas dele somem.';
  return acao('b.perigo', titulo, async () => {
    if (!await confirmar(`${titulo} — ${nome}?`, detalhe, titulo, true)) return;
    const r = await fazer(historico ? 'bot-apagar-historico' : 'bot-apagar', { bot });
    await resumo();
    if (!historico) app.ir('#/equipe');
    return r;
  });
}

export async function equipe(v) {
  const arquivados = h('section.quadro', { hidden: true });
  const atualizarArquivo = async () => {
    const lista = await ler('bots-guardados');
    arquivados.hidden = !lista.length;
    trocar(arquivados, h('h2', 'Bots arquivados'), lista.map(b => {
      const nome = b.nomeExibicao || nomeDe(b.nome);
      return h('div.lin', h('span.lin-t', h('strong', nome), h('small', b.nome)), h('div.acoes', apagar(b.nome, nome, true), apagar(b.nome, nome)));
    }));
  };
  const pinta = () => trocar(v, cabeca('Equipe', 'Cada um tem uma função. Quem cuida deles é o Dr. Lune.', acao('b', 'Trazer de outro programa', trazer), h('a.b.forte', { href: '#/novo-bot' }, 'Criar bot')),
    app.resumo.quebrados?.length ? h('section.quadro', h('h2', 'Fora da equipe por erro no arquivo'), app.resumo.quebrados.map((e) => h('p.sub', e))) : null,
    app.resumo.bots.filter((b) => b.comanda).map((b) => h('a.lider', { href: `#/bot/${b.nome}` }, avatar(b, 'grande', faseDe(b.nome)), h('div', h('strong', nomeDe(b.nome)), h('span.sub', 'Recebe qualquer pedido, decide quem faz, cria e melhora os outros.')), etiqueta(b.nome))),
    h('div.grade', app.resumo.bots.filter((b) => !b.comanda).map((b) => h('a.cartao', { href: `#/bot/${b.nome}` }, avatar(b, '', faseDe(b.nome)), h('strong', nomeDe(b.nome)), h('span.sub', b.titulo), etiqueta(b.nome)))), arquivados);
  pinta();
  await atualizarArquivo();
  return { ouvir: (e) => {
    if (e.tipo === 'resumo') pinta();
    if (e.tipo === 'mudou' && e.o === 'bots') atualizarArquivo().catch(e => recado(e.message, true));
  } };
}

function trazer() {
  const input = h('input', { type: 'file', accept: '.md,.markdown,.txt,.zip' }); const saida = h('div');
  const j = janela('Trazer bots', [h('p.sub', 'Mande um BOT.md, um agente em Markdown (Claude Code, OpenBot e outros) ou um zip com vários. Você vê cada um antes de salvar.'), input, saida], { larga: true });
  input.onchange = async () => {
    try {
      const a = await subir(input.files[0]); const r = await fazer('pacote-ler', { arquivo: a.arquivo, nome: a.nome }); const temos = new Set((await ler('opcoes')).habilidades.map((x) => x.nome));
      trocar(saida, ...r.bots.map((f) => { const nome = texto(f.nome, { maxLength: 31 }); const existe = app.resumo.bots.some((b) => b.nome === f.nome); if (existe) nome.value = `${f.nome}-2`.slice(0, 31);
        const l = h('div.lin', h('span.lin-t', h('strong', f.titulo), h('span.sub', f.secoes.Papel.slice(0, 160))), nome, acao('b.forte', 'Trazer', async (b) => { const x = await fazer('bot-salvar', { ficha: { ...f, nome: nome.value.trim(), skills: f.skills.filter((s) => temos.has(s)) } }); b.replaceWith(h('a.b', { href: `#/bot/${x.nome}`, onclick: j.fechar }, 'Abrir')); await resumo(); return { texto: `${x.nome} entrou na equipe.` }; })); return l; }),
      ...(r.ignorados.length ? [h('p.sub', `Não entendi: ${r.ignorados.join('; ')}`)] : []));
      if (!r.bots.length) saida.append(h('p.sub', 'Nenhum bot nesse arquivo.'));
    } catch (e) { recado(e.message, true); }
  };
}

/** O arquivo quebra a linha no meio da frase; na tela o parágrafo corre inteiro. */
const corrido = (t) => t.replace(/([^\n])\n(?!\s*(?:\n|[-*#]|\d+[.)]))[ \t]*/g, '$1 ');

const VAZIA = { nome: '', titulo: '', motor: 'auto', modelo: '', provedor: '', reserva: '', autonomia: 'rascunho', voz: '', skills: [], podeFalarCom: [], conectores: [], web: false, criaBots: false, navegador: false, limiteMes: null, cor: '', icone: '', secoes: { Papel: '', Personalidade: '', Entradas: '- O pedido do Joel, como ele escreveu.', 'Saída': '- O que foi pedido, com o caminho de cada arquivo.', 'Pronto quando': '- O pedido foi atendido inteiro e conferido.', Pode: '', 'Pergunta antes': '', Nunca: '', Rotinas: '' } };

export async function novoBot(v) {
  const t = area('', { rows: 4, maxLength: 3000, placeholder: 'Um bot que lê os comentários dos meus anúncios toda manhã e me diz as 3 dúvidas que mais aparecem.' });
  trocar(v, cabeca('Criar um bot'), h('div.estreita', h('section.quadro', h('h2', 'Descreva o que ele faz'), t, h('p.sub', 'O Dr. Lune cria na hora e diz o que assumiu. Depois é só ir ajustando na conversa.'), h('div.acoes', acao('b.forte', 'Criar', async () => { const r = await fazer('bot-criar', { descricao: t.value }); app.ir(r.canal ? `#/conversa/${encodeURIComponent(r.canal)}` : '#/inicio'); return r; }))),
    h('details.quadro', h('summary', 'Ou preencha você'), await formulario(VAZIA, async (f) => { const r = await fazer('bot-salvar', { ficha: f }); await resumo(); app.ir(`#/bot/${r.nome}`); return r; }, true))));
}

async function formulario(f, salvar, novo) {
  const o = await ler('opcoes');
  const nome = texto(f.nome, { maxLength: 31, disabled: !novo, placeholder: 'atendimento' }); const titulo = texto(f.titulo, { maxLength: 200, placeholder: 'Responde dúvidas dos clientes' });
  const quem = f.provedor ? `ia:${f.provedor}` : f.motor; const motor = escolha(quem, [['auto', 'Escolhe sozinho pelo trabalho'], ['claude', 'Claude (seu plano)'], ['codex', 'ChatGPT (seu plano)'], ...o.ias.filter((i) => i.temChave || i.id === f.provedor).map((i) => [`ia:${i.id}`, `${i.nome} (paga por uso)`])]);
  const modelo = texto(f.modelo, { maxLength: 80, placeholder: 'padrão da conta' }); const reserva = escolha(f.reserva, [['', 'Nenhuma: para e avisa'], ['claude', 'Claude'], ['codex', 'ChatGPT']]);
  const aut = escolha(f.autonomia, AUT); const voz = escolha(f.voz, [['', 'padrão'], ...o.vozes.map((x) => [x.voz, x.genero ? `${x.voz} (${x.genero === 'feminino' ? 'feminina' : 'masculina'})` : x.voz])]);
  const cor = h('input', { type: 'color', value: f.cor || '#5b7cfa' }); let corMexida = !!f.cor; cor.oninput = () => { corMexida = true; }; const ico = texto(f.icone, { maxLength: 8, placeholder: 'A ou 🦊' });
  const lim = texto(f.limiteMes ? Math.round(f.limiteMes / 1000) : '', { type: 'number', min: 1, inputMode: 'numeric', placeholder: 'sem limite' });
  const web = liga('Pesquisar na internet', f.web); const nav = liga('Navegador próprio', f.navegador); const cria = liga('Montar bots e habilidades novos (com o seu sim)', f.criaBots);
  const hab = varias(f.skills, o.habilidades.map((s) => [s.nome, s.nome, s.descricao])); const fala = varias(f.podeFalarCom, o.bots.filter((b) => b.nome !== f.nome).map((b) => [b.nome, nomeDe(b.nome), b.titulo])); const con = varias(f.conectores, o.conectores.map((c) => [c.id, c.nome + (c.pronto ? '' : ' (falta entrar)')]));
  const s = {}; const sec = (k, rotulo, dica, linhas = 4) => campo(rotulo, (s[k] = area(f.secoes[k], { rows: linhas })), dica);
  return h('div.form', h('div.par', campo('Identificador', nome, novo ? 'Minúsculas, números e hífen.' : null), campo('O que faz, em uma linha', titulo)),
    sec('Papel', 'Papel', 'Quem ele é e como trabalha. É a instrução principal.', 7), sec('Personalidade', 'Jeito de falar', 'Vale no texto e na voz.', 2),
    h('div.par', campo('Quem pensa', motor), campo('Modelo', modelo, 'Vazio usa o padrão.')), h('div.par', campo('Se chegar no limite, assume', reserva), campo('O quanto pode fazer', aut)),
    h('div.par', campo('Limite por mês, em mil tokens', lim), campo('Voz', voz, 'Ele fala de si no gênero da voz.')), h('div.ligas', web.e, nav.e, cria.e, o.navegador ? null : h('small', 'Este computador não tem Edge nem Chrome: o navegador não vai abrir.')),
    h('div.campo', h('span', 'Habilidades'), hab.e), h('div.campo', h('span', 'Ferramentas conectadas'), con.e, o.conectores.length ? null : h('small', h('a', { href: '#/ferramentas' }, 'Conectar uma ferramenta'))), h('div.campo', h('span', 'Pode pedir trabalho a'), fala.e),
    h('details', h('summary', 'Regras de entrega'), sec('Entradas', 'O que recebe'), sec('Saída', 'O que entrega'), sec('Pronto quando', 'Só está pronto quando', 'A conferência cobra isto.'), sec('Pode', 'Pode sem perguntar'), sec('Pergunta antes', 'Pergunta antes'), sec('Nunca', 'Nunca')),
    h('div.par', campo('Cor', cor), campo('Letra ou emoji', ico)),
    h('div.acoes', acao('b.forte', novo ? 'Criar bot' : 'Salvar', () => salvar({ ...f, nome: nome.value.trim(), titulo: titulo.value, motor: motor.value.startsWith('ia:') ? 'claude' : motor.value, provedor: motor.value.startsWith('ia:') ? motor.value.slice(3) : '', modelo: modelo.value.trim(), reserva: reserva.value, autonomia: aut.value, voz: voz.value, cor: corMexida ? cor.value : '', icone: ico.value.trim(), limiteMes: lim.value ? Number(lim.value) * 1000 : null, web: web.i.checked, navegador: nav.i.checked, criaBots: cria.i.checked, skills: hab.valores(), podeFalarCom: fala.valores(), conectores: con.valores(), secoes: { ...f.secoes, ...Object.fromEntries(Object.entries(s).map(([k, e]) => [k, e.value])) } }))));
}

/** A regra que o programa confere sozinho, e quantas vezes ela já segurou o erro. */
const selosDaRegra = (r) => (r.confere ? h('small', h('span.selo.vivo-s', 'confere sozinho'), r.pegou ? (r.pegou === 1 ? ' segurou o erro 1 vez' : ` segurou o erro ${r.pegou} vezes`) : '') : null);
export function listaDeMemorias(ms, bot, refaz) {
  const t = texto('', { maxLength: 500, placeholder: bot ? 'Algo que ele deve saber sempre' : 'Algo que todos devem saber' });
  const resumos = ms.filter(m => m.origem === 'resumo');
  const outras = ms.filter(m => m.origem !== 'resumo');
  const lista = (itens) => h('ul.memorias', itens.map(m => h('li',
    h('div', m.canal && h('strong', nomeDe(m.canal), m.fio && ' · ' + m.fio.slice(0, 8)), h('p', m.texto),
      h('small', m.canal ? quando(m.criadoEm) : `${m.bot ? '' : 'todos, '}${m.origem === 'bot' ? 'aprendeu sozinho' : 'você ensinou'}, ${quando(m.criadoEm)}`)),
    iconeBtn('docs', 'Mudar', () => {
      const e = area(m.texto, m.canal ? { rows: 10, maxLength: 1600 } : { rows: 3, maxLength: 500 });
      janela('Mudar memória', f => [e, h('div.acoes.fim', acao('b.forte', 'Salvar', async () => {
        await fazer('memoria-mudar', { id: m.id, texto: e.value }); f(); await refaz();
      }))]);
    }),
    iconeBtn('x', 'Esquecer', async () => { const r = await fazer('memoria-tirar', { id: m.id }); await refaz(); return r; }))));
  return [h('form.em-linha', { onsubmit: async (e) => { e.preventDefault(); if (!t.value.trim()) return; try { await fazer('memoria-por', { texto: t.value, bot }); await refaz(); } catch (er) { recado(er.message, true); } } }, t, h('button.b', 'Guardar')),
    outras.length ? lista(outras) : !resumos.length && h('p.sub', 'Nada guardado ainda. Ele guarda sozinho o que serve para depois, e você pode ensinar aqui.'),
    resumos.length ? [h('h3', 'Resumos das conversas'), h('p.sub', 'Cada resumo só vale na conversa de origem.'), lista(resumos)] : null];
}

export async function paginaDoBot(v, nome, aba = 'geral') {
  const pinta = async () => {
    const d = await ler('bot', { nome }); const f = d.ficha; const b = app.bot(nome);
    const abas = [['geral', 'Geral'], ['mudar', 'Mudar'], ['memoria', 'Memória'], ['rotinas', 'Rotinas']];
    const topo = h('header.topo', h('button.ib.so-cel', { type: 'button', 'aria-label': 'Equipe', onclick: () => app.ir('#/equipe') }, icone('volta')), avatar(b, 'grande', faseDe(nome)), h('div.topo-t', h('h1', nomeDe(nome)), h('p.sub', f.titulo)), h('div.acoes', h('a.b.forte', { href: `#/conversa/${encodeURIComponent(`bot:${nome}`)}` }, 'Conversar'), acao('b', d.pausado ? 'Retomar agora' : 'Parar', async () => { const r = await fazer(d.pausado ? 'bot-retomar' : 'bot-parar', { bot: nome }); await pinta(); return r; })));
    const nav = h('nav.abas', abas.map(([id, n]) => h('a', { href: `#/bot/${nome}/${id}`, class: id === aba ? 'ativa' : '' }, n)));
    let c;
    if (aba === 'mudar') {
      const apelido = texto(f.nomeExibicao || nomeDe(nome), { maxLength: 60 });
      c = h('div.estreita', h('section.quadro', campo('Nome de exibição', apelido),
        h('div.acoes', acao('b.forte', 'Renomear', async () => {
          const r = await fazer('bot-renomear', { bot: nome, nome: apelido.value.trim() });
          f.nomeExibicao = r.nomeExibicao;
          await resumo();
          topo.querySelector('h1').textContent = nomeDe(nome);
          return r;
        }))), h('section.quadro', await formulario(f, async (x) => { const r = await fazer('bot-salvar', { ficha: x }); await resumo(); await pinta(); return r; }, false)),
        d.versoes.length ? h('details.quadro', h('summary', `Versões anteriores (${d.versoes.length})`), d.versoes.map((id) => h('div.lin', h('span.lin-t', new Date(id.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z/, 'T$1:$2:$3.$4Z')).toLocaleString('pt-BR')), acao('b.p', 'Ver', async () => { const x = await ler('versao-do-bot', { nome, id }); janela('Versão', h('pre', x.texto), { larga: true }); }), acao('b.p', 'Voltar para esta', async () => { const r = await fazer('bot-voltar-versao', { bot: nome, id }); await pinta(); return r; })))) : null,
        h('section.quadro', h('h2', 'Apagar dados'), h('div.acoes', apagar(nome, nomeDe(nome), true), apagar(nome, nomeDe(nome)))),
        h('section.quadro', h('h2', 'Tirar da equipe'), h('p.sub', 'A pasta dele fica guardada e a conversa continua no histórico.'), acao('b.perigo', 'Tirar da equipe', async () => { if (!(await confirmar(`Tirar ${nomeDe(nome)} da equipe?`, 'As rotinas dele param e quem pedia trabalho a ele deixa de pedir. A pasta fica guardada.', 'Tirar', true))) return; const r = await fazer('bot-guardar', { bot: nome }); await resumo(); app.ir('#/equipe'); return r; })));
    } else if (aba === 'memoria') {
      const regra = texto('', { maxLength: 500, placeholder: 'Nunca use a palavra garantido' });
      c = h('div.estreita', h('section.quadro', h('h2', 'O que ele sabe'), listaDeMemorias(d.memorias, nome, pinta)),
        h('section.quadro', h('h2', 'O que ele aprendeu com você'), h('p.sub', 'Corrigiu na conversa? A regra aparece aqui sozinha. Com o selo, o programa confere antes de você ver.'), h('form.em-linha', { onsubmit: async (e) => { e.preventDefault(); try { recado((await fazer('regra-por', { bot: nome, texto: regra.value })).texto); await pinta(); } catch (er) { recado(er.message, true); } } }, regra, h('button.b', 'Pôr regra')),
          h('ul.memorias', d.regras.map((r, i) => h('li', h('div', h('p', r.texto), r.correcao ? h('small', `Você disse: ${r.correcao}`) : null, selosDaRegra(r)), iconeBtn('x', 'Tirar regra', async () => { const x = await fazer('regra-tirar', { bot: nome, numero: i + 1 }); await pinta(); return x; }))), d.regrasDeTodos.map((r) => h('li', h('div', h('p', r.texto), h('small', 'vale para todos'), selosDaRegra(r)))))));
    } else if (aba === 'rotinas') {
      c = h('div.estreita', h('section.quadro', h('div.quadro-t', h('h2', 'Rotinas'), acao('b', 'Nova rotina', () => { editorDeRotina({ bot: nome }, pinta); })), d.rotinas.length ? d.rotinas.map((r) => linhaDeRotina(r, pinta)) : h('p.sub', 'Nenhuma. Uma rotina faz ele trabalhar sozinho no horário que você escolher.')));
    } else {
      const lim = f.limiteMes; const tag = (t) => h('span.chip', t);
      c = h('div.duas', h('div', h('section.quadro', h('h2', 'Papel'), h('p.pre', corrido(f.secoes.Papel)), f.secoes.Personalidade ? [h('h3', 'Jeito de falar'), h('p.pre', corrido(f.secoes.Personalidade))] : null),
        h('section.quadro', h('h2', 'O que ele pode'), h('div.chips', tag(AUT.find((a) => a[0] === f.autonomia)?.[1] || f.autonomia), f.web ? tag('Pesquisa na internet') : null, f.criaBots ? tag('Monta bots novos') : null, f.navegador ? h('a.chip', { href: `#/navegador/${nome}` }, 'Navegador próprio') : null, f.conectores.map(tag), f.skills.map((s) => h('a.chip', { href: `#/habilidades` }, s))), f.podeFalarCom.length ? h('p.sub', `Pede trabalho a ${f.podeFalarCom.map(nomeDe).join(', ')}.`) : null)),
      h('div.coluna', h('section.quadro', h('h2', 'Este mês'), h('p.numero', mil(d.usadoNoMes), h('span.sub', lim ? ` de ${mil(lim)} tokens` : ' tokens')), lim ? h('div.medida', { role: 'meter', 'aria-valuenow': d.usadoNoMes, 'aria-valuemax': lim, 'aria-label': 'Uso do limite' }, h('i', { style: { width: `${Math.min(100, (100 * d.usadoNoMes) / lim)}%` } })) : null, h('p.sub', f.motor === 'auto' ? 'Claude ou ChatGPT, conforme o trabalho.' : `Pensa com ${f.provedor || (f.motor === 'claude' ? 'Claude' : 'ChatGPT')}${f.modelo ? `, ${f.modelo}` : ''}${f.reserva ? `. Reserva: ${f.reserva === 'claude' ? 'Claude' : 'ChatGPT'}` : ''}.`)),
        d.metas?.length ? h('section.quadro', h('div.quadro-t', h('h2', 'Metas'), h('a.b.p', { href: '#/principios' }, 'Abrir')), d.metas.map((m) => h('div.meta', h('strong', dado(m.indicador)), andamento(m)))) : null,
        d.comanda ? null : h('section.quadro', h('div.quadro-t', h('h2', 'Entrevista'), acao('b', 'Entrevistar', () => { const vaga = texto('', { maxLength: 200, placeholder: f.titulo }); janela(`Entrevistar ${nomeDe(nome)}`, (fechar) => [h('p.sub', 'O Dr. Lune faz as perguntas e dá um teste. Se ele não passar, ganha outro cargo.'), campo('Para qual vaga', vaga), h('div.acoes.fim', acao('b.forte', 'Entrevistar', async () => { const r = await fazer('entrevistar', { bot: nome, vaga: vaga.value }); fechar(); app.ir(`#/conversa/${encodeURIComponent(r.canal)}`); return r; }))]); })),
          d.entrevistas.length ? d.entrevistas.map((e) => h('a.lin', { href: `#/conversa/${encodeURIComponent(e.canal)}` }, h('span.lin-t', h('strong', e.fechadaEm ? (e.passou ? 'Passou' : 'Não passou') : 'Em andamento'), h('span.sub', e.vaga)), h('span.sub', quando(e.criadoEm)))) : h('p.sub', 'Ainda não fez nenhuma.')),
        d.mudancas.length ? h('section.quadro', h('h2', d.comanda ? 'O que ele mudou no time' : 'O que mudou nele'), d.mudancas.map((m) => h('div.lin', h('span.lin-t', h('span', m.resumo), h('span.sub', `${m.motivo ? `${m.motivo} · ` : ''}${quando(m.criadoEm)}`)), m.desfeitaEm ? h('span.sub', 'desfeita') : acao('b.p', 'Desfazer', async () => { const r = await fazer('desfazer-mudanca', { id: m.id }); await resumo(); await pinta(); return r; })))) : null,
        h('section.quadro', h('h2', 'Últimos arquivos'), d.arquivos.length ? d.arquivos.map((a) => h('a.lin', { href: `#/arquivo/${nome}/${a.caminho.split('/').map(encodeURIComponent).join('/')}` }, h('span.lin-t.uma', a.caminho), h('span.sub', tamanho(a.bytes)))) : h('p.sub', 'Nenhum ainda.'))));
    }
    trocar(v, topo, nav, c);
  };
  if (!nome) return vazio('Bot não encontrado');
  await pinta();
  return { ouvir: (e) => { if (e.tipo === 'mudou' && ((aba === 'memoria' && e.o === 'memorias') || (aba === 'rotinas' && e.o === 'rotinas')) && !v.contains(document.activeElement)) pinta().catch(() => {}); } };
}
export { desenhar };
