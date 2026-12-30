export const fonte = (lista, monitor) => lista.find(f => f.display_id === String(monitor.id));

export function atalho(teclas, abrir, ocupado) {
  let atual = '';
  return novo => {
    if (novo === atual) return atual;
    if (!teclas.register(novo, abrir)) { ocupado(novo); return atual; }
    if (atual) teclas.unregister(atual);
    return atual = novo;
  };
}

// O vídeo pode ter dimensões diferentes das pedidas. Arredonde cada borda uma única vez.
export function pixels(a, b, janela, foto) {
  const borda = (p, tamanho, total) => Math.round(Math.max(0, Math.min(p / tamanho, 1)) * total);
  const x = p => borda(p.x, janela.width, foto.width);
  const y = p => borda(p.y, janela.height, foto.height);
  const width = Math.abs(x(a) - x(b)), height = Math.abs(y(a) - y(b));
  if (!width || !height || (width === foto.width && height === foto.height)) return null;
  return { x: Math.min(x(a), x(b)), y: Math.min(y(a), y(b)), width, height };
}

export async function congelar(tela, video, stream) {
  try {
    video.srcObject = stream;
    await video.play();
    tela.width = video.videoWidth;
    tela.height = video.videoHeight;
    tela.getContext('2d').drawImage(video, 0, 0);
  } finally {
    for (const faixa of stream.getTracks()) faixa.stop();
    video.srcObject = null;
  }
}

export function recortar(tela, parte, { x, y, width, height }) {
  parte.width = width;
  parte.height = height;
  parte.getContext('2d').drawImage(tela, x, y, width, height, 0, 0, width, height);
  tela.width = tela.height = 0;
}
