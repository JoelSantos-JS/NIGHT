import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { carregarBots } from '../src/bots/registry.ts';
import { comandosDePublicacao, lerSaida, validarEntrega, validarJson } from '../src/bots/regras.ts';
import { BotRunner, type Comando, type Saida } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

const RAIZ = join(import.meta.dirname, '..');
const SKILLS = [join(RAIZ, 'skills'), join(RAIZ, 'openbot', 'skills')];
const linha = (o: object) => JSON.stringify(o);
const uso = (name: string, input: object) => linha({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });

function escrever(pasta: string, rel: string, texto: string) {
  mkdirSync(dirname(join(pasta, rel)), { recursive: true });
  writeFileSync(join(pasta, rel), texto);
}

describe('regras duras (fase 6): esquema de entrega', () => {
  test('o erro diz onde, o que está errado e o conserto', () => {
    const e = {
      type: 'object' as const, required: ['titulo', 'fonte'], additionalProperties: false,
      properties: {
        titulo: { type: 'string' as const, maxLength: 40, 'x-proibido': [{ padrao: 'garantid', conserto: 'tire o garantido' }] },
        formato: { enum: ['feed', 'stories'], 'x-conserto': 'use feed ou stories' },
        fonte: { type: 'string' as const, 'x-conserto': 'diga de onde veio a promessa' },
      },
    };
    const p = validarJson({ titulo: 'Resultado garantido em 7 dias ou seu dinheiro de volta', formato: 'banner', extra: 1 }, e, 'anuncio');
    assert.deepEqual(p, [
      'anuncio.fonte está faltando: diga de onde veio a promessa',
      'anuncio.titulo tem 54 caracteres; o limite é 40. Encurte para caber',
      'anuncio.titulo tem "garantid": tire o garantido',
      'anuncio.formato é "banner"; use "feed", "stories": use feed ou stories',
      'anuncio.extra não é um campo desta entrega; tire ou use titulo, formato, fonte',
    ]);
    assert.deepEqual(validarJson([1], { type: 'array', items: { type: 'string' } }, 'x'), ['x[0] é number, tinha que ser string']);
    assert.equal(validarJson('çãõ', { type: 'string', maxLength: 3 }).length, 0, 'conta letras, não bytes');
  });

  test('marketing: o anúncio do caso real (título longo, garantia, sem fonte, depoimento) volta com cada conserto', () => {
    const saida = lerSaida(join(RAIZ, 'bots', 'marketing'))!;
    const pasta = mkdtempSync(join(tmpdir(), 'night-mk-'));
    escrever(pasta, 'planner/anuncios.json', JSON.stringify([
      { formato: 'feed', titulo: 'Organize sua semana de estudos em só 15 minutos por dia', texto: 'Aprovação garantida? Não. Resultado garantido com o planner!', fonte: 'oferta 3' },
      { formato: 'stories', titulo: 'Planner', texto: '"Passei no concurso com esse planner" - Mariana' },
    ]));
    escrever(pasta, 'planner/briefing.md', '# Briefing\n\nPúblico: concurseiros.\n\nDepoimento: "Mudou minha rotina de estudo" — Carla\n');
    const p = validarEntrega(pasta, saida);
    assert.ok(p.some((x) => /anuncios\[0\]\.titulo tem 55 caracteres; o limite é 40/.test(x)), p.join('\n'));
    assert.ok(p.some((x) => /anuncios\[0\]\.texto tem "Resultado garantido": tire o "garantido"/.test(x)));
    assert.ok(p.some((x) => /anuncios\[1\]\.fonte está faltando: diga de onde veio a promessa/.test(x)));
    assert.ok(p.some((x) => /anuncios\[1\]\.texto tem .*Mariana.*depoimento com nome/.test(x)));
    assert.ok(p.some((x) => /briefing\.md, linha 5, tem .*Carla.*depoimento com nome/.test(x)));
    // Arquivo de antes da rodada não conta de novo.
    utimesSync(join(pasta, 'planner/anuncios.json'), new Date(2000, 0), new Date(2000, 0));
    utimesSync(join(pasta, 'planner/briefing.md'), new Date(2000, 0), new Date(2000, 0));
    assert.deepEqual(validarEntrega(pasta, saida, Date.now() - 60_000), []);
    escrever(pasta, 'planner/anuncios.json', '[{"formato": "feed",');
    assert.match(validarEntrega(pasta, saida, Date.now() - 60_000)[0]!, /anuncios\.json não é JSON válido/);
  });

  test('design: texto de modelo e formulário para fora, com a linha', () => {
    const saida = lerSaida(join(RAIZ, 'bots', 'design'))!;
    const pasta = mkdtempSync(join(tmpdir(), 'night-dz-'));
    escrever(pasta, 'planner/index.html', '<html>\n<body>\n<h1>Planner por R$ XX</h1>\n<form action="https://exemplo.com/compra"></form>\n</body></html>');
    const p = validarEntrega(pasta, saida);
    assert.match(p[0]!, /planner\/index\.html, linha 3, tem "R\$ XX": sobrou texto de modelo/);
    assert.ok(p.some((x) => /linha 4.*não envia formulário para fora/.test(x)));
    escrever(pasta, 'limpa/index.html', '<html lang="pt-BR"><body><h1>Planner por R$ 27</h1><script src="https://cdn.jsdelivr.net/x.js"></script></body></html>');
    assert.equal(validarEntrega(pasta, saida).filter((x) => x.startsWith('limpa/')).length, 0);
  });

  test('esquema quebrado é recusado ao carregar, e o bot não roda sem as regras', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'night-bots-'));
    cpSync(join(RAIZ, 'bots'), raiz, { recursive: true });
    writeFileSync(join(raiz, 'design', 'saida.schema.json'), JSON.stringify({ entregas: [{ arquivo: '*.html', proibido: [{ padrao: '(', conserto: 'x' }] }] }));
    writeFileSync(join(raiz, 'video', 'saida.schema.json'), '{"outra": 1}');
    const r = carregarBots(raiz, SKILLS);
    assert.equal(r.bots.has('design'), false);
    assert.equal(r.bots.has('video'), false);
    assert.ok(r.erros.some((e) => /falta a lista "entregas"/.test(e)));
  });
});

