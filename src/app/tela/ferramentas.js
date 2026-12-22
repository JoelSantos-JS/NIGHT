// Ferramentas conectadas (cada bot só usa as que você ligar nele) e o navegador dos bots, ao vivo.
import { h, ler, fazer, acao, avatar, cabeca, campo, texto, escolha, varias, janela, confirmar, quando, vazio, recado, trocar, juntar } from './nucleo.js';
import { app } from './app.js';

function editor(c, refaz, catalogo) {
  const nome = texto(c.nome || '', { maxLength: 80, placeholder: 'Meu sistema' }); const url = texto(c.url || '', { type: 'url', placeholder: 'https://.../mcp' }); const cmd = texto(c.comando || '', { placeholder: 'npx' }); const args = texto((c.args || []).join(' '), { placeholder: '-y nome-do-pacote' }); const campoT = texto(c.campo || 'Authorization'); const token = texto('', { type: 'password', autocomplete: 'off', placeholder: c.falta === null ? 'já guardado' : '' });
  const tipo = escolha(c.comando ? 'programa' : 'endereco', [['endereco', 'Endereço na internet'], ['programa', 'Programa neste computador']], { onchange: () => ve() }); const entrada = escolha(c.entrada || 'conta', [['conta', 'Entrar com a minha conta'], ['token', 'Token ou chave'], ['nenhuma', 'Não precisa']], { onchange: () => ve() });
  const cu = campo('Endereço', url); const cc = h('div.par', campo('Programa', cmd), campo('Argumentos', args)); const ct = h('div.par', campo('Token', token, 'Fica no cofre. O bot nunca vê.'), campo('Vai no campo', campoT));
  const ve = () => { const e = tipo.value === 'endereco'; cu.hidden = !e; cc.hidden = e; if (!e && entrada.value === 'conta') entrada.value = 'nenhuma'; ct.hidden = entrada.value !== 'token'; }; ve();
  const j = janela(c.id ? c.nome : 'Conectar ferramenta', [c.dica ? h('p.sub', c.dica) : null, catalogo ? null : campo('Nome', nome), catalogo && c.url ? null : [catalogo ? null : campo('Onde fica', tipo), cu, cc], catalogo ? null : campo('Como entra', entrada), ct, tipo.value === 'programa' ? h('p.sub', 'Um programa roda com o seu usuário neste computador. Conecte só o que você conhece.') : null,
    h('div.acoes.fim', acao('b.forte', entrada.value === 'conta' ? 'Continuar' : 'Conectar', async () => {
      const n = nome.value || c.nome; const id = c.id || n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30);
      const e = tipo.value === 'endereco'; const r = await fazer('conector-salvar', { id, nome: n, entrada: entrada.value, campo: campoT.value, token: token.value, ...(e ? { url: url.value } : { comando: cmd.value, args: args.value.match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, '')) || [] }) });
      j.fechar(); await refaz(); if (entrada.value === 'conta') await entrar(id); return entrada.value === 'conta' ? null : r; }))]);
}
/** Abre a página do serviço numa aba; a volta avisa a tela. */
async function entrar(id) { const aba = window.open('about:blank', '_blank'); try { const { abrir } = await fazer('conector-entrar', { id }); if (aba) { aba.opener = null; aba.location.href = abrir; } else janela('Entrar na conta', h('p', h('a', { href: abrir, target: '_blank', rel: 'noopener' }, 'Abrir a página do serviço'))); } catch (e) { aba?.close(); throw e; } }

