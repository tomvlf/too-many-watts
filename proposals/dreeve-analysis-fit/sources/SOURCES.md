# Sources for the Dreeve analysis-fit investigation

Fetched 2026-11-30 via web search/open-url against github.com (the GitHub App
connector was unavailable in this session; pages were read through the web
connector). Dreeve master was at commit `497abf1` (v5.9.3, Nov 29-30 2026).

- Repo page + README: https://github.com/dreeveapp/dreeve
  - "Self-hosted, open-source dashboard for your sports and fitness data",
    formerly "Statistics for Strava"; AGPL-3.0; ~2.2k stars; 245 releases.
- Stack: `composer.json` (Symfony 8.1, PHP >= 8.6, Doctrine ORM 3 + DBAL 4 +
  migrations, Flysystem, Messenger, symfony/mcp-bundle, symfony/ai-* platforms,
  Twig), `package.json` (webpack, tailwind, leaflet, lightgallery, sortablejs),
  `docker-compose.yml` (app + php-cli + daemon containers, SQLite at
  storage/database/dreeve.db, watch/backup volumes).
- Source trees: `src/Domain/*` listings saved in `dreeve-src-listing.txt`;
  algorithm excerpts in `EddingtonCalculator.php.excerpt`, `RouteGrid.php.excerpt`,
  `BestEffortPeriod.php.excerpt`.
- Docs site: https://docs.dreeve.app (Astro/Starlight under `docs/`, categories:
  getting-started, importing, connectors, integrations, maintenance, ...).

Point-in-time snapshots; re-check the upstream files for current line numbers.
