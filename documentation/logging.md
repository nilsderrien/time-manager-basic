# Backend logging

The backend uses Pino to write structured JSON logs to standard output. Docker
collects these logs; the application does not write log files.

Set `LOG_LEVEL` to control verbosity:

| Environment | Value |
| --- | --- |
| Development | `debug` |
| Preproduction | `debug` |
| Production | `info` |

The production Compose configuration defaults to `info`. Set `LOG_LEVEL=debug`
in the deployment environment to use it for preproduction. Supported levels
are Pino's standard levels: `fatal`, `error`, `warn`, `info`, `debug`, `trace`,
and `silent`. If `LOG_LEVEL` is unset, the backend defaults to `info`.

HTTP access logs include the request ID, method, path, status, and response
time. Query strings and request headers are not logged. Health-check endpoints
are excluded from access logs to avoid noise; failures in the database health
check are still logged. Unexpected server errors include their error details,
while expected client errors are recorded through their HTTP status.

Do not add passwords, tokens, cookies, authorization headers, request bodies,
or other sensitive data to log fields.
