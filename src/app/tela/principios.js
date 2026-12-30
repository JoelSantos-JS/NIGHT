import { h, trocar, ler, fazer, cabeca, acao, campo, texto, area, escolha, janela, nomeDe, quando, semTraduzir } from './nucleo.js';

export const dado = t => semTraduzir(() => h('span', String(t)));
const detalhe = (nome, valor) => h('p.sub', h('strong', nome), ' · ', valor === '' ? 'não disse' : dado(valor));
const numero = () => texto('', { type: 'number', step: 'any' });
const valor = campo => campo.value === '' ? null : campo.valueAsNumber;

/** O que mudou desde a leitura anterior, e o caminho do número. A direção vem do servidor: aqui só se mostra. */
export function andamento(m) {
  const s = m.situacao;
  if (!m.atual) return h('p.sub', 'Sem medida ainda');
  const v = s.medidas.map(x => x.valor), min = Math.min(...v, m.alvo), max = Math.max(...v, m.alvo);
  const y = n => 26 - (max === min ? 12 : (24 * (n - min)) / (max - min));
  const linha = v.length > 1 && svg(v.map((n, i) => `${(118 * i) / (v.length - 1) + 1},${y(n)}`).join(' '), y(m.alvo));
  return [h('p.meta-n', h('strong', dado(m.atual.valor)), ' ', h('span.sub', 'Alvo', ' ', m.alvo), linha || null),
    h('p.sub', s.chegou ? h('span.selo.vivo-s', 'Alvo alcançado') : s.rumo === 'piorou' ? h('span.selo.pior-s', 'Piorou') : s.rumo === 'melhorou' ? h('span.selo.vivo-s', 'Melhorou') : s.rumo === 'igual' ? h('span.selo', 'Parado') : null,
      s.velha ? [' ', h('span.selo', 'Sem leitura há uma semana')] : null, ' ', dado(m.atual.fonte), ' · ', quando(m.atual.em))];
}
function svg(pontos, alvo) {
  const cria = (nome, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', nome); for (const [k, x] of Object.entries(a)) e.setAttribute(k, x); return e; };
  const s = cria('svg', { viewBox: '0 0 120 28', class: 'meta-linha', 'aria-hidden': 'true' });
  s.append(cria('line', { x1: 0, x2: 120, y1: alvo, y2: alvo, class: 'meta-alvo' }), cria('polyline', { points: pontos }));
  return s;
}

export async function principios(v, resumo) {
  const grupos = resumo.canais.filter(c => c.tipo === 'grupo');
  const enviar = async (rota, dados, fechar) => {
    try {
      const r = await fazer(rota, dados);
      fechar?.();
      return r;
    } finally { await pintar(); }
  };
  let diario = [];
  function editar(p = {}) {
    const origem = escolha('', [['', 'Nenhuma outra escolha'], ...diario.map(d => [d.id, d.pergunta + ' · ' + d.resposta])]);
    const frase = area(p.frase, { rows: 2, maxLength: 160 }), motivo = texto(p.motivo, { maxLength: 300 });
    const exemplo = area(p.exemplo, { rows: 2, maxLength: 600 }), excecao = texto(p.excecao, { maxLength: 300 });
    janela('Princípio', fechar => [campo('Uma frase para escolher entre dois caminhos', frase), campo('Motivo', motivo),
      campo('Exemplo real', exemplo), diario.length ? campo('Usou outra escolha do diário? Ela fica fora da prova.', origem) : null, campo('Exceção', excecao),
      acao('b.forte', p.estado === 'proposta' ? 'Aprovar' : 'Salvar', () => enviar('principio-salvar',
        { id: p.id, escolha: origem.value, frase: frase.value, motivo: motivo.value, exemplo: exemplo.value, excecao: excecao.value }, fechar))]);
  }
  function criar() {
    const canal = escolha('', [['', 'Todos os projetos'], ...grupos.map(c => [c.id, c.nome])]);
    const bot = escolha('', [['', 'Projeto · Dr. Lune'], ...resumo.bots.map(b => [b.nome, nomeDe(b.nome)])]);
    const indicador = texto(), leitura = texto(), inicial = numero(), alvo = numero(), prazo = texto('', { type: 'date' });
    const melhor = escolha('', [['', 'Pelo valor inicial e o alvo'], ['maior', 'Quando sobe'], ['menor', 'Quando desce']]);
    janela('Nova meta', fechar => [campo('Projeto', canal), campo('Responsável', bot), campo('Indicador e unidade', indicador),
      campo('Onde ler o número', leitura), campo('Valor inicial, se conhecido', inicial), campo('Alvo', alvo), campo('Melhora', melhor), campo('Prazo', prazo),
      acao('b.forte', 'Criar', () => enviar('meta-criar', { canal: canal.value, bot: bot.value, indicador: indicador.value,
        leitura: leitura.value, inicial: valor(inicial), alvo: valor(alvo), melhor: melhor.value, prazo: prazo.value }, fechar))]);
  }
  function medir(m) {
    const atual = numero(), fonte = texto();
    janela('Registrar medida', fechar => [dado(m.indicador), detalhe('Onde ler o número', m.leitura),
      campo('Valor atual', atual), campo('Fonte da medida', fonte, 'Indique a ferramenta, o arquivo ou que o número é seu.'),
      acao('b.forte', 'Salvar', () => enviar('meta-atualizar', { id: m.id, valor: valor(atual), fonte: fonte.value }, fechar))]);
  }
  const principio = p => h('details', { open: p.estado === 'proposta' }, h('summary', dado(p.frase)),
    detalhe('Motivo', p.motivo), detalhe('Exemplo real', p.exemplo), detalhe('Exceção', p.excecao),
    p.fontes.map(f => detalhe('Fonte', f.texto + ' · ' + f.id)),
    h('div.acoes', acao('b.p.forte', p.estado === 'proposta' ? 'Revisar e aprovar' : 'Editar', () => editar(p)),
      acao('b.p', p.estado === 'proposta' ? 'Recusar' : 'Arquivar', () => enviar('principio-salvar', { id: p.id, arquivar: true }))));
  const dia = d => new Date(d + 'T12:00').toLocaleDateString();
  const meta = m => h('div.meta', h('strong', dado(m.indicador)),
    h('span.sub', m.canal ? dado(grupos.find(c => c.id === m.canal)?.nome || m.canal) : 'Todos os projetos', ' · ', m.bot ? dado(nomeDe(m.bot)) : 'Projeto · Dr. Lune'),
    andamento(m), h('p.sub', 'Valor inicial', ' ', m.inicial ?? '—', ' · ', 'Prazo', ' ', dia(m.prazo)), detalhe('Onde ler o número', m.leitura),
    h('div.acoes', acao('b.p', 'Registrar medida', () => medir(m)), acao('b.p', 'Arquivar', () => enviar('meta-atualizar', { id: m.id, arquivar: true }))));
  const caso = d => h('details', h('summary', dado(d.pergunta)), detalhe('Assunto', d.assunto), detalhe('Opções', d.opcoes.join(' / ')),
    detalhe('Você', d.resposta), d.motivo && detalhe('Motivo', d.motivo), d.prova && detalhe('Dr. Lune', d.prova.palpite),
    d.prova?.sem && detalhe('Sem os princípios', d.prova.sem),
    d.prova && detalhe('Princípios da prova', d.prova.principios.join(' · ')), detalhe('Fonte', d.id + ' · ' + new Date(d.em).toLocaleString()));
  async function pintar() {
    const d = await ler('principios');
    diario = d.diario;
    const ativos = d.principios.filter(p => p.estado === 'ativo'), propostas = d.principios.filter(p => p.estado === 'proposta');
    const erros = d.diario.filter(x => x.prova && x.prova.palpite !== x.resposta);
    const { com, sem, total } = d.comparacao;
    trocar(v, cabeca('Princípios e metas'), h('div.estreita', { style: { 'overflow-wrap': 'anywhere' } },
      h('section.quadro', h('h2', 'Princípios', ' · ', ativos.length + '/12'),
        ativos.length ? ativos.map(principio) : h('p.sub', 'Como escolher entre dois caminhos que funcionam?'),
        h('div.acoes', ativos.length < 12 && acao('b.forte', 'Escrever princípio', () => editar()),
          acao('b', 'Pedir proposta', () => enviar('principio-propor'))),
        propostas.length ? [h('h2', 'Propostas do Dr. Lune'), propostas.map(principio)] : null),
      h('section.quadro', h('div.quadro-t', h('h2', 'Metas'), acao('b', 'Nova meta', criar)),
        d.metas.length ? d.metas.map(meta) : h('p.sub', 'O que muda para o projeto dar certo?')),
      h('section.quadro', h('h2', 'Prova às cegas'),
        h('strong', `Com os princípios ${com} de ${total}, sem eles ${sem} de ${total}.`),
        d.placar.map(p => detalhe(p.assunto, p.iguais + ' / ' + p.total)),
        h('p.sub', 'Até 10 escolhas inéditas por prova. Só você muda as permissões.'),
        h('div.acoes', acao('b', 'Fazer prova', () => enviar('decisoes-provar'))),
        erros.length ? [h('h3', 'Onde ele errou'), erros.map(caso)] : null),
      h('section.quadro', h('h2', 'Diário de escolhas'), h('p.sub', 'Traga as respostas e escolhas de turmas anteriores para o diário.'),
        h('div.acoes', acao('b', 'Trazer histórico', () => enviar('decisoes-trazer'))), d.diario.map(caso))));
  }
  await pintar();
}
