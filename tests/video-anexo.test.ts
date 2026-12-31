import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Bot } from '../src/bots/registry.ts';
import { executarDeVerdade } from '../src/bots/runner.ts';
import type { Anexo } from '../src/casa/store.ts';
import { fotosDosQuadros, MAX_BYTES_FOTOS, sondar, sondarAnexo } from '../src/transcricao/midia.ts';
import { Arquivos } from '../src/casa/arquivos.ts';
import { Conversas } from '../src/casa/conversas.ts';
import { PortaDeFerramentas, type OpcoesDaPorta } from '../src/casa/porta-de-ferramentas.ts';
import { TranscricaoServico, type TranscricaoOptions } from '../src/transcricao/servico.ts';
import { MemoriaTranscricaoStore } from '../src/transcricao/store.ts';

async function bancada(t: TestContext, op: Partial<TranscricaoOptions> = {}, fio: string | null = null) {
  const tmp = join(process.cwd(), '.tmp-frente');
  mkdirSync(tmp, { recursive: true });
  const pasta = mkdtempSync(join(tmp, 'midia-'));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivos = new Arquivos(pasta, () => null);
  const anexos = ['cena.mp4', 'som.wav', 'outro.txt', 'mudo.mp4'].map(nome => arquivos.guardarAnexo(nome, Buffer.from('teste')));
  const m = { id: 'raiz', canal: 'grupo:a', fio: null as string | null, autor: 'voce', texto: '', meta: { digitou: true }, anexos };
  const origem = { bot: 'teste', canal: m.canal, fio };
  const chamadas: string[][] = [];
  const store = new MemoriaTranscricaoStore();
  const videos = new TranscricaoServico({
    pasta: join(pasta, 'leituras'), store, resumidor: null,
    executar: async ({ bin, args }) => {
      chamadas.push([bin, ...args]);
      const saida = args.at(-1)!;
      if (!saida.endsWith('.mini.jpg')) assert.ok(args.includes('-protocol_whitelist'));
      const streams = [!saida.endsWith('som.wav') && { codec_type: 'video', width: 480, height: 960 },
        !saida.endsWith('mudo.mp4') && { codec_type: 'audio' }].filter(Boolean);
      if (bin === 'ffmpeg' && saida !== '-') writeFileSync(saida, Buffer.from([255, 216, 1, 255, 217]));
      else if (bin !== 'ffmpeg') assert.equal(bin, 'ffprobe');
      return { code: 0, stdout: JSON.stringify({ format: { duration: '20' }, streams }), stderr: 'pts_time:6', morto: false };
    },
    ouvinte: { transcrever: async (wav, _, local) => {
      assert.ok(existsSync(wav) && local);
      return { motor: 'teste', idioma: 'pt', trechos: [{ inicio: 1, fim: 2, texto: 'frase privada' }] };
    } },
    olho: { id: 'teste', ver: async qs => qs.map(q => ({ t: q.t, cena: 'cena azul', textoNaTela: 'início' })) },
    ...op,
  });
  const eventos: { id: string; ferramenta: string }[] = [];
  const conversa = new Conversas({ eventos: { emitir: (e: any) => eventos.push(e) } } as any);
  (conversa as any).agora.set('teste', { id: 'resposta', canal: m.canal, ajuda: [], falas: [], mostras: [] });
  const porta = new PortaDeFerramentas({
    arquivos, videos, base: () => 'local', conectores: { listar: () => [] },
    comando: { passo: conversa.passoNaVoz.bind(conversa), falando: () => true, pedidoDele: () => 'pedido' },
    origem: () => origem, store: { mensagens: async () => [m] },
  } as unknown as OpcoesDaPorta);
  const sessao = (await porta.abrir({ nome: 'teste', motor: 'codex', conectores: [] } as unknown as Bot, 'pedido', { direta: true }))!;
  t.after(() => sessao.fechar());
  const usar = async (args: object) => (await porta.atender(sessao.token, {
    id: 1, method: 'tools/call', params: { name: 'video_estudar', arguments: args },
  }) as any).result;
  const ids = anexos.map(a => a.arquivo.split('/')[0]!);
  const finalizar = () => (videos as any).fila as Promise<unknown>;
  return { m, ids, usar, arquivos, chamadas, origem, videos, store, pasta, eventos, finalizar, conversa };
}

test('sessão nova recebe o identificador do MP4 enviado sem texto', async t => {
  const { m, ids, conversa } = await bancada(t);
  const video = { ...m, seq: 1, anexos: [m.anexos[0]] };
  const contexto = (conversa as any).contexto([video], { id: m.canal }, { seq: 2, meta: {} }, 'teste');
  assert.ok(contexto?.includes('video_estudar ' + JSON.stringify({ anexo: ids[0] })));
});

