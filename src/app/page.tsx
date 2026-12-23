import Link from "next/link";
import { getSessionUser } from "@/lib/auth/session";

const FEATURES = [
  { icon: "🗺️", title: "Mapas 2D completos", text: "Paredes, portas, janelas, iluminação, neblina de guerra e visão individual por token." },
  { icon: "🎲", title: "Dados honestos", text: "d4 a d100 rolados no servidor com criptografia, animação de rolagem e histórico público ou secreto." },
  { icon: "🧙", title: "Fichas livres", text: "Construtor de fichas: crie campos, barras, listas e imagens para qualquer sistema — sem regras impostas." },
  { icon: "⚔️", title: "Combate e iniciativa", text: "Turnos, rodadas, condições temporárias, HP sincronizado com o token e painel de encontros." },
  { icon: "🎭", title: "Ferramentas do mestre", text: "Missões, pistas, documentos, eventos programados, encontros e backups versionados." },
  { icon: "🌐", title: "Multiplayer real", text: "Até 20 jogadores + mestre por mesa, com eventos persistentes e reconexão sem perda de estado." },
  { icon: "🧟", title: "IA de NPCs e hordas", text: "Comportamentos de patrulha, escuta, investigação e perseguição — controláveis pelo mestre a qualquer momento." },
  { icon: "🧭", title: "Exploração 3D opcional", text: "Modo em primeira pessoa gerado a partir das paredes do mapa, compartilhando o mesmo estado lógico." },
  { icon: "🔊", title: "Áudio espacial", text: "Música, ambiências e efeitos posicionados na cena, com Web Audio e voz por WebRTC." },
];

