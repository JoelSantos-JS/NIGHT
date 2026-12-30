import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ficha, fim, montarCasa } from './casa-ajuda.ts';

test('whatsapp_avisar distingue áudio aceito pelo servidor de entrega no celular', async t => {
  const c = await montarCasa(() => fim('ok'), [ficha('escritor')]);
  try {
    const { porta, whatsapp } = c.casa;
    Object.defineProperties(whatsapp, { pronto: { value: true }, vinculo: { value: 'teste' } });
    let dados = Buffer.from('voz simulada');
    const falas: string[] = [];
    porta['o'].gravador = { pronto: true, gravar: async p => {
      falas.push(p.texto);
      return { dados, segundos: 2, onda: new Uint8Array(64) };
    } };
    let aceito = true;
    const mandar = t.mock.method(whatsapp, 'mandar', async () => aceito);
    const sessao = (await porta.abrir(c.casa.bot('escritor')!, 'teste'))!;
    try {
      // O mesmo recado no mesmo pedido sai uma vez só. Por isso cada caso usa outro texto.
      const usar = async (texto: string) => (await porta.atender(sessao.token, { id: 1, method: 'tools/call',
        params: { name: 'whatsapp_avisar', arguments: { texto, voz: true } } }) as any).result;
      const ok = await usar('Olá');
      assert.deepEqual(falas, ['Olá']);
      const anexo = mandar.mock.calls[0]!.arguments[2];
      assert.equal(anexo?.dados, dados);
      assert.equal(anexo?.tipo, 'audio/ogg; codecs=opus');
      assert.equal(anexo?.voz?.segundos, 2);
      assert.ok(!ok.isError);
      assert.match(ok.content[0].text, /aceitou o áudio/i);
      assert.match(ok.content[0].text, /entrega.*não.*confirmada/i);
      aceito = false;
      const incerto = await usar('Segundo');
      assert.ok(incerto.isError);
      assert.match(incerto.content[0].text, /não confirmou.*não repita/i);
      assert.equal(mandar.mock.callCount(), 2);
      dados = Buffer.alloc(0);
      const vazio = await usar('Terceiro');
      assert.equal(mandar.mock.callCount(), 2);
      assert.ok(vazio.isError);
      assert.match(vazio.content[0].text, /não enviei.*áudio vazio/i);
    } finally { sessao.fechar(); }
  } finally { await c.fechar(); }
});