test('video_estudar aceita a raiz do fio somente no canal da sessão', async t => {
  const { m, ids, usar, chamadas, finalizar } = await bancada(t, {}, 'raiz');
  m.texto = 'Vídeo de exemplo';
  const anexo = ids[0];
  m.canal = 'grupo:b';
  assert.equal((await usar({ anexo })).isError, true);
  m.canal = 'grupo:a';
  m.id = 'outra';
  assert.equal((await usar({ anexo })).isError, true);
  assert.equal(chamadas.length, 0);
  m.id = 'raiz';
  const r = await usar({ anexo });
  await finalizar();
  assert.ok(!r.isError, r.content[0].text);
  assert.ok(r.content[0].text.includes('frase privada'));
});

test('o pedido ensina a abrir o MP4. Só o identificador do dono, neste canal e fio, chega ao leitor', async t => {
  const { m, ids, usar, arquivos, chamadas, origem } = await bancada(t);
  const c = new Conversas({ caminhoDoAnexo: (a: Anexo) => arquivos.caminhoDoAnexo(a.arquivo) } as any);
  const pedido = await (c as any).pedidoComAnexos({ ...m, anexos: [m.anexos[0]] });
  assert.ok(pedido.includes('video_estudar ' + JSON.stringify({ anexo: ids[0] })));
  const anexo = ids[0];
  for (const args of [{}, { anexo: ids[2] }, { anexo: '../cena.mp4' }, { anexo: m.anexos[0]!.arquivo },
    { anexo: arquivos.caminhoDoAnexo(m.anexos[0]!.arquivo) }, { anexo, link: 'https://youtu.be/abcdef' }]) {
    assert.equal((await usar(args)).isError, true);
  }
  m.fio = 'outro';
  assert.equal((await usar({ anexo })).isError, true);
  m.fio = null;
  m.meta.digitou = false;
  assert.equal((await usar({ anexo })).isError, true);
  m.meta.digitou = true;
  m.canal = 'grupo:b';
  assert.equal((await usar({ anexo })).isError, true);
  origem.canal = m.canal;
  assert.equal((await usar({ anexo })).isError, true);
  assert.equal(chamadas.length, 0);
});

test('vídeo, áudio e vídeo mudo usam somente ffprobe e ffmpeg, sem expor a fala na busca global', async t => {
  const { usar, ids, chamadas, videos, m, arquivos, finalizar, store } = await bancada(t);
  for (const [i, esperado] of [[0, 'frase privada'], [1, 'frase privada'], [3, 'imagens anexadas']] as const) {
    const r = await usar({ anexo: ids[i] });
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(r.content[0].text.includes(esperado));
    await finalizar();
    if (i === 3) assert.match((await usar({ anexo: ids[i] })).content[0].text, /cena azul/);
    assert.ok(existsSync(arquivos.caminhoDoAnexo(m.anexos[i]!.arquivo)));
  }
  assert.ok(chamadas.every(c => c[0] === 'ffprobe' || c[0] === 'ffmpeg'));
  assert.equal(chamadas.filter(c => c.includes('-vn')).length, 2);
  assert.ok(!(await videos.buscar('privada')).includes('frase privada'));
  assert.ok(!(await videos.texto(1)).includes('frase privada'));
  assert.deepEqual(await store.recentes(), []);
});

test('trecho de áudio local corta no ffmpeg e devolve o horário absoluto da fala', async t => {
  const { usar, ids, chamadas } = await bancada(t);
  const r = await usar({ anexo: ids[1], modo: 'fala', de_segundo: 5, ate_segundo: 12 });
  assert.match(r.content[0].text, /00:06.*frase privada/);
  assert.ok(chamadas[1]?.join(' ').includes('-ss 5 -t 7'));
});

