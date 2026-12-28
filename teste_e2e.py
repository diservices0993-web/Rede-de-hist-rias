"""Teste de ponta a ponta (Playwright). Correr: pip install playwright && playwright install chromium && python tests/teste_e2e.py"""
from playwright.sync_api import sync_playwright
import os, sys, tempfile, pathlib
RAIZ = pathlib.Path(__file__).resolve().parent.parent
URL = os.environ.get("REDE_URL") or (RAIZ / "index.html").as_uri()
erros, res = [], []
def ok(nome, cond, extra=""):
    res.append((nome, bool(cond))); print(("OK   " if cond else "FALHA"), nome, extra)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context(viewport={"width": 390, "height": 844})
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: erros.append("pageerror: " + str(e)))
    pg.on("console", lambda m: m.type == "error" and erros.append("console: " + m.text))
    pg.goto(URL); pg.wait_for_selector(".pub")

    ok("feed inicial com 12 publicações", pg.locator(".pub").count() == 12, pg.locator(".pub").count())
    ok("botão 'Entrar' visível (visitante)", pg.inner_text("#btnConta").strip() == "Entrar")
    nv = pg.locator("video").count(); ns = pg.locator(".selo").count()
    ok("4 vídeos, todos com selo 'Criado com IA'", nv == 4 and ns == 4, f"{nv} vídeos / {ns} selos")
    ok("selo diz 'Criado com IA'", all("Criado com IA" in t for t in pg.locator(".selo").all_inner_texts()))
    ok("ferramenta de IA indicada em cada vídeo", pg.locator(".ferramenta").count() == 4)

    # Reprodução automática ao ver o vídeo
    pg.locator("article:has(.selo)").first.scroll_into_view_if_needed(); pg.wait_for_timeout(1800)
    estado = pg.evaluate("(()=>{const v=document.querySelector('video');return [v.readyState, v.paused, v.currentTime, v.videoWidth]})()")
    ok("vídeo carrega e reproduz sozinho (mudo)", estado[0] >= 2 and not estado[1] and estado[2] > 0 and estado[3] == 360, estado)
    pg.evaluate("window.scrollTo(0,0)")

    # Visitante: ações exigem perfil
    pg.locator(".gosto").first.click(); pg.wait_for_selector("#dlgConta[open]")
    ok("dar gosto sem perfil abre o seletor de perfil", True)
    ok("perfis de demonstração listados", pg.locator("#listaPerfis button").count() == 6)
    pg.locator("#listaPerfis button", has_text="Sara Maré").click()
    pg.wait_for_selector("#dlgConta:not([open])", state="attached")
    ok("entrar como Sara", "Sara Maré" in pg.inner_text("#btnConta"))

    # Gostos
    art = pg.locator("article.pub").first
    antes = int(art.locator(".gosto span").nth(1).inner_text()); est0 = art.locator(".gosto").get_attribute("aria-pressed")
    art.locator(".gosto").click()
    depois = int(art.locator(".gosto span").nth(1).inner_text())
    ok("gosto altera contagem e estado", (depois == antes + 1 and est0 == "false") or (depois == antes - 1 and est0 == "true"), f"{antes}->{depois}")
    art.locator(".gosto").click()
    ok("segundo clique desfaz o gosto", int(art.locator(".gosto span").nth(1).inner_text()) == antes)
    id_primeiro = art.get_attribute("data-id"); estado_final = art.locator(".gosto").get_attribute("aria-pressed")

    # Comentários
    art.locator("button[aria-label=Comentários]").click()
    n0 = art.locator(".coments li").count()
    art.locator(".coments input").fill("Teste de comentário <b>negrito</b>"); art.locator(".coments input").press("Enter")
    ok("comentário adicionado", art.locator(".coments li").count() == n0 + 1)
    ok("HTML no comentário aparece como texto (sem injeção)", art.locator(".coments b").count() == 0 and "<b>negrito</b>" in art.locator(".coments").inner_text())
    ok("contador de comentários atualizado", int(art.locator("button[aria-label=Comentários] span").nth(1).inner_text()) == n0 + 1)

    # Persistência após recarregar
    pg.reload(); pg.wait_for_selector(".pub")
    ok("perfil mantém-se após recarregar", "Sara Maré" in pg.inner_text("#btnConta"))
    a2 = pg.locator(f"article[data-id='{id_primeiro}']")
    ok("gosto persiste após recarregar", a2.locator(".gosto").get_attribute("aria-pressed") == estado_final and int(a2.locator(".gosto span").nth(1).inner_text()) == antes)
    a2.locator("button[aria-label=Comentários]").click()
    ok("comentário persiste após recarregar", "Teste de comentário" in a2.locator(".coments").inner_text())
    # apagar o próprio comentário (é da Sara)
    a2.locator(".coments .apagar").last.click()
    ok("apagar o próprio comentário", "Teste de comentário" not in a2.locator(".coments").inner_text())

    # Filtros
    def filtrar(nome): pg.locator(".filtros button", has_text=nome).click(); pg.wait_for_timeout(100); return pg.locator(".pub").count()
    ok("filtro Contos = 4", filtrar("Contos") == 4)
    ok("filtro Curtas = 4", filtrar("Curtas") == 4)
    ok("filtro Posts = 4", filtrar("Posts") == 4)
    n_seg = filtrar("A seguir")
    ok("filtro 'A seguir' (quem a Sara segue + os dela) = 7", n_seg == 7, n_seg)
    filtrar("Tudo")

    # Perfis e seguir
    pg.goto(URL + "#/perfil/tomas_curtas"); pg.wait_for_selector(".perfil")
    ok("página de perfil com nome", "Tomás Pixel" in pg.inner_text(".perfil"))
    ok("perfil só mostra publicações do autor (2 curtas)", pg.locator(".pub").count() == 2 and pg.locator(".pub .pilula.t-curta").count() == 2)
    seg0 = int(pg.locator(".nums div").nth(1).locator("b").inner_text())
    pg.locator("button.seg").click()
    seg1 = int(pg.locator(".nums div").nth(1).locator("b").inner_text())
    ok("seguir aumenta seguidores", seg1 == seg0 + 1 and pg.locator("button.seg").inner_text() == "A seguir", f"{seg0}->{seg1}")
    pg.locator("button.seg").click()
    ok("deixar de seguir repõe", int(pg.locator(".nums div").nth(1).locator("b").inner_text()) == seg0)
    pg.goto(URL + "#/perfil/nao_existe"); pg.wait_for_selector(".vazio")
    ok("perfil inexistente mostra mensagem", "não existe" in pg.inner_text("#app"))
    pg.goto(URL + "#/"); pg.wait_for_selector(".pub")

    # Publicar: validações e post/conto
    pg.click("#btnPublicar"); pg.wait_for_selector("#dlgPublicar[open]")
    pg.locator("#formPublicar button[type=submit]").click()
    ok("publicar sem texto é bloqueado (validação do formulário)", pg.locator("#dlgPublicar[open]").count() == 1)
    pg.fill("[name=texto]", "Primeiro post de teste. <img src=x onerror=window.__xss=1>")
    pg.click("#btnEnviar"); pg.wait_for_selector("#dlgPublicar:not([open])", state="attached")
    ok("post publicado no topo do feed", "Primeiro post de teste" in pg.locator(".pub").first.inner_text())
    ok("HTML no post aparece como texto (sem injeção)", pg.locator(".pub img").count() == 0 and pg.evaluate("window.__xss") is None)

    pg.click("#btnPublicar"); pg.check("input[value=conto]")
    ok("campo título aparece para contos", pg.locator("#campoTitulo").is_visible())
    pg.fill("[name=titulo]", "Conto novo"); pg.fill("[name=texto]", ("Era uma vez uma frase muito longa. " * 14))
    pg.click("#btnEnviar"); pg.wait_for_selector("#dlgPublicar:not([open])", state="attached")
    primeiro = pg.locator(".pub").first
    ok("conto publicado com título e botão 'Ler mais'", "Conto novo" in primeiro.inner_text() and primeiro.locator("text=Ler mais").count() == 1)
    primeiro.locator("text=Ler mais").click()
    ok("'Ler mais' expande o conto", "clamp" not in (primeiro.locator(".texto").get_attribute("class") or "") and primeiro.locator("text=Ler menos").count() == 1)

    # Publicar vídeo: regras de IA
    clip = str(RAIZ / "videos" / "tunel-neon.webm")
    pg.click("#btnPublicar"); pg.check("input[value=curta]")
    ok("campos de vídeo/IA aparecem para curtas", pg.locator("#camposCurta").is_visible())
    pg.fill("[name=titulo]", "Minha curta"); pg.set_input_files("[name=video]", clip); pg.fill("[name=ferramenta]", "Veo")
    pg.click("#btnEnviar")
    ok("curta sem confirmar 'criado com IA' é bloqueada", pg.locator("#dlgPublicar[open]").count() == 1)
    pg.check("[name=confirmaIA]")
    # ficheiro grande demais
    grande = os.path.join(tempfile.mkdtemp(), "grande.mp4")
    with open(grande, "wb") as f: f.truncate(16 * 1024 * 1024)
    pg.set_input_files("[name=video]", grande); pg.click("#btnEnviar")
    ok("vídeo com mais de 15 MB é recusado", "15 MB" in pg.inner_text("#erroPublicar"), pg.inner_text("#erroPublicar"))
    pg.set_input_files("[name=video]", clip); pg.click("#btnEnviar"); pg.wait_for_selector("#dlgPublicar:not([open])", state="attached")
    nova = pg.locator(".pub").first
    ok("curta publicada com selo 'Criado com IA' e ferramenta", "Criado com IA" in nova.inner_text() and "Veo" in nova.inner_text())
    nova.locator("video").scroll_into_view_if_needed(); pg.wait_for_timeout(1800)
    est = pg.evaluate("(()=>{const v=document.querySelector('article.pub video');return [v.readyState, v.paused, v.currentTime]})()")
    ok("vídeo enviado reproduz", est[0] >= 2 and est[2] > 0, est)

    pg.reload(); pg.wait_for_selector(".pub"); pg.wait_for_timeout(500)
    ok("vídeo enviado persiste após recarregar (IndexedDB)", "Minha curta" in pg.locator(".pub").first.inner_text()
       and pg.evaluate("document.querySelector('article.pub video').src.startsWith('blob:')"))

    # Apagar (dois cliques)
    n = pg.locator(".pub").count()
    ap = pg.locator(".pub").first.locator(".apagar"); ap.click()
    ok("apagar pede confirmação", ap.inner_text() == "Apagar?" and pg.locator(".pub").count() == n)
    ap.click(); pg.wait_for_timeout(200)
    ok("segundo clique apaga a publicação", pg.locator(".pub").count() == n - 1)
    ok("não há botão de apagar em publicações de outros", pg.locator(".pub:not(:has(.apagar))").count() >= 1 and
       pg.locator(".pub", has_text="Aurora Silenciosa").locator(".apagar").count() == 0 and pg.locator(".pub", has_text="Mares de Vidro").locator(".apagar").count() == 1)

    # Criar perfil
    pg.click("#btnConta"); pg.fill("#formPerfil [name=username]", "sara_mare"); pg.fill("#formPerfil [name=nome]", "Outra")
    pg.click("#formPerfil button[type=submit]")
    ok("nome de utilizador duplicado é recusado", "já existe" in pg.inner_text("#erroPerfil"))
    pg.fill("#formPerfil [name=username]", "diana_teste"); pg.fill("#formPerfil [name=nome]", "Diana Teste"); pg.fill("#formPerfil [name=bio]", "Perfil de teste")
    pg.locator("#escolhaAvatar label").nth(3).click()
    pg.click("#formPerfil button[type=submit]"); pg.wait_for_selector("#dlgConta:not([open])", state="attached")
    ok("perfil novo criado e ativo", "Diana Teste" in pg.inner_text("#btnConta"))
    pg.goto(URL + "#/perfil/diana_teste"); pg.wait_for_selector(".perfil")
    ok("perfil novo mostra avatar escolhido e bio", "🌿" in pg.inner_text(".perfil") and "Perfil de teste" in pg.inner_text(".perfil"))
    pg.goto(URL + "#/"); pg.wait_for_selector(".pub")

    # Regras SQL na própria base de dados
    def tenta(sql):
        return pg.evaluate("(s)=>{try{db.run(s);return 'ok'}catch(e){return 'erro'}}", sql)
    ok("SQL: curta sem IA é rejeitada", tenta("INSERT INTO publicacoes (autor_id,tipo,titulo,video_src,ia,ia_ferramenta) VALUES (1,'curta','x','v',0,'y')") == "erro")
    ok("SQL: curta sem ferramenta de IA é rejeitada", tenta("INSERT INTO publicacoes (autor_id,tipo,titulo,video_src,ia,ia_ferramenta) VALUES (1,'curta','x','v',1,'')") == "erro")
    ok("SQL: curta sem vídeo é rejeitada", tenta("INSERT INTO publicacoes (autor_id,tipo,titulo,ia,ia_ferramenta) VALUES (1,'curta','x',1,'y')") == "erro")
    ok("SQL: conto sem título é rejeitado", tenta("INSERT INTO publicacoes (autor_id,tipo,texto) VALUES (1,'conto','texto')") == "erro")
    ok("SQL: seguir-se a si próprio é rejeitado", tenta("INSERT INTO seguidores VALUES (1,1)") == "erro")
    ok("SQL: gosto duplicado é rejeitado", tenta("INSERT INTO gostos (utilizador_id,publicacao_id) VALUES (1,1)") == "erro")
    ok("SQL: autor inexistente é rejeitado (chaves estrangeiras ativas)", tenta("INSERT INTO publicacoes (autor_id,tipo,texto) VALUES (999,'post','x')") == "erro")
    ok("SQL: chaves estrangeiras continuam ativas depois de guardar", pg.evaluate("(()=>{guardarBD();return db.exec('PRAGMA foreign_keys')[0].values[0][0]})()") == 1)
    pg.evaluate("db.run('DELETE FROM utilizadores WHERE username=\\'bruno_ficcao\\'')")
    ok("SQL: apagar utilizador apaga em cascata as suas publicações/gostos/comentários",
       pg.evaluate("db.exec(\"SELECT count(*) FROM publicacoes WHERE autor_id=6\")[0].values[0][0]") == 0 and
       pg.evaluate("db.exec(\"SELECT count(*) FROM gostos WHERE utilizador_id=6\")[0].values[0][0]") == 0)

    # Repor demonstração
    pg.click("#btnReiniciar"); pg.wait_for_selector(".pub"); pg.wait_for_timeout(300)
    ok("repor dados de demonstração", pg.locator(".pub").count() == 12 and pg.inner_text("#btnConta").strip() == "Entrar")

    # Layout
    ok("sem scroll horizontal em 390px", not pg.evaluate("document.documentElement.scrollWidth > innerWidth"))
    pg.set_viewport_size({"width": 1200, "height": 900}); pg.wait_for_timeout(200)
    ok("sem scroll horizontal em 1200px", not pg.evaluate("document.documentElement.scrollWidth > innerWidth"))
    b.close()

print("\nerros de consola/página:", erros)
falhas = [n for n, c in res if not c]
print(f"\n{len(res) - len(falhas)}/{len(res)} verificações passaram", "| FALHAS:" if falhas else "", falhas)
