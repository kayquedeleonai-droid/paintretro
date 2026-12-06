# PaintRetro

Painel de pintura 3D no navegador para texturas **handpaint / retrô**, no estilo AssaultCube.
Em vez de pintar PBR e fazer bake, você pinta direto a **textura final**: o que aparece na tela é o que vai pro jogo.

## O que faz

**Pintura**
- Importa OBJ, FBX, GLB/GLTF, **MD2 e MD3** (AssaultCube/Quake, opção Z para cima). Arraste o arquivo pra janela.
- Pinta direto no 3D e na vista UV 2D. Projeção **Tela** ou **Superfície** (o pincel deita na face e segue a angulação). Tamanho fixo no modelo opcional.
- **Wacom**: pressão (tamanho/fluxo/opacidade) com editor de curva, inclinação e rotação (Art Pen), ponta de borracha.
- 20+ pincéis em 1024px, pincéis de imagem com cor própria (tiro, rebite, parafuso, solda, rachadura, sangue, queimado) e alpha personalizado.
- **Pincel inteligente** (só quinas, cavidades, topo ou sombra), variação de cor por traço, pixel perfeito.
- Ferramentas: pincel, borracha, carimbo/decal **DragRect** (arrasta = tamanho + rotação), **texto projetado** com defeitos, clonar, desfocar, gradiente, balde (peça, ilha UV, face, material, seleção), **partículas com gravidade** (escorrido, chuva, respingo, poeira), conta-gotas, seleção/isolamento de peças, simetria.

**Camadas**
- Camadas de pintura, geradores, **ajustes** (matiz/sat, níveis, brilho/contraste, mapa de gradiente, tingir, posterizar, desfoque, nitidez, inverter), **pastas**, máscaras pintáveis, 14 modos de mesclagem, 16 bits opcional.
- **Geradores** (saída é cor): luz estilizada (cel-shading), reflexo HDR, metal estilizado, queimado/fogo com focos, tinta descascando, camuflagem, madeira, tecido, musgo, neve, desgaste de borda, quinas e cavidades, sujeira, ferrugem, poeira, arranhões, grunge, variação pintada, AO, gradiente.
- **Smart materials** prontos e salvos pelo usuário (.json).
- **Forja**: editor de nós de shapes procedurais (SDF) → relevo, cor e normal → carimbo ou pincel com relevo iluminado.

**Saída e projeto**
- **Estilo do jogo**: noise padrão, nitidez, cor, posterizar, dither, paleta, preset .json para padronizar todos os assets.
- Exporta PNG/JPG até 4K com padding; exportação em lote de vários projetos.
- **Salvamento**: automático no navegador (incremental), recuperação após travar, Ctrl+S no mesmo arquivo, 10 versões por projeto, proteção contra reset da placa de vídeo.
- Textura **tileável** (pincel e geradores sem emenda), comparação antes/depois, referências flutuantes, gravação em vídeo do processo, modo de visualização AC.

## Atalhos principais

| Ação | Atalho |
| --- | --- |
| Pincel / Borracha / Balde / Conta-gotas / Peças | B / E / G / I / Q |
| Carimbo / Clonar / Desfocar / Gradiente / Partículas / Texto | K / S / R / D / J / T |
| Forja | F2 |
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