export default async function LandingPage() {
  const user = await getSessionUser();
  return (
    <main id="conteudo" className="min-h-screen">
      <header className="border-b border-[color:var(--color-border)] bg-[color:var(--color-leather)] text-[color:var(--color-parchment)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-night)] text-lg">⚔</span>
            <div>
              <p className="font-display text-lg leading-none tracking-wide">LUDATOM</p>
              <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--color-gold-soft)]">virtual tabletop</p>
            </div>
          </div>
          <nav className="flex items-center gap-2 text-sm">
            <Link className="btn btn-ghost text-[color:var(--color-parchment)]" href="/docs">
              Documentação
            </Link>
            {user ? (
              <Link className="btn btn-primary" href="/app">
                Abrir minha mesa
              </Link>
            ) : (
              <>
                <Link className="btn btn-ghost text-[color:var(--color-parchment)]" href="/auth/entrar">
                  Entrar
                </Link>
                <Link className="btn btn-primary" href="/auth/criar-conta">
                  Criar conta grátis
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden border-b border-[color:var(--color-border)]">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-35"
          style={{ backgroundImage: "url('/images/hero.jpg')" }}
          aria-hidden
        />
        <div className="relative mx-auto grid max-w-6xl gap-8 px-4 py-16 md:grid-cols-[1.15fr_0.85fr] md:py-24">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-[color:var(--color-gold)] bg-[color:var(--color-panel)]/80 px-3 py-1 text-xs uppercase tracking-[0.2em]">
              Gratuito · sem assinaturas · código aberto
            </p>
            <h1 className="font-display text-4xl leading-tight md:text-6xl">
              Sua mesa, suas regras,
              <span className="text-[color:var(--color-gold)]"> seu universo.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base text-[color:var(--color-ink-soft)] md:text-lg">
              O LUDATOM é um VTT universal: funciona com qualquer sistema de RPG, de fantasia medieval a apocalipse zumbi.
              Mapas táticos, dados honestos, fichas personalizáveis, combate e multiplayer em tempo real — sem mensalidade e
              sem recursos bloqueados.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link className="btn btn-primary px-5 py-2.5 text-base" href={user ? "/app" : "/auth/criar-conta"}>
                {user ? "Ir para o painel" : "Começar minha campanha"}
              </Link>
              <Link className="btn px-5 py-2.5 text-base" href="/app/biblioteca">
                Explorar a biblioteca
              </Link>
            </div>
            <dl className="mt-8 grid max-w-lg grid-cols-3 gap-4 text-center">
              <div className="panel px-2 py-3">
                <dt className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Jogadores</dt>
                <dd className="font-display text-2xl">20 + mestre</dd>
              </div>
              <div className="panel px-2 py-3">
                <dt className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Dados</dt>
                <dd className="font-display text-2xl">d4 → d100</dd>
              </div>
              <div className="panel px-2 py-3">
                <dt className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Custo</dt>
                <dd className="font-display text-2xl">R$ 0</dd>
              </div>
            </dl>
          </div>
          <div className="panel self-center p-5">
            <h2 className="panel-title mb-3">Primeiro universo de referência</h2>
            <p className="text-sm text-[color:var(--color-ink-soft)]">
              <strong className="text-[color:var(--color-ink)]">Últimos Dias</strong> — sobrevivência e apocalipse zumbi — vem
              com ficha pronta: fome, sede, sono, infecções, sanidade e munição. Mas o LUDATOM não impõe regras: cada mestre
              usa o sistema que quiser.
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              {["Ficha de Últimos Dias inclusa", "Fichas para fantasia, horror, cyberpunk e investigação", "Construtor de fichas próprio"].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span aria-hidden className="text-[color:var(--color-gold)]">◆</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-[color:var(--color-ink-soft)]">
              Hospedagem e serviços externos podem gerar custos para quem administra a instância. Veja{" "}
              <Link className="underline" href="/docs">
                docs/CUSTOS.md
              </Link>
              . O uso da plataforma é livre.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="font-display text-3xl">Tudo o que uma mesa precisa</h2>
        <p className="mt-2 max-w-2xl text-sm text-[color:var(--color-ink-soft)]">
          Cada módulo abaixo tem implementação real, com persistência em PostgreSQL e autorização no servidor.
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <article key={feature.title} className="panel p-5">
              <span className="text-2xl" aria-hidden>
                {feature.icon}
              </span>
              <h3 className="font-display mt-2 text-lg">{feature.title}</h3>
              <p className="mt-1 text-sm text-[color:var(--color-ink-soft)]">{feature.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-t border-[color:var(--color-border)] bg-[color:var(--color-parchment-soft)]">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <h2 className="font-display text-2xl">O que é real hoje — sem promessas vazias</h2>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="panel p-5 text-sm">
              <h3 className="panel-title mb-2">Implementado e testável</h3>
              <ul className="space-y-1 text-[color:var(--color-ink-soft)]">
                <li>· Contas, sessões, 2FA (TOTP), convites e papéis</li>
                <li>· Campanhas, salas, 20 jogadores, lista de espera</li>
                <li>· Mapas 2D com paredes, portas, luz, neblina e visão</li>
                <li>· Tokens, dados, fichas, inventário, combate e chat</li>
                <li>· Sincronização por SSE com log de eventos durável</li>
                <li>· Backups, exportação/importação e restauração</li>
                <li>· Biblioteca, publicação, denúncias e moderação</li>
                <li>· Painel administrativo com auditoria</li>
              </ul>
            </div>
            <div className="panel p-5 text-sm">
              <h3 className="panel-title mb-2">Depende de configuração externa</h3>
              <ul className="space-y-1 text-[color:var(--color-ink-soft)]">
                <li>· Login Google/Discord: exige CLIENT_ID/SECRET e HTTPS</li>
                <li>· Envio de e-mails: exige RESEND_API_KEY e remetente</li>
                <li>· Voz por WebRTC: exige permissão de microfone e, em redes restritas, TURN</li>
                <li>· Geração de imagens por IA: exige OPENAI_API_KEY</li>
                <li>· Sincronização Obsidian: exige instalar o plugin e gerar um token</li>
                <li>· Aplicativo desktop: empacotamento Electron incluído em desktop/</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-[color:var(--color-border)] py-8 text-center text-xs text-[color:var(--color-ink-soft)]">
        LUDATOM — plataforma livre para RPG de mesa. Documentação em <code>docs/</code> no repositório.
      </footer>
    </main>
  );
}
