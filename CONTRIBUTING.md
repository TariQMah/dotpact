# Contributing to dotpact

Thank you for helping eliminate `.env` configuration drift!

## Local Setup

```bash
git clone https://github.com/musbabaff/dotpact.git
cd dotpact
pnpm install
pnpm verify
```

## Great First Contributions

- New drift targets (Terraform/OpenTofu `.tf`, Kubernetes manifests, Fly.io/Render/Vercel configs)
- New value types (`cidr`, `semver`, `uuid`, `base64`, `comma-list`)
- New code generators (Go `envconfig` struct, Python Pydantic `BaseSettings`, Terraform `variables.tf`)
