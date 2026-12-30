// Habilidades (SKILL.md): instalar de um link ou zip, escrever e ver quem usa.
import { app } from './app.js';
import { h, ler, fazer, subir, acao, avatar, liga, nomeDe, quando, cabeca, campo, texto, area, janela, vazio, markdown, recado, trocar, confirmar } from './nucleo.js';

const MODELO = (n) => `---\nname: ${n || 'minha-habilidade'}\ndescription: O que faz e quando usar, em uma frase. É por aqui que o bot decide abrir.\n---\n\n# Passo a passo\n\n1. \n`;

function escolher(achadas, origem, refaz) {
  const sel = new Set(achadas.length === 1 && !achadas[0].jaExiste ? [achadas[0].nome] : []);
  const j = janela('O que vem no pacote', [h('p.sub', 'Leia antes de instalar: a habilidade vira instrução para o bot que você ligar nela.'), achadas.map((a) => h('div.lin.rot', h('input', { type: 'checkbox', checked: sel.has(a.nome), 'aria-label': `Instalar ${a.nome}`, onchange: (e) => { if (e.target.checked) sel.add(a.nome); else sel.delete(a.nome); } }), h('div.lin-t', h('strong', a.nome), h('span.sub', a.descricao || 'Sem descrição: não dá para instalar'), a.jaExiste ? h('span.selo.perguntar', 'Já existe: troca a sua e guarda a antiga') : null, a.programas.length ? h('span.selo.bloqueado', `Traz ${a.programas.length} programa${a.programas.length > 1 ? 's' : ''} que o bot pode rodar`) : null, h('details', h('summary', `Ler (${a.arquivos.length} arquivo${a.arquivos.length > 1 ? 's' : ''})`), h('p.sub', a.arquivos.join(', ')), h('pre', a.texto))))),
    h('div.acoes.fim', acao('b.forte', 'Instalar as marcadas', async () => { if (!sel.size) throw new Error('Marque pelo menos uma.'); const r = await fazer('habilidade-instalar', { ...origem, nomes: [...sel] }); j.fechar(); await refaz(); return { texto: `Instalada: ${r.feitas.join(', ')}. Ligue num bot, na página dele.` }; }))], { larga: true });
}

