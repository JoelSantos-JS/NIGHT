import type pg from 'pg';
import { PEDIDO_DE_DIAGNOSTICO, PEDIDO_DE_LEITURA } from '../bots/dr/propostas.ts';
import { CHEGOU_NO_LIMITE } from '../bots/transcricao.ts';
import { PRODUTO } from '../core/nome.ts';

// O banco embutido pode estar em UTC. O relógio do PC define cada virada, inclusive em dias de 23 ou 25 horas.
function intervalos(dias: number, agora: Date) {
  const data = new Date(agora);
  data.setHours(0, 0, 0, 0);
  data.setDate(data.getDate() - dias + 1);
  const dois = (n: number) => String(n).padStart(2, '0');
  const faixas = [];
  while (data <= agora) {
    const inicio = +data / 1000;
    const dia = `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`;
    const hora = dias === 1 ? dois(data.getHours()) : null;
    if (dias === 1) data.setTime(data.getTime() + 3600000);
    else data.setDate(data.getDate() + 1);
    faixas.push({ inicio, dia, hora, pronto: 0, continua: 0, parou: 0 });
  }
  return faixas;
}

interface Linha {
  respostas: number; bot: string; de: string; quando: number; tempo: number | null; pediu: boolean;
  titulo: string; canal: string | null; fio: string | null; tarefa: string | null;
  estado: string; veredito: string | null; falta: string | null; motivo: string; sem_prova: boolean;
}

function estadoFinal(r: Linha) {
  if (r.estado === 'rodando') return 'continua';
  if (r.estado === 'falhou' || r.estado === 'interrompida') return 'parou';
  if (r.veredito === 'bloqueado' && r.sem_prova) return 'semProva';
  if (r.veredito === 'pronto') return 'pronto';
  return r.veredito === 'continuar' ? 'continua' : 'parou';
}

function causa({ veredito, estado, motivo, falta }: Linha) {
  if (estado === 'interrompida') return 'interrupcao';
  if (veredito === 'perguntar' && estado !== 'falhou') return 'pergunta';
  if (/ENAMETOOLONG|approvals_reviewer|approval_policy|não abriu|não conseguiu? (abrir|iniciar)|ENOENT|spawn/i.test(motivo)) return 'programa';
  if (/mesm[oa] (erro|coisa \d+ vezes)|erro.*(3|três) vezes|andava em círculo/i.test(motivo)) return 'repeticao';
  if (motivo.toLowerCase().includes('limite de tentativas')) return 'tentativas';
  if (CHEGOU_NO_LIMITE.test(motivo) || /hit your.*limit|limite (de uso|da conta|da IA)|(?:Codex|Claude|conta) atingiu o limite/i.test(motivo)) return 'limite';
  if (/interrompid|tempo máximo|parad[oa] (por|pel)/i.test(motivo)) return 'interrupcao';
  if (estado === 'falhou' || /fechou no meio/i.test(motivo)) return 'fechou';
  if (veredito === 'bloqueado') return falta?.trim() ? 'conferencia' : 'bloqueado';
  return 'outro';
}

function tituloDoTrabalho(texto: string) {
  if (texto.startsWith('Conserte ou amplie o ' + PRODUTO + ' nesta cópia')) return 'Obra no ' + PRODUTO;
  if (texto.startsWith('Revise só lendo. Leia .pedido-da-obra.txt')) return 'Revisão de uma obra';
  const objetivo = /^Pedido do bot [\s\S]*?\nObjetivo: (.+)/.exec(texto)?.[1];
  const titulo = (objetivo || texto).replace(/\s+/g, ' ').trim();
  const letras = Array.from(titulo);
  if (letras.length <= 90) return titulo;
  const inicio = letras.slice(0, 90).join('');
  return (inicio.replace(/\s+\S*$/, '') || inicio).replace(/[,;:]+$/, '') + '…';
}

