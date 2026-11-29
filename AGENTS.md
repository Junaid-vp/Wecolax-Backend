# Intelligent Skill Routing (Wecolax-Backend)

Always activate and read the matching installed skills from `~/.agents/skills/<skill>/SKILL.md` before designing, coding, or auditing:

## Architecture & Coding Rules
- **Domain MVC Layout**: Keep `src/Business/` and `src/Creator/` isolated (`Controller`, `Routes`, `Services`, `Validator`) and place cross-cutting infrastructure (`Config`, `Lib`, `Middleware`, `Services`, `Controllers`, `Routes`, `Validators`, `Utils`) in `src/Shared/`.
- **Local Environment Safety**: Local `.env` must always point to local PostgreSQL (`127.0.0.1:5432/wecolax`) and local Redis (`127.0.0.1:6379`) — never production credentials.

## Task-to-Skill Matrix

### 1. Building API Features, Auth, or Integrations
- `clean-architecture` — Keep domain services independent of Express HTTP objects (`Request`/`Response`)
- `security-and-hardening` — Zod boundary validation, rate limiting, Helmet/CORS hardening, secrets hygiene
- `security-review` — Trace untrusted inputs and check for injection, IDOR, SSRF, or data leaks
- `owasp-top-10-testing` — Verify OWASP Top 10 defenses
- `code-review` — Eliminate duplication and enforce clean, readable modules

### 2. Mandatory Pre-Deployment Audit
Before deploying `Wecolax-Backend`, run:
- Security & Secrets Audit (`security-review`, `security-and-hardening`, `owasp-top-10-testing`)
- Architecture & Code Review (`clean-architecture`, `code-review`)
- Dependency & Build Audit (`npm audit`, `npm run build`)
