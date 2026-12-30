import type { BotStore, Rodada } from '../bots/store.ts';
import { extname } from 'node:path';
import { textoSuspeito } from '../bots/dr/aplicar.ts';
import { ACOES_CHROME } from '../casa/chrome.ts';
import type { Trabalho } from '../bots/orquestra.ts';
import { hash } from './registro.ts';

// Vocabulário fechado da gravação. Nem o nome de um conector nem chaves livres viram instrução.
const campos = new Map(Object.entries({
  documento_ler: ['documento'], documento_escrever: ['documento', 'titulo', 'texto'], documentos: [],
  arquivo_ler: ['bot', 'arquivo'], arquivo_escrever: ['arquivo', 'texto'], imprimir: ['nome', 'html'], ver_pagina: ['pasta', 'aberturas'], arquivos_da_equipe: ['bot'],
  procurar: ['texto'], navegador_abrir: ['endereco'], navegador_ver: [], navegador_clicar: ['item'],
  navegador_escrever: ['item', 'texto'], navegador_rolar: ['para'], navegador_voltar: [], navegador_foto: ['nome'],
  rodar_comando: ['comando'], mostrar: ['arquivo'],
}));
const nativas = new Map(Object.entries({
  Read: 'arquivo', Write: 'arquivo', Edit: 'arquivo', MultiEdit: 'arquivo', arquivo: 'arquivo',
  Bash: 'comando', comando: 'comando', Grep: 'padrao', Glob: 'padrao', WebFetch: 'endereco',
  WebSearch: 'consulta', web_search: 'consulta',
}));
// Só fatos técnicos que se repetem. Não preserve nomes de arquivos nem o restante da linha de comando.
const formatos = new Set('.csv .xlsx .json .pdf .docx .pptx .md .txt .html .js .ts .png .jpg .mp4'.split(' '));
const comandos = ['npm test', 'npm run build', 'node --test', 'git diff', 'git status', 'Get-Content', 'rg'];

function aproveitavel(r: Rodada, anterior = false) {
  return !r.origem && r.estado === 'terminou' && !r.correcaoDoDono && !r.transcricao.erro &&
    (r.veredito === 'pronto' && !r.conferencia?.semProva || anterior && r.veredito === 'continuar');
}

export function passosDaRodada(r: Rodada) {
  const passos: string[] = [];
  if (!aproveitavel(r)) return passos;
  const vistos = new Map<string, string>();
  function variavel(campo: string, valor?: unknown) {
    const chave = typeof valor === 'string' && valor && !valor.endsWith('...') ? campo + ':' + valor : null;
    const v = chave && vistos.get(chave);
    if (v) return v;
    const ext = campo === 'arquivo' && typeof valor === 'string' ? extname(valor).toLowerCase() : '';
    const nova = '{{' + campo + '_' + (passos.length + 1) + '}}' + (formatos.has(ext) ? ext : '');
    if (chave) vistos.set(chave, nova);
    return nova;
  }
  for (const f of r.transcricao.ferramentas ?? []) {
    if (f.erro || f.pendente || f.alteracaoNaoConfirmada || f.codigo || f.diagnostico || f.aprendizado) continue;
    const nome = f.nome.replace(/^(mcp:night\/|mcp__night__)/, '');
    if (nome === 'chrome') {
      for (const a of f.feitos ?? []) if (a.ok && ACOES_CHROME.includes(a.acao))
        passos.push('chrome ' + a.acao + ' ' + variavel('parametros'));
      continue;
    }
    const campo = nativas.get(nome);
    if (campo) {
      const comando = campo === 'comando' && comandos.find(c => f.alvo === c || f.alvo.startsWith(c + ' '));
      passos.push(nome + ' ' + (comando ? comando + ' ' : '') + variavel(comando ? 'argumentos' : campo, f.alvo));
      continue;
    }
    const permitidos = campos.get(nome);
    if (!permitidos) continue;
    let args;
    try { args = JSON.parse(f.alvo); } catch { /* alvo cortado em 300 caracteres */ }
    const entradas = args && typeof args === 'object'
      ? permitidos.filter(k => Object.hasOwn(args, k)).map(k => k + '=' + variavel(k, args[k]))
      : permitidos.length ? [variavel('parametros')] : [];
    passos.push([nome, ...entradas].join(' '));
  }
  return passos;
}