function mediana(tempos: number[]) {
  if (!tempos.length) return null;
  tempos.sort((a, b) => a - b);
  const meio = Math.floor(tempos.length / 2);
  return tempos.length % 2 ? tempos[meio]! : (tempos[meio - 1]! + tempos[meio]!) / 2;
}

type Caso = Pick<Linha, 'bot' | 'de' | 'quando' | 'titulo' | 'canal' | 'fio' | 'tarefa'> & { estado: ReturnType<typeof estadoFinal> };
type Recente = Caso & { vezes: number };

export async function resultados(pool: pg.Pool, periodo: number, agora = new Date()) {
  const dias = periodo === 1 || periodo === 30 ? periodo : 7;
  const faixas = intervalos(dias, agora);
  const { rows } = await pool.query<Linha>(consulta, [new Date(faixas[0]!.inicio * 1000), agora, PEDIDO_DE_LEITURA, PEDIDO_DE_DIAGNOSTICO]);
  const tempos: number[] = [];
  const equipe = new Map<string, { bot: string; total: number; entregas: number; tempos: number[]; ultimo: Caso }>();
  const fluxo = new Map<string, { de: string; bot: string; total: number; ultimo: Caso }>();
  const causas = new Map<string, { causa: string; total: number; caso: Caso }>();
  const recentes = new Map<string, Recente[]>();
  const completos = new Set<string>();
  function anotar(id: string, caso: Caso) {
    if (completos.has(id)) return;
    const lista = recentes.get(id) ?? [];
    const anterior = lista.at(-1);
    if (anterior && anterior.titulo === caso.titulo) anterior.vezes++;
    else if (lista.length < 8) lista.push({ ...caso, vezes: 1 });
    else completos.add(id);
    recentes.set(id, lista);
  }

  let total = 0, entregas = 0, semAjuda = 0, semProva = 0, faixa = faixas.length - 1;
  // A leitura vem da mais recente para a mais antiga. Cada filtro tem sua própria sequência.
  for (const r of rows) {
    if (!r.bot) break;
    const { de, bot, quando, tarefa, canal, fio } = r;
    const estado = estadoFinal(r);
    const caso: Caso = { de, bot, quando, tarefa, canal, fio, estado, titulo: tituloDoTrabalho(r.titulo) };
    const chave = de + '\n' + bot;
    const par = fluxo.get(chave) ?? { de, bot, total: 0, ultimo: caso };
    const pessoa = equipe.get(bot) ?? { bot, total: 0, entregas: 0, tempos: [] as number[], ultimo: caso };
    total++;
    par.total++;
    pessoa.total++;
    fluxo.set(chave, par);
    equipe.set(bot, pessoa);
    anotar('', caso);
    anotar(de, caso);
    if (de !== bot) anotar(bot, caso);
    while (faixa > 0 && quando < faixas[faixa]!.inicio) faixa--;
    faixas[faixa]![estado === 'semProva' ? 'pronto' : estado]++;
    if (estado === 'parou') {
      const motivo = causa(r);
      const item = causas.get(motivo) ?? { causa: motivo, total: 0, caso };
      item.total++;
      causas.set(motivo, item);
    } else if (estado !== 'continua') {
      entregas++;
      pessoa.entregas++;
      if (estado === 'semProva') semProva++;
      if (!r.pediu) semAjuda++;
      if (r.tempo != null) {
        pessoa.tempos.push(r.tempo);
        tempos.push(r.tempo);
      }
    }
  }
  return {
    dias, total, entregas, confirmadas: entregas - semProva, semAjuda, semProva, mediana: mediana(tempos), respostas: rows[0]!.respostas,
    serie: faixas.map(({ inicio, ...dados }) => dados),
    recentes: Object.fromEntries(recentes),
    fluxo: [...fluxo.values()].sort((a, b) => b.total - a.total),
    causas: [...causas.values()].sort((a, b) => b.total - a.total || a.causa.localeCompare(b.causa)),
    equipe: [...equipe.values()].map(({ tempos, ...p }) => ({ ...p, mediana: mediana(tempos) }))
      .sort((a, b) => b.entregas - a.entregas || b.total - a.total),
  };
}

