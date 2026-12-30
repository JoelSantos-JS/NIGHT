// Primeiro uso. Cada trilha guarda seu próprio rascunho até a pessoa abrir a conversa.
import { h, ler, fazer, acao, texto, campo, trocar, vazio, icone, markdown, duracao } from './nucleo.js';
import { app, resumo } from './app.js';
import { passoCurto, perguntas } from './conversa.js';
import { cartaoDeAprovacao } from './inicio.js';
import { idioma } from './idioma.js';
import { conviteDaManha, conviteDaTarefa } from './rotinas.js';
import { conectar, disponivel, identificacao, planoCurto } from './contas.js';

const DESENHO = { produto: 'docs', canal: 'arquivos', anuncios: 'gasto', bot: 'equipe' };
const ETAPAS = ['Nome', 'Conta de IA', 'Escolha', 'Resultado'];
const iaDoPedido = contas => contas.find(c => c.ia === 'codex' && disponivel(c)) || contas.find(disponivel);
const conectada = c => h('div.ia-pronta', h('span.estado.ok'), identificacao(c), h('span.sub', 'Conectada'));
const formulario = (...filhos) => h('form.quadro', { onsubmit: x => {
  x.preventDefault(); x.currentTarget.querySelector('.forte').click();
} }, filhos);