/** A caixa de e-mail que os bots usam. */
function correio(d, refaz) {
  const c = d.caixa;
  const abrir = () => {
    const end = texto(c?.endereco || '', { type: 'email', placeholder: 'loja@gmail.com' }); const nome = texto(c?.nome || app.resumo.dono || '', { maxLength: 80 }); const senha = texto('', { type: 'password', autocomplete: 'off', placeholder: c ? 'já guardada' : '' });
    const imap = texto(c?.imap || '', { placeholder: 'imap.exemplo.com:993' }); const smtp = texto(c?.smtp || '', { placeholder: 'smtp.exemplo.com:465' }); const q = varias(c?.bots || [], d.bots.map((b) => [b.nome, b.nome, b.titulo]));
    const j = janela('E-mail dos bots', [h('p.sub', 'O bot lê a caixa de entrada inteira desta conta. Melhor criar um endereço só para isso. Para mandar, ele sempre mostra o texto e espera o seu sim.'), campo('Endereço', end), campo('Nome de quem manda', nome),
      campo('Senha de app', senha, 'No Gmail: Conta Google, Segurança, verificação em duas etapas, Senhas de app. Não use a senha normal. Fica no cofre e o bot nunca vê.'),
      h('details', h('summary', 'Outro serviço de e-mail'), h('p.sub', 'Gmail, Yahoo e Zoho já vêm prontos. Para os outros, copie os dois servidores da ajuda do serviço.'), campo('Servidor de receber (IMAP)', imap), campo('Servidor de enviar (SMTP)', smtp)),
      h('div.campo', h('span', 'Quais bots usam'), q.e),
      h('div.acoes.fim', c ? acao('b.perigo', 'Desconectar', async () => { if (!(await confirmar('Desconectar o e-mail?', 'A senha guardada é apagada. Os e-mails continuam na sua conta.', 'Desconectar', true))) return null; const r = await fazer('correio-tirar'); j.fechar(); refaz(); return r; }) : null,
        acao('b.forte', c ? 'Salvar' : 'Conectar', async () => { const r = await fazer('correio-salvar', { endereco: end.value, nome: nome.value, senha: senha.value, imap: imap.value, smtp: smtp.value, bots: q.valores() }); j.fechar(); refaz(); return r; }))]);
  };
  return h('section.quadro', h('div.quadro-t', h('h2', 'E-mail dos bots'), acao('b', c ? 'Mudar' : 'Conectar', () => { abrir(); })), h('p.sub', c ? `${c.endereco}. ${c.bots.length ? `Usam: ${c.bots.join(', ')}.` : 'Nenhum bot usa ainda.'}` : 'O bot lê a caixa de entrada e escreve a resposta. Nada sai sem o seu sim.'));
}

export async function ferramentas(v) {
  const pinta = async () => {
    const [d, navs, cor] = await Promise.all([ler('conectores'), ler('navegadores'), ler('correio')]); const tem = new Set(d.conectores.map((c) => c.id));
    trocar(v, cabeca('Ferramentas', 'Conecte uma vez, e cada bot usa só o que você ligar nele.', acao('b.forte', 'Conectar outra', () => { editor({}, pinta, false); })),
      d.conectores.length ? h('section.quadro', h('h2', 'Conectadas'), d.conectores.map((c) => h('div.lin.rot', h('span.estado', { class: c.pronto ? 'ok' : 'falta' }), h('div.lin-t', h('strong', c.nome), h('span.sub', c.pronto ? `${c.ferramentas !== null ? `${c.ferramentas} ferramentas. ` : ''}${d.usos[c.id].length ? `Usam: ${d.usos[c.id].join(', ')}` : 'Nenhum bot usa ainda: ligue na página do bot'}` : c.falta), c.sempre.length ? h('details', h('summary', `${c.sempre.length} liberada${c.sempre.length > 1 ? 's' : ''} sem perguntar`), c.sempre.map((s) => h('div.lin', h('span.lin-t', s.replace('/', ': ')), acao('b.p', 'Voltar a perguntar', async () => { const r = await fazer('conector-perguntar', { id: c.id, chave: s }); await pinta(); return r; })))) : null),
        h('div.acoes', c.entrada === 'conta' && !c.pronto ? acao('b.p.forte', 'Entrar', () => entrar(c.id)) : acao('b.p', 'Ver o que faz', async () => { const f = await ler('ferramentas', { id: c.id }); await pinta(); janela(c.nome, h('div.lista', f.map((x) => h('div.lin', h('span.lin-t', h('strong', x.nome), h('span.sub', x.para)), h('span.selo', x.leitura ? 'só lê' : 'pergunta antes')))), { larga: true }); }), c.entrada === 'token' ? acao('b.p', 'Trocar token', () => { editor(c, pinta, true); }) : null, acao('b.p', 'Desconectar', async () => { if (!(await confirmar(`Desconectar ${c.nome}?`, 'O acesso guardado é apagado e os bots deixam de usar.', 'Desconectar', true))) return; const r = await fazer('conector-tirar', { id: c.id }); await pinta(); return r; }))))) : null,
      h('section.quadro', h('h2', 'Conectar em um passo'), h('div.grade.p', d.catalogo.filter((c) => !tem.has(c.id)).map((c) => h('button.cartao', { type: 'button', onclick: () => editor(c, pinta, true) }, h('strong', c.nome), h('span.sub', c.para))))),
      correio(cor, pinta),
      h('section.quadro', h('h2', 'Navegadores dos bots'), navs.length ? navs.map((n) => h('a.lin', { href: `#/navegador/${n.bot}` }, avatar(app.bot(n.bot)), h('span.lin-t', h('strong', n.bot), h('span.sub.uma', n.url)), n.assumido ? h('span.selo.perguntar', 'com você') : null)) : h('p.sub', 'Nenhum aberto. Ligue "Navegador próprio" na página de um bot e ele abre um quando precisar.')),
      d.aprovacoes.length ? h('details.quadro', h('summary', 'Últimos pedidos de aprovação'), d.aprovacoes.map((a) => h('div.lin', h('span.lin-t', h('strong', a.resumo), h('span.sub', `${a.bot}, ${quando(a.criadoEm)}`)), h('span.selo', { sim: 'aprovado', nao: 'recusado', venceu: 'venceu', esperando: 'esperando' }[a.estado])))) : null);
  };
  await pinta();
  return { ouvir: (e) => { if (e.tipo === 'mudou' && ['conectores', 'navegador'].includes(e.o) && !document.querySelector('dialog')) pinta().catch(() => {}); } };
}

