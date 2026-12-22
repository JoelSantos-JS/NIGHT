// Habilidades (SKILL.md): instalar de um link ou zip, escrever e ver quem usa.
import { h, ler, fazer, subir, acao, cabeca, campo, texto, area, janela, vazio, markdown, recado, trocar } from './nucleo.js';

const MODELO = (n) => `---\nname: ${n || 'minha-habilidade'}\ndescription: O que faz e quando usar, em uma frase. É por aqui que o bot decide abrir.\n---\n\n# Passo a passo\n\n1. \n`;

function escolher(achadas, origem, refaz) {
  const sel = new Set(achadas.length === 1 && !achadas[0].jaExiste ? [achadas[0].nome] : []);
  const j = janela('O que vem no pacote', [h('p.sub', 'Leia antes de instalar: a habilidade vira instrução para o bot que você ligar nela.'), achadas.map((a) => h('div.lin.rot', h('input', { type: 'checkbox', checked: sel.has(a.nome), 'aria-label': `Instalar ${a.nome}`, onchange: (e) => { if (e.target.checked) sel.add(a.nome); else sel.delete(a.nome); } }), h('div.lin-t', h('strong', a.nome), h('span.sub', a.descricao || 'Sem descrição: não dá para instalar'), a.jaExiste ? h('span.selo.perguntar', 'Já existe: troca a sua e guarda a antiga') : null, a.programas.length ? h('span.selo.bloqueado', `Traz ${a.programas.length} programa${a.programas.length > 1 ? 's' : ''} que o bot pode rodar`) : null, h('details', h('summary', `Ler (${a.arquivos.length} arquivo${a.arquivos.length > 1 ? 's' : ''})`), h('p.sub', a.arquivos.join(', ')), h('pre', a.texto))))),
    h('div.acoes.fim', acao('b.forte', 'Instalar as marcadas', async () => { if (!sel.size) throw new Error('Marque pelo menos uma.'); const r = await fazer('habilidade-instalar', { ...origem, nomes: [...sel] }); j.fechar(); await refaz(); return { texto: `Instalada: ${r.feitas.join(', ')}. Ligue num bot, na página dele.` }; }))], { larga: true });
}

export async function habilidades(v) {
  const pinta = async () => {
    const d = await ler('habilidades');
    const link = texto('', { type: 'url', placeholder: 'https://github.com/...' }); const zip = h('input', { type: 'file', accept: '.zip', hidden: true, onchange: async () => { try { const a = await subir(zip.files[0]); escolher((await fazer('habilidade-zip', { arquivo: a.arquivo })).achadas, { arquivo: a.arquivo }, pinta); } catch (e) { recado(e.message, true); } zip.value = ''; } });
    const editar = (nome, t, minha) => { const n = texto(nome, { maxLength: 31, disabled: minha }); const c = area(t, { rows: 20, spellcheck: false }); c.classList.add('mono'); const j = janela(minha ? nome : 'Escrever habilidade', [campo('Nome', n), campo('SKILL.md', c), h('div.acoes.fim', acao('b.forte', 'Salvar', async () => { const r = await fazer('habilidade-escrever', { nome: n.value.trim(), texto: c.value }); j.fechar(); await pinta(); return r; }))], { larga: true }); };
    const abre = async (s) => { const x = await ler('habilidade', { nome: s.nome }); const j = janela(s.nome, [markdown(x.texto.replace(/^---\n[\s\S]*?\n---\n/, '')), h('div.acoes.fim', s.minha ? acao('b', 'Tirar', async () => { const r = await fazer('habilidade-guardar', { nome: s.nome }); j.fechar(); await pinta(); return r; }) : null, acao('b.forte', s.minha ? 'Mudar' : 'Fazer a minha versão', () => { j.fechar(); editar(s.minha ? s.nome : `${s.nome}-minha`.slice(0, 31), x.texto, s.minha); }))], { larga: true }); };
    trocar(v, cabeca('Habilidades', 'Um jeito de fazer que o bot abre quando o pedido combina.', acao('b', 'Mandar zip', () => zip.click()), acao('b.forte', 'Escrever', () => editar('', MODELO(''), false))), zip,
      h('form.em-linha.solta', { onsubmit: async (e) => { e.preventDefault(); const b = e.submitter; b.disabled = true; try { const r = await fazer('habilidade-link', { link: link.value }); escolher(r.achadas, { link: link.value }, pinta); } catch (er) { recado(er.message, true); } finally { b.disabled = false; } } }, link, h('button.b', 'Ver o que tem no link')),
      d.habilidades.length ? h('div.lista', d.habilidades.map((s) => h('button.lin', { type: 'button', onclick: () => abre(s).catch((e) => recado(e.message, true)) }, h('span.lin-t', h('strong', s.nome), h('span.sub', s.descricao.slice(0, 200))), s.minha ? h('span.selo', 'sua') : null, h('span.sub.dir', d.usos[s.nome]?.join(', ') || 'ninguém usa')))) : vazio('Nenhuma habilidade.'));
  };
  await pinta();
}
