# PaintRetro

Painel de pintura 3D no navegador para texturas **handpaint / retrô**, no estilo AssaultCube.
Em vez de pintar PBR e fazer bake, você pinta direto a **textura final**: o que aparece na tela é o que vai pro jogo.

## O que já faz (v0.1)

- **Importa** OBJ, FBX, GLB/GLTF (com UV). Arraste o arquivo pra janela.
- **Pinta direto no 3D** (projeção da tela, atravessa costuras de UV sem emenda) e também na **vista UV 2D**.
- **Pressão da caneta (Wacom)**: tamanho, fluxo e opacidade, tamanho mínimo, curva de pressão. A ponta de borracha apaga.
- **15 pincéis**: redondo, chato handpaint, folha, cerdas, giz, pincel seco, pixel, respingo, grunge, lascas, arranhão etc.
  Variação de ângulo, tamanho, fluxo, espalhar, grão, estabilizador e alpha personalizado (PNG).
- **Camadas** com 14 modos de mesclagem, opacidade, máscaras (pintáveis), duplicar, reordenar, importar imagem.
- **Geradores** (como no Painter, mas a saída é cor): Luz pintada, Metal estilizado, Desgaste de borda,
  Quinas e cavidades, Sujeira, Ferrugem, Poeira, Arranhões, Grunge, Variação pintada, AO, Gradiente, Cor sólida.
  Usam AO e mapa de quinas calculados automaticamente e ruído 3D (sem costura).
- **Peças**: detecta partes conectadas da malha. Selecionar, isolar, esconder e limitar a pintura às peças selecionadas.
- **Simetria X**, balde por peça, conta-gotas, linha reta (Shift+clique).
- **Saída retrô**: resolução final (128 → 4K), redução pixel/suave, posterizar, dithering Bayer e paleta limitada,
  tudo com prévia ao vivo no modelo. Padding automático nas ilhas de UV.
- **Exporta** PNG/JPG até 4096×4096. **Salva o projeto** (`.paintretro`) com modelo, camadas e máscaras.
- Desfazer/refazer.

## Atalhos principais

| Ação | Atalho |
| --- | --- |
| Pincel / Borracha / Balde / Conta-gotas / Peças | B / E / G / I / Q |
| Tamanho / Dureza | `[` `]` / Shift+`[` `]` (ou Ctrl+arrastar) |
| Girar câmera | Alt+arrastar, botão direito ou Espaço+arrastar |
| Mover / Zoom | Botão do meio / Roda |
| Girar a luz da visualização | Shift+botão direito |
| Simetria / Trocar cores | M / X |
| 3D / Split / UV | 1 / 2 / 3 |
| Esconder / Isolar / Mostrar peças | H / Shift+H / Alt+H |
| Desfazer / Refazer | Ctrl+Z / Ctrl+Shift+Z |
| Salvar / Exportar | Ctrl+S / Ctrl+E |

## Rodar localmente

```bash
npm install
npm run dev
```

## Deploy no Cloudflare Pages

1. Cloudflare → Workers & Pages → Create → Pages → conectar este repositório.
2. Framework preset: **Vite** (ou nenhum).
3. Build command: `npm run build`
4. Build output directory: `dist`
5. Node: o repositório tem `.nvmrc` (22). Se precisar, adicione a variável `NODE_VERSION=22`.
6. Depois, em **Custom domains**, adicione o subdomínio.

## Dicas para Wacom

- No Windows, deixe o **Windows Ink** ligado nas propriedades da Wacom (o navegador lê a pressão por ele).
- Use Chrome ou Edge atualizados.