export async function navegador(v, bot) {
  let vivo = true; let est = null;
  const img = h('img', { alt: `Tela do navegador de ${bot}`, draggable: false }); const tela = h('div.nav-tela', { tabIndex: 0 }, img); const barra = h('form.em-linha'); const end = texto('', { placeholder: 'Endereço', 'aria-label': 'Endereço' }); const aviso = h('p.sub');
  const age = (d) => fazer('navegador-agir', { bot, ...d }).then(pega, (e) => recado(e.message, true));
  const pinta = () => {
    tela.classList.toggle('minha', !!est?.assumido);
    aviso.textContent = !est?.aberto ? 'Fechado. Assuma para abrir, ou espere o bot usar.' : est.assumido ? 'Com você: clique e digite na tela. O bot espera você devolver. O que você digita aqui não vai para o bot.' : 'Você está vendo o bot usar.';
    trocar(topoA, acao(est?.assumido ? 'b.forte' : 'b', est?.assumido ? 'Devolver ao bot' : 'Assumir', async () => { const r = await fazer('navegador-assumir', { bot, sim: !est?.assumido }); await pega(); if (est?.assumido) tela.focus(); return r; }), est?.aberto ? acao('b', 'Fechar', async () => { const r = await fazer('navegador-fechar', { bot }); await pega(); return r; }) : '');
    barra.hidden = !est?.assumido; if (document.activeElement !== end) end.value = est?.url || '';
  };
  const pega = async () => { est = (await ler('navegadores')).find((n) => n.bot === bot) || null; pinta(); if (est) { const r = await fetch(`/api/casa/navegador-tela?bot=${bot}`, { cache: 'no-store' }); if (r.ok) { const u = URL.createObjectURL(await r.blob()); const a = img.src; img.src = u; img.hidden = false; if (a.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(a), 500); } } else img.hidden = true; };
  barra.onsubmit = (e) => { e.preventDefault(); age({ tipo: 'ir', url: end.value }); }; barra.append(acao('b.p', '‹', () => age({ tipo: 'voltar' }), { 'aria-label': 'Voltar' }), end, h('button.b.p', 'Ir'));
  tela.onclick = (e) => { if (!est?.assumido) return; const r = img.getBoundingClientRect(); tela.focus(); age({ tipo: 'clique', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); };
  tela.addEventListener('wheel', (e) => { if (!est?.assumido) return; e.preventDefault(); clearTimeout(tela.t); tela.dy = (tela.dy || 0) + e.deltaY; tela.t = setTimeout(() => { age({ tipo: 'rolar', dy: tela.dy }); tela.dy = 0; }, 120); }, { passive: false });
  let fila = ''; let tf = null; const solta = () => { clearTimeout(tf); if (!fila) return Promise.resolve(); const t = fila; fila = ''; return age({ tipo: 'texto', texto: t }); };
  tela.addEventListener('keydown', async (e) => { if (!est?.assumido || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key.length === 1) { e.preventDefault(); fila += e.key; clearTimeout(tf); tf = setTimeout(solta, 250); } else if (/^(Enter|Tab|Backspace|Escape|Delete|Arrow\w+|Home|End|Page\w+)$/.test(e.key)) { e.preventDefault(); await solta(); age({ tipo: 'tecla', tecla: e.key }); } });
  tela.addEventListener('paste', (e) => { if (est?.assumido) { e.preventDefault(); age({ tipo: 'texto', texto: e.clipboardData.getData('text') }); } });
  const topoA = h('div.acoes');
  juntar(v, h('header.topo', avatar(app.bot(bot)), h('div.topo-t', h('h1', `Navegador de ${bot}`), aviso), topoA), barra, tela);
  if (!bot) return vazio('Escolha um bot');
  await pega();
  const roda = async () => { while (vivo) { await new Promise((ok) => setTimeout(ok, est?.aberto ? 1200 : 3000)); if (vivo && document.visibilityState === 'visible') await pega().catch(() => {}); } }; roda();
  return { sair: () => { vivo = false; } };
}
