# Arquitetura do LUDATOM

## Visão geral

```
Navegador (React 19 + Canvas 2D + Web Audio + WebRTC + three.js)
      │  HTTPS (fetch)                     │ SSE (text/event-stream)
      ▼                                   ▼
Next.js App Router (Route Handlers, runtime Node.js)
      │  validação Zod → autorização → comando → evento
      ▼
PostgreSQL (Drizzle ORM)  ·  room_events (log durável)
```

Uma única aplicação Next.js serve páginas e API. Não há servidor WebSocket separado: o transporte em tempo real é
**Server-Sent Events sobre um log de eventos durável**, o que simplifica deploy (uma porta, um processo) e garante que uma
desconexão nunca perca estado.

## Decisões técnicas

| Decisão | Motivo |
| --- | --- |
| **Next.js (App Router)** | SSR para páginas autenticadas, Route Handlers no mesmo projeto, ótimo suporte a PWA |
| **PostgreSQL + Drizzle** | Dados relacionais com integridade referencial; JSONB para estruturas flexíveis (mapas, fichas) |
| **SSE em vez de WebSocket** | Funciona com `next start` sem servidor customizado, reconexão nativa, filtragem por usuário no servidor |
| **Log de eventos (`room_events`)** | Reconexão por `Last-Event-ID`/cursor, auditoria da sessão, base para replay |
| **Barramento de comandos** | Toda mutação passa por `runCommand`, centralizando validação, autorização e publicação de eventos |
| **Canvas 2D** | Mapas táticos são 2D; Canvas é previsível, leve e funciona em tablets/celulares |
| **three.js (dynamic import)** | 3D é opcional e só é baixado quando o usuário abre o explorador |
| **Web Audio procedural** | Sem arquivos de áudio: menos peso, sem licenciamento, panning espacial trivial |
| **scrypt (Node core)** | Hash de senha forte sem dependências nativas |
| **Uploads em bytea** | Funciona em ambientes sem volume persistente; validação por assinatura binária e deduplicação por SHA-256 |

## Camadas

### 1. Apresentação (`src/app`, `src/components`)

- `src/app/app/layout.tsx` valida a sessão no servidor e injeta o shell.
- Páginas de dados (painel, campanha, mesa) buscam estado via API após a hidratação, sempre com o cookie de sessão.
- `TableRoom` orquestra a mesa: assina SSE, distribui comandos, toca áudio e alterna o modo 3D.
- `MapCanvas` desenha e interpreta gestos: pan/zoom, seleção, arraste otimista de tokens, ferramentas do mestre.
- `SidePanel` reúne chat/voz, dados, combate, fichas e ferramentas do mestre.

### 2. API (`src/app/api`)

- `auth/[action]` — cadastro, login, logout, 2FA, recuperação, verificação.
- `auth/oauth/[provider]/callback` — troca de código e criação/vinculação de conta.
- `campaigns`, `campaigns/[id]`, `campaigns/[id]/state`, `campaigns/[id]/command`, `campaigns/[id]/stream`, `…/export`,
  `campaigns/import`, `campaigns/[id]/join`, `invites/[code]`.
- `uploads` (POST valida tipo/assinatura/tamanho) e `uploads/[id]` (GET com CSP `sandbox`).
- `library`, `library/[id]`, `library/[id]/interact`, `library/maps`.
- `admin` (GET visão geral) e `admin/[action]` (ações privilegiadas).
- `integrations/obsidian`, `integrations/obsidian/[id]`, `v1/notes` (API do plugin, Bearer token).
- `ai/generate` (provedor configurável, chave só no servidor), `friends`, `health`.

### 3. Domínio (`src/lib`)

- `commands/*` — schema Zod + handlers de sessão (`session.ts`) e de jogo (`play.ts`). ~50 comandos.
- `state.ts` — monta o estado da mesa **filtrado por papel** (tokens ocultos, diário secreto, dados privados, encontros invisíveis).
- `permissions.ts` — regras puras reutilizadas no cliente (UI) e no servidor (autoridade).
- `vtt/grid.ts`, `vtt/vision.ts` — grade quadrada/hexagonal, polígono de visibilidade por ray casting, oclusão de luz.
- `dice.ts` — parser e rolador com RNG injetável (testável).
- `realtime.ts` — assinatura em processo + append no log + espera por atividade (heartbeat do SSE).
- `campaignBundle.ts` — exportação/importação e snapshots.

### 4. Dados (`src/db`)

`src/db/schema.ts` define 30 tabelas. `src/db/index.ts` expõe o pool `pg` compartilhado.

## Fluxo de um comando (ex.: mover token)

1. Cliente: `POST /api/campaigns/:id/command` com `{ type: "token.move", tokenId, x, y }`.
2. `runCommand` valida com Zod (`commandSchema`).
3. `getCampaignAccess` resolve campanha + participante + permissões efetivas no banco.
4. `tokenMove` verifica `canMoveToken`, limites do mapa e (se `wallsBlockMovement`) colisão com paredes/portas fechadas.
5. `UPDATE tokens` → commit.
6. `publishEvent` insere em `room_events` e notifica assinantes SSE locais.
7. Cada conexão SSE cliente faz `SELECT ... WHERE id > cursor`, aplica `filterEventForViewer` e envia apenas o que o
   participante pode ver (payloads `gmOnly` são redigidos; sussurros e sinalização de voz são descartados).
8. Os clientes atualizam o estado (`GET /state`) de forma debounced. O arraste local é otimista e reconciliado no refresh.

## Segurança

- **Sessões**: token aleatório de 256 bits; apenas SHA-256 é persistido. Cookie `httpOnly`, `sameSite=lax`, `secure` em produção.
- **Senhas**: scrypt (N=16384, r=8, p=1) com salt por usuário e comparação em tempo constante.
- **Autorização**: sempre no servidor. Nunca há confiança em papéis vindos do cliente.
- **Privacidade por padrão**: conteúdo do mestre (`visibility=gm`, `kind=secret`, tokens ocultos, encontros invisíveis) é
  filtrado em `buildTableState` e novamente no SSE.
- **Rate limiting**: janela deslizante por IP/rota (login, cadastro, recuperação) e por usuário (comandos, uploads, IA, publicação).
- **Uploads**: allowlist de MIME, verificação de assinatura binária, limite de 8 MB, SVG rejeitado, resposta com
  `Content-Security-Policy: default-src 'none'; sandbox`.
- **Auditoria**: `audit_logs` registra autenticação, ações administrativas, exportações e integrações.
- **Menor privilégio**: moderadores veem denúncias; administradores veem usuários e logs; apenas superadministradores
  alteram funções e configurações globais. Ninguém pode alterar a própria função nem remover o último superadministrador
  (a regra impede auto-alteração; o primeiro usuário é sempre superadmin).

## Realtime: do 1 para o N

O fan-out em memória (`globalThis.__ludatomBus`) elimina latência no processo único, enquanto o laço do SSE também
consulta o log a cada ~2 s. Com múltiplas instâncias, o pior caso é a latência do polling; para tempo real estrito em
cluster, troque `src/lib/realtime.ts` por um backplane (Redis pub/sub) mantendo a mesma interface.

## Limites conhecidos

- Rate limiter e presença são por processo/instância.
- Sem upload de áudio próprio para a cama de ambiência (o motor sintetiza; arquivos podem ser enviados à biblioteca).
- Sem TURN embutido: voz em malha para até ~6 participantes; grupos grandes devem usar canais de rádio externos.
- Não há edição colaborativa de mapas com resolução de conflito por campo: o documento `shapes` é substituído inteiro
  (last-write-wins) e qualquer edição incrementa `version`.
