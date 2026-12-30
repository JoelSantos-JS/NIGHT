// Arquivos dos bots: ver, comentar no ponto certo, comparar versões, baixar e mandar para o cliente aprovar.
import { nomeDe, h, ler, fazer, acao, avatar, cabeca, campo, texto, area, escolha, janela, copiar, quando, tamanho, markdown, vazio, confirmar, recado, iconeBtn, trocar, juntar } from './nucleo.js';
import { app } from './app.js';

const GRUPOS = { imagem: (t) => t.startsWith('image/'), video: (t) => /^(video|audio)\//.test(t), pagina: (t) => t === 'text/html', documento: (t) => /markdown|plain|pdf|wordprocessing|csv|spreadsheet/.test(t) };
const cam = (a) => `#/arquivo/${a.bot}/${a.caminho.split('/').map(encodeURIComponent).join('/')}`;

function linkDoCliente(pecas, refaz) {
  const t = texto('', { maxLength: 120, placeholder: 'Capas da campanha de janeiro' });
  const j = janela('Link para o cliente', [h('p.sub', `O cliente vê ${pecas.length > 1 ? `estes ${pecas.length} arquivos` : 'este arquivo'}, aprova ou pede ajuste, sem conta. O link vale 14 dias.`), campo('Título da página', t), h('div.acoes.fim', acao('b.forte', 'Criar link', async () => {
    const r = await fazer('link-novo', { titulo: t.value, pecas: pecas.map((p) => ({ bot: p.bot, arquivo: p.caminho })) }); j.fechar(); refaz?.();
    janela('Link pronto', [r.soAqui ? h('p', 'Este DarkLune roda só neste computador, então o link só abre aqui. Para o cliente abrir, o DarkLune precisa estar num servidor com endereço.') : h('p', 'Copie agora: ele não aparece de novo.'), h('pre', r.endereco), h('div.acoes.fim', h('button.b.forte', { type: 'button', onclick: (e) => copiar(r.endereco, e.currentTarget) }, 'Copiar link'))], { larga: true }); }))]); t.focus();
}

export async function arquivos(v) {
  let bot = ''; let tipo = ''; let q = ''; const sel = new Set(); let d;
  const lista = h('div'); const barra = h('div.acoes');
  const pinta = () => {
    const l = d.arquivos.filter((a) => (!bot || a.bot === bot) && (!tipo || GRUPOS[tipo](a.tipo)) && (!q || a.caminho.toLowerCase().includes(q)));
    trocar(lista, l.length ? h('div.lista', l.slice(0, 300).map((a) => { const k = `${a.bot}/${a.caminho}`; return h('div.lin', h('input', { type: 'checkbox', checked: sel.has(k), 'aria-label': `Escolher ${a.caminho}`, onchange: (e) => { if (e.target.checked) sel.add(k); else sel.delete(k); acoes(); } }), h('a.lin-a', { href: cam(a) }, avatar(app.bot(a.bot), 'mini'), h('span.lin-t', h('strong.uma', a.caminho.split('/').at(-1)), h('span.sub.uma', `${nomeDe(a.bot)}/${a.caminho}`)), d.notas[k] ? h('span.selo.perguntar', `${d.notas[k]} nota${d.notas[k] > 1 ? 's' : ''}`) : null, h('span.sub.dir', `${tamanho(a.bytes)}, ${quando(a.mudouEm)}`))); }))
      : vazio(d.arquivos.length ? 'Nada com esse filtro.' : 'Nenhum arquivo ainda.', d.arquivos.length ? '' : 'O que os bots criarem aparece aqui, com as versões anteriores.'));
  };
  const acoes = () => trocar(barra, sel.size ? acao('b.forte', `Mandar ${sel.size} para o cliente`, () => { linkDoCliente(d.arquivos.filter((a) => sel.has(`${a.bot}/${a.caminho}`)), carrega); }) : '');
  const carrega = async () => { d = await ler('arquivos'); pinta(); trocar(links, ...(d.links.length ? [h('h2', 'Com o cliente'), ...d.links.map((x) => { const r = Object.values(x.respostas); return h('div.lin', h('span.lin-t', h('strong', x.titulo), h('span.sub', `${x.pecas.length} arquivo${x.pecas.length > 1 ? 's' : ''}, ${r.filter((y) => y.resposta === 'aprovado').length} aprovado${r.filter((y) => y.resposta === 'aprovado').length === 1 ? '' : 's'}, ${r.filter((y) => y.resposta === 'ajuste').length} com ajuste. Vale até ${new Date(x.venceEm).toLocaleDateString('pt-BR')}.`)), acao('b.p', 'Fechar link', async () => { const z = await fazer('link-fechar', { id: x.id }); await carrega(); return z; })); })] : [])); links.hidden = !d.links.length; };
  const links = h('section.quadro', { hidden: true });
  juntar(v, cabeca('Arquivos', null, barra), h('div.filtros', h('input', { type: 'search', placeholder: 'Procurar pelo nome', 'aria-label': 'Procurar arquivo', oninput: (e) => { q = e.target.value.toLowerCase(); pinta(); } }), escolha('', [['', 'Todos os bots'], ...app.resumo.bots.map((b) => [b.nome, nomeDe(b.nome)])], { 'aria-label': 'Bot', onchange: (e) => { bot = e.target.value; pinta(); } }), escolha('', [['', 'Todos os tipos'], ['imagem', 'Imagens'], ['video', 'Vídeo e áudio'], ['pagina', 'Páginas'], ['documento', 'Documentos']], { 'aria-label': 'Tipo', onchange: (e) => { tipo = e.target.value; pinta(); } })), links, lista);
  await carrega(); let t = null;
  return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'arquivos') { clearTimeout(t); t = setTimeout(() => carrega().catch(() => {}), 500); } } };
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export async function arquivo(v, bot, caminho) {
  let d = await ler('arquivo', { bot, caminho }); let ponto = null; let video = null; let quadro = null;
  const t = area('', { rows: 3, maxLength: 2000, placeholder: d.tipo.startsWith('image/') ? 'Clique na imagem para marcar o ponto e escreva a nota' : d.tipo.startsWith('video/') ? 'Pause no segundo certo e escreva a nota' : 'O que mudar aqui' });
  const onde = h('span.sub'); const lado = h('div.coluna'); const palco = h('div.peca');
  const marcas = () => { if (!quadro) return; quadro.querySelectorAll('.marca').forEach((m) => m.remove()); d.notas.filter((n) => n.x !== null && !n.resolvida).forEach((n, i) => quadro.append(h('span.marca', { style: { left: `${n.x * 100}%`, top: `${n.y * 100}%` }, title: n.texto }, String(i + 1)))); if (ponto) quadro.append(h('span.marca.nova', { style: { left: `${ponto.x * 100}%`, top: `${ponto.y * 100}%` } }, '+')); };
  const mostra = () => {
    const u = d.url;
    if (d.tipo.startsWith('image/')) { quadro = h('div.imagem', { onclick: (e) => { const r = quadro.getBoundingClientRect(); ponto = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; onde.textContent = 'Ponto marcado.'; marcas(); t.focus(); } }, h('img', { src: u, alt: caminho })); trocar(palco, quadro); marcas(); }
    else if (d.tipo.startsWith('video/')) { video = h('video', { src: u, controls: true, playsinline: true }); video.ontimeupdate = () => { onde.textContent = `Nota em ${mmss(video.currentTime)}`; }; trocar(palco, video); }
    else if (d.tipo.startsWith('audio/')) { video = h('audio', { src: u, controls: true }); trocar(palco, video); }
    else if (d.tipo === 'text/html') { const f = h('iframe', { src: u, sandbox: 'allow-scripts allow-forms allow-popups', title: caminho }); const larg = (w) => { f.style.width = w; }; trocar(palco, h('div.acoes', h('button.b.p', { type: 'button', onclick: () => larg('100%') }, 'Computador'), h('button.b.p', { type: 'button', onclick: () => larg('390px') }, 'Celular')), f); }
    else if (d.tipo === 'application/pdf') trocar(palco, h('iframe', { src: u, title: caminho }));
    else if (d.tipo === 'text/markdown' && d.texto !== null) trocar(palco, h('div.folha', markdown(d.texto)));
    else if (d.texto !== null) trocar(palco, h('pre.texto', d.texto));
    else trocar(palco, vazio('Este tipo não abre aqui.', 'Baixe para ver no seu computador.'));
  };
  const clientes = (r) => {
    if (!r) return null;
    const achado = (x) => h('details', h('summary', x.obsoleto && h('span.selo', 'Obsoleto'), x.perfil + ' · ' + x.motivo), h('small', `Semente ${x.semente}`),
      x.passos.map(p => h('p.sub', p)), h('div.acoes',
        acao('b.p', 'Ver print', async () => {
          const { foto } = await ler('arquivo', { bot, caminho, print: x.print });
          if (!foto) throw Error('Print indisponível.');
          janela(x.perfil, [h('img', { src: 'data:image/jpeg;base64,' + foto, alt: x.motivo, style: { width: '100%' } })]);
        }),
        h('button.b.p', { type: 'button', onclick: () => {
          t.value = [t.value, x.perfil + ' · ' + x.motivo, ...x.passos, 'Semente ' + x.semente].filter(Boolean).join('\n');
          t.focus();
        } }, 'Incluir na nota')));
    return h('section.quadro', h('h2', 'Clientes de teste'), h('p.sub', quando(r.em)),
      h('strong', d.mudouEm > r.em ? 'Arquivo alterado depois do teste.' : r.passou ? 'Sem falhas no teste.' : 'Confira os achados.'),
      h('p.sub', `${r.acoes} passos · ${r.repetidos} casos repetidos`),
      h('p.sub', `${r.paradas} paradas antes de pagar · ${r.bloqueados} pedidos bloqueados`), r.aviso && h('p.sub', r.aviso),
      r.achados.map(achado),
      r.leituras.length ? h('details', h('summary', 'Leitura dos perfis'), r.leituras.map(l => h('p', l.perfil, ' · “', l.frase, '” ', l.duvida))) : null,
      r.historico.length ? h('details', h('summary', 'Histórico de achados'), r.historico.map(achado)) : null);
  };
  const relatorio = h('div');
  const pintaLado = () => {
    trocar(relatorio, clientes(d.clientes));
    const abertas = d.notas.filter((n) => !n.resolvida); let i = 0;
    trocar(lado, h('section.quadro', h('h2', 'Notas'), d.notas.length ? h('ul.memorias', d.notas.map((n) => h('li', { class: n.resolvida ? 'feita' : '' }, h('div', h('p', n.x !== null && !n.resolvida ? h('b.num', String(++i)) : null, n.texto), h('small', [n.autor === 'cliente' ? 'cliente' : 'você', n.segundo !== null ? h('button.lk', { type: 'button', onclick: () => { if (video) { video.currentTime = n.segundo; video.pause(); } } }, ` em ${mmss(n.segundo)}`) : null, `, ${quando(n.criadoEm)}`])), iconeBtn('certo', n.resolvida ? 'Reabrir' : 'Resolvida', async () => { await fazer('nota-resolver', { id: n.id, sim: !n.resolvida }); await relê(); })))) : h('p.sub', 'Nenhuma nota.'),
      t, onde, h('div.acoes', acao('b', 'Pôr nota', async () => { await fazer('nota-por', { bot, arquivo: caminho, texto: t.value, ...(ponto || {}), ...(video ? { segundo: video.currentTime } : {}) }); t.value = ''; ponto = null; onde.textContent = ''; await relê(); }), abertas.length ? acao('b.forte', `Pedir ajuste ao ${bot}`, async () => { const r = await fazer('pedir-ajustes', { bot, arquivo: caminho }); app.ir(`#/conversa/${encodeURIComponent(r.canal)}`); return r; }) : null)),
    relatorio,
    d.versoes.length > 1 ? h('section.quadro', h('h2', 'Versões'), d.versoes.map((x, n) => h('div.lin', h('span.lin-t', h('a', { href: `${d.url}?versao=${x.id}`, target: '_blank', rel: 'noopener' }, n ? quando(x.em) : 'agora'), h('span.sub', tamanho(x.bytes))), n ? acao('b.p', 'Voltar para esta', async () => { if (!(await confirmar('Voltar para essa versão?', 'A de agora fica guardada nas versões.', 'Voltar'))) return; const r = await fazer('arquivo-voltar', { bot, arquivo: caminho, id: x.id }); await relê(true); return r; }) : null))) : null);
  };
  const relê = async (tudo) => { d = await ler('arquivo', { bot, caminho }); pintaLado(); if (tudo) mostra(); else marcas(); };
  juntar(v, h('header.topo.fina', h('a.ib', { href: '#/arquivos', 'aria-label': 'Arquivos' }, '‹'), h('div.topo-t', h('h1.uma', caminho.split('/').at(-1)), h('p.sub.uma', `${bot}/${caminho}, ${tamanho(d.bytes)}, ${quando(d.mudouEm)}`)), h('div.acoes', h('a.b', { href: d.url, target: '_blank', rel: 'noopener' }, 'Abrir'), h('a.b', { href: `${d.url}?baixar` }, 'Baixar'), acao('b', 'Para o cliente', () => { linkDoCliente([{ bot, caminho }]); }))), h('div.duas.larga', palco, lado));
  mostra(); pintaLado();
  return { ouvir: (e) => {
    if (e.tipo !== 'mudou') return;
    if (e.o === 'clientes' && e.bot === bot) ler('arquivo', { bot, caminho }).then(r => {
      d.clientes = r.clientes;
      trocar(relatorio, clientes(d.clientes));
    }).catch(er => recado(er.message, true));
    if (e.o === 'arquivos' && document.activeElement !== t) relê(true).catch((er) => recado(er.message, true));
  } };
}