export async function comeco(v, a) {
  const e = await ler('comeco');
  if (!e.trilhas.length && !e.primeiro) { trocar(v, vazio('Nenhum caminho pronto.', 'A equipe está sem os bots que fazem isso. Veja em Equipe.', h('a.b', { href: '#/equipe' }, 'Abrir Equipe'))); return; }
  const inicial = e.mostrar || !!e.primeiro;
  let nome = e.nome, contas = [], envio = e.primeiro, ouvir, timer, relogio;
  const parar = () => { ouvir = null; clearTimeout(timer); clearInterval(relogio); };
  const chave = 'night-primeiro-uso';
  const memoria = inicial ? localStorage : sessionStorage;
  const dados = JSON.parse(memoria.getItem(chave) || '{}');
  const salvar = () => memoria.setItem(chave, JSON.stringify(dados));
  const sair = async destino => {
    if (inicial) await fazer('comeco-pular');
    memoria.removeItem(chave);
    await resumo();
    app.ir(destino);
  };
  const pular = () => acao('b.lk', 'Já conheço, ir para o Início', () => sair('#/inicio'));
  const tela = (n, titulo, sub, volta, ...corpo) => {
    parar();
    const passos = h('ol.etapas', { 'aria-label': `Passo ${n} de 4` }, ETAPAS.map((t, i) =>
      h('li', { class: i + 1 <= n ? 'ativa' : '', 'aria-current': i + 1 === n ? 'step' : null }, t)));
    trocar(v, h('div.comeco', h('div.quadro-t',
      h('div.marca', h('img', { src: '/icone.svg', alt: '', width: 28, height: 28 }), h('strong', 'DarkLune')),
      volta ? acao('b.lk', [icone('volta'), 'Voltar'], volta) : null),
    passos, h('header.comeco-t', h('h1', titulo), sub ? h('p.sub', sub) : null), corpo));
    v.scrollTop = 0;
  };
  const telaNome = () => {
    const i = texto(dados.nome ?? nome, { maxLength: 40, autocomplete: 'given-name', required: true,
      oninput: () => { dados.nome = i.value; salvar(); } });
    const ir = async () => {
      nome = (await fazer('comeco-nome', { nome: i.value })).nome;
      dados.nome = nome; salvar();
      await resumo(); await telaConta(true);
    };
    const idiomaNovo = async () => {
      const n = idioma() === 'en' ? 'pt' : 'en';
      localStorage.setItem('night-idioma', n); await fazer('idioma', { idioma: n }); location.reload();
    };
    tela(1, 'Como você quer ser chamado?', 'O DarkLune e os bots vão usar esse nome com você.', null,
      formulario(campo('Seu nome', i), h('div.acoes', acao('b.forte', 'Continuar', ir), acao('b.lk', idioma() === 'en' ? 'Português' : 'English', idiomaNovo))));
    i.focus();
  };
  const conferir = async atualizar => {
    contas = (await ler('contas', atualizar ? { atualizar: 1 } : {})).contas;
    return contas.filter(disponivel);
  };
  const opcoes = pinta => [contas.map(c => conectar(c, pinta)), h('div.acoes', acao('b', 'Conferir de novo', pinta), pular())];
  const telaConta = async (seguir, atualizar = false) => {
    const espera = h('p.sub', { role: 'status' }, 'Conferindo as contas deste computador…');
    const titulo = 'Conecte uma conta de IA';
    const sub = 'Os bots precisam de uma conta do ChatGPT ou do Claude para responder.';
    tela(2, 'Conta de IA', null, telaNome, espera);
    const pinta = () => telaConta(true, true);
    let livres;
    try { livres = await conferir(atualizar); }
    catch (erro) {
      if (espera.isConnected) tela(2, titulo, erro.message, telaNome, opcoes(pinta));
      return;
    }
    if (!espera.isConnected) return;
    // Só plano que não dá conta: a pessoa vê o aviso antes de seguir.
    if (seguir && livres.some(c => !planoCurto(c))) { avancar(); return; }
    tela(2, livres.length ? 'Conta conectada' : titulo, sub, telaNome,
      livres.length ? acao('b.forte', 'Continuar', avancar) : null, opcoes(pinta));
  };
  const avancar = () => {
    const t = e.trilhas.find(x => x.id === (dados.trilha || a[0]));
    if (t) telaPerguntas(t); else telaEscolha();
  };
  const telaEscolha = () => {
    delete dados.trilha; salvar();
    tela(3, nome ? `${nome}, o que você quer fazer?` : 'O que você quer fazer?', 'Escolha o primeiro resultado que você quer receber.', () => telaConta(false),
      contas.filter(disponivel).map(conectada),
      h('div.trilhas', e.trilhas.map(t => h('button.trilha', { type: 'button', onclick: () => telaPerguntas(t) },
        icone(DESENHO[t.id]), h('strong', t.titulo), h('span.sub', t.passos[0].explica)))),
      h('div.acoes', pular()));
  };
  const telaPerguntas = t => {
    dados.trilha = t.id;
    const conta = iaDoPedido(contas);
    const respostas = dados[t.id] ??= {};
    salvar();
    const campos = t.perguntas.map(p => campo(p.opcional ? `${p.rotulo} (se quiser)` : p.rotulo,
      texto(respostas[p.id], { maxLength: 1000, placeholder: p.exemplo, required: !p.opcional,
        oninput: x => { respostas[p.id] = x.target.value; salvar(); } })));
    const iniciar = async () => {
      if (envio && dados.enviado === JSON.stringify([t.id, respostas])) return resultado();
      const id = conta?.id ?? dados.conta;
      const pronta = id && (await ler('contas', { id })).contas.find(c => c.id === id && disponivel(c));
      if (!pronta) return telaConta(false);
      envio = await fazer('comecar', { trilha: t.id, respostas, ia: pronta.ia, substituir: envio?.pedido });
      dados.conta = id;
      dados.enviado = JSON.stringify([t.id, respostas]); salvar();
      if (!inicial) return abrir();
      resultado();
    };
    tela(3, t.titulo, t.passos[0].explica, telaEscolha,
      formulario(campos, h('div.acoes', acao('b.forte', 'Começar', iniciar), conta ? conectada(conta) : null),
        h('p.sub', 'Os bots pesquisam e escrevem. Nada é publicado, enviado ou pago sem o seu sim.')),
      h('details.quadro', h('summary', 'O que acontece'),
        h('ol.passos-l', t.passos.map(p => h('li', h('strong', p.titulo), h('span.sub', p.explica)))),
        h('h2', 'Palavras que vão aparecer'), h('dl.palavras', t.palavras.map(([k, d]) => [h('dt', k), h('dd', d)]))));
    v.querySelector('input').focus({ preventScroll: true });
  };
  const abrir = () => sair(`#/conversa/${encodeURIComponent(envio.canal)}`);
  const resultado = () => {
    const t = e.trilhas.find(x => x.id === envio.trilha);
    const { canal, pedido, trilha } = envio;
    const atividade = h('span', { role: 'status' }, 'Preparando sua resposta');
    const tempo = h('span.tempo');
    const pesquisa = t?.passos[0].bot === 'radar';
    const aviso = h('p.sub', { hidden: true }, pesquisa
      ? 'Uma pesquisa pode levar alguns minutos. Pode sair desta tela. O resultado fica na conversa.'
      : 'Pode sair desta tela. O resultado fica na conversa.');
    const previa = h('section.quadro.previa', { hidden: true });
    const andamento = h('div.coluna', h('div.vivo', h('span.onda', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), atividade, tempo), aviso, previa);
    const painel = h('div.coluna', { 'aria-live': 'polite' }, andamento);
    andamento.setAttribute('aria-live', 'off');
    const conversa = acao('b', 'Abrir conversa', abrir);
    const pedidos = h('div.coluna');
    tela(4, t?.passos[0].titulo || 'Resultado', null, t && dados[t.id] ? () => telaPerguntas(t) : null,
      pedidos, painel, h('div.acoes', conversa));
    const recuperar = async m => {
      await conferir(true);
      if (!painel.isConnected) return;
      const daIa = contas.filter(c => c.ia === envio.ia);
      const atualizar = () => recuperar(m);
      const tentar = async () => { await fazer('de-novo', { id: m.id }); resultado(); };
      trocar(painel, h('strong', 'Seu pedido está guardado.'), h('p', m.texto),
        m.meta.esperaAte ? h('p.sub', 'O bot tenta de novo quando o limite voltar. Você também pode conectar outra conta.')
          : daIa.some(c => c.limiteAte) ? h('p.sub', 'Adicione outra conta ou aguarde o horário indicado e toque em Conferir de novo.') : null,
        daIa.some(disponivel) ? h('div.acoes', acao('b.forte', 'Continuar', tentar)) : null,
        daIa.map(c => conectar(c, atualizar)), h('div.acoes', acao('b', 'Conferir de novo', atualizar)));
    };
    const entregar = async m => {
      const resposta = h('section.quadro', markdown(m.texto, { id: m.id }), perguntas(m, abrir));
      const proximo = h('div');
      if (m.meta.perguntas?.length) return trocar(painel, resposta);
      if (m.meta.status !== 'pronto' || !await barraDoProjeto(proximo, { id: canal }, abrir, true)) {
        const i = texto('', { placeholder: 'Escreva uma mensagem para o bot', required: true, maxLength: 2000 });
        const responder = async () => {
          if (!i.value.trim()) return i.focus();
          await fazer('enviar', { canal, texto: (trilha !== 'bot' ? '@' + m.autor + ' ' : '') + i.value.trim() });
          await abrir();
        };
        trocar(proximo, formulario(campo('Sua resposta', i), h('div.acoes', acao('b.forte', 'Responder', responder))));
      }
      trocar(painel, resposta, proximo);
      if (m.meta.status === 'pronto' && !app.resumo.pessoa) {
        const inicio = await ler('inicio').catch(() => null);
        if (inicio) {
          const convite = trilha === 'bot' && conviteDaTarefa(m.autor, dados.bot || {}) || conviteDaManha(inicio.resumoManha);
          if (convite) painel.append(convite);
        }
      }
    };
    let desde, atual, anterior, ultimoTexto, ultimoVivo;
    const contar = () => {
      if (!desde) return;
      tempo.textContent = duracao(desde);
      aviso.hidden = Date.now() - Date.parse(desde) < 60000;
    };
    relogio = setInterval(contar, 1000);
    const mostrar = vivo => {
      ultimoVivo = vivo;
      const ajuda = (vivo.ajuda || atual.meta.ajuda)?.find(x => x.estado === 'trabalhando' && x.ferramenta);
      const ferramenta = ajuda?.ferramenta || vivo.ferramenta;
      trocar(atividade, pedidos.childElementCount ? 'O bot precisa do seu sim para continuar.'
        : atual.estado === 'fila' ? 'Seu pedido está na fila'
          : vivo.rascunho ? 'Escrevendo a resposta' : passoCurto(ferramenta, trilha));
      const parcial = vivo.rascunho || vivo.falas?.join('\n\n') || atual.meta.falas?.join('\n\n') || atual.texto;
      if (!parcial || parcial === ultimoTexto) return;
      ultimoTexto = parcial;
      trocar(previa, h('span.olho', 'Primeiro rascunho'), markdown(parcial, { id: atual.id, parcial: true }),
        pesquisa ? h('p.sub', 'Ainda vou conferir na internet.') : null);
      previa.hidden = false;
    };
    const verPedidos = async () => {
      const l = (await ler('inicio')).aprovacoes.filter(a => a.canal === canal);
      // Quem está corrigindo o texto do cartão não pode perder o que escreveu.
      if (!pedidos.isConnected || l.map(a => a.id).join() === pedidos.dataset.ids) return;
      pedidos.dataset.ids = l.map(a => a.id).join();
      trocar(pedidos, l.map(a => cartaoDeAprovacao(a, () => verPedidos().catch(() => {}))));
      if (atual && ultimoVivo) mostrar(ultimoVivo);
    };
    verPedidos().catch(() => {});
    // Os eventos trazem o texto. A leitura recompõe a tela ao voltar e cobre eventos perdidos.
    let lendo = false, pendente = false;
    const acompanhar = async () => {
      if (!painel.isConnected) return;
      if (lendo) { pendente = true; return; }
      clearTimeout(timer);
      lendo = true;
      try {
        const { mensagens, cursos, vivos } = await ler('mensagens', { canal });
        if (!painel.isConnected) return;
        const m = mensagens.findLast(x => x.meta.pedido === pedido);
        desde ??= mensagens.find(x => x.id === pedido)?.criadoEm || m?.criadoEm;
        contar();
        if (m && !m.meta.seguiu && !m.meta.ajudaPendente && !m.meta.avisoLimite && m.estado === 'feita') {
          await entregar(m);
          if (painel.isConnected) parar();
          return;
        }
        if (m && (m.estado === 'falhou' || m.estado === 'parada' || m.meta.avisoLimite) && !m.meta.seguiu) {
          atual = null;
          if (anterior !== m.id) { await recuperar(m); anterior = m.id; }
        } else if (m) {
          if (anterior) { trocar(painel, andamento); anterior = null; }
          atual = m;
          const curso = cursos.find(c => c.id === m.id);
          mostrar({ ...vivos.find(x => x.curso?.id === m.id), ...curso });
        }
      } catch (erro) {
        anterior = 'erro';
        trocar(painel, h('p.sub', erro.message), h('p', 'Seu pedido está guardado.'));
      } finally { lendo = false; }
      if (painel.isConnected) timer = setTimeout(acompanhar, pendente ? 0 : 8000);
      pendente = false;
    };
    ouvir = evento => {
      if (evento.tipo === 'mudou' && evento.o === 'aprovacoes') verPedidos().catch(() => {});
      if (evento.canal !== canal) return;
      if (evento.tipo === 'mensagem' || (evento.tipo === 'vivo' && !atual)) acompanhar();
      if (evento.tipo === 'vivo' && evento.id === atual?.id) mostrar(evento);
    };
    acompanhar();
  };
  if (envio) resultado();
  else if (!nome) telaNome();
  else await telaConta(true);
  return { ouvir: evento => ouvir?.(evento), sair: parar };
}

