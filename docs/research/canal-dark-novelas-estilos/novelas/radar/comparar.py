"""Compara as leituras de dados/AAAA-MM-DD.json. Uso: python3 comparar.py [pasta]"""
import glob, json, os, sys

sys.stdout.reconfigure(encoding='utf8')
# O id vale mais que o título: um canal pode repetir o título.
chave = lambda v: v[0] or (v[2], v[3])
pasta = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'dados')
arquivos = sorted(glob.glob(os.path.join(pasta, '*.json')))
if not arquivos:
    sys.exit('Nenhuma leitura em ' + pasta)
leituras = [json.load(open(a, encoding='utf8')) for a in arquivos]
atual = leituras[-1]
antes = {chave(v): v[4] for v in leituras[-2]['videos']} if len(leituras) > 1 else None

linhas = []
for v in atual['videos']:
    _id, lingua, canal, titulo, views, dias, _tipo, _obs = v
    inscritos = atual['canais'].get(canal)
    por_inscrito = views / inscritos if inscritos else None
    if antes is None:
        mudou = ''
    elif chave(v) in antes:
        ganho = views - antes[chave(v)]
        mudou = f'subiu {ganho}' if ganho > 0 else 'parou'
    else:
        mudou = 'novo'
    destaque = bool(por_inscrito and inscritos < 30000 and por_inscrito > 20)
    linhas.append((destaque, por_inscrito or 0, views / max(dias, 1), lingua, canal, titulo, mudou))

linhas.sort(key=lambda x: x[:3], reverse=True)
print(f"Leitura de {atual['visto']}: {len(linhas)} vídeos. * = canal pequeno com muitas views por inscrito.")
for destaque, por_inscrito, por_dia, lingua, canal, titulo, mudou in linhas:
    x = f'{por_inscrito:.0f} por inscrito' if por_inscrito else 'inscritos não lidos'
    print(f"{'*' if destaque else ' '} {lingua} | {canal} | {titulo} | {x} | {por_dia:.0f} por dia{' | ' + mudou if mudou else ''}")
