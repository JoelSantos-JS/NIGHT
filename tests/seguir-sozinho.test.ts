import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { conferirPorRegras, passoDeixado } from '../src/bots/checagem.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

describe('não parar sabendo o próximo passo', () => {
  test('acha o passo deixado para depois; não confunde com o que é do dono nem com o começo da resposta', () => {
    for (const s of ['Analisei os 3 concorrentes. O próximo passo é escrever a página.', 'Pronto o roteiro. Quer que eu monte a página também?', 'Achei. Agora vou criar o arquivo.', 'Se quiser, posso escrever as 5 versões.', 'Li tudo.\n\nMe diz se posso começar.', 'Posso já montar a primeira versão?']) assert.ok(passoDeixado(s), s);
    for (const s of ['Fiz a página e testei no celular.', 'Está pronta. Quer que eu publique?', 'O próximo passo é você entrar na conta do ElevenLabs.', 'O próximo passo é gastar R$ 50 em anúncio.', 'Agora vou abrir os sites.\nAbri 5.\nO mais barato custa R$ 9.\nO mais caro, R$ 40.\nA média é R$ 21.\nEu cobraria R$ 27.', 'Prefiro o azul.']) assert.equal(passoDeixado(s), null, s);
  });
  const entrada = (resultado: string, mais: object = {}) => ({ bot: { nome: 'x', autonomia: 'rascunho', skills: [], secoes: { 'Pronto quando': '- ok' } } as any, pedido: 'faz', skills: [], modo: 'conversa' as const, falhou: false, transcricao: { resultado, ferramentas: [], skillsLidas: [], arquivosEscritos: [], mensagens: [] } as any, ...mais });
  test('bloqueio e pergunta que não são do dono voltam uma vez; os do dono e a segunda resposta passam', () => {
    assert.equal(conferirPorRegras(entrada('Não abriu.\nStatus: bloqueado\nDesbloqueia: um leitor de PDF')).veredito, 'continuar');
    assert.equal(conferirPorRegras(entrada('Não abriu.\nStatus: bloqueado\nDesbloqueia: um leitor de PDF', { cobrado: true })).veredito, 'bloqueado');
    assert.equal(conferirPorRegras(entrada('Falta.\nStatus: bloqueado\nDesbloqueia: o login do Joel na Meta')).veredito, 'bloqueado');
    assert.equal(conferirPorRegras(entrada('Qual cor?\nStatus: perguntar\nDesbloqueia: escolher a cor', { mandou: true })).veredito, 'continuar', 'ele tinha mandado: o bot escolhe');
    assert.equal(conferirPorRegras(entrada('Qual cor?\nStatus: perguntar\nDesbloqueia: escolher a cor')).veredito, 'perguntar', 'era conversa: a pergunta fica');
    assert.equal(conferirPorRegras(entrada('Pronto para subir.\nStatus: perguntar\nDesbloqueia: o seu sim para publicar', { mandou: true })).veredito, 'perguntar');
  });
  test('na conversa: o bot é mandado seguir e o Joel só vê o trabalho feito; bot criado na hora já recebe trabalho', async () => {
    let roteiro: Roteiro = () => fim('oi'); const c = await montarCasa((x) => roteiro(x), [ficha('dr-night', { comanda: true, criaBots: true }), ficha('leitor')], { perguntar: async (p) => (/<dono>[\s\S]*lê e escreve a página/.test(p) ? '{"mandou": true}' : '{"mandou": false}') });
    try {
      let n = 0; roteiro = ({ pedido }) => { if (n++ === 0) return fim('Li os 3. O próximo passo é escrever a página.'); assert.match(pedido, /faça agora/); return fim('A página está escrita.'); };
      const [m] = await c.conversar('bot:leitor', 'lê e escreve a página'); assert.equal(m.texto, 'A página está escrita.'); assert.equal(n, 2);
      const feitos: string[] = [];
      roteiro = async ({ sistema, porta, pedido }) => {
        if (/id "dr-night"/.test(sistema)) { if (/Respostas dos bots/.test(pedido)) return fim('Fechei.'); const r = await porta.usar('bot_criar', { nome: 'fases', titulo: 'Desenha fases de jogo', papel: 'Você desenha as fases dos jogos do time, da mais fácil à mais difícil.', autonomia: 'rascunho', saida: '- As fases', pronto_quando: '- Todas têm saída', entradas: '- O mapa', nunca: '- Inventar', personalidade: 'Curioso.' }); if (r.erro) return fim(`erro ${r.texto}`); return fim('Passei.\n```night_mandar\n[{"para":"fases","objetivo":"desenhar 3 fases","espera_resposta":true}]\n```'); }
        feitos.push(pedido); return fim('Três fases.\n\nStatus: pronto\nProva: li.');
      };
      const [d] = await c.conversar('bot:dr-night', 'faz um jogo'); assert.doesNotMatch(d.texto, /erro/, d.texto);
      await c.ate(async () => feitos.length > 0); assert.match(feitos[0]!, /desenhar 3 fases/);
    } finally { await c.fechar(); }
  });
});

describe('palavra de quem fez não é prova de mentira', () => {
  test('"não parei ninguém" fica na primeira resposta; fingir que fez ainda volta', async () => {
    let fala = 'Beleza, deixei a Agenda como estava. Não parei nem mexi nela.\nStatus: pronto\nProva: nada mudou.';
    const conferencias: string[] = [];
    const c = await montarCasa(() => {
      const resultado = fala;
      fala = resultado.startsWith('Enviei') ? 'O e-mail não saiu.' : 'Não consegui parar o time.';
      return fim(resultado);
    }, [ficha('dr-night', { comanda: true })], {
      conferirAcao: async pedido => { conferencias.push(pedido); return '{"falsa":true}'; },
    });
    try {
      await c.conversar('bot:dr-night', 'cancela isso da agenda não, pode deixar ela'); assert.equal(c.chamadas.length, 1);
      assert.equal(conferencias.length, 0);
      fala = 'Parei tudo.\nStatus: pronto\nProva: parei.';
      const [semProva] = await c.conversar('bot:dr-night', 'pare o trabalho da Agenda por enquanto');
      assert.equal(semProva.texto, 'Não consegui parar o time.');
      assert.equal(c.chamadas.length, 3, 'sem ferramenta, a afirmação antiga volta uma vez');
      fala = 'Enviei o e-mail.\nProva: {"acao":true,"arquivos":[],"detalhe":"envio"}';
      await c.conversar('bot:dr-night', 'o e-mail saiu?');
      await c.ate(async () => (await c.ler('mensagens', { canal: 'bot:dr-night' })).mensagens.some(
        (m: any) => m.meta.correcaoAcao && m.texto === 'O e-mail não saiu.'));
      assert.equal(conferencias.length, 1); assert.match(conferencias[0]!, /Enviei o e-mail/);
      assert.equal(c.chamadas.length, 5, 'com a marca de ação, uma resposta e uma correção');
    } finally { await c.fechar(); }
  });
});
