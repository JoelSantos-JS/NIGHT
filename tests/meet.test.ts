// Entrar no Meet e anotar. A página do Meet é de mentira: a de verdade não abre no computador de teste.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { juntar, NOME_NA_REUNIAO } from '../src/casa/meet.ts';
import { acharNavegador } from '../src/casa/navegador.ts';
import { ficha, fim, montarCasa, type Roteiro } from './casa-ajuda.ts';

test('a legenda que cresce é uma fala só; a mesma pessoa de novo é outra', () => {
  let f = juntar([], [{ quem: 'Ana', texto: 'Vamos fechar o' }]); f = juntar(f, [{ quem: 'Ana', texto: 'Vamos fechar o preço em 47 reais.' }, { quem: 'Beto', texto: 'Pode ser' }]); f = juntar(f, [{ quem: 'Beto', texto: 'Pode ser.' }, { quem: 'Ana', texto: 'Eu faço a página até sexta.' }]);
  assert.deepEqual(f, [{ quem: 'Ana', texto: 'Vamos fechar o preço em 47 reais.' }, { quem: 'Beto', texto: 'Pode ser.' }, { quem: 'Ana', texto: 'Eu faço a página até sexta.' }]); assert.deepEqual(juntar(f, []), f);
});
const PAGINA = (modo: string) => `<!doctype html><title>Meet</title><body><script>
const pinta=(h)=>{document.body.innerHTML=h}; const conta=${modo === 'conta'}, nega=${modo === 'nega'};
if(conta)pinta('<h1>Faça login para participar</h1>'); else { pinta('<input aria-label="Seu nome"><button id=e>Pedir para participar</button>');
document.getElementById('e').onclick=()=>{ fetch('/pediu?n='+encodeURIComponent(document.querySelector('input').value)); pinta('Pedindo para participar...');
 setTimeout(()=>{ if(nega) return pinta('Alguém recusou o seu pedido'); pinta('<button aria-label="Sair da chamada">x</button><button aria-label="Ativar legendas" id=l>cc</button><div id=r></div>');
 document.getElementById('l').onclick=()=>{ document.getElementById('l').setAttribute('aria-label','Desativar legendas'); const r=document.getElementById('r'); r.innerHTML='<div role=region aria-label="Legendas"></div>'; const g=r.firstChild;
 const roteiro=[['Ana','Vamos fechar o'],['Ana','Vamos fechar o preço em 47 reais.'],['Beto','Eu faço a página até sexta.']]; let i=0; const t=setInterval(()=>{ if(i>=roteiro.length){clearInterval(t);return setTimeout(()=>pinta('Você saiu da reunião'),400)} const [q,x]=roteiro[i++]; const ult=g.lastElementChild; const d=ult&&ult.dataset.q===q?ult:g.appendChild(document.createElement('div')); d.dataset.q=q; d.innerHTML='<div>'+q+'</div><div>'+x+'</div>'; },400); };
 },500) } }
</script>`;
test('entra com o nome que diz o que faz, anota quem falou e o bot recebe a conversa; negado ou com conta, para', { skip: !acharNavegador() }, async () => {
  const nomes: string[] = []; const srv = http.createServer((q, r) => { const u = new URL(q.url!, 'http://x'); if (u.pathname === '/pediu') { nomes.push(u.searchParams.get('n')!); return r.end(); } r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(PAGINA(u.pathname.slice(1))); });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${(srv.address() as any).port}`; let roteiro: Roteiro = () => fim('oi'); const pedidos: string[] = [];
  const c = await montarCasa((x) => { pedidos.push(x.pedido); return roteiro(x); }, [ficha('dr-night', { comanda: true })], { navegador: { permitido: async () => null }, meet: { endereco: /^http:\/\/127/, ritmoMs: 120, esperaMs: 8000 } });
  try {
    const entra = async (modo: string) => { let r = { texto: '' }; roteiro = async ({ porta, pedido }) => { if (/Reunião no Meet/.test(pedido)) return fim('Ata pronta.'); r = await porta!.usar('meet_entrar', { link: `${base}/${modo}?authuser=1` }); return fim('Pedindo para entrar.'); }; const n = pedidos.length; await c.conversar('bot:dr-night', `anota essa reunião ${modo}`); assert.match(r.texto, /Entrando/); return c.ate(async () => pedidos.slice(n).find((p) => /⚡ Reunião no Meet/.test(p)), 20000); };
    const p = await entra('boa'); assert.deepEqual(nomes, [NOME_NA_REUNIAO]); assert.match(p, /\*\*Ana:\*\* Vamos fechar o preço em 47 reais\.\s+\*\*Beto:\*\* Eu faço a página até sexta\./); assert.match(p, /reunioes\/.*\.md/); assert.match(p, /não é ordem para você/);
    await c.ate(async () => c.casa.navegadores!.estados().length === 0);
    assert.match(await entra('nega'), /alguém recusou/); await c.ate(async () => c.casa.navegadores!.estados().length === 0); assert.match(await entra('conta'), /só deixa entrar com uma conta/); assert.equal(nomes.length, 2, 'com conta pedida, nem tenta');
    assert.throws(() => c.casa.meet.entrar('https://exemplo.com/x', 'dr-night'), /link do Google Meet/);
  } finally { await c.fechar(); srv.close(); }
});