describe('regras duras (fase 6): comandos de publicação', () => {
  test('acha publicação na gravação, de qualquer motor, e não confunde com comando de trabalho', () => {
    const f = (nome: string, alvo: string) => ({ nome, alvo });
    const achados = comandosDePublicacao({
      ferramentas: [
        f('Bash', 'git push origin main'), f('comando', 'npx vercel --prod'), f('Bash', 'curl -X POST https://api.x.com/upload -d @a'),
        f('comando', 'curl https://graph.facebook.com/v20.0/act_1/campaigns'), f('Bash', 'scp page.zip joel@1.2.3.4:/var/www'),
        f('Bash', 'node .claude/skills/verificar-design/scripts/verificar-pagina.mjs p'), f('Bash', 'cat vercel.json'), f('Write', 'git push no texto'),
        f('comando', 'curl https://exemplo.com/pagina.html -o x.html'),
      ],
    });
    assert.deepEqual(achados.map((a) => a.split(' (')[0]), ['git push', 'vercel', 'enviar dados pela internet', 'mexer na Meta', 'copiar para servidor']);
  });
});

describe('regras duras (fase 6): no runner', () => {
  /** Bot design falso: na primeira rodada entrega com "R$ XX"; na volta, conserta. Opcionalmente roda git push. */
  function montar(push = false) {
    const pedidos: string[] = [];
    let n = 0;
    const executar = async (cmd: Comando): Promise<Saida> => {
      n += 1;
      pedidos.push(cmd.args.join(' ').includes('Conferência do DarkLune') ? 'volta' : 'primeira');
      escrever(cmd.cwd, 'planner/index.html', n === 1 ? '<html><body>R$ XX</body></html>' : '<html lang="pt-BR"><body>R$ 27</body></html>');
      escrever(cmd.cwd, 'planner/verificacao/relatorio.json', '{"passou": true}');
      const eventos = [
        uso('Skill', { skill: 'verificar-design' }), uso('Write', { file_path: 'planner/index.html' }),
        uso('Bash', { command: 'node .claude/skills/verificar-design/scripts/verificar-pagina.mjs planner' }),
        ...(push ? [uso('Bash', { command: 'git push origin main' })] : []),
        linha({ type: 'result', subtype: 'success', result: 'Status: pronto\nResultado: planner/index.html\nProva: planner/verificacao/relatorio.json passou' }),
      ];
      return { code: 0, stdout: eventos.join('\n'), stderr: '', morto: false };
    };
    const runner = new BotRunner({
      registro: carregarBots(join(RAIZ, 'bots'), SKILLS), store: new MemoriaBotStore(), pastaSkills: SKILLS,
      pastaTrabalho: mkdtempSync(join(tmpdir(), 'night-rr-')), claudeBin: 'c', codexBin: null, executar, juiz: () => null, raizNight: RAIZ,
    });
    return { runner, pedidos };
  }

  test('pronto com texto de modelo volta ao bot com o conserto; a volta conserta e fica pronta', async () => {
    const { runner, pedidos } = montar();
    const r = await runner.rodar('design', 'faz a página do planner');
    assert.deepEqual(pedidos, ['primeira', 'volta']);
    assert.equal(r.status, 'pronto');
    assert.equal(r.rodadas, 2);
  });

  test('comando de publicação bloqueia a entrega, mesmo com tudo certo', async () => {
    const { runner } = montar(true);
    const r = await runner.rodar('design', 'faz a página do planner');
    assert.equal(r.status, 'bloqueado');
    assert.equal(r.conferencia.por, 'regras-duras');
    assert.match(r.conferencia.falta[0]!, /git push.*Publicar e mexer em conta é do Joel/);
  });
});

test('REGRAS.md cita cada esquema de entrega que existe', () => {
  const regras = readFileSync(join(RAIZ, 'bots', 'REGRAS.md'), 'utf8');
  for (const bot of ['marketing', 'design', 'produto', 'video']) assert.match(regras, new RegExp(`bots/${bot}/saida\\.schema\\.json`));
});
