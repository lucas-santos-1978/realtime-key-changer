# Realtime Key Changer

Extensão de Chrome/Edge para tirar música no YouTube:

- **Mudança de tom em tempo real** (±12 semitons, com ajuste fino em cents), sem alterar a velocidade e sem baixar o vídeo.
- **Loop A-B** para repetir um trecho.
- **Acordes na tela** (experimental): detecta acordes maiores e menores do áudio que está tocando.

## Instalação

1. Abra `chrome://extensions` (ou `edge://extensions`).
2. Ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha esta pasta.
4. Abra ou recarregue um vídeo do YouTube e clique no ícone da extensão.

## Atalhos do loop (na página do vídeo)

| Tecla | Ação |
| ----- | ---- |
| `[` | Marca o início do trecho |
| `]` | Marca o fim e começa a repetir |
| `\` | Liga/desliga o loop |

## Arquivos

- `shifter.js` — pitch shifter (WSOLA + reamostragem), roda em AudioWorklet.
- `chords.js` — cromagrama e comparação com tríades maiores/menores.
- `content.js` — liga o áudio do vídeo ao shifter e ao detector de acordes.
- `loop.js` — loop A-B e atalhos.
- `popup.html` / `popup.js` — interface da extensão.
