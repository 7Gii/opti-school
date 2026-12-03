# opti-school

Gestion d'école multi-établissements (élèves, frais, caisse, recouvrement, dépenses, personnel et
paie, scolarité, cantine, transport), réécriture de WM-SCHOOL. Code `opti`.

Point d'entrée de la documentation : [CLAUDE.md](CLAUDE.md) puis le dossier [.ai/](.ai/README.md)
(USR, contexte, règles, architecture, base de données, UI/UX, i18n, plan de livraison, mémoire).

## Paquets

| Dossier | Rôle | Stack |
|---|---|---|
| `opti-api/` | API REST `/api/v1`, multi-tenant PostgreSQL (un schéma par école) | Node.js 24, Express 5, TypeScript, pg, zod, pino |
| `opti-web/` | Application web : back-office de l'école, console Atlas, 10 thèmes | React 19, Vite, TypeScript, Tailwind 4 |
| `deploy/dokku/` | Préparation d'un hôte Dokku (GCP) et procédure de déploiement | bash |

## Démarrage local

Prérequis : Node 24 (`nvm use`), Docker.

```bash
docker compose up -d --wait                  # PostgreSQL 16 (5570), Redis 7 (6510)
cd opti-api && cp .env.example .env && npm install
npm run migrate && npm run seed              # schéma public, école de démonstration DEMO
npm run dev                                  # API sur http://localhost:3320 (GET /health)
cd ../opti-web && cp .env.example .env && npm install && npm run dev   # http://localhost:5320
```

## Contrôles

```bash
cd opti-api && npm run typecheck && npm run lint && npm test && npm run test:integration
cd opti-web && npm run typecheck && npm run lint && npm test && npm run theme:check && npm run i18n:check
```

## Déploiement

Dokku uniquement : voir [deploy/dokku/README.md](deploy/dokku/README.md).
