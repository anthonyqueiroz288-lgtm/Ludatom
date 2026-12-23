import Link from "next/link";

const SECTIONS = [
  { icon: "🧱", title: "Arquitetura", body: "Next.js (App Router) + PostgreSQL via Drizzle ORM. Sem WebSocket proprietário: a sincronização usa Server-Sent Events sobre um log de eventos durável (tabela room_events), com reconexão por cursor. O transporte é isolado em src/lib/realtime.ts." },
  { icon: "🔐", title: "Segurança", body: "Senhas com scrypt, sessões opacas com hash SHA-256 no banco, cookies httpOnly/sameSite, 2FA TOTP, rate limiting por rota, validação Zod em toda entrada, autorização replicada no servidor, auditoria em audit_logs e uploads com verificação de assinatura binária." },
  { icon: "🎲", title: "Dados e regras", body: "A aleatoriedade vem do servidor (crypto.randomInt). A animação do cliente só representa o resultado. Fórmulas suportam d4–d100, múltiplos termos, modificadores, kh/kl (vantagem/desvantagem) e limite de termos." },
  { icon: "🗺️", title: "Mapas 2D", body: "Grade quadrada ou hexagonal, camadas, paredes/portas/portas secretas/janelas, luzes com oclusão, neblina de guerra manual ou automática, visão individual por token e ferramentas de desenho no editor." },
  { icon: "🧭", title: "3D opcional", body: "O explorador em primeira pessoa (three.js) é gerado a partir das paredes e do piso do mapa tático, usando as mesmas coordenadas dos tokens. É um complemento: a mesa continua jogável sem ele." },
  { icon: "🔊", title: "Áudio e voz", body: "Ambiências e efeitos são sintetizados com Web Audio (sem arquivos externos), com panning espacial baseado nas posições da cena. A voz usa WebRTC em malha com sinalização pelos eventos da sala; NATs restritivos podem exigir servidor TURN." },
  { icon: "💾", title: "Persistência e backups", body: "Autosave por comando, snapshots versionados (com snapshot de segurança antes de restaurar), exportação/importação da campanha em JSON e recuperação de sessão por cursor de eventos." },
  { icon: "🧩", title: "Integrações", body: "Obsidian: plugin incluído (integrations/obsidian) usando token Bearer e detecção de conflito por hash. IA de imagens: OpenAI, chave apenas no servidor. Login social: Google e Discord via OAuth 2.0 quando configurados." },
];

export default function DocsPage() {
  return (
    <main id="conteudo" className="mx-auto max-w-4xl px-4 py-10">
      <Link href="/" className="text-sm underline">
        ← Voltar para a página inicial
      </Link>
      <h1 className="font-display mt-4 text-3xl">Documentação do LUDATOM</h1>
      <p className="mt-2 text-sm text-[color:var(--color-ink-soft)]">
        Resumo técnico. Os arquivos completos ficam em <code>docs/</code> no repositório: ARCHITECTURE, API, DATABASE, DEPLOY,
        COSTS, TESTING, DESKTOP e OBSIDIAN.
      </p>
      <div className="mt-8 grid gap-4">
        {SECTIONS.map((section) => (
          <article key={section.title} className="panel p-5">
            <h2 className="panel-title">
              <span aria-hidden className="mr-2">
                {section.icon}
              </span>
              {section.title}
            </h2>
            <p className="mt-2 text-sm text-[color:var(--color-ink-soft)]">{section.body}</p>
          </article>
        ))}
      </div>
      <section className="panel mt-8 p-5">
        <h2 className="panel-title">Limites conhecidos desta instância</h2>
        <ul className="mt-2 space-y-1 text-sm text-[color:var(--color-ink-soft)]">
          <li>· Não há envio de e-mail sem provedor configurado (RESEND_API_KEY + LUDATOM_MAIL_FROM).</li>
          <li>· O limitador de taxa é por processo (uma instância). Ambientes multi-instância precisam de Redis ou equivalente.</li>
          <li>· A biblioteca inicial traz conteúdo original da equipe (mapas, tokens e ilustrações). Pacotes licenciados de terceiros podem ser importados pelo usuário.</li>
          <li>· O áudio espacial usa síntese procedural; músicas próprias podem ser enviadas como arquivos e tocadas localmente.</li>
          <li>· O aplicativo desktop é um shell Electron (pasta desktop/) que carrega a aplicação web; o empacotamento requer executar os comandos documentados.</li>
        </ul>
      </section>
    </main>
  );
}
