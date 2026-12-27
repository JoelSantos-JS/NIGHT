import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const pastaBots = mkdtempSync(join(tmpdir(), 'night-fichas-'));
const vozes = { campanha: 'sol', chefe: 'arbor', design: 'juniper', 'dr-night': 'cove', marketing: 'maple', olheiro: 'spruce', produto: 'vale', radar: 'hanul', revisor: 'ember', trafego: 'marin', video: 'breeze' };
const campos: Record<string, string> = {
  chefe: 'autonomia: investigar\nweb: sim',
  design: 'skills: [frontend-design, ui-ux-pro-max, verificar-design]',
  marketing: 'skills: [copywriting, cro, ad-creative, verificar-marketing]\nweb: sim',
};
for (const [nome, voz] of Object.entries(vozes)) {
  mkdirSync(join(pastaBots, nome));
  writeFileSync(join(pastaBots, nome, 'BOT.md'), `---
nome: ${nome}
titulo: Bot ${nome}
motor: claude
voz: ${voz}
${campos[nome] ?? ''}
---
# Papel
${nome === 'design' ? 'Você faz a página de vendas.' : 'Você é o ' + nome}
# Personalidade
Fale com calma.
# Entradas
Pedido.
# Saída
Entrega.
# Pronto quando
Conferido.
# Nunca
Gastar.
`);
}