// Após uma correção a volta pode voltar a zero. Ordenamos pelo início e preservamos rodadas sem tarefa.
// Os 120 minutos seguem o limite de runner.ts. Uma volta mais longa pode incluir o PC desligado.
const consulta = `
WITH antigas AS (
  SELECT bot, range_agg(tstzrange(criado_em,criado_em,'[]')) AS instantes
  FROM casa_aprovacoes WHERE tarefa_id IS NULL GROUP BY bot
), ultimas AS MATERIALIZED (
  SELECT DISTINCT ON (r.tarefa_id, coalesce(r.tarefa_id,r.id))
    r.tarefa_id, r.id, r.bot, coalesce(r.fim,r.inicio) AS quando, r.estado, r.veredito, r.rotina,
    CASE WHEN bool_and(r.fim IS NOT NULL AND r.fim-r.inicio BETWEEN interval '0' AND interval '2 hours') OVER tarefa
      THEN sum(extract(epoch FROM r.fim-r.inicio)) OVER tarefa END AS tempo,
    bool_or(r.veredito='perguntar' OR r.correcao_do_dono IS NOT NULL OR
      EXISTS (SELECT 1 FROM casa_aprovacoes p WHERE p.tarefa_id=r.tarefa_id AND p.bot=r.bot) OR
      a.instantes && tstzrange(r.inicio,least(greatest(r.inicio,r.fim),r.inicio+interval '2 hours'),'[]')) OVER tarefa AS ajuda_dono,
    -- Fora das conversas ou com arquivo escrito, a tarefa já passou do mínimo de dois usos.
    sum(CASE WHEN r.tarefa_id IS NULL OR r.tarefa_id NOT LIKE 'conversa-%' OR r.rotina IS NOT NULL THEN 2
      WHEN r.transcricao#>'{arquivosEscritos,0}' IS NOT NULL THEN 2
      ELSE (SELECT count(*) FROM (
        SELECT 1 FROM jsonb_array_elements(r.transcricao->'ferramentas') f
        WHERE f->>'nome' NOT LIKE '%ligacao' LIMIT 2
      ) usos) END) OVER tarefa >= 2 AS trabalho
  FROM bots_rodadas r LEFT JOIN antigas a ON a.bot=r.bot
  WHERE r.inicio <= $2 AND NOT starts_with(r.pedido,$3) AND NOT starts_with(r.pedido,$4)
    AND (coalesce(r.fim,r.inicio) BETWEEN $1 AND $2 OR r.tarefa_id IN (
      SELECT tarefa_id FROM bots_rodadas WHERE coalesce(fim,inicio) BETWEEN $1 AND $2 AND tarefa_id IS NOT NULL
    ))
  WINDOW tarefa AS (PARTITION BY r.tarefa_id, coalesce(r.tarefa_id,r.id))
  ORDER BY r.tarefa_id, coalesce(r.tarefa_id,r.id), r.inicio DESC, r.volta DESC, r.id DESC
), base AS (
  SELECT u.id, u.bot, extract(epoch FROM u.quando)::float8 AS quando, u.tempo::float8 AS tempo,
    CASE WHEN r.conferencia->>'por'='interrompida' OR c.estado='parada' THEN 'interrompida'
      WHEN c.estado='falhou' THEN 'falhou' ELSE u.estado END AS estado,
    coalesce(CASE WHEN c.estado='feita' THEN c.meta->>'status' END, u.veredito) AS veredito,
    t.id AS tarefa, c.canal, coalesce(c.fio,c.id) AS fio,
    left(coalesce(nullif(m.corpo->>'objetivo',''), nullif(p.texto,''), nullif(t.titulo,''),
      CASE WHEN starts_with(r.pedido,'Pedido do bot ') THEN r.pedido END, nullif(r.pedido_texto,''), r.pedido), 500) AS titulo,
    coalesce(m.de, ajuda.de, pai.dono, CASE WHEN u.rotina IS NOT NULL THEN ':rotina'
      WHEN p.meta ?| array['pessoa','pessoaId','grupoWhatsApp','whatsapp'] OR p.meta->>'origem'='whatsapp'
        OR c.meta ?| array['pessoa','pessoaId','grupoWhatsApp','whatsapp'] THEN ':convidados'
      WHEN u.tarefa_id LIKE 'conversa-%' AND (c.id IS NULL OR p.id IS NULL) THEN ':apagadas'
      WHEN p.autor='voce' THEN ':dono'
      ELSE ':darklune' END) AS de,
    coalesce(u.ajuda_dono,false) OR
      coalesce(c.meta->>'status'='perguntar' OR c.meta ? 'perguntas',false) AS pediu,
    f.falta,
    -- Só o formato faltou. Linhas de controle da rodada não são conteúdo entregue.
    CASE WHEN starts_with(f.falta,'termine a resposta com o bloco Status / Resultado / Prova')
        AND r.conferencia#>'{falta,1}' IS NULL THEN
      coalesce(nullif(r.transcricao#>>'{arquivosEscritos,0}',''), nullif(c.meta#>>'{arquivos,0}',''), c.anexos->>0) IS NOT NULL OR
      regexp_replace(coalesce(r.resultado, r.transcricao->>'resultado',
        nullif(c.texto,concat_ws(' ',r.conferencia->>'parada',f.falta)), ''),
        '^[[:blank:]*-]*((Status|Prova|Desbloqueia|Objetivo|Checagem [0-9]+)[[:blank:]*]*:.*$|Resultado[[:blank:]*]*:)', '', 'gin') ~ '[[:alnum:]]'
    ELSE false END AS sem_prova,
    CASE WHEN u.estado='falhou' OR c.estado='falhou' OR u.veredito IS DISTINCT FROM 'pronto' OR c.meta->>'status'='bloqueado' THEN
      concat_ws(' ', r.conferencia->>'por', r.conferencia->>'parada', left(r.conferencia->>'falta',500), t.motivo,
        CASE WHEN c.estado='falhou' THEN left(c.meta->>'erro',500) END,
        CASE WHEN u.estado='falhou' THEN left(coalesce(r.transcricao->>'motivoFalha',r.resultado),500) END,
        CASE WHEN u.estado='falhou' THEN right(r.transcricao->>'outros',1000) END) ELSE '' END AS motivo
  FROM ultimas u JOIN bots_rodadas r ON r.id=u.id
    CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(r.conferencia->'falta')='array'
      THEN r.conferencia#>>'{falta,0}' ELSE r.conferencia->>'falta' END AS falta) f
    LEFT JOIN bots_tarefas t ON t.id=u.tarefa_id
    LEFT JOIN bots_tarefas pai ON pai.id=t.pai
    LEFT JOIN bots_mensagens m ON m.id=u.tarefa_id AND m.para=u.bot
    LEFT JOIN casa_mensagens c ON u.tarefa_id LIKE 'conversa-%' AND c.id=substr(u.tarefa_id,10)
    LEFT JOIN casa_mensagens p ON p.id=c.meta->>'pedido'
    LEFT JOIN casa_mensagens raiz ON t.pai LIKE 'conversa-%' AND raiz.id=substr(t.pai,10) AND m.id IS NULL
    LEFT JOIN LATERAL (
      SELECT a->>'de' AS de FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(raiz.meta->'ajuda')='array' THEN raiz.meta->'ajuda' END) a
      WHERE a->>'id'=t.id AND a->>'bot'=u.bot LIMIT 1
    ) ajuda ON true
  WHERE u.trabalho AND u.quando BETWEEN $1 AND $2
)
SELECT n.respostas, b.* FROM (
  SELECT count(*)::int AS respostas FROM ultimas WHERE NOT trabalho AND quando BETWEEN $1 AND $2
) n LEFT JOIN base b ON true ORDER BY b.quando DESC, b.id DESC`;
