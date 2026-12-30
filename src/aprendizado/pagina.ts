// Leitura estática. Não executa HTML, não expande entidades XML externas nem abre links.
const entidades: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodificar = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (todo, nome: string) => {
  const n = Number(nome.slice(1).replace(/^x/i, '0x'));
  return entidades[nome.toLowerCase()] ?? (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : todo);
});
const atributo = (tag: string, nome: string) => decodificar(new RegExp('\\s' + nome + '\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))', 'i').exec(tag)?.slice(1).find(Boolean) ?? '');
const dentro = (s: string, tag: string) => new RegExp('<(?:' + tag + ')\\b[^>]*>([\\s\\S]*?)</(?:' + tag + ')\\s*>', 'i').exec(s)?.[1] ?? '';
export function textoHtml(s: string) {
  const limpo = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<!--[\s\S]*?-->|<(script|style|noscript|svg|template|nav|aside|footer|form|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  const literais: string[] = [];
  const marca = '\u0000';
  const prosa = limpo.replaceAll(marca, '').replace(/<(pre|code)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_, tag, conteudo: string) => {
    const pos = literais.push(decodificar(conteudo.replace(/<br\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ''))) - 1;
    const token = marca + pos + marca;
    return tag.toLowerCase() === 'pre' ? '\n' + token + '\n' : token;
  });
  return decodificar(prosa.replace(/<\/?(?:p|div|br|li|tr|h\d|section|article)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
    .replace(/\u0000(\d+)\u0000/g, (_, i) => literais[Number(i)]!);
}
export function artigo(html: string) {
  const autor = html.match(/<meta\b[^>]+>/gi)?.find(t => /^(?:article:)?author$/i.test(atributo(t, 'name') || atributo(t, 'property')));
  const principal = dentro(html, 'article') || dentro(html, 'main');
  return {
    titulo: textoHtml(dentro(html, 'title') || dentro(html, 'h1')),
    autor: autor ? atributo(autor, 'content') : textoHtml(/<a\b[^>]*\brel=["']author["'][^>]*>([\s\S]*?)<\/a>/i.exec(html)?.[1] ?? ''),
    texto: textoHtml(principal || dentro(html, 'body') || html),
    parcial: !principal && !/<\/body>/i.test(html),
  };
}

export function publicacoes(xml: string, base?: string) {
  const itens = [];
  for (const m of xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    const s = m[2]!;
    const campo = (tag: string) => textoHtml(dentro(s, tag));
    const tag = s.match(/<link\b[^>]*>/gi)?.find(t => atributo(t, 'href') && ['', 'alternate'].includes(atributo(t, 'rel')));
    const endereco = tag ? atributo(tag, 'href') : campo('link');
    const u = endereco && URL.parse(endereco, base);
    const link = u && u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
    const titulo = campo('title');
    const autor = campo('author|dc:creator');
    const data = campo('published|pubDate|updated');
    const texto = campo('content:encoded|content') || campo('description|summary');
    const id = campo('guid|id') || link || [titulo, data, autor].join(' ');
    if (id.trim() || texto) itens.push({ id, link, titulo, autor, data, texto });
  }
  return itens;
}