export async function doTrabalho(store: Pick<BotStore, 'rodada' | 'rodadas'>, id: string, bot?: string) {
  const lista = id ? [await store.rodada(id)] : await store.rodadas({ bot, limite: 30 });
  for (const r of lista) {
    if (!r || bot && r.bot !== bot || !aproveitavel(r)) continue;
    const rodadas = r.tarefaId
      ? await store.rodadas({ bot: r.bot, tarefaId: r.tarefaId, limite: Number.MAX_SAFE_INTEGER }) : [r];
    // O banco devolve da última para a primeira. Uma só passagem mantém as variáveis entre voltas.
    const fim = rodadas.findIndex(x => x.id === r.id);
    const ferramentas = (fim < 0 ? [r] : rodadas.slice(fim).reverse())
      .filter(x => aproveitavel(x, true)).flatMap(x => x.transcricao.ferramentas ?? []);
    const passos = passosDaRodada({ ...r, transcricao: { ferramentas } });
    if (!passos.length) continue;
    const texto = passos.map((p, i) => '[L' + (i + 1) + '] ' + p).join('\n');
    return { id: r.id, texto, origem: 'Rodada ' + r.id };
  }
  throw Error('Não encontrei rodada pronta com passos confirmados. Confira o bot ou o ID da rodada.');
}

export type DoTrabalho = Awaited<ReturnType<typeof doTrabalho>>;

export function prepararTrabalho(r: DoTrabalho, corpo: string, descricao: string, caso = '') {
  const texto = [descricao, corpo, caso].join('\n');
  const risco = textoSuspeito(texto) || /[\w.+-]+@[\w-]+\.\w|(?:\d[ .()-]*){9}|[A-Za-z]:[\\/]/.test(texto);
  if (risco) throw Error('Remova dados pessoais, segredos e instruções externas. Use variáveis.');
  // Cada passo mantém a ordem e as suas variáveis. A explicação pode citar uma variável de novo.
  const partes = (t: string) => t.split(/(?=\[L\d+\])/).filter(p => p.startsWith('[L'))
    .map(p => p.match(/\[L\d+\]|\{\{\w+\}\}/g)!);
  const reais = partes(r.texto), novos = partes(corpo), conhecidas = new Set(reais.flat());
  if (novos.length !== reais.length || !reais.every((p, i) => p[0] === novos[i]![0] && p.every(m => novos[i]!.includes(m))) ||
      novos.flat().some(m => !conhecidas.has(m))) throw Error('Mantenha as referências e variáveis dos passos reais em ordem.');
  return { texto: 'Preencha as variáveis com dados do caso atual. Confira o resultado de cada passo. Mantenha as aprovações do DarkLune.\n' + corpo,
    procedencia: { ficha: r.origem + '\n' + r.texto, leituras: JSON.stringify(r) } };
}

export async function sugestaoDeHabilidade(t: Trabalho, store: Pick<BotStore, 'rodadas'>, lider: string) {
  const r = t.rodada?.rodada;
  if (!r || t.status !== 'pronto' || t.tarefa.estado !== 'done' || t.recusados.length || r.skillsLidas.length) return;
  const passos = passosDaRodada(r);
  if (passos.length < 2) return;
  const chave = JSON.stringify(passos);
  const outras = await store.rodadas({ bot: r.bot, limite: 30 });
  if (!outras.some(o => o.id !== r.id && (!r.tarefaId || o.tarefaId !== r.tarefaId) && !o.skillsLidas.length &&
      JSON.stringify(passosDaRodada(o)) === chave)) return;
  return { bot: lider, chave: 'habilidade:' + r.bot + ':' + hash(chave),
    titulo: 'Guardar este jeito de trabalhar como habilidade?',
    porque: r.bot + ' repetiu com sucesso estes passos em trabalhos diferentes. ' + passos.map(p => p.split(' ')[0]).join(' → ').slice(0, 180),
    pedido: 'Use habilidade_do_trabalho com a rodada ' + r.id + ' e prepare uma habilidade para ' + r.bot + '. Ensaie e me mostre antes de instalar.' };
}
