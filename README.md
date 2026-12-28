# 📖 Histórias — rede de contos e vídeos curtos

Rede social ao estilo Instagram para **contos, curtas e posts**, com perfis, gostos, comentários e seguidores. Os vídeos são **criados com IA e identificados como tal**. Funciona só no browser: a base de dados SQL corre dentro da própria página.

| Feed | Curta com selo de IA | Conto e comentários | Perfil | Publicar |
|---|---|---|---|---|
| ![Feed](imagens/feed.png) | ![Curta](imagens/curta-ia.png) | ![Conto](imagens/conto-comentarios.png) | ![Perfil](imagens/perfil.png) | ![Publicar](imagens/publicar-curta.png) |

> Todos os perfis, contos e posts de demonstração são fictícios.

## Funcionalidades
- **Feed** com filtros: tudo, a seguir, contos, curtas e posts
- **Três tipos de publicação:** posts curtos, contos (com "Ler mais") e curtas em vídeo
- **Vídeos identificados como IA:** selo "Criado com IA" sobre cada vídeo e indicação da ferramenta usada
- **Perfis** com avatar, bio, contagens e botão de seguir
- **Gostos** e **comentários** (apagar os teus), e apagar as tuas publicações
- **Publicar vídeos** a partir do teu computador (até 15 MB), guardados no browser
- Reprodução automática (sem som) quando o vídeo está visível
- Modo claro e escuro, layout para telemóvel e computador, navegação por teclado

## Como a regra "vídeo = IA" é garantida
- No **formulário**, publicar uma curta exige indicar a ferramenta de IA e confirmar que o vídeo foi criado com IA.
- Na **base de dados**, um `CHECK` impede guardar uma curta sem vídeo, sem `ia = 1` ou sem ferramenta indicada, mesmo que a interface fosse contornada:
  ```sql
  CHECK (tipo <> 'curta' OR (video_src IS NOT NULL AND ia = 1
         AND ia_ferramenta IS NOT NULL AND length(trim(ia_ferramenta)) > 0))
  ```

## Sobre os vídeos de demonstração
Os 4 clipes incluídos (`videos/`) são animações abstratas geradas por **código escrito por uma IA**; não foram produzidos por um modelo de geração de vídeo. Por isso a ferramenta indicada é "Animação gerada por código escrito com IA". Para publicares vídeos de um modelo de IA a sério (Sora, Veo, Runway…), usa o botão **＋ Publicar → Curta**.

## Tecnologias
- **HTML, CSS e JavaScript** puros, sem frameworks nem passo de compilação
- **SQL (SQLite)** através do [sql.js](https://github.com/sql-js/sql.js) (SQLite compilado para WebAssembly, licença MIT), incluído em `lib/`
- A base de dados é guardada no `localStorage`; os vídeos enviados, no `IndexedDB`

## Modelo de dados (`js/db.js`)
```
utilizadores ──< publicacoes ──< gostos >── utilizadores
      │               └────────< comentarios >── utilizadores
      └──< seguidores (seguidor_id, seguido_id) >── utilizadores
```
5 tabelas, chaves estrangeiras com `ON DELETE CASCADE`, chaves primárias compostas, `CHECK`s de validação, índices e consultas com subconsultas (contagem de gostos e comentários, "a seguir").

## Como correr
Abre o ficheiro `index.html` no browser (duplo clique). Não precisa de servidor, instalação nem internet.

Se preferires um servidor local: `python -m http.server` e abre http://localhost:8000.

## Testes
`tests/teste_e2e.py` abre a aplicação num browser real (Playwright) e verifica 57 pontos: feed, vídeos e selos de IA, reprodução, gostos, comentários, filtros, perfis, seguir, publicar post/conto/curta, limite de tamanho, proteção contra HTML injetado, persistência após recarregar, regras da base de dados e cascata de apagamentos.
```bash
pip install playwright && playwright install chromium
python tests/teste_e2e.py
```

## Limitações (de propósito, por ser um projeto sem servidor)
- **Não há autenticação real:** escolhes um perfil, sem palavra-passe. Um sistema a sério precisaria de servidor.
- Os dados ficam **só no browser** onde os criaste; outras pessoas não os veem.
- O `localStorage` tem cerca de 5 MB, o que chega para muitas publicações de texto. Os vídeos ficam à parte, no `IndexedDB`.
- Há botão **Repor dados de demonstração** no fim da página.

## Possíveis melhorias
- Servidor e base de dados partilhada, com login a sério
- Notificações, mensagens e pesquisa
- Moderação e denúncias