export async function habilidades(v) {
  const pinta = async () => {
    const [d, e] = await Promise.all([ler('habilidades'), ler('estudo')]);
    const sozinho = liga('Aprender após entregas e estudar às sextas', e.ligado); sozinho.i.onchange = () => fazer('estudo-ligar', { ligar: sozinho.i.checked }).then((r) => recado(r.texto), (er) => recado(er.message, true));
    const nota = (l) => h('div.lin', avatar(app.bot(l.bot)), h('span.lin-t', h('span', l.linha), h('span.sub', `${nomeDe(l.bot)}, em ${l.habilidade}, ${quando(l.em)}`), l.motivo ? h('span.sub', l.motivo) : null), l.valeu === 'sim' ? h('span.selo.pronto', 'valeu') : l.valeu === 'nao' ? h('span.selo', 'voltou atrás') : acao('b.p', 'Desfazer', async () => { const r = await fazer('estudo-voltar', { id: l.id }); await pinta(); return r; }));
    const estudo = h('section.quadro.solto', h('div.quadro-t', h('h2', 'O que cada um aprendeu sozinho'), acao('b.p', 'Estudar agora', async () => { const r = await fazer('estudo-agora'); await pinta(); return r; }), acao('b.p', 'Reler as conversas', () => fazer('revisao-agora'))), h('p.sub', 'Cada bot pode usar até 3 perguntas do seu plano por dia para aprender com o trabalho. Se a falha voltar em 2 trabalhos, a lição sai. Na sexta, o bot revê os resultados.'), sozinho.e, e.estudando.length ? h('p.sub', `Estudando agora: ${e.estudando.map(nomeDe).join(', ')}`) : null, e.linhas.length ? e.linhas.slice(0, 12).map(nota) : h('p.sub', 'Nada ainda.'));
    const link = texto('', { type: 'url', placeholder: 'https://github.com/...' }); const zip = h('input', { type: 'file', accept: '.zip', hidden: true, onchange: async () => { try { const a = await subir(zip.files[0]); escolher((await fazer('habilidade-zip', { arquivo: a.arquivo })).achadas, { arquivo: a.arquivo }, pinta); } catch (e) { recado(e.message, true); } zip.value = ''; } });
    const editar = (nome, t, minha, origem) => { const n = texto(nome, { maxLength: 31, disabled: minha }); const c = area(t, { rows: 20, spellcheck: false }); c.classList.add('mono'); const j = janela(minha ? nome : 'Escrever habilidade', [campo('Nome', n), campo('SKILL.md', c), h('div.acoes.fim', acao('b.forte', 'Salvar', async () => { const r = await fazer('habilidade-escrever', { nome: n.value.trim(), texto: c.value, origem }); j.fechar(); await pinta(); return r; }))], { larga: true }); };
    const comparar = (s, original) => {
      const nova = area(original, { rows: 9, spellcheck: false });
      const placar = h('div.acoes');
      janela(s.nome, [campo('Versão nova opcional. Edite aqui para incluir no teste, sem salvar.', nova),
        acao('b', 'Comparar com e sem no Codex (usa cota)', async () => {
          const r = await fazer('habilidade-comparar', { nome: s.nome, nova: nova.value });
          trocar(placar, ...r.notas.map(n => h('div', h('strong', { A: 'Atual', B: 'Nova', sem: 'Sem habilidade' }[n.variante]),
            h('p', `${n.passou}/${n.rodadas}`), h('p.sub', `${n.tokens ?? '—'} tokens · ${(n.ms / 1000).toFixed(1)} s`))));
          await pinta();
        }), placar], { larga: true });
    };
    const tirar = async (nome, j) => {
      if (!await confirmar(nome, 'Arquivar esta habilidade?', 'Arquivar')) return;
      const { versao } = await fazer('habilidade-guardar', { nome });
      j.fechar(); await pinta();
      const aviso = janela(nome, [h('p', 'Habilidade arquivada.'), acao('b', 'Desfazer', async () => {
        await fazer('habilidade-restaurar', { nome, versao }); aviso.fechar(); await pinta();
      })]);
    };
    const uso = d.observacoes?.length ? h('details.solta', h('summary.sub', 'Sem abertura registrada ou com empate'),
      d.observacoes.map(o => h('div.lin', h('span', o.nome),
        o.desde ? h('span.sub', `0 aberturas em ${o.rodadas} rodadas desde ${new Date(o.desde).toLocaleDateString()}`) : null,
        o.empate ? h('span.sub', `Empate com e sem · ${o.empate.notas[0].passou}/${o.empate.notas[0].rodadas} · ${quando(o.empate.em)}`) : null))) : null;
    const abre = async (s) => { const x = await ler('habilidade', { nome: s.nome }); const j = janela(s.nome, [markdown(x.texto.replace(/^---\n[\s\S]*?\n---\n/, '')), h('div.acoes.fim', s.casos ? acao('b', 'Comparar', () => comparar(s, x.texto)) : null, s.minha ? acao('b', 'Tirar', () => tirar(s.nome, j)) : null, acao('b.forte', s.minha ? 'Mudar' : 'Fazer a minha versão', () => { j.fechar(); editar(s.minha ? s.nome : `${s.nome}-minha`.slice(0, 31), x.texto, s.minha, s.minha ? undefined : s.nome); }))], { larga: true }); };
    trocar(v, cabeca('Habilidades', 'Um jeito de fazer que o bot abre quando o pedido combina.', acao('b', 'Mandar zip', () => zip.click()), acao('b.forte', 'Escrever', () => editar('', MODELO(''), false))), zip,
      h('form.em-linha.solta', { onsubmit: async (e) => { e.preventDefault(); const b = e.submitter; b.disabled = true; try { const r = await fazer('habilidade-link', { link: link.value }); escolher(r.achadas, { link: link.value }, pinta); } catch (er) { recado(er.message, true); } finally { b.disabled = false; } } }, link, h('button.b', 'Ver o que tem no link')),
      uso, d.habilidades.length ? h('div.lista', d.habilidades.map((s) => h('button.lin', { type: 'button', onclick: () => abre(s).catch((e) => recado(e.message, true)) }, h('span.lin-t', h('strong', s.nome), h('span.sub', s.descricao.slice(0, 200))), s.minha ? h('span.selo', 'sua') : null, h('span.sub.dir', d.usos[s.nome]?.join(', ') || 'ninguém usa')))) : vazio('Nenhuma habilidade.'), estudo);
  };
  await pinta();
  return { ouvir: (ev) => { if (ev.tipo === 'mudou' && ev.o === 'bots' && !document.querySelector('dialog') && !v.contains(document.activeElement?.closest?.('input[type=url]'))) pinta().catch(() => {}); } };
}
