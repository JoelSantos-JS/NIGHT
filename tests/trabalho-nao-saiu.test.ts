import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ficha, fim, montarCasa, usou, type Roteiro } from './casa-ajuda.ts';

const mandar = (l: object[]) => `\n\n\`\`\`night_mandar\n${JSON.stringify(l)}\n\`\`\``;
const pronto = (t: string, mais = '') => `${usou('Read', { file_path: 'x.md' })}\n${fim(`${t}\n\nStatus: pronto\nProva: li o arquivo${mais}`)}`;
const fez = (t: string) => `${usou('Write', { file_path: 'x.md' })}\n${pronto(t)}`;

describe('o trabalho que o bot disse que passou, mas não saiu', () => {
  let c: Awaited<ReturnType<typeof montarCasa>>; let roteiro: Roteiro = () => fim('oi');
  before(async () => { c = await montarCasa((x) => roteiro(x), [ficha('chefe', { podeFalarCom: ['escritor'] }), ficha('escritor')]); });
  after(async () => { await c.fechar(); });
  const msgs = async () => (await c.ler('mensagens', { canal: 'bot:chefe' })).mensagens as any[];

  test('ele fica sabendo na hora, passa de novo do jeito certo e o trabalho começa', async () => {
    let aviso = ''; let escreveu = 0;
    roteiro = ({ pedido, sistema }) => {
      if (/Você é o escritor/.test(sistema)) { escreveu += 1; return fez('Escrevi a página.'); }
      if (/Respostas dos bots/.test(pedido)) return pronto('A página chegou.');
      if (/não chegou a ninguém/.test(pedido)) { aviso = pedido; return pronto('Agora sim: está com o escritor.', mandar([{ para: 'escritor', objetivo: 'escreve a página' }])); }
      return pronto('Passei para o redator.', mandar([{ para: 'redator', objetivo: 'escreve a página' }]));
    };
    const [m] = await c.conversar('bot:chefe', 'quero uma página');
    assert.equal(m.meta.naoSaiu, undefined, 'ele ainda vai consertar: nada para o dono fazer');
    await c.ate(async () => /A página chegou/.test((await msgs()).at(-1).texto));
    assert.match(aviso, /não existe bot "redator"/); assert.equal(escreveu, 1);
  });

  test('errou de novo: para por aí, e a conversa mostra que ninguém começou, com Continuar', async () => {
    let vezes = 0;
    roteiro = () => { vezes += 1; return pronto('Passei para o redator.', '\n\n```night_mandar\n[{"para": "escritor", objetivo}]\n```'); };
    await c.conversar('bot:chefe', 'e o anúncio?');
    const u = await c.ate(async () => { const x = (await msgs()).at(-1); return x.meta.naoSaiu ? x : null; });
    assert.equal(u.meta.status, 'continuar'); assert.equal(vezes, 2);
    await new Promise((ok) => setTimeout(ok, 300)); assert.equal(vezes, 2, 'não fica tentando sem fim');
  });

  test('o que era válido na mesma resposta segue e não é passado duas vezes', async () => {
    let escreveu = 0; let aviso = '';
    roteiro = ({ pedido, sistema }) => {
      if (/Você é o escritor/.test(sistema)) { escreveu += 1; return fez('Feito.'); }
      if (/não chegou a ninguém/.test(pedido)) { aviso = pedido; return pronto('O desenho faço eu.'); }
      return pronto('Certo.', /Respostas dos bots/.test(pedido) ? '' : mandar([{ para: 'escritor', objetivo: 'texto' }, { para: 'pintor', objetivo: 'desenho' }]));
    };
    const [original] = await c.conversar('bot:chefe', 'texto e desenho');
    await c.ate(async () => {
      const l = (await msgs()).filter(x => x.meta.pedido === original.meta.pedido);
      return l.some(x => /O desenho faço eu/.test(x.texto)) && l.every(x => x.estado === 'feita') && l.some(x => x.meta.ajuda?.[0]?.estado === 'feito');
    });
    assert.match(aviso, /pintor/); assert.doesNotMatch(aviso, /- .*escritor/); assert.equal(escreveu, 1);
  });
});
