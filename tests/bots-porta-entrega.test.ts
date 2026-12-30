import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carregarBots } from '../src/bots/registry.ts';
import { PortaDeFerramentas } from '../src/casa/porta-de-ferramentas.ts';

test('documento grande demais não cria nem substitui uma versão pela metade', async t => {
  const gravados: string[] = [];
  const gravar = (d: { corpo: string }) => {
    gravados.push(d.corpo);
    return { id: '1', titulo: 'Manual', versao: gravados.length };
  };
  const porta = new PortaDeFerramentas({
    base: () => 'local', eventos: { emitir() {} }, conectores: { listar: () => [] },
    store: { criarDoc: gravar, doc: () => ({ titulo: 'Manual', versao: 1 }), salvarDoc: (_: string, d: { corpo: string }) => gravar(d) },
  } as any);
  const s = (await porta.abrir(carregarBots('bots').bots.get('produto')!, 'teste'))!;
  t.after(() => s.fechar());
  const salvar = async (texto: string, documento?: string) => (await porta.atender(s.token, { id: 1, method: 'tools/call',
    params: { name: 'documento_escrever', arguments: { titulo: 'Manual', texto, documento } } }) as any).result;
  const limite = 'a'.repeat(200_000);
  assert.ok(!(await salvar(limite)).isError);
  for (const id of [undefined, '1']) {
    const r = await salvar(limite + 'b', id);
    assert.ok(r.isError);
    assert.match(r.content[0].text, /200 mil.*divida/i);
  }
  assert.equal(gravados.length, 1);
  assert.equal(gravados[0], limite);
});
