# Security

## Reporting a problem

Please report a security problem privately, not in a public issue: on GitHub, open this repository's **Security** tab and choose **Report a vulnerability**. Include what you found, how to reproduce it, and which version (`package.json`) you ran.

You can expect a reply within a week. This is a one-person project, so a fix may take longer; you will be told what is planned.

## What to report

Anything that could expose a user's credentials or data, or let someone else use them, for example:

- The Crossref Metadata Plus token (`CROSSREF_PLUS_TOKEN`) or OpenCitations token (`OPENCITATIONS_TOKEN`) appearing in output, logs, a view or an error message, or being sent anywhere but the service it belongs to.
- The HTTP transport answering requests from another computer without `MCP_AUTH_TOKEN`, or a web page being able to call it.
- A view running script or loading content it should not.

Tokens are read from the environment and never written to disk (see "What the server keeps" in the README).

## Supported versions

Only the latest commit on `main` gets fixes.