test('MCP envia começo e corte, permite horários exatos em nova consulta e limita a seis JPEGs', async t => {
  const { usar, ids, chamadas, finalizar } = await bancada(t);
  const anexo = ids[0];
  const r = await usar({ anexo });
  assert.match(r.content[0].text, /Cenas novas começam em \(s\): 6\.0/);
  const imagens = r.content.filter((c: any) => c.type === 'image');
  assert.equal(imagens.length, 6);
  assert.ok(imagens.every((c: any) => c.mimeType === 'image/jpeg' && Buffer.from(c.data, 'base64')[0] === 255));
  assert.deepEqual(r.content.slice(1, 9).filter((c: any) => c.text).map((c: any) => c.text),
    ['Quadro em 0.300s', 'Quadro em 1.500s', 'Quadro em 2.800s', 'Quadro em 6.300s']);
  await finalizar();
  const n = chamadas.length;
  assert.deepEqual((await usar({ anexo })).content.slice(1), r.content.slice(1));
  assert.equal(chamadas.length, n);
  const manual = await usar({ anexo, quadros_em: [4.25, 10] });
  assert.equal(manual.content[1].text, 'Quadro em 4.250s');
  assert.equal(manual.content[3].text, 'Quadro em 10.000s');
  assert.equal(chamadas.filter(c => c.includes('-vn')).length, 1);
  for (const quadros_em of [[-1], [21], [], ['1'], [1, 1]]) {
    assert.equal((await usar({ anexo, quadros_em })).isError, true);
  }
  const muitos = await usar({ anexo, quadros_em: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  assert.notEqual(muitos.isError, true);
  assert.equal(muitos.content.filter((x: { type: string }) => x.type === 'image').length, 6, 'pediu demais: seis espalhados, sem erro');
  const trecho = await usar({ anexo, modo: 'tela', de_segundo: 5, ate_segundo: 9, quadros_em: [7.5] });
  assert.equal(trecho.content[1].text, 'Quadro em 7.500s');
  assert.match(trecho.content[0].text, /cena azul/);
  assert.equal((await usar({ anexo, modo: 'fala' })).content.length, 1);
});

async function transcricaoBloqueada(t: TestContext) {
  const entrou = Promise.withResolvers<AbortSignal>(), liberar = Promise.withResolvers<void>();
  const b = await bancada(t, {
    ouvinte: { transcrever: async (_, sinal) => {
      entrou.resolve(sinal);
      sinal.addEventListener('abort', () => liberar.resolve(), { once: true });
      await liberar.promise;
      sinal.throwIfAborted();
      return { motor: 'teste', idioma: 'pt', trechos: [{ inicio: 0, fim: 1, texto: 'exemplo' }] };
    } },
  });
  const a = b.m.anexos[0]!;
  const anexo = { id: b.ids[0]!, nome: a.nome, caminho: b.arquivos.caminhoDoAnexo(a.arquivo) };
  return { ...b, anexo, entrou: entrou.promise, liberar: liberar.resolve };
}

test('só o cancelamento do último leitor interrompe o anexo e libera a fila', { timeout: 5000 }, async t => {
  const { videos, anexo, entrou, liberar, store, usar, ids, finalizar } = await transcricaoBloqueada(t);
  const a = new AbortController(), b = new AbortController();
  const primeiro = videos.estudar('', { anexo, sinal: a.signal });
  const segundo = videos.estudar('', { anexo, sinal: b.signal });
  try {
    const coleta = await entrou;
    const proximo = usar({ anexo: ids[3] });
    await new Promise<void>(resolve => setImmediate(resolve));
    a.abort();
    assert.equal((await primeiro).ok, false);
    assert.equal(coleta.aborted, false);
    b.abort();
    assert.equal((await segundo).ok, false);
    assert.equal(coleta.aborted, true);
    assert.ok(!(await proximo).isError);
    assert.equal((await store.porNumero(1))?.estado, 'cancelada');
  } finally { liberar(); await finalizar(); }
});

test('cancelar por número interrompe a transcrição do arquivo', { timeout: 5000 }, async t => {
  const { videos, anexo, entrou, liberar, store, finalizar } = await transcricaoBloqueada(t);
  const leitura = videos.estudar('', { anexo });
  try {
    const coleta = await entrou;
    await videos.cancelar(1);
    assert.equal(coleta.aborted, true);
    assert.equal((await leitura).ok, false);
    assert.equal((await store.porNumero(1))?.estado, 'cancelada');
  } finally { liberar(); await finalizar(); }
});

test('uma coleta para dois leitores. Fala e JPEGs saem com a visão bloqueada, depois a descrição sai antes do resumo', { timeout: 15000 }, async t => {
  const visao = Promise.withResolvers<void>(), resumo = Promise.withResolvers<void>();
  const entrou = Promise.withResolvers<void>();
  const { usar, ids, store, chamadas, eventos, finalizar } = await bancada(t, {
    olho: { id: 'teste', ver: async qs => {
      await visao.promise;
      assert.equal(new Set(qs.map(q => dirname(q.arquivo))).size, 1);
      return qs.slice(0, 2).map(q => ({ t: q.t, cena: 'janela', textoNaTela: 'início' }));
    } },
    resumidor: { id: 'teste', perguntar: async () => {
      entrou.resolve(); await resumo.promise;
      return JSON.stringify({ resumo: 'Resumo final.', pontos: [], tags: [], uso: '' });
    } },
  });
  const anexo = ids[0];
  try {
    const [com, sem] = await Promise.all([usar({ anexo }), usar({ anexo, ver: false })]);
    assert.equal(com.content.filter((c: any) => c.type === 'image').length, 6);
    assert.equal(sem.content.length, 1);
    assert.match(sem.content[0].text, /frase privada/);
    assert.equal((await store.porNumero(1))!.estado, 'trabalhando');
    assert.equal(chamadas.filter(c => c.includes('-vn')).length, 1);
    assert.deepEqual(eventos.map(e => e.ferramenta), ['peguei a fala', 'peguei a fala · separei 6 quadros']);
    visao.resolve();
    await entrou.promise;
    assert.match((await usar({ anexo })).content[0].text, /janela/);
    assert.equal(eventos.at(-1)?.ferramenta, 'peguei a fala · olhei 2 quadros');
    assert.ok(eventos.every(e => e.id === 'resposta'));
  } finally { visao.resolve(); resumo.resolve(); await finalizar(); }
  const salva = (await store.porNumero(1))!;
  assert.equal(salva.estado, 'pronta');
  assert.equal(salva.resumoPt, 'Resumo final.');
  assert.equal(salva.visual.quadros, 2);
  assert.match(salva.textoTela, /janela/);
});

test('a legenda fica legível durante o download das imagens, inclusive por número e em outro pedido', { timeout: 15000 }, async t => {
  const baixar = Promise.withResolvers<void>(), iniciou = Promise.withResolvers<void>();
  let legendas = 0;
  const { videos, finalizar } = await bancada(t, {
    executar: async ({ args }) => {
      const ok = { code: 0, stdout: '', stderr: '', morto: false };
      if (args.includes('-J')) return { ...ok, stdout: JSON.stringify({ title: 'aula', duration: 40, subtitles: { pt: [{}] } }) };
      if (args.includes('--write-subs')) {
        legendas++;
        writeFileSync(args[args.indexOf('-o') + 1]!.replace('%(ext)s', 'pt.vtt'), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nlegenda pronta\n');
        return ok;
      }
      iniciou.resolve();
      await baixar.promise;
      return { ...ok, code: 1, stderr: 'indisponível' };
    },
  });
  const link = 'https://youtu.be/abcdef';
  const fala = videos.estudar(link, { ver: false });
  try {
    await iniciou.promise;
    assert.match((await fala).texto, /legenda pronta/);
    assert.match(await videos.texto(1), /legenda pronta/);
    assert.match((await videos.estudar(link)).texto, /legenda pronta/);
    assert.equal(legendas, 1);
  } finally { baixar.resolve(); await finalizar(); }
});

test('WebM de gravador sem duração usa o tempo dos pacotes e respeita o teto', async () => {
  const info = await sondarAnexo(async ({ bin, args }) => {
    const ok = { code: 0, stdout: '', stderr: '', morto: false };
    if (bin === 'ffprobe') return { ...ok, stdout: JSON.stringify({ streams: [{ codec_type: 'audio' }] }) };
    assert.ok(args.join(' ').includes('-c copy -t 61'));
    return { ...ok, stdout: 'out_time_us=0\nout_time_us=2021000\nprogress=end\n' };
  }, 'a.weba', new AbortController().signal, 60);
  assert.equal(info.durationSec, 2.021);
  assert.equal(info.hasVideo, false);
});

test('legenda ausente no disco ou vazia cai para áudio. Recusa da plataforma não tenta outro download', async t => {
  for (const caso of ['falhou', 'vazia', 'limite']) {
    let audios = 0;
    const { videos, finalizar, store } = await bancada(t, {
      olho: null, ouvinte: { transcrever: async () => ({ motor: 'teste', idioma: 'pt', trechos: [{ inicio: 0, fim: 1, texto: 'som local' }] }) },
      executar: async ({ bin, args }) => {
        if (args.includes('-J')) return { code: 0, stdout: JSON.stringify({ title: 'aula', duration: 40, subtitles: { en: [{}] } }), stderr: '', morto: false };
        const saida = args[args.indexOf('-o') + 1]!;
        if (args.includes('--write-subs')) {
          if (caso === 'limite') return { code: 1, stdout: '', stderr: 'ERROR: 429', morto: false };
          if (caso === 'vazia') writeFileSync(saida.replace('%(ext)s', 'en.vtt'), 'WEBVTT');
        } else if (bin === 'ffmpeg') writeFileSync(args.at(-1)!, 'wav');
        else { audios++; writeFileSync(saida.replace('%(ext)s', 'm4a'), 'audio'); }
        return { code: 0, stdout: '', stderr: '', morto: false };
      },
    });
    const r = await videos.estudar('https://youtu.be/abcdef');
    await finalizar();
    assert.equal(audios, caso === 'limite' ? 0 : 1);
    if (caso === 'limite') assert.equal(r.ok, false);
    else {
      assert.match(r.texto, /som local/);
      assert.equal((await store.porNumero(1))!.origemTexto, 'stt');
    }
  }
});

test('orçamento de bytes é do conjunto e descarta arquivo malformado ou acima do teto individual', async t => {
  const { pasta } = await bancada(t);
  const qs = Array.from({ length: 6 }, (_, t) => {
    const arquivo = join(pasta, t + '.jpg');
    const jpeg = Buffer.alloc(384 * 1024);
    jpeg.set([255, 216]); jpeg.set([255, 217], jpeg.length - 2);
    writeFileSync(arquivo, jpeg);
    return { t, arquivo };
  });
  const sinal = new AbortController().signal;
  const fotos = await fotosDosQuadros(qs, sinal);
  assert.equal(fotos.reduce((n, f) => n + f.jpeg.length, 0), MAX_BYTES_FOTOS);
  writeFileSync(qs[0]!.arquivo, 'texto');
  writeFileSync(qs[1]!.arquivo, Buffer.alloc(400 * 1024));
  assert.deepEqual(await fotosDosQuadros(qs.slice(0, 2), sinal), []);
});

test('MP4 vertical real sem áudio e sem IA produz JPEG decodificável no MCP', async t => {
  const executar = executarDeVerdade(30_000);
  const { arquivos, m, usar, ids, pasta } = await bancada(t, { executar, olho: null, ouvinte: null });
  const mp4 = arquivos.caminhoDoAnexo(m.anexos[3]!.arquivo);
  const gerado = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=blue:s=480x960:r=5:d=9',
    '-threads', '1', '-c:v', 'libx264', '-preset', 'ultrafast', mp4], { windowsHide: true });
  if (gerado.error && ['ENOENT', 'EPERM'].includes((gerado.error as NodeJS.ErrnoException).code!)) return t.skip(gerado.error.message);
  assert.equal(gerado.status, 0, String(gerado.stderr));
  const r = await usar({ anexo: ids[3] });
  assert.ok(!r.isError, r.content[0].text);
  const jpg = join(pasta, 'quadro.jpg');
  const img = r.content.find((c: any) => c.type === 'image');
  assert.ok(img);
  writeFileSync(jpg, Buffer.from(img.data, 'base64'));
  const info = await sondar(executar, jpg, new AbortController().signal);
  assert.deepEqual([info.videoCodec, info.width, info.height], ['mjpeg', 384, 768]);
});

test('transcritor que falha não vira vídeo sem fala, e a próxima consulta tenta de novo', async t => {
  let vezes = 0;
  const { usar, ids, finalizar } = await bancada(t, { ouvinte: { transcrever: async () => {
    if (!vezes++) throw new Error('memória');
    return { motor: 'teste', idioma: 'pt', trechos: [{ inicio: 1, fim: 2, texto: 'cupom girassol' }] };
  } } });
  const primeira = (await usar({ anexo: ids[0] })).content[0].text;
  assert.match(primeira, /não foi transcrita/);
  assert.doesNotMatch(primeira, /sem fala/);
  await finalizar();
  assert.match((await usar({ anexo: ids[0] })).content[0].text, /cupom girassol/);
  await finalizar();
});

test('no trecho, transcritor que falha também não vira silêncio e tenta de novo', async t => {
  let vezes = 0;
  const { usar, ids } = await bancada(t, { ouvinte: { transcrever: async () => {
    if (!vezes++) throw new Error('memória');
    return { motor: 'teste', idioma: 'pt', trechos: [{ inicio: 1, fim: 2, texto: 'cupom girassol' }] };
  } } });
  const pedido = { anexo: ids[1], modo: 'fala', de_segundo: 0, ate_segundo: 5 };
  const primeira = await usar(pedido);
  assert.match(primeira.content[0].text, /não foi transcrita/);
  assert.doesNotMatch(primeira.content[0].text, /[Ss]em fala/);
  assert.match((await usar(pedido)).content[0].text, /cupom girassol/);
});
