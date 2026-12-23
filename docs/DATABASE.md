# Banco de dados

PostgreSQL + Drizzle ORM. Schema em `src/db/schema.ts`; aplicar com `npx drizzle-kit push`.
Todas as datas usam `timestamptz`. Identificadores são UUID (exceto logs, que usam `bigserial`).

## Identidade e segurança

| Tabela | Função | Colunas-chave |
| --- | --- | --- |
| `users` | Contas | `email` (único), `password_hash`, `role`, `two_factor_enabled`, `two_factor_secret`, `disabled_at`, `locale`, `theme`, `settings` (jsonb) |
| `sessions` | Sessões opacas | `token_hash` (único), `user_id`, `expires_at`, `revoked_at`, `ip`, `user_agent` |
| `auth_tokens` | Verificação de e-mail / reset | `kind`, `token_hash`, `expires_at`, `used_at` |
| `oauth_accounts` | Google / Discord | (`provider`, `provider_account_id`) único |
| `relationships` | Amizade e bloqueio | `requester_id`, `addressee_id`, `status` |
| `audit_logs` | Trilha de auditoria | `actor_id`, `action`, `target_type`, `target_id`, `metadata`, `ip` |
| `app_settings` | Flags globais e versão do seed | `key`, `value` (jsonb) |
| `uploads` | Arquivos enviados | `sha256` (dedupe), `mime_type`, `size`, `data` (bytea) |

## Campanhas e sessão

| Tabela | Função | Notas |
| --- | --- | --- |
| `game_systems` | Sistemas de RPG | `slug` único, `default_sheet_schema` (jsonb) |
| `campaigns` | Campanhas | `owner_id`, `visibility`, `join_password_hash`, `max_players` (≤20), `settings` (jsonb), `active_map_id` |
| `campaign_members` | Participantes | único por (`campaign_id`,`user_id`); `role`, `permissions` (jsonb), `status` (`active`/`pending`/`waiting`), `character_id` |
| `campaign_invites` | Códigos de convite | `code` único, `role`, `max_uses`, `uses`, `expires_at` |
| `room_events` | Log de eventos da sala | `bigserial id` = cursor SSE; `type`, `payload` (jsonb), `actor_id` |
| `chat_messages` | Chat | `channel` (`public`/`gm`/`direct`), `recipient_id`, `body`, `meta` |
| `presence` | Presença/online | único por (`campaign_id`,`user_id`); `last_seen_at` |
| `snapshots` | Backups versionados | `data` (jsonb — bundle completo), `kind` (`manual`/`auto`/`pre-restore`) |

## Mapas e tokens

| Tabela | Função | Notas |
| --- | --- | --- |
| `maps` | Mapas/cenas | `campaign_id` (nulo = biblioteca), `layers`, `shapes` (jsonb), `fog`, `settings`, `scene_3d`, `is_template`, `is_public`, `license`, `author_name`, `version` |
| `tokens` | Tokens | `map_id`, `character_id`, `owner_id`, `x`/`y` (centro em células), `vision`, `bars`, `conditions`, `ai`, `permissions`, `hidden_from_players` |

`shapes` é um array heterogêneo (`wall`, `door`, `secretDoor`, `window`, `stairs`, `terrain`, `object`, `text`, `light`,
`area`). `fog.revealed` guarda células `"col:row"` descobertas permanentemente.

## Personagens e jogo

| Tabela | Função | Notas |
| --- | --- | --- |
| `sheet_templates` | Modelos de ficha | `schema` (jsonb: seções e campos), `is_public` |
| `characters` | Fichas | `kind` (`pc`/`npc`/`monster`/`creature`/`vehicle`/`organization`), `data` (jsonb), `locked_fields`, `is_private` |
| `items` | Itens | `weight`, `volume`, `capacity`, `is_container`, `data` |
| `inventory_items` | Inventário | `character_id`, `item_id`, `quantity`, `container_id`, `equipped` |
| `dice_rolls` | Histórico de dados | `formula`, `result` (jsonb), `mode` (`public`/`private`/`gm`) |
| `encounters` | Encontros | `round`, `turn_index`, `is_active` |
| `combatants` | Combatentes | `initiative`, `hp`, `max_hp`, `ac`, `conditions`, `is_visible` |
| `journal_entries` | Diário/pistas/missões | `kind`, `visibility` (`gm`/`players`/`public`), `tags`, `external_id` |
| `scheduled_events` | Eventos programados | `trigger_at`, `executed_at`, `kind`, `payload` |

## Biblioteca, comunidade e integrações

| Tabela | Função |
| --- | --- |
| `assets` | Recursos (mapa/token/objeto/textura/ilustração/cenário/áudio) com licença, autoria, contadores |
| `asset_favorites`, `asset_ratings`, `asset_comments` | Interações sociais |
| `reports` | Denúncias e resolução |
| `obsidian_configs` | Tokens de integração (hash + prefixo) e mapeamento de tipos |
| `obsidian_links` | Vínculo entre caminho no cofre e entrada do diário, com hash de conteúdo |
| `obsidian_sync_logs` | Histórico de sincronizações e conflitos |
| `ai_generations` | Registro de gerações (provedor, prompt, status, erro) |

## Índices relevantes

- `room_events(campaign_id, id)` — leitura incremental do SSE.
- `campaign_members(campaign_id, user_id)` único — resolução de acesso.
- `sessions(token_hash)` único — lookup de sessão.
- `assets(is_public)`, `assets(kind)`, `assets(owner_id)` — busca na biblioteca.
- `chat_messages(campaign_id, created_at)` — histórico.

## Integridade e recuperação

- Exclusões em cascata: campanha → mapas/tokens/personagens/itens/diário/encontros/eventos/snapshots/convites.
- Preservação: `owner_id`/`actor_id` usam `ON DELETE SET NULL` para não perder histórico.
- Snapshots: `snapshot.create` grava o bundle completo; `snapshot.restore` cria antes um snapshot `pre-restore`
  e reinsere os dados preservando IDs (com validação de usuários existentes).
- Exportação/importação: JSON versionado (`format: "ludatom-campaign"`, `version: 1`), com remapeamento de IDs na importação.

## Backup e restauração (infraestrutura)

```bash
# dump lógico completo
pg_dump "$DATABASE_URL" -Fc -f ludatom-$(date +%F).dump

# restauração
pg_restore --clean --if-exists -d "$DATABASE_URL" ludatom-YYYY-MM-DD.dump

# apenas dados de uma campanha (via aplicação)
curl -H "Cookie: ludatom_session=..." https://SEU_HOST/api/campaigns/ID/export -o campanha.json
```

Recomendação: backup diário do banco + retenção de 7 dias; os snapshots por campanha complementam a recuperação lógica
feita pelo próprio mestre, sem acesso ao servidor.
