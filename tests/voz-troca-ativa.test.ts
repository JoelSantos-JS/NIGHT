import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VozDireta } from '../src/app/voz-direta.ts';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

test('trocar Cove por Arbor preserva a ligação e informa quando a escolha vale', async () => {
  const abertas: string[] = [];
  const bot = 'dr-night';
  const c = await montarCasa(() => fim('OK'), [
    ficha(bot, { voz: 'cove', comanda: true }), ficha('chefe', { voz: 'arbor' }),
  ], {}, {
    criarClienteVoz: () => new VozDireta({
      async abrirVoz(sdp, _regra, voz) { abertas.push(voz); return { sdp, voz }; },
    }),
  });
  async function ligar(acao: string, dados: object) {
    const r = await fetch(`${c.base}/api/voz/${acao}`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: c.base, 'x-night': c.token },
      body: JSON.stringify({ token: c.token, ...dados }),
    });
    const resposta = await r.json() as { sessionId: string; texto?: string };
    assert.ok(r.ok, resposta.texto ?? `HTTP ${r.status} em /api/voz/${acao}`);
    return resposta;
  }
  try {
    const oferta = { bot, sdp: 'v=0 oferta' };
    const { sessionId } = await ligar('iniciar', oferta);
    const troca = await c.fazer('bot-voz', { bot, voz: 'arbor' });
    const repetida = await c.fazer('bot-voz', { bot, voz: 'arbor' });
    assert.deepEqual(abertas, ['cove']);
    await ligar('ritmo', { sessionId, ritmo: 'normal' });
    await ligar('parar', { sessionId });
    const nova = await ligar('iniciar', oferta);
    assert.deepEqual(abertas, ['cove', 'arbor']);
    await ligar('parar', { sessionId: nova.sessionId });
    assert.match(troca.texto, /^A ligação em andamento mantém as vozes atuais\. .*arbor.*cove.*próxima ligação/i);
    assert.match(repetida.texto, /^A ligação em andamento mantém as vozes atuais\. .*arbor.*próxima ligação/i);
    const simples = await c.fazer('bot-voz', { bot, voz: 'ember' });
    assert.match(simples.texto, /ember.*próxima ligação/i);
  } finally { await c.fechar(); }
});
