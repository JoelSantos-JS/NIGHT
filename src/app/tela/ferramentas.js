// Ferramentas conectadas (cada bot só usa as que você ligar nele) e o navegador dos bots, ao vivo.
import { icone, h, naVista, ler, fazer, acao, avatar, cabeca, campo, texto, escolha, varias, janela, confirmar, quando, vazio, recado, trocar, juntar, nomeDe } from './nucleo.js';
import { lerConfig } from './config-mcp.js';
import { marca, alvoDoServidor, alvoDoConector, alvoDoCorreio } from './marcas.js';
import { app } from './app.js';

/** Quem pode usar. Quem comanda usa todos, por isso não aparece na lista. */
const escolheBots = (marcados) => varias(marcados, app.resumo.bots.filter((b) => !b.comanda).map((b) => [b.nome, nomeDe(b.nome), b.titulo]));
const comandante = () => nomeDe(app.resumo.bots.find((b) => b.comanda)?.nome || 'dr-night');

function editor(c, refaz, catalogo, alvo = alvoDoServidor(c)) {
  const nome = texto(c.nome || '', { maxLength: 80, placeholder: 'Meu sistema' }); const url = texto(c.url || '', { type: 'url', placeholder: 'https://.../mcp' }); const cmd = texto(c.comando || '', { placeholder: 'npx' }); const argsOriginais = c.args || [];
  const argsIniciais = argsOriginais.map((a) => /\s/.test(a) || !a ? `"${a}"` : a).join(' ');
  const args = texto(argsIniciais, { placeholder: '-y nome-do-pacote' }); const campoT = texto(c.campo || 'Authorization'); const token = texto('', { type: 'password', autocomplete: 'off', placeholder: c.falta === null ? 'já guardado' : '' });
  const tipo = escolha(c.comando ? 'programa' : 'endereco', [['endereco', 'Endereço na internet'], ['programa', 'Programa neste computador']], { onchange: () => ve() }); const entrada = escolha(c.entrada || 'conta', [['conta', 'Entrar com a minha conta'], ['token', 'Token ou chave'], ['nenhuma', 'Não precisa']], { onchange: () => ve() });
  // App da busca ou colado: cada campo que ele pede, com a explicação dele.
  const pedidos = (c.campos || []).map((x) => (typeof x === 'string' ? { nome: x, segredo: true, guardado: true } : x)).map((x) => ({ ...x, e: texto(x.valor || '', { type: x.segredo ? 'password' : 'text', autocomplete: 'off', placeholder: x.guardado ? 'já guardado' : x.obrigatorio ? '' : 'opcional' }) }));
  const cu = campo('Endereço', url); const cc = h('div.par', campo('Programa', cmd), campo('Argumentos', args)); const ct = h('div.par', campo('Token', token, 'Fica no cofre. O bot nunca vê.'), campo('Vai no campo', campoT)); const bots = escolheBots(c.usos || []);
  const avisoPrograma = h('p.sub', 'O programa roda com o seu usuário neste computador. Conecte só o que você conhece. Alguns programas são baixados na primeira execução.');
  let botaoSalvar;
  const ve = () => {
    const e = tipo.value === 'endereco';
    cu.hidden = !e;
    cc.hidden = e;
    avisoPrograma.hidden = e;
    entrada.querySelector('option[value="conta"]').disabled = !e;
    if (!e && entrada.value === 'conta') entrada.value = 'nenhuma';
    ct.hidden = entrada.value !== 'token' || pedidos.length > 0;
    if (botaoSalvar) trocar(botaoSalvar, entrada.value === 'conta' ? 'Continuar' : 'Conectar');
  };
  ve();
  const j = janela(c.id ? c.nome : 'Conectar app', [c.quem ? h('p.sub', `Publicado por ${c.quem}. ${c.para || ''}`) : null, c.dica ? h('p.sub', c.dica) : null, catalogo ? null : campo('Nome', nome), catalogo && c.url && !c.quem ? null : [catalogo ? null : campo('Onde fica', tipo), cu, cc], catalogo ? null : campo('Como entra', entrada), ct,
    pedidos.length ? h('div', pedidos.map((x) => campo(x.nome, x.e, x.para || (x.segredo ? 'Fica no cofre. O bot nunca vê.' : undefined)))) : null,
    avisoPrograma,
    h('div.campo', h('span', 'Quem mais usa'), bots.e, h('small', `${comandante()} já pode usar todos os apps.`)),
    h('div.acoes.fim', botaoSalvar = acao('b.forte', entrada.value === 'conta' ? 'Continuar' : 'Conectar', async () => {
      const falta = pedidos.find((x) => x.obrigatorio && !x.guardado && !x.e.value.trim()); if (falta) throw new Error(`Preencha ${falta.nome}.`);
      const n = nome.value.trim(); if (!n) throw new Error('Escreva o nome do app.'); const id = c.id || n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30);
      if (!/^[a-z][a-z0-9-]{1,30}$/.test(id)) throw new Error('Escolha um nome com pelo menos duas letras ou números, começando por uma letra.');
      const e = tipo.value === 'endereco';
      const modo = !e && pedidos.length && pedidos.every((x) => !x.obrigatorio && !x.guardado && !x.e.value.trim()) ? 'nenhuma' : entrada.value;
      const r = await fazer('conector-salvar', { id, criar: c.pronto === undefined, nome: n, entrada: modo, campo: pedidos.length ? '' : campoT.value, token: token.value, segredos: Object.fromEntries(pedidos.filter((x) => x.e.value.trim()).map((x) => [x.nome, x.e.value.trim()])), bots: bots.valores(), ...(e ? { url: url.value } : { comando: cmd.value, args: args.value === argsIniciais ? [...argsOriginais] : (args.value.match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, '')) || []) }) });
      j.fechar(); await refaz(); if (r.falta) { await entrar(id); return null; } return r; }))]);
  if (catalogo) {
    const titulo = j.d.querySelector('header h2');
    titulo.classList.add('titulo-servico');
    let logo = marca(alvo);
    titulo.prepend(logo);
    const atualizar = () => {
      const novo = marca(alvoDoServidor({ nome: nome.value || c.nome, url: url.value, comando: tipo.value === 'programa' }));
      logo.replaceWith(novo); logo = novo;
    };
    url.addEventListener('input', atualizar);
    tipo.addEventListener('change', atualizar);
  }
}
/** Cola o trecho que o site do app mostra; um app de cada vez vai para a conferência. */
function colar(refaz) {
  const t = h('textarea', { rows: 9, spellcheck: false, placeholder: 'https://mcp.exemplo.com/mcp\n\nou\n\n{ "mcpServers": { "exemplo": { "command": "npx", "args": ["-y", "pacote"] } } }' });
  const j = janela('Colar configuração', [h('p.sub', 'Abra a ajuda do app, procure por MCP e cole aqui o endereço ou o trecho que ele mostra.'), campo('Endereço ou trecho', t), h('div.acoes.fim', acao('b.forte', 'Continuar', async () => { const l = lerConfig(t.value); if (l.length > 5) throw new Error('Cole até cinco apps por vez. Nenhum foi cadastrado.'); j.fechar(); for (const x of l.reverse()) editor(x, refaz, true); return null; }))]);
}
/** Procura na lista oficial de servidores MCP. */
function busca(refaz) {
  const q = texto('', { type: 'search', placeholder: 'ElevenLabs, Canva, Shopify, planilhas...', 'aria-label': 'Procurar um app' }); const saida = h('div.lista.achados', { 'aria-live': 'polite' });
  const f = h('form.em-linha', q, h('button.b.forte', 'Procurar'));
  let ultimaBusca = 0;
  q.addEventListener('input', () => {
    ultimaBusca++;
    trocar(saida);
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const numero = ++ultimaBusca;
    if (q.value.trim().length < 2) {
      trocar(saida, h('p.sub', 'Digite pelo menos duas letras.'));
      return;
    }
    trocar(saida, h('p.sub', 'Procurando...'));
    try {
      const l = await ler('apps-buscar', { q: q.value });
      if (numero !== ultimaBusca) return;
      trocar(saida, l.length ? l.map((a) => h('div.lin.rot.com-marca', marca(alvoDoServidor(a)), h('div.lin-t', h('strong', a.nome), h('span.sub', a.para), h('span.sub', `Publicado por ${a.quem}. ${a.url ? `Roda em ${new URL(a.url).host}` : 'Roda neste computador'}.`)), h('div.acoes', a.site ? h('a.b.p', { href: a.site, target: '_blank', rel: 'noopener noreferrer' }, 'Site') : null, h('button.b.p', { type: 'button', onclick: () => editor(a, refaz, true) }, 'Conectar')))) : h('p.sub', 'Nada com esse nome. Tente em inglês, ou cole a configuração que o site do app mostra.'));
    } catch (err) { if (numero === ultimaBusca) trocar(saida, h('p.sub', err.message)); }
  };
  return h('section.quadro', h('div.quadro-t', h('h2', 'Qual app você quer conectar?'), h('button.b', { type: 'button', onclick: () => colar(refaz) }, 'Colar configuração')), h('p.sub', 'A busca usa a lista oficial de apps com MCP. Confira quem publicou: o melhor é o próprio dono do app.'), f, saida);
}
/** Abre a página do serviço numa aba; a volta avisa a tela. */
async function entrar(id) { const aba = window.open('about:blank', '_blank'); try { const { abrir } = await fazer('conector-entrar', { id }); if (aba) { aba.opener = null; aba.location.href = abrir; } else janela('Entrar na conta', h('p', h('a', { href: abrir, target: '_blank', rel: 'noopener' }, 'Abrir a página do serviço'))); } catch (e) { aba?.close(); throw e; } }

/** A caixa de e-mail que os bots usam. */
function correio(d, refaz) {
  const c = d.caixa;
  const abrir = () => {
    const end = texto(c?.endereco || '', { type: 'email', placeholder: 'loja@gmail.com' }); const nome = texto(c?.nome || app.resumo.dono || '', { maxLength: 80 }); const senha = texto('', { type: 'password', autocomplete: 'off', placeholder: c ? 'já guardada' : '' });
    const imap = texto(c?.imap || '', { placeholder: 'imap.exemplo.com:993' }); const smtp = texto(c?.smtp || '', { placeholder: 'smtp.exemplo.com:465' }); const q = varias(c?.bots || [], d.bots.map((b) => [b.nome, b.nome, b.titulo]));
    let enderecoAnterior = end.value.trim();
    end.addEventListener('change', () => {
      const atual = end.value.trim();
      if (atual === enderecoAnterior) return;
      if (atual.split('@')[1]?.toLowerCase() !== enderecoAnterior.split('@')[1]?.toLowerCase()) {
        imap.value = '';
        smtp.value = '';
      }
      senha.value = '';
      senha.placeholder = 'Digite a senha desta conta';
      enderecoAnterior = atual;
    });
    const j = janela('E-mail dos bots', [h('p.sub', 'O bot lê a caixa de entrada inteira desta conta. Melhor criar um endereço só para isso. Para mandar, ele sempre mostra o texto e espera o seu sim.'), campo('Endereço', end), campo('Nome de quem manda', nome),
      campo('Senha de app', senha, 'No Gmail: Conta Google, Segurança, verificação em duas etapas, Senhas de app. Não use a senha normal. Fica no cofre e o bot nunca vê.'),
      h('details', h('summary', 'Outro serviço de e-mail'), h('p.sub', 'Gmail, Yahoo e Zoho já vêm prontos. Para os outros, copie os dois servidores da ajuda do serviço.'), campo('Servidor de receber (IMAP)', imap), campo('Servidor de enviar (SMTP)', smtp, 'Normalmente termina em :465.')),
      h('div.campo', h('span', 'Quais bots usam'), q.e),
      h('div.acoes.fim', c ? acao('b.perigo', 'Desconectar', async () => { if (!(await confirmar('Desconectar o e-mail?', 'A senha guardada é apagada. Os e-mails continuam na sua conta.', 'Desconectar', true))) return null; const r = await fazer('correio-tirar'); j.fechar(); refaz(); return r; }) : null,
        acao('b.forte', c ? 'Salvar' : 'Conectar', async () => { const r = await fazer('correio-salvar', { endereco: end.value, nome: nome.value, senha: senha.value, imap: imap.value, smtp: smtp.value, bots: q.valores() }); j.fechar(); refaz(); return r; }))]);
  };
  return h('section.quadro', h('div.quadro-t', h('h2.titulo-servico', c ? marca(alvoDoCorreio(c.endereco)) : null, 'E-mail dos bots'), acao('b', c ? 'Mudar' : 'Conectar', () => { abrir(); })), h('p.sub', c ? `${c.endereco}. ${c.bots.length ? `Usam: ${c.bots.map(nomeDe).join(', ')}.` : 'Nenhum bot usa ainda.'}` : 'O bot lê a caixa de entrada e escreve a resposta. Nada sai sem o seu sim.'));
}

/** Apps que os bots fizeram, cada um no seu endereço. */
function apps(d, refaz) {
  const conta = () => { const t = texto('', { type: 'password', autocomplete: 'off', placeholder: d.conta ? 'já guardada' : '' });
    const j = janela('Conta da Netlify', [h('p.sub', 'É onde o app fica na internet. Tem plano grátis. No site deles: User settings, Applications, New access token.'), campo('Chave de acesso', t, 'Fica no cofre. O bot nunca vê.'), h('div.acoes.fim', d.conta ? acao('b.perigo', 'Desconectar', async () => { const r = await fazer('site-conta', { token: '' }); j.fechar(); refaz(); return r; }) : null, acao('b.forte', 'Salvar', async () => { if (!t.value.trim()) throw new Error('Cole a chave.'); const r = await fazer('site-conta', { token: t.value.trim() }); j.fechar(); refaz(); return r; }))]); };
  return h('section.quadro', h('div.quadro-t', h('h2', 'Apps que os bots fizeram'), h('button.b', { type: 'button', onclick: conta }, marca({ id: 'netlify' }), d.conta ? 'Conta da Netlify' : 'Pôr na internet')), d.sites.length ? d.sites.map((s) => h('div.lin.rot', avatar(app.bot(s.bot)), h('div.lin-t', h('strong', s.nome), h('a.sub.uma', { href: s.url || s.aqui, target: '_blank', rel: 'noopener' }, s.url || s.aqui)), h('div.acoes', h('a.b.p', { href: s.aqui, target: '_blank', rel: 'noopener' }, 'Abrir'),
    d.conta && (!s.url || s.mudou) ? acao('b.p.forte', s.url ? 'Trocar na internet' : 'Publicar', async () => { if (!(await confirmar(`Pôr ${s.nome} na internet?`, 'Qualquer pessoa com o endereço vai poder abrir.', 'Publicar'))) return null; const r = await fazer('site-publicar', { nome: s.nome }); await refaz(); return r; }) : null,
    acao('b.p', s.url ? 'Tirar da internet' : 'Tirar', async () => { if (!(await confirmar(`Tirar ${s.nome}?`, s.url ? 'O endereço para de abrir para todo mundo. Neste computador ele continua.' : 'O endereço daqui para de abrir. A pasta do bot continua.', 'Tirar', true))) return null; const r = await fazer('site-tirar', { nome: s.nome }); await refaz(); return r; })))) : h('p.sub', 'Nenhum ainda. Peça um app, um jogo ou uma página, e ele ganha um endereço aqui.'));
}

export async function ferramentas(v) {
  let procura = null;
  const conferidos = new Set();
  let pendente = false;
  let viva = true;
  let leitura = 0;
  const pinta = async () => {
    const numero = ++leitura;
    const [d, navs, cor, sites] = await Promise.all([ler('conectores'), ler('navegadores'), ler('correio'), ler('sites')]); const tem = new Set(d.conectores.map((c) => c.id));
    if (!viva || numero !== leitura) return;
    procura ??= busca(() => pinta());
    trocar(v, cabeca('Ferramentas', 'Conecte um app uma vez e escolha quem usa. O que gasta, publica ou apaga pergunta antes, menos o que você liberou.', acao('b.forte', 'Conectar à mão', () => { editor({}, pinta, false); })),
      d.telasLiberadas.length ? h('section.quadro', h('h2', 'Tela liberada nos seus pedidos'), d.telasLiberadas.map((bot) => h('div.lin', h('span.lin-t', nomeDe(bot)), acao('b.p', 'Voltar a perguntar', async () => { const r = await fazer('tela-perguntar', { bot }); await pinta(); return r; })))) : null,
      procura, sites.sites.length ? apps(sites, pinta) : null,
      d.conectores.length ? h('section.quadro', h('h2', 'Conectados'), d.conectores.map((c) => h('div.lin.rot.com-marca', h('span.marca-estado', marca(alvoDoConector(c, d.catalogo)), h('span.estado', { class: c.pronto && c.ferramentas !== null ? 'ok' : 'falta' })), h('div.lin-t', h('strong', c.nome), h('span.sub', c.pronto ? `${c.ferramentas !== null ? `${c.ferramentas} ferramentas. ` : 'Conferindo a conexão. '}${d.usos[c.id].length ? `Usam: ${[comandante(), ...d.usos[c.id].filter((b) => !app.bot(b).comanda).map(nomeDe)].join(', ')}` : `Usa: ${comandante()}`}` : c.falta), c.sempre.length ? h('details', h('summary', `${c.sempre.length} liberada${c.sempre.length > 1 ? 's' : ''} sem perguntar`), c.sempre.map((s) => h('div.lin', h('span.lin-t', s.replace('/', ': ')), acao('b.p', 'Voltar a perguntar', async () => { const r = await fazer('conector-perguntar', { id: c.id, chave: s }); await pinta(); return r; })))) : null),
        h('div.acoes', c.entrada === 'conta' && !c.pronto ? acao('b.p.forte', 'Entrar', () => entrar(c.id)) : acao('b.p', 'Ver o que faz', async () => { let f; try { f = await ler('ferramentas', { id: c.id }); } finally { await pinta().catch((e) => recado(e.message, true)); } janela(c.nome, h('div.lista', f.map((x) => h('div.lin', h('span.lin-t', h('strong', x.nome), h('span.sub', x.para)), h('span.selo', x.leitura ? 'só lê' : c.sempre.some((s) => s.slice(s.indexOf('/') + 1) === x.nome) ? 'liberada' : 'pergunta antes')))), { larga: true }); }), acao('b.p', 'Quem usa', () => { const q = escolheBots(d.usos[c.id]); const j = janela(`Quem usa ${c.nome}`, [q.e, h('p.sub', `${comandante()} já pode usar todos os apps.`), h('div.acoes.fim', acao('b.forte', 'Salvar', async () => { const r = await fazer('conector-bots', { id: c.id, bots: q.valores() }); j.fechar(); await pinta(); return r; }))]); }), c.entrada === 'token' ? acao('b.p', 'Trocar chave', () => { editor({ ...c, usos: d.usos[c.id] }, pinta, true, alvoDoConector(c, d.catalogo)); }) : null, acao('b.p', 'Desconectar', async () => { if (!(await confirmar(`Desconectar ${c.nome}?`, 'O acesso guardado é apagado e os bots deixam de usar.', 'Desconectar', true))) return; const r = await fazer('conector-tirar', { id: c.id }); await pinta(); return r; }))))) : null,
      h('section.quadro', h('h2', 'Conectar em um passo'), h('div.grade.p', d.catalogo.filter((c) => !tem.has(c.id)).map((c) => h('button.cartao', { type: 'button', onclick: () => editor(c, pinta, true, c) }, marca(c), h('strong', c.nome), h('span.sub', c.para))))),
      correio(cor, pinta), sites.sites.length ? null : apps(sites, pinta),
      h('section.quadro', h('h2', 'Navegadores dos bots'), navs.length ? navs.map((n) => h('a.lin', { href: `#/navegador/${n.bot}` }, avatar(app.bot(n.bot)), h('span.lin-t', h('strong', SEM_BOT[n.bot] || nomeDe(n.bot)), h('span.sub.uma', n.url)), n.assumido ? h('span.selo.perguntar', 'com você') : null)) : h('p.sub', 'Nenhum aberto. Ligue "Navegador próprio" na página de um bot e ele abre um quando precisar.')),
      d.aprovacoes.length ? h('details.quadro', h('summary', 'Últimos pedidos de aprovação'), d.aprovacoes.map((a) => h('div.lin', h('span.lin-t', h('strong', a.resumo), h('span.sub', `${nomeDe(a.bot)}, ${quando(a.criadoEm)}`)), h('span.selo', { sim: 'aprovado', nao: 'recusado', venceu: 'venceu', esperando: 'esperando' }[a.estado])))) : null);
    for (const id of conferidos) if (!tem.has(id)) conferidos.delete(id);
    confere(d.conectores).catch(() => {});
  };
  const confere = async (conectores) => {
    for (const c of conectores) {
      if (!c.pronto || c.ferramentas !== null) conferidos.delete(c.id);
    }
    const faltam = conectores.filter((c) => c.pronto && c.ferramentas === null && !conferidos.has(c.id));
    if (!faltam.length) return;
    // Marca antes de esperar, pois a própria consulta pode avisar que algo mudou.
    faltam.forEach((c) => conferidos.add(c.id));
    await Promise.all(faltam.map((c) => ler('ferramentas', { id: c.id }).catch(() => null)));
    atualizar();
  };
  const atualizar = () => {
    if (!viva) return;
    const dialogo = document.querySelector('dialog[open]');
    if (dialogo) {
      if (!pendente) {
        pendente = true;
        dialogo.addEventListener('close', () => {
          pendente = false;
          atualizar();
        }, { once: true });
      }
      return;
    }
    pinta().catch((e) => recado(e.message, true));
  };
  await pinta();
  return {
    ouvir: (e) => {
      if (e.tipo === 'mudou' && ['conectores', 'navegador'].includes(e.o)) atualizar();
    },
    sair: () => { viva = false; },
  };
}

/** Janelas do próprio DarkLune, que não são de um bot. */
const SEM_BOT = { garimpo: 'Tela do garimpo', reuniao: 'Na reunião' };
export async function navegador(v, bot) {
  let vivo = true; let est = null;
  const img = h('img', { alt: SEM_BOT[bot] || `Tela do navegador de ${bot}`, draggable: false, width: 1280, height: 800 }); const tela = h('div.nav-tela', { tabIndex: 0 }, img); const barra = h('form.em-linha'); const end = texto('', { placeholder: 'Endereço', 'aria-label': 'Endereço' }); const aviso = h('p.sub');
  const passos = h('section.quadro.solto', { hidden: true });
  const ensina = () => { const q = texto('', { maxLength: 200, placeholder: 'Lançar uma venda na planilha da loja' }); const j = janela('O que você ensinou?', [campo('Em uma frase', q), h('div.acoes.fim', acao('b.forte', 'Pronto', async () => { if (!q.value.trim()) throw new Error('Diga o que é.'); await fazer('ensinar-pronto', { bot, oque: q.value.trim() }); j.fechar(); location.hash = `#/conversa/${encodeURIComponent(`bot:${bot}`)}`; return null; }))]); q.focus(); };
  let comandos = Promise.resolve();
  const age = (d) => {
    comandos = comandos.then(async () => {
      if (!vivo || !est?.assumido) return;
      await fazer('navegador-agir', { bot, ...d });
      if (vivo) pega().catch(() => {});
    }).catch((e) => recado(e.message, true));
    return comandos;
  };
  const limparPendencias = () => {
    clearTimeout(tf);
    clearTimeout(tela.t);
    fila = '';
    tela.dy = 0;
  };
  const terminarEntrada = async () => {
    clearTimeout(tela.t);
    tela.dy = 0;
    await solta();
    await comandos;
  };
  const pinta = () => {
    if (est?.loginManual) {
      barra.hidden = passos.hidden = true;
      trocar(aviso, 'Entre no YouTube na janela do computador. Feche todas as janelas desse perfil antes de devolver.');
      trocar(topoA, acao('b.forte', 'Fechei e quero devolver', async () => { const r = await fazer('olheiro-contas', { terminei: true }); await pega(); return r; }));
      return;
    }
    tela.classList.toggle('minha', !!est?.assumido);
    const e = est?.ensinando; passos.hidden = !e; if (e) trocar(passos, h('h2', 'O que ele anotou'), e.length ? h('ol', e.slice(-12).map((x) => h('li', x))) : h('p.sub', 'Abra o site e faça a tarefa.'));
    trocar(aviso, e ? 'Ele está vendo. Senha não é gravada.' : !est?.aberto ? 'Fechado. Assuma para abrir, ou espere o bot usar.' : est.assumido ? 'Com você: clique e digite na tela. O bot espera você devolver. O que você digita aqui não vai para o bot.' : 'Você está vendo o bot usar.');
    if (e) trocar(topoA, acao('b.forte', 'Terminei', async () => { ensina(); return null; }), acao('b', 'Cancelar', async () => { limparPendencias(); await comandos; const r = await fazer('navegador-assumir', { bot, sim: false }); await pega(); return r; }));
    else trocar(topoA, bot === 'reuniao' ? acao('b.perigo', 'Sair da reunião', async () => fazer('meet-sair')) : SEM_BOT[bot] ? '' : acao('b', 'Ensinar', async () => { const r = await fazer('ensinar', { bot }); await pega(); tela.focus(); return r; }), acao(est?.assumido ? 'b.forte' : 'b', est?.assumido ? 'Devolver ao bot' : 'Assumir', async () => { const assumir = !est?.assumido; if (!assumir) await terminarEntrada(); const r = await fazer('navegador-assumir', { bot, sim: assumir }); await pega(); if (est?.assumido) tela.focus(); return r; }), est?.aberto ? acao('b', 'Fechar', async () => { await terminarEntrada(); const r = await fazer('navegador-fechar', { bot }); await pega(); return r; }) : '');
    if (bot === 'olheiro' && !est?.aberto) topoA.prepend(acao('b.forte', 'Entrar no YouTube', async () => { const r = await fazer('olheiro-contas'); await pega(); return r; }));
    barra.hidden = !est?.assumido; if (document.activeElement !== end) end.value = est?.url || '';
  };
  let ultimaLeitura = 0;
  const ocultarImagem = () => {
    img.hidden = true;
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    img.removeAttribute('src');
  };
  const pega = async () => {
    const numero = ++ultimaLeitura;
    try {
      const lista = await ler('navegadores');
      if (!vivo || numero !== ultimaLeitura) return;
      est = lista.find((n) => n.bot === bot) || null;
      if (!est?.assumido) limparPendencias();
      pinta();
      if (!est?.aberto) { ocultarImagem(); return; }
      if (!naVista(tela)) return;
      const r = await fetch(`/api/casa/navegador-tela?bot=${encodeURIComponent(bot)}`, { cache: 'no-store' });
      if (!vivo || numero !== ultimaLeitura) return;
      if (!r.ok) { ocultarImagem(); trocar(aviso, 'A imagem do navegador está indisponível.'); return; }
      const b = await r.blob();
      if (!vivo || numero !== ultimaLeitura) return;
      const a = img.src;
      img.src = URL.createObjectURL(b);
      img.hidden = false;
      if (a.startsWith('blob:')) URL.revokeObjectURL(a);
    } catch (e) {
      if (vivo && numero === ultimaLeitura) {
        ocultarImagem();
        trocar(aviso, 'Não consegui atualizar o navegador.');
      }
      throw e;
    }
  };
  barra.onsubmit = (e) => { e.preventDefault(); age({ tipo: 'ir', url: end.value }); }; barra.append(acao('b.p', '‹', () => age({ tipo: 'voltar' }), { 'aria-label': 'Voltar' }), end, h('button.b.p', 'Ir'));
  tela.onclick = (e) => { if (!est?.assumido) return; if (img.hidden) return; const r = img.getBoundingClientRect(); if (!r.width || !r.height) return; tela.focus(); solta(); age({ tipo: 'clique', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); };
  tela.addEventListener('wheel', (e) => { if (!est?.assumido) return; e.preventDefault(); clearTimeout(tela.t); tela.dy = (tela.dy || 0) + e.deltaY; tela.t = setTimeout(() => { age({ tipo: 'rolar', dy: tela.dy }); tela.dy = 0; }, 120); }, { passive: false });
  let fila = ''; let tf = null; const solta = () => { clearTimeout(tf); if (!fila) return Promise.resolve(); const t = fila; fila = ''; return age({ tipo: 'texto', texto: t }); };
  tela.addEventListener('keydown', (e) => {
    if (!est?.assumido || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1) {
      e.preventDefault();
      fila += e.key;
      clearTimeout(tf);
      tf = setTimeout(solta, 250);
    } else if (/^(Enter|Tab|Backspace|Escape|Delete|Arrow\w+|Home|End|Page\w+)$/.test(e.key)) {
      e.preventDefault();
      // A tecla entra na fila antes que outro evento possa entregar mais texto.
      solta();
      age({ tipo: 'tecla', tecla: e.key });
    }
  });
  tela.addEventListener('paste', (e) => { if (est?.assumido) { e.preventDefault(); solta(); age({ tipo: 'texto', texto: e.clipboardData.getData('text') }); } });
  const topoA = h('div.acoes');
  juntar(v, h('header.topo', bot === 'garimpo' ? h('a.ib', { href: '#/garimpo', 'aria-label': 'Voltar ao garimpo' }, icone('volta')) : avatar(app.bot(bot)), h('div.topo-t', h('h1', SEM_BOT[bot] || `Navegador de ${bot}`), aviso), topoA), barra, tela, passos);
  if (!bot) return vazio('Escolha um bot');
  await pega();
  const roda = async () => { while (vivo) { await new Promise((ok) => setTimeout(ok, est?.aberto ? 1200 : 3000)); if (vivo && document.visibilityState === 'visible') await pega().catch(() => {}); } }; roda();
  return { sair: () => {
    vivo = false;
    limparPendencias();
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
  } };
}
