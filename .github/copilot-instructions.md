# Copilot Instructions

Read [AGENTS.md](../AGENTS.md) before changing the repository.

Load these shared files as needed:

- [Too Many Watts Standards](./instructions/too-many-watts-standards.instructions.md)
- [Too Many Watts Security](./instructions/too-many-watts-security.instructions.md)
- [Too Many Watts Testing](./instructions/too-many-watts-testing.instructions.md)
- [Too Many Watts DevOps](./instructions/too-many-watts-devops.instructions.md)
- [Too Many Watts Product](./instructions/too-many-watts-product.instructions.md)

Load the repository role matching the task:

- [Architect](./agents/architect.agent.md)
- [Application Engineer](./agents/app-engineer.agent.md)
- [Security](./agents/security.agent.md)
- [DevOps](./agents/devops.agent.md)
- [Reviewer](./agents/reviewer.agent.md)

For automatic agent and skill picking, load the [Dispatcher](./agents/dispatcher.agent.md)
or run `npm run route -- "<task>"`, which scores [routing.json](./agents/routing.json) and
prints the recommended agent, skills, docs, tests, and branch.
