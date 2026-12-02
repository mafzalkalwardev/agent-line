# Security policy

## Reporting

Use GitHub private vulnerability reporting on this repository.
Do not open a public issue for a security report.
Do not include exploit details, credentials, or live customer data.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | yes |

## Secrets

Runtime secrets belong in the host environment. `.env.example` lists keys with empty values.

The portal reads `SESSION_SECRET`, `AMI_SECRET`, `GATEWAY_HOST`, `GATEWAY_SIP_PASSWORD`, and `ADMIN_PASSWORD` from the environment. Those values are never written into git or into a tracked Asterisk file. SQLite stores SIM numbers, customers, and agent login hashes. It does not store the gateway password or the session secret.
