// Documento da casa em PDF (pelo Edge ou Chrome do computador) e em Word (.docx), sem mandar o texto para fora.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { htmlToPdf, markdownToHtml } from '../lowticket/pdf.ts';
import { acharNavegador } from './navegador.ts';
import { escreverZip } from './zip.ts';

export async function docEmPdf(titulo: string, md: string, navegador: string | null = acharNavegador()): Promise<Buffer> {
  const pasta = await mkdtemp(path.join(tmpdir(), 'night-doc-'));
  try {
    await writeFile(path.join(pasta, 'doc.html'), markdownToHtml(md, { titulo }));
    await htmlToPdf(path.join(pasta, 'doc.html'), path.join(pasta, 'doc.pdf'), undefined, navegador);
    return await readFile(path.join(pasta, 'doc.pdf'));
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

const x = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Negrito, itálico, código e link de uma linha. */
function trechos(l: string): string {
  const run = (t: string, p = '') => (t ? `<w:r>${p ? `<w:rPr>${p}</w:rPr>` : ''}<w:t xml:space="preserve">${x(t)}</w:t></w:r>` : '');
  let out = '';
  let i = 0;
  for (const m of l.matchAll(/\*\*(.+?)\*\*|`([^`]+)`|\*([^*\s][^*]*)\*|\[([^\]]+)\]\((https?:[^)\s]+)\)/g)) {
    out += run(l.slice(i, m.index));
    out += m[1] !== undefined ? run(m[1], '<w:b/>') : m[2] !== undefined ? run(m[2], '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>') : m[3] !== undefined ? run(m[3], '<w:i/>') : run(`${m[4]} (${m[5]})`);
    i = m.index + m[0].length;
  }
  return out + run(l.slice(i));
}

export function docEmWord(titulo: string, md: string): Buffer {
  const p = (conteudo: string, estilo = '', extra = '') => `<w:p><w:pPr>${estilo ? `<w:pStyle w:val="${estilo}"/>` : ''}${extra}</w:pPr>${conteudo}</w:p>`;
  const corpo: string[] = [];
  const linhas = md.replace(/\r\n?/g, '\n').split('\n');
  if (!/^#\s/.test(linhas.find((l) => l.trim()) ?? '')) corpo.push(p(trechos(titulo), 'Heading1'));
  let codigo = false;
  let numeros = 0;
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i]!;
    if (/^```/.test(l)) { codigo = !codigo; continue; }
    if (codigo) { corpo.push(p(`<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${x(l)}</w:t></w:r>`)); continue; }
    if (!l.trim()) { numeros = 0; continue; }
    const h = /^(#{1,3})#*\s+(.*)$/.exec(l);
    if (h) { corpo.push(p(trechos(h[2]!), `Heading${h[1]!.length}`)); continue; }
    if (/^\|.*\|\s*$/.test(l)) {
      const tabela: string[][] = [];
      for (; i < linhas.length && /^\|.*\|\s*$/.test(linhas[i]!); i++) if (!/^\|[\s:|-]+\|\s*$/.test(linhas[i]!)) tabela.push(linhas[i]!.trim().slice(1, -1).split('|').map((c) => c.trim()));
      i--;
      const n = Math.max(...tabela.map((t) => t.length));
      const borda = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:color="BBBBBB"/>`).join('');
      corpo.push(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borda}</w:tblBorders></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(n)}</w:tblGrid>${tabela.map((t) => `<w:tr>${Array.from({ length: n }, (_, c) => `<w:tc>${p(trechos(t[c] ?? ''))}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>${p('')}`);
      continue;
    }
    const li = /^(\s*)(?:[-*]|(\d+)[.)])\s+(.*)$/.exec(l);
    if (li) { const marca = li[2] ? `${++numeros}. ` : '• '; corpo.push(p(trechos(marca + li[3]!), '', `<w:ind w:left="${360 + li[1]!.length * 180}" w:hanging="260"/>`)); continue; }
    corpo.push(p(trechos(l.replace(/^>\s?/, ''))));
  }
  const estilo = (id: string, nome: string, tam: number, antes: number) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${nome}"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="${antes}" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="${tam}"/></w:rPr></w:style>`;
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const arq = (nome: string, t: string) => ({ nome, dados: Buffer.from(cab + t) });
  return escreverZip([
    arq('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
    arq('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    arq('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    arq('word/styles.xml', `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${estilo('Heading1', 'heading 1', 36, 240)}${estilo('Heading2', 'heading 2', 28, 200)}${estilo('Heading3', 'heading 3', 24, 160)}</w:styles>`),
    arq('word/document.xml', `<w:document ${W}><w:body>${corpo.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  ]);
}