/** A barra do projeto dentro do grupo: em que passo está e o botão do próximo. */
export async function barraDoProjeto(em, canal, depois, inicial = false) {
  const p = await ler('projeto', { canal: canal.id });
  if (!p || (inicial && (p.feitos !== 1 || !p.proximo))) { trocar(em); return false; }
  const trabalhando = !inicial && app.resumo.vivos.some((x) => !x.frente && canal.bots.includes(x.bot));
  trocar(em, h('div.projeto', h('div.projeto-t', h('span.olho', p.proximo ? `Passo ${p.feitos + 1} de ${p.total}` : `${p.total} de ${p.total} passos`), h('strong', p.proximo ? p.proximo.titulo : 'Você passou por todos os passos.'),
    h('span.sub', p.proximo ? (trabalhando ? 'Espere o bot terminar e leia a resposta. Se algo não ficou bom, peça a mudança antes de seguir.' : p.proximo.explica) : 'Continue conversando com os bots, ou comece outro projeto no Início.')),
  h('div.acoes', p.proximo ? [inicial ? null : acao('b.lk', 'Pular', async () => { await fazer('projeto-proximo', { canal: canal.id, pular: true }); depois(); }), acao('b.forte', 'Fazer este passo', async () => { await fazer('projeto-proximo', { canal: canal.id }); await depois(); }, { disabled: trabalhando })] : acao('b', 'Tirar esta barra', async () => { await fazer('projeto-fechar', { canal: canal.id }); depois(); }))));
  return true;
}
