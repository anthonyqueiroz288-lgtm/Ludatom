# LUDATOM — Virtual Tabletop universal

> Sua mesa, suas regras, seu universo.

LUDATOM é uma plataforma **gratuita** de RPG de mesa (VTT): mapas 2D com neblina e iluminação, mapas 3D opcionais em primeira
pessoa, tokens, dados honestos, fichas personalizáveis, inventário, combate, chat, voz, ferramentas de mestre, biblioteca de
recursos, comunidade, integração com Obsidian, painel administrativo e multiplayer em tempo real.

Não há assinaturas, créditos pagos ou funcionalidades essenciais bloqueadas. **Gratuito para os usuários não significa
infraestrutura gratuita**: veja `docs/OPERATIONS.md`.

## Sumário

- [Começando](#começando)
- [O que já está implementado](#o-que-já-está-implementado)
- [O que depende de configuração externa](#o-que-depende-de-configuração-externa)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Documentação](#documentação)
- [Testes](#testes)

## Começando

Pré-requisitos: Node.js 20+ (testado em 22), PostgreSQL 14+.

```bash
# 1. Dependências
npm install

# 2. Banco de dados
cp .env.example .env             # ajuste DATABASE_URL se necessário
npx drizzle-kit push             # cria/atualiza as tabelas

# 3. Desenvolvimento
npm run dev                      # http://localhost:3000

# 4. Produção
npm run build && npm run start
```

O primeiro usuário registrado em uma instância nova recebe automaticamente a função `superadmin` (bootstrap).
Os presets (sistemas de RPG, mapas da biblioteca e recursos iniciais) são inseridos de forma idempotente no primeiro acesso
autenticado — não é necessário rodar seed manualmente.

## O que já está implementado

| Módulo | Estado | Observações |
| --- | --- | --- |
| Contas, sessões, scrypt, rate limit, auditoria | ✅ | Sessões opacas com hash no banco; cookies `httpOnly` |
| 2FA (TOTP) | ✅ | Secret + URI `otpauth://` exibidos na configuração |
| Recuperação de senha / verificação de e-mail | ⚠️ | Fluxo e tokens reais; **envio** exige provedor de e-mail |
| Login Google / Discord | ⚠️ | OAuth 2.0 implementado; exige `CLIENT_ID`/`CLIENT_SECRET` |
| Campanhas, convites, papéis, permissões, lista de espera | ✅ | 20 jogadores + mestre por mesa |
| Sincronização em tempo real | ✅ | SSE + log de eventos durável (reconexão por cursor) |
| Mapas 2D (paredes, portas, luz, neblina, visão) | ✅ | Editor com desenho, apagar, revelar/esconder áreas |
| Tokens (mover, criar, ocultar, barras, condições) | ✅ | Permissões validadas no servidor |
| Dados (d4–d100, fórmulas, kh/kl, modos) | ✅ | Aleatoriedade do servidor (`crypto.randomInt`) |
| Fichas personalizáveis + construtor de modelos | ✅ | Campos, barras, listas, selects, privacidade, bloqueio |
| Inventário (peso, volume, quantidade, equipar) | ✅ | Transferência entre personagens via API |
| Combate (iniciativa, turnos, rodadas, condições) | ✅ | Painel dedicado no mestre |
| Ferramentas do mestre | ✅ | Diário/missões/pistas, eventos programados, IA de NPCs, sustos |
| IA de NPCs (patrulha, escuta, perseguição, horda) | ✅ | Passo limitado a 60 tokens, no servidor |
| Exploração 3D em primeira pessoa | ✅ | three.js, colisão com paredes, qualidade ajustável |
| Áudio espacial | ✅ | Síntese Web Audio + panning por distância do token |
| Voz (WebRTC) | ⚠️ | Malha P2P com sinalização pela sala; NAT restritivo exige TURN |
| Biblioteca de recursos + comunidade | ✅ | Publicação, favoritos, avaliações, comentários, denúncias |
| Moderação e painel administrativo | ✅ | Papéis globais, auditoria, log de eventos |
| Backups, exportação/importação, restauração | ✅ | Snapshots versionados + snapshot de segurança pré-restauração |
| Integração com Obsidian | ⚠️ | API + plugin incluído; requer gerar token e instalar o plugin |
| Geração de imagens por IA | ⚠️ | Estrutura completa; exige `OPENAI_API_KEY` |
| PWA (instalável, cache offline do shell) | ✅ | Service worker em `public/sw.js` |
| Aplicativo desktop | ⚠️ | Shell Electron em `desktop/`; empacotamento local |
| Testes automatizados | ✅ | `node --test` para dados, visão, grade e permissões |

## O que depende de configuração externa

Nada disso é simulado: cada item informa claramente o que falta quando não está configurado.

- **E-mail** (`RESEND_API_KEY`, `LUDATOM_MAIL_FROM`): sem provedor, links de verificação/recuperação não são enviados.
  A verificação de e-mail do próprio usuário recém-cadastrado devolve o link na resposta; recuperação de senha só devolve o
  link com `LUDATOM_INSECURE_DEV_RESET=1` (apenas desenvolvimento).
- **OAuth** (`GOOGLE_CLIENT_ID/SECRET`, `DISCORD_CLIENT_ID/SECRET`): botões ficam desabilitados até configurar.
- **IA** (`OPENAI_API_KEY`, opcional `OPENAI_IMAGE_MODEL`): rota responde 501 explicando a configuração ausente.
- **Voz**: WebRTC em malha; defina `NEXT_PUBLIC_ICE_SERVERS` (aceita `turn:host:3478|usuario|senha` separados por vírgula).
- **Obsidian**: instale o plugin em `integrations/obsidian`, gere um token em Configurações.
- **Desktop**: `desktop/` contém o shell Electron; requer `npm install && npm run dist` no diretório.

## Estrutura do repositório

```
src/
  app/                 Rotas (App Router) — páginas e API
    app/               Área autenticada (painel, campanhas, mesa, biblioteca, config., admin)
    api/               Route handlers (auth, campaigns, uploads, library, admin, integrações)
  components/          UI reutilizável (AppShell, Dashboard, CampaignPrep, table/*)
  db/                  Cliente Drizzle + schema
  lib/
    auth/              Senhas, sessões, TOTP, OAuth
    commands/          Barramento de comandos do VTT (schemas Zod + handlers)
    vtt/               Grade e visão/iluminação (ray casting)
    audio.ts           Motor de áudio espacial
    realtime.ts        Log de eventos + fan-out SSE
    permissions.ts     Regras de autorização (puras, testáveis)
    state.ts           Montagem do estado da mesa filtrado por papel
public/                Manifest, service worker, ícones, mapas e tokens
tests/                 Testes de núcleo (node --test)
docs/                  Arquitetura, API, banco, operação, testes
desktop/               Shell Electron (Windows/macOS/Linux)
integrations/obsidian/ Plugin do Obsidian (sem build)
```

## Documentação

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — decisões técnicas e fluxo de dados
- [`docs/API.md`](docs/API.md) — endpoints REST e comandos do barramento
- [`docs/DATABASE.md`](docs/DATABASE.md) — tabelas, relações e backup
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — deploy, variáveis, custos, limites e monitoramento
- [`docs/TESTING.md`](docs/TESTING.md) — execução de testes e checklist de aceitação (inclui cenário de 20 jogadores)

## Testes

```bash
node --test --experimental-strip-types tests/core.test.ts
npm run lint
npm run typecheck
npm run build
```

O teste de carga com 20 jogadores é um procedimento documentado (não um script fictício) em `docs/TESTING.md`.
